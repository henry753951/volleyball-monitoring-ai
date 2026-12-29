import asyncio
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
import respx
import volleyball_monitoring_ai.provider_worker as provider_worker_module
from volleyball_monitoring_ai import (
    AIJobRequest,
    AIWorkerClient,
    CancellationToken,
    ClipDownloader,
    FixtureResultBuilder,
    JobAbortedError,
    ProviderCapabilities,
    ProviderWorkCapabilities,
    ProviderWorkerClient,
    ProviderWorkerConfig,
    WorkerAuthorizationRevokedError,
    WorkerConfig,
)
from websockets.asyncio.server import serve

ROOT = Path(__file__).parents[2]
FIXTURE = ROOT / "packages" / "contracts" / "fixtures" / "normal-rally" / "job.json"
BOUNDARY_FIXTURE = ROOT / "packages" / "contracts" / "examples" / "ai" / "boundary-job.json"
CAPABILITIES = ROOT / "packages" / "contracts" / "examples" / "ai" / "capabilities.json"
PROVIDER_WORK_CAPABILITIES = (
    ROOT / "packages" / "contracts" / "examples" / "ai" / "provider-capabilities-v3.json"
)


@pytest.mark.asyncio
async def test_provider_worker_uses_application_heartbeat_for_proxy_stability(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    capabilities = ProviderWorkCapabilities.model_validate_json(
        PROVIDER_WORK_CAPABILITIES.read_text()
    )
    observed_connect: dict[str, object] = {}
    sent_messages: list[dict] = []
    client: ProviderWorkerClient | None = None

    class FakeWebSocket:
        def __aiter__(self):
            return self

        async def __anext__(self):
            assert client is not None
            await client.stop()
            raise StopAsyncIteration

        async def send(self, payload: str) -> None:
            sent_messages.append(json.loads(payload))

        async def close(self, *, code: int, reason: str) -> None:
            assert code == 1000
            assert reason == "worker stopping"

    class FakeConnection:
        async def __aenter__(self) -> FakeWebSocket:
            return FakeWebSocket()

        async def __aexit__(self, *_args: object) -> None:
            return None

    def fake_connect(url: str, **kwargs: object) -> FakeConnection:
        observed_connect["url"] = url
        observed_connect.update(kwargs)
        return FakeConnection()

    monkeypatch.setattr(provider_worker_module, "connect", fake_connect)
    client = ProviderWorkerClient(
        ProviderWorkerConfig(
            server_ws_url="wss://central.example.test/api/v2/ai/providers/ws",
            token="provider-token",
            workspace=tmp_path,
            provider_build_id=capabilities.provider_build_id,
            capabilities=capabilities,
            instance_id="proxy-stability-test",
        )
    )

    await asyncio.wait_for(client.run_forever({}), timeout=1)

    assert observed_connect["ping_interval"] is None
    assert observed_connect["ping_timeout"] is None
    assert sent_messages[0]["type"] == "provider_hello"


def provider_worker_client(tmp_path: Path) -> ProviderWorkerClient:
    capabilities = ProviderWorkCapabilities.model_validate_json(
        PROVIDER_WORK_CAPABILITIES.read_text()
    )
    return ProviderWorkerClient(
        ProviderWorkerConfig(
            server_ws_url="wss://central.example.test/api/v2/ai/providers/ws",
            token="provider-token",
            workspace=tmp_path,
            provider_build_id=capabilities.provider_build_id,
            capabilities=capabilities,
            instance_id="provider-control-test",
        )
    )


@pytest.mark.asyncio
async def test_provider_discard_does_not_acknowledge_a_stale_delivery(tmp_path: Path) -> None:
    client = provider_worker_client(tmp_path)

    await client._handle_message(
        json.dumps(
            {
                "schema_version": "2.0.0",
                "type": "discard_job",
                "provider_job_id": "30000000-0000-4000-8000-000000000001",
                "work_kind": "ANALYSIS",
                "delivery_id": "40000000-0000-4000-8000-000000000001",
                "reason": "Central has no matching active delivery",
            }
        ),
        {},
    )

    assert not client._stop.is_set()


@pytest.mark.asyncio
async def test_a_new_delivery_of_running_work_waits_for_the_end_of_the_old_one(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = provider_worker_client(tmp_path)
    sent: list[object] = []

    async def send(message: object) -> None:
        sent.append(message)

    monkeypatch.setattr(client, "_send", send)
    client._active["job"] = SimpleNamespace(context=SimpleNamespace(delivery_id="first"))
    for delivery_id in ("first", "second"):
        offer = SimpleNamespace(
            provider_job_id="job", work_kind="ANALYSIS", delivery_id=delivery_id
        )
        monkeypatch.setattr(
            provider_worker_module, "ProviderWorkAccepted", lambda **values: ("accepted", values)
        )
        monkeypatch.setattr(
            provider_worker_module, "ProviderWorkFailure", lambda **values: ("rejected", values)
        )
        await client._accept_offer(offer, {})

    assert [(kind, values["delivery_id"]) for kind, values in sent] == [
        ("accepted", "first"),
        ("rejected", "second"),
    ]
    assert sent[1][1]["code"] == "WORKER_AT_CAPACITY"
    assert sent[1][1]["retryable"] is True


def test_a_download_that_stops_does_not_wait_for_ever() -> None:
    assert provider_worker_module.ProviderArtifactDownloader().timeout.read == 30


@pytest.mark.asyncio
async def test_provider_delivery_mismatch_does_not_revoke_the_worker(tmp_path: Path) -> None:
    client = provider_worker_client(tmp_path)

    await client._handle_message(
        json.dumps(
            {
                "schema_version": "2.0.0",
                "type": "protocol_error",
                "code": "DELIVERY_MISMATCH",
                "message": "Provider message does not match an active delivery",
                "retryable": False,
            }
        ),
        {},
    )

    assert not client._stop.is_set()


@pytest.mark.asyncio
async def test_provider_authorization_revocation_still_stops_the_worker(tmp_path: Path) -> None:
    client = provider_worker_client(tmp_path)

    with pytest.raises(WorkerAuthorizationRevokedError):
        await client._handle_message(
            json.dumps(
                {
                    "schema_version": "2.0.0",
                    "type": "protocol_error",
                    "code": "AUTHORIZATION_REVOKED",
                    "message": "worker token was deleted",
                    "retryable": False,
                }
            ),
            {},
        )


def job_with_clip(content: bytes) -> AIJobRequest:
    payload = json.loads(FIXTURE.read_text())
    payload["clip"]["download_url"] = "https://media.example.test/canonical.mp4"
    payload["clip"]["sha256"] = hashlib.sha256(content).hexdigest()
    payload["clip"]["byte_length"] = str(len(content))
    return AIJobRequest.model_validate(payload)


@pytest.mark.asyncio
@respx.mock
async def test_clip_downloader_uses_part_file_and_atomic_destination(tmp_path: Path) -> None:
    content = b"canonical-video-content"
    respx.get("https://media.example.test/canonical.mp4").mock(
        return_value=httpx.Response(200, content=content)
    )
    destination = tmp_path / "job" / "canonical.mp4"

    result = await ClipDownloader().download(
        job_with_clip(content), destination, CancellationToken()
    )

    assert result.read_bytes() == content
    assert not destination.with_suffix(".mp4.part").exists()


@pytest.mark.asyncio
@respx.mock
async def test_clip_downloader_cleans_partial_file_after_abort(tmp_path: Path) -> None:
    content = b"canonical-video-content"
    token = CancellationToken()
    token.abort("deleted by annotator")
    respx.get("https://media.example.test/canonical.mp4").mock(
        return_value=httpx.Response(200, content=content)
    )
    destination = tmp_path / "job" / "canonical.mp4"

    with pytest.raises(JobAbortedError):
        await ClipDownloader().download(job_with_clip(content), destination, token)

    assert not destination.exists()
    assert not destination.with_suffix(".mp4.part").exists()


@pytest.mark.asyncio
async def test_worker_accepts_job_and_obeys_abort(tmp_path: Path) -> None:
    job = AIJobRequest.model_validate_json(FIXTURE.read_text())
    capabilities = ProviderCapabilities.model_validate_json(CAPABILITIES.read_text())
    observed: list[dict] = []
    aborted = asyncio.Event()
    client_ref: AIWorkerClient | None = None

    async def ws_handler(websocket) -> None:
        hello = json.loads(await websocket.recv())
        observed.append(hello)
        assert hello["type"] == "provider_hello"
        assert hello["sdk_version"] == "0.5.0"
        await websocket.send(
            json.dumps(
                {
                    "schema_version": "1.0.0",
                    "type": "connection_ready",
                    "connection_id": "connection-test",
                    "server_time": "2026-08-08T00:00:00Z",
                    "heartbeat_interval_seconds": 30,
                    "lease_seconds": 60,
                }
            )
        )
        await websocket.send(
            json.dumps(
                {
                    "schema_version": "1.0.0",
                    "type": "job_offer",
                    "ai_job_id": job.ai_job_id,
                    "delivery_id": "delivery-test",
                    "lease_expires_at": "2026-08-08T00:01:00Z",
                    "job": job.model_dump(mode="json"),
                }
            )
        )
        accepted = json.loads(await websocket.recv())
        observed.append(accepted)
        assert accepted["type"] == "job_accepted"
        await websocket.send(
            json.dumps(
                {
                    "schema_version": "1.0.0",
                    "type": "abort_job",
                    "ai_job_id": job.ai_job_id,
                    "delivery_id": "delivery-test",
                    "reason": "processing clip deleted",
                }
            )
        )
        ack = json.loads(await websocket.recv())
        observed.append(ack)
        assert ack["type"] == "abort_ack"
        aborted.set()
        assert client_ref is not None
        await client_ref.stop()

    async def handler(context) -> None:
        await context.cancellation.wait()
        context.cancellation.raise_if_aborted()

    async with serve(ws_handler, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        client_ref = AIWorkerClient(
            WorkerConfig(
                server_ws_url=f"ws://127.0.0.1:{port}",
                token="test-token",
                workspace=tmp_path,
                provider_build_id="fixture-provider-v1",
                capabilities=capabilities,
                instance_id="test-instance",
            )
        )
        await asyncio.wait_for(client_ref.run_forever(handler), timeout=5)

    assert aborted.is_set()
    assert [message["type"] for message in observed] == [
        "provider_hello",
        "job_accepted",
        "abort_ack",
    ]


@pytest.mark.asyncio
async def test_worker_exits_when_authorization_is_revoked(tmp_path: Path) -> None:
    capabilities = ProviderCapabilities.model_validate_json(CAPABILITIES.read_text())
    connection_count = 0

    async def ws_handler(websocket) -> None:
        nonlocal connection_count
        connection_count += 1
        hello = json.loads(await websocket.recv())
        assert hello["type"] == "provider_hello"
        await websocket.send(
            json.dumps(
                {
                    "schema_version": "1.0.0",
                    "type": "protocol_error",
                    "code": "AUTHORIZATION_REVOKED",
                    "message": "worker token was deleted",
                    "retryable": False,
                }
            )
        )

    async def handler(_context) -> None:
        raise AssertionError("revoked worker must not receive work")

    async with serve(ws_handler, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        client = AIWorkerClient(
            WorkerConfig(
                server_ws_url=f"ws://127.0.0.1:{port}",
                token="revoked-token",
                workspace=tmp_path,
                provider_build_id="fixture-provider-v1",
                capabilities=capabilities,
                instance_id="revoked-instance",
            )
        )
        await asyncio.wait_for(client.run_forever(handler), timeout=2)

    assert connection_count == 1


def test_fixture_result_builder_adapts_golden_data_to_incoming_job() -> None:
    job = AIJobRequest.model_validate_json(FIXTURE.read_text())

    bundle = FixtureResultBuilder().build(job)

    assert bundle.domain.ai_job_id == job.ai_job_id
    assert [
        event.key_point_id
        for event in bundle.domain.contact_events
        if event.anchor_origin == "human_anchor"
    ] == [point.key_point_id for point in job.key_points]
    assert bundle.analysis_data_bytes[4:8] == b"VAD1"


def test_fixture_result_builder_emits_ai_contacts_for_boundary_only_job() -> None:
    job = AIJobRequest.model_validate_json(BOUNDARY_FIXTURE.read_text())
    bundle = FixtureResultBuilder().build(job)

    assert bundle.domain.contact_events
    assert all(event.anchor_origin == "ai_detected" for event in bundle.domain.contact_events)
    assert all(event.source_key_point_id is None for event in bundle.domain.contact_events)
