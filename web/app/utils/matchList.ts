import { matchDisplay, type MatchDisplay } from '~/composables/useMatchTitle'
import type { CaptureSession } from '~/lib/coreDomain'
import { coachMatchStatus, type CoachMatchStatusPresentation } from './coachMatchStatus'
import { listedMatchSets, type StageSetResult } from './stagePresentation'

export const SET_COLUMNS = 5
const SIDES = ['home', 'away'] as const

type ListedMatch = Parameters<typeof listedMatchSets>[0] & {
  readonly id: string
  readonly title: string
  readonly status: string
  readonly scheduledAt?: string | null
  readonly captureSessions?: readonly Pick<
    CaptureSession,
    'status' | 'health' | 'sourceKind' | 'startedAt' | 'endedAt'
  >[]
}

export interface MatchListSide {
  key: 'home' | 'away'
  name: string
  /** Sets won; null when no set was decided. */
  won: number | null
  /** Clearly behind at the end. */
  lost: boolean
  points: { value: number; taken: boolean; open: boolean }[]
}
export interface MatchListRow {
  id: string
  label: string
  note: string | null
  status: CoachMatchStatusPresentation
  /** Under the state: which set is running, what is wrong, or the date. */
  line: string
  sides: MatchListSide[]
  spoken: string
}

/** The teams stand next to it already, so 「U17 Iran vs Taipei」 only adds 「U17」. */
export function noteBeside({ home, away, note }: Pick<MatchDisplay, 'home' | 'away' | 'note'>) {
  if (!note) return null
  const name = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pair = `(?:${name(home)}|${name(away)})`
  return (
    note
      .replace(new RegExp(`${pair}\\s*(?:vs?\\.?|對)\\s*${pair}`, 'iu'), '')
      .replace(/(\s*[·|,，-]\s*){2,}/gu, ' · ')
      .replace(/^[\s·|,，-]+|[\s·|,，-]+$/gu, '')
      .replace(/\s{2,}/gu, ' ') || null
  )
}

function matchTime(match: ListedMatch) {
  const planned = Date.parse(match.scheduledAt ?? '')
  if (planned) return planned
  const starts = (match.captureSessions ?? [])
    .map(capture => Date.parse(capture.startedAt ?? ''))
    .filter(Boolean)
  return starts.length ? Math.min(...starts) : null
}

function shortDate(time: number | null, now: number, withTime: boolean) {
  if (time === null) return ''
  const date = new Date(time)
  return new Intl.DateTimeFormat('zh-TW', {
    ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }),
    month: 'numeric',
    day: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
  }).format(date)
}

function rowOf(match: ListedMatch, now: number): MatchListRow {
  const shown = matchDisplay(match)
  const { home, away, label } = shown
  const sets: StageSetResult[] = listedMatchSets(match).filter(set => set.home + set.away > 0)
  const status = coachMatchStatus(match, sets.length > 0)
  const won = {
    home: sets.filter(set => set.winner === 'home').length,
    away: sets.filter(set => set.winner === 'away').length,
  }
  const running = status.kind === 'live' || status.kind === 'lost'
  const decided = won.home + won.away > 0
  const date = shortDate(matchTime(match), now, status.kind === 'planned')
  return {
    id: match.id,
    label,
    note: noteBeside(shown),
    status,
    line: status.line ?? (running ? `第 ${sets.at(-1)?.number ?? 1} 局` : date),
    sides: SIDES.map(key => {
      const other = key === 'home' ? 'away' : 'home'
      return {
        key,
        name: key === 'home' ? home : away,
        won: decided || (running && sets.length) ? won[key] : null,
        lost: !running && won[key] < won[other],
        points: sets.slice(0, SET_COLUMNS).map(set => ({
          value: set[key],
          taken: set.winner === key,
          open: set.winner === null,
        })),
      }
    }),
    spoken: [
      label,
      status.label,
      decided ? `局數 ${won.home} 比 ${won.away}` : '',
      ...sets.map(set => `第 ${set.number} 局 ${set.home} 比 ${set.away}`),
      date,
    ]
      .filter(Boolean)
      .join('，'),
  }
}

/** Every match in the same shape: what is on air first, then the newest. */
export function matchListRows(matches: readonly ListedMatch[], now = Date.now()): MatchListRow[] {
  return matches
    .map(match => ({ row: rowOf(match, now), time: matchTime(match) ?? 0 }))
    .toSorted((left, right) => {
      const first = (item: typeof left) => Number(['live', 'lost'].includes(item.row.status.kind))
      return first(right) - first(left) || right.time - left.time
    })
    .map(item => item.row)
}
