# 0064 Optional motion overlays and a paired stage controller

The director can inspect a rally on the same workstation or control the stage from a
phone. The programme continues running on the stage. A disconnected desk has a local
rehearsal. The desktop preview and the paired remote share controls.

## Per-run media

An authenticated match member or administrator can request
`GET /api/v1/analysis-runs/:analysisRunId/motion` for a completed analysis.
The server resolves both the run ID and the input clip SHA-256 from the database.
A private producer writes gzip JSON to `motion/v1/{runId}/{sha256}.json.gz` in the
analysis bucket. The optional `?layer=segments` uses the same key under `segments/v1`.
Requests use the same permissions for both objects. An absent object returns 404.
The client leaves the existing video available and never rewrites a submission.

Both v1 documents contain `version`, `runId`, `sha256` and `frames` indexed on
the original rally clip. The producer verifies the frame count and source hash before
publication. The player resolves the frame using the existing clip clock. Changing
the analysis run cancels pending requests. Only a requested layer loads its object.
No new fields are needed in GraphQL, the provider SDK or the analysis FlatBuffer.

- Motion includes source pixel width and height. Frames contain the group activity,
  predicted ball phase, optional Mono ball coordinates and an array of people.
  Person `id` is the matched analysis track or null. `sourceId` joins the two
  documents only within this run. No cross-rally identity is inferred.
- Boxes, 17 image joints and projected foot points use source pixels. The producer
  supplies ground points, corresponding 3D joints and ball positions in metres.
  X follows the 18 m side, Y points towards the camera, Z points up. Missing ball
  samples break trails. Graphics and optional smoothing leave stored coordinates
  unchanged. Single-camera poses are estimates. A coarse action confidence belongs
  only to the coarse class. Model labels never change recorded contacts or scores.
- Segmentation frames contain polygon rings in source pixels for the court, net,
  ball and people. Body regions are keyed by source ID and part number from 1 to 6
  for head, torso, left arm, right arm, left leg and right leg.

## Explicit stage pairing

The local desk keeps its existing BroadcastChannel. A paired controller instead
uses a same-origin `/ws/stage?matchId=…` connection. Pairing is explicit on both
ends. Both connections require the same authenticated account, operator access
or administrator privileges, the same origin and the same match. The stage sends
`host`, receives a random eight-digit code, and displays it for up to two minutes.
The controller sends `join` with that single-use code. The relay limits guesses,
checks message direction and size, rechecks access, and drops the pair on disconnect.

After `paired`, a stage snapshot initializes the controller before it may send
commands. Cue, preview selection, playback controls, layer settings, transport and
health use small JSON messages. The stage keeps the video, frame payloads and mirror
images local. Stage, coach and annotation preferences use separate browser storage.
Disconnecting cancels queued seeks and requires a new code. The stage keeps playing.

The pair registry lives in one server process. A restart drops active pairs.
Scaling out requires shared routing or a broker before enabling multiple replicas.
