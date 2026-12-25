import type { createGraphQLTransport } from './coreDomain'

export interface RallyScanProposal {
  proposal_id: string
  start_us: string
  end_us: string
  confidence: number
}

export interface RallyScanState {
  scan_run_id: string
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'SUPERSEDED'
  progress: number
  error_message: string | null
  /** Every rally found is marked and submitted without asking. */
  automatic?: boolean
  accepted_count: number
  dismissed_count: number
  proposals: RallyScanProposal[]
}

export interface RallyProposalDecision {
  proposal_id: string
  rally_id: string | null
  accepted: boolean
  message: string | null
}

/** Below this the operator should look at the video before accepting. */
export const CONFIDENT_PROPOSAL = 0.8
/** The server accepts at most this many proposals per request. */
const ACCEPT_BATCH = 20

export const isScanActive = (scan: RallyScanState | null) =>
  scan?.status === 'QUEUED' || scan?.status === 'RUNNING'

export function formatCaptureTime(value: string): string {
  const total = Number(BigInt(value) / 1_000_000n)
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${Math.floor(total / 3600)}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`
}

export function proposalSeconds(proposal: RallyScanProposal): number {
  return Number(BigInt(proposal.end_us) - BigInt(proposal.start_us)) / 1_000_000
}

export function createRallyScanClient(transport: ReturnType<typeof createGraphQLTransport>) {
  return {
    async load(matchId: string, captureSessionId: string) {
      const result = await transport.request<{ rallyScan: RallyScanState | null }>(
        `query RallyScan($matchId: ID!, $captureSessionId: ID!) {
          rallyScan(matchId: $matchId, captureSessionId: $captureSessionId)
        }`,
        { matchId, captureSessionId },
      )
      return result.rallyScan
    },
    async start(matchId: string, captureSessionId: string, automatic = false) {
      await transport.request(
        `mutation StartRallyScan($matchId: ID!, $captureSessionId: ID!, $automatic: Boolean) {
          startRallyScan(
            matchId: $matchId
            captureSessionId: $captureSessionId
            automatic: $automatic
          )
        }`,
        { matchId, captureSessionId, automatic },
      )
    },
    async cancel(scanRunId: string) {
      await transport.request(
        `mutation CancelRallyScan($scanRunId: ID!) { cancelRallyScan(scanRunId: $scanRunId) }`,
        { scanRunId },
      )
    },
    async accept(proposalIds: string[]) {
      const decisions: RallyProposalDecision[] = []
      for (let index = 0; index < proposalIds.length; index += ACCEPT_BATCH) {
        const result = await transport.request<{ acceptRallyProposals: RallyProposalDecision[] }>(
          `mutation AcceptRallyProposals($proposalIds: [ID!]!) {
            acceptRallyProposals(proposalIds: $proposalIds)
          }`,
          { proposalIds: proposalIds.slice(index, index + ACCEPT_BATCH) },
        )
        decisions.push(...result.acceptRallyProposals)
      }
      return decisions
    },
    async dismiss(proposalIds: string[]) {
      await transport.request(
        `mutation DismissRallyProposals($proposalIds: [ID!]!) {
          dismissRallyProposals(proposalIds: $proposalIds)
        }`,
        { proposalIds },
      )
    },
  }
}

export type RallyScanClient = ReturnType<typeof createRallyScanClient>
