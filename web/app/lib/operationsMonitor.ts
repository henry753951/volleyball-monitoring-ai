export type CheckStatus = 'ok' | 'failed'

export interface MetricGroup {
  count: number
  labels: Record<string, string>
}

export interface StreamSnapshot {
  captureSessionId: string
  matchId: string
  matchTitle: string
  sourceKind: string
  sourceLabel: string | null
  sourceDurationUs: string | null
  status: string
  health: string
  startedAt: string | null
  updatedAt: string
  completionExpectedSegments: number | null
  completionRequestedAt: string | null
  epochCount: number
  sourceWork: {
    id: string
    status: string
    attempts: number
    availableAt: string
    leaseExpiresAt: string | null
    lastHeartbeatAt: string | null
    lastErrorCode: string | null
    resumeSegmentIndex: number
    resumeCaptureTimeUs: string
    createdAt: string
    updatedAt: string
  } | null
  program: {
    id: string
    status: string
    playlistRevision: string
    liveEdgeUs: string
    durationUs: string
    fps: { numerator: number; denominator: number }
    timeBase: { numerator: number; denominator: number }
    segmentCount: number
    readySegmentCount: number
    gapSegmentCount: number
    frameCount: string
    indexedDurationUs: string
  } | null
}

export interface AiWorkerSnapshot {
  id: string
  instanceKey: string
  providerBuildId: string
  sdkVersion: string
  maxConcurrency: number
  activeJobs: number
  utilization: number
  connectedAt: string
  lastSeenAt: string
  disconnectedAt: string | null
  latencyMs: number | null
  lastPingAt: string | null
  lastPongAt: string | null
  status: 'online' | 'stale' | 'offline'
  canDelete: boolean
  accelerator: string | null
  modelVersion: string | null
  modelSha256: string | null
  deploymentStatus: 'degraded' | 'progressing' | 'ready' | 'unknown'
}

export interface DeploymentComponentSnapshot {
  accelerator: string | null
  availableReplicas: number
  component: string
  desiredImage: string
  desiredReplicas: number
  gitSha: string | null
  imageDigest: string | null
  limits: Record<string, string>
  modelSha256: string | null
  modelVersion: string | null
  name: string
  nodeNames: string[]
  readyReplicas: number
  repositoryUrl: string | null
  requests: Record<string, string>
  status: 'degraded' | 'progressing' | 'ready' | 'unknown'
  updatedReplicas: number
  version: string | null
}

export interface DeploymentSnapshot {
  available: boolean
  components: DeploymentComponentSnapshot[]
  namespace: string | null
  overallStatus: 'degraded' | 'progressing' | 'ready' | 'unknown'
  source: 'environment' | 'kubernetes' | 'unavailable'
}

export interface AiWorkerAccessSnapshot {
  name: 'volleyball-analysis-engine'
  authMode: 'managed' | 'environment' | 'unconfigured'
  workerCount: number
  onlineWorkerCount: number
  activeJobCount: number
  tokens: AiWorkerTokenSnapshot[]
}

export interface AiWorkerTokenSnapshot {
  id: string
  name: string
  tokenPrefix: string
  enabled: boolean
  lastUsedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface DeleteAiWorkerReceipt {
  schema_version: '1.0.0'
  deleted_worker: { id: string; instance_key: string }
}

export interface AiWorkSnapshot {
  id: string
  matchId: string
  matchTitle: string
  rallyId: string
  status: string
  progress: number | null
  stage: string | null
  workerInstanceKey: string | null
  createdAt: string
  updatedAt: string
}

export interface ProviderWorkSnapshot {
  id: string
  workKind: string
  matchId: string | null
  matchTitle: string | null
  rallyId: string | null
  status: string
  progress: number | null
  stage: string | null
  workerInstanceKey: string | null
  createdAt: string
  updatedAt: string
}

const ACTIVE = new Set(['QUEUED', 'RUNNING'])
/** What runs or waits; the list also has what is over. */
export const activeWork = <T extends { status: string }>(items: readonly T[]) =>
  items.filter(item => ACTIVE.has(item.status.toUpperCase()))

export interface MatchMediaSnapshot {
  matchId: string
  captureCount: number
  activeCaptureCount: number
  failedCaptureCount: number
  segmentCount: number
  readySegmentCount: number
  gapSegmentCount: number
  indexedDurationUs: string
  storedBytes: string
}

export interface HostStorageSnapshot {
  available: boolean
  freeBytes: string
  managedBytes: string
  path: string
  totalBytes: string
  usedBytes: string
}

export interface OperationsDashboardSnapshot {
  readiness: {
    status: 'ready' | 'unavailable'
    checks: Record<string, CheckStatus>
  }
  operations: {
    generatedAt: string
    process: {
      heapUsedBytes: number
      residentBytes: number
      uptimeSeconds: number
    }
    database: {
      aiCallbacks: MetricGroup[]
      aiJobs: MetricGroup[]
      annotationOperations: { lastAt: string | null; total: number }
      annotationReceipts: MetricGroup[]
      captures: MetricGroup[]
      clipJobs: MetricGroup[]
      mediaAssets: MetricGroup[]
      outboxEvents: MetricGroup[]
      rallies: MetricGroup[]
    }
    aiWorkers: AiWorkerSnapshot[]
    aiWorkerAccess: AiWorkerAccessSnapshot
    aiWork: AiWorkSnapshot[]
    providerWork: ProviderWorkSnapshot[]
    deployment: DeploymentSnapshot
    hostStorage: HostStorageSnapshot
    objectStorage: HostStorageSnapshot
    matchMedia: MatchMediaSnapshot[]
    streams: StreamSnapshot[]
  }
}

async function operationsWrite<T>(
  basePath: string,
  path: string,
  init: RequestInit,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const response = await fetchImpl(`${basePath.replace(/\/$/, '')}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(init.body == null ? {} : { 'content-type': 'application/json' }),
      ...init.headers,
    },
  })
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null
    if (response.status === 401) throw new Error('登入已過期，請重新登入。')
    if (response.status === 403) throw new Error('沒有權限管理其他電腦')
    throw new Error(payload?.error || `沒有成功，請再試一次（${response.status}）`)
  }
  return (await response.json()) as T
}

export function createAiWorkerToken(
  basePath: string,
  name: string,
  fetchImpl: typeof fetch = fetch,
) {
  return operationsWrite<{
    schema_version: '1.0.0'
    access_token: { id: string; name: string; tokenPrefix: string }
    token: string
    models_from?: string | null
  }>(
    basePath,
    '/operations/ai-worker-tokens',
    { body: JSON.stringify({ name }), method: 'POST' },
    fetchImpl,
  )
}

export function rotateAiWorkerToken(
  basePath: string,
  tokenId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return operationsWrite<{
    schema_version: '1.0.0'
    token_id: string
    token: string
    models_from?: string | null
  }>(
    basePath,
    `/operations/ai-worker-tokens/${encodeURIComponent(tokenId)}/rotate`,
    { body: '{}', method: 'POST' },
    fetchImpl,
  )
}

export function setAiWorkerTokenEnabled(
  basePath: string,
  tokenId: string,
  enabled: boolean,
  fetchImpl: typeof fetch = fetch,
) {
  return operationsWrite<{ schema_version: '1.0.0'; token_id: string; enabled: boolean }>(
    basePath,
    `/operations/ai-worker-tokens/${encodeURIComponent(tokenId)}`,
    { body: JSON.stringify({ enabled }), method: 'PATCH' },
    fetchImpl,
  )
}

export function deleteAiWorkerToken(
  basePath: string,
  tokenId: string,
  fetchImpl: typeof fetch = fetch,
) {
  return operationsWrite<{ schema_version: '1.0.0'; deleted_token: { id: string } }>(
    basePath,
    `/operations/ai-worker-tokens/${encodeURIComponent(tokenId)}`,
    { method: 'DELETE' },
    fetchImpl,
  )
}

export async function fetchOperationsSnapshot(
  basePath: string,
  fetchImpl: typeof fetch = fetch,
): Promise<OperationsDashboardSnapshot> {
  const response = await fetchImpl(`${basePath.replace(/\/$/, '')}/operations/summary`, {
    credentials: 'include',
    headers: { accept: 'application/json' },
  })
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error('沒有權限看這一頁')
    throw new Error(`電腦的狀態讀不到（${response.status}）`)
  }
  return (await response.json()) as OperationsDashboardSnapshot
}

export async function deleteAiWorker(
  basePath: string,
  workerId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DeleteAiWorkerReceipt> {
  const response = await fetchImpl(
    `${basePath.replace(/\/$/, '')}/operations/ai-workers/${encodeURIComponent(workerId)}`,
    {
      credentials: 'include',
      headers: { accept: 'application/json' },
      method: 'DELETE',
    },
  )
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { code?: string } | null
    if (payload?.code === 'AI_WORKER_ONLINE') throw new Error('這台電腦又連上了，所以沒有移除')
    if (payload?.code === 'AI_WORKER_HAS_ACTIVE_JOBS')
      throw new Error('這台電腦還在算，所以沒有移除')
    if (payload?.code === 'AI_WORKER_NOT_FOUND') throw new Error('這台電腦已經移除了')
    if (response.status === 401 || response.status === 403) throw new Error('沒有權限移除電腦')
    throw new Error(`沒有移除成功，請再試一次（${response.status}）`)
  }
  return (await response.json()) as DeleteAiWorkerReceipt
}
