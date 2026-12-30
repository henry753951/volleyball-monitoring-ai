import type { CoachMatchAnalytics, CoachMatchState } from '~/lib/coach/coachDomain'
import type { StageScene } from '~/lib/stage/stageLink'
import { sceneSpots, ZONE_TITLES } from '../court/courtZones'
import { REEL_LABELS, type StageLeader, type StageSheet } from '../stage/stageHighlights'
import {
  audienceRows,
  liveCaptureId,
  stagePlayer,
  stageScore,
  stageSets,
  stageTeams,
} from '../stage/stagePresentation'
import {
  type DistributionScene,
  type ConnectionsScene,
  type AttackersScene,
} from '../stage/stageDistribution'
import { routesTitle } from '../stage/stageSubject'

type Match = CoachMatchState['match']

const HOME_ATTACKS = { side: 'home', rosterEntryId: null, show: 'attack' } as const

export const BOARD_SHORTCUTS = '1234567890-=\\'
export interface DirectorBoard {
  scene: StageScene
  label: string
  detail: string
  empty?: boolean
}

/**
 * Every board says what it would show right now. One without figures cannot be chosen, so an empty
 * board never reaches the audience. The order is the order of the number keys.
 */
export function directorBoards(
  match: Match,
  analytics: CoachMatchAnalytics | null,
  sheet: StageSheet | null,
  setNumber: number,
  leaders: { home: StageLeader[]; away: StageLeader[] } | null,
  unnamed: { home: number; away: number } = { home: 0, away: 0 },
  distribution: DistributionScene | null = null,
  connections: ConnectionsScene | null = null,
  attackers: AttackersScene | null = null,
): DirectorBoard[] {
  const teams = stageTeams(match)
  if (!teams) return []
  const results = stageSets(match)
  const score = stageScore(match, null)
  const compared = analytics ? audienceRows(match, analytics) : []
  const spikes = compared.find(row => row.label === '殺球得分')
  const best = [...(leaders?.home ?? []), ...(leaders?.away ?? [])].toSorted(
    (left, right) => right.points - left.points,
  )[0]
  const set = results.find(item => item.number === setNumber)
  const left = unnamed.home + unnamed.away
  return [
    {
      scene: { kind: 'live' },
      label: '比賽畫面',
      detail: liveCaptureId(match) ? '直播' : '整場一球接一球回放',
    },
    {
      scene: { kind: 'auto' },
      label: '自動導播',
      detail: '慢一球：分析好就播，沒球時停在比分',
    },
    {
      scene: { kind: 'card' },
      label: '對戰卡',
      detail: `${teams.home.name} 對 ${teams.away.name}`,
    },
    {
      scene: { kind: 'sets' },
      label: '局數比分',
      detail: score ? `局數 ${score.home.sets}：${score.away.sets}` : '還沒有比分',
      empty: !results.some(item => item.home + item.away > 0),
    },
    {
      scene: { kind: 'flow', setNumber },
      label: '本局走勢',
      detail: `第 ${setNumber} 局${set ? ` ${set.home}：${set.away}` : ''}`,
      empty: !sheet?.points.some(point => point.winner),
    },
    {
      scene: { kind: 'teams' },
      label: '兩隊比較',
      detail: spikes ? `殺球得分 ${spikes.home}：${spikes.away}` : '還沒有數據',
      empty: !compared.length,
    },
    {
      scene: { kind: 'zones', side: 'home', rosterEntryId: null, show: 'attack' },
      label: '落點',
      detail: '球都打到哪裡，或在哪裡丟分',
      empty: !analytics || !sceneSpots(analytics, teams, HOME_ATTACKS).length,
    },
    {
      scene: { kind: 'routes', side: null, rosterEntryId: null, show: 'all' },
      label: '全部球路',
      detail: '整場的發球和殺球，立體的',
      empty: !analytics?.action_events?.length,
    },
    {
      scene: { kind: 'speeds' },
      label: '最快球速',
      detail: '發球和殺球前五名',
      empty: !analytics?.action_events?.length,
    },
    {
      scene: { kind: 'leaders' },
      label: '得分排行',
      detail: !best
        ? '尚無得分紀錄'
        : [`#${best.jersey} ${best.points} 分領先`, left && `未辨識 ${left} 分`]
            .filter(Boolean)
            .join('，'),
      empty: !best,
    },
    {
      scene: distribution ?? { kind: 'distribution', home: null, away: null },
      label: '舉球分配',
      detail: distribution ? '舉球員與主要目標' : '尚無舉球紀錄',
      empty: !distribution,
    },
    {
      scene: connections ?? { kind: 'connections', home: null, away: null },
      label: '接發路徑',
      detail: connections ? '接發、舉球、攻擊的組合' : '尚無完整的接發攻擊',
      empty: !connections,
    },
    {
      scene: attackers ?? { kind: 'attackers', home: null, away: null },
      label: '攻擊重心',
      detail: attackers ? '主要攻擊手的得分與出手' : '尚無攻擊紀錄',
      empty: !attackers,
    },
  ]
}

const BOARD_LABELS = {
  live: '比賽畫面',
  auto: '自動導播',
  card: '對戰卡',
  sets: '局數比分',
  flow: '本局走勢',
  teams: '兩隊比較',
  distribution: '舉球分配',
  connections: '接發路徑',
  attackers: '攻擊重心',
  leaders: '得分排行',
  zones: '落點',
  routes: '全部球路',
  speeds: '最快球速',
} as const

/** What the operator calls a scene. */
export function sceneLabel(
  scene: StageScene,
  match: Match,
  analytics: CoachMatchAnalytics | null,
): string {
  if (scene.kind === 'rally') {
    const rally = match.rallies.find(item => item.id === scene.rallyId)
    return rally
      ? `第 ${rally.display_set_number} 局 第 ${rally.display_ordinal} 球`
      : '找不到這個回合'
  }
  if (scene.kind === 'zones') {
    const team = match.teams[scene.side === 'home' ? 0 : 1]?.name ?? ''
    const player = scene.rosterEntryId && analytics && stagePlayer(analytics, scene.rosterEntryId)
    return `${player ? player.name : team} ${ZONE_TITLES[scene.show]}`
  }
  if (scene.kind === 'routes') {
    const team = scene.side && match.teams[scene.side === 'home' ? 0 : 1]?.name
    const player = scene.rosterEntryId && analytics && stagePlayer(analytics, scene.rosterEntryId)
    return player
      ? `${routesTitle(scene.show, player.jersey)} · ${player.name}`
      : `${team ?? '兩隊'} ${routesTitle(scene.show, null)}`
  }
  if (scene.kind === 'player' || (scene.kind === 'reel' && scene.rosterEntryId)) {
    const player = analytics && stagePlayer(analytics, scene.rosterEntryId!)
    const name = player ? `#${player.jersey} ${player.name}` : '球員'
    return scene.kind === 'reel' ? `${name} 集錦` : name
  }
  if (scene.kind === 'reel')
    return `${REEL_LABELS[scene.reel]}${scene.setNumber === null ? '' : ` 第 ${scene.setNumber} 局`}`
  if (scene.kind === 'flow' && scene.setNumber !== null) return `本局走勢 第 ${scene.setNumber} 局`
  const set =
    scene.kind === 'leaders' || scene.kind === 'speeds'
      ? scene.setNumber
      : 'pick' in scene
        ? scene.pick?.set
        : null
  if (set) return `${BOARD_LABELS[scene.kind]} 第 ${set} 局`
  return BOARD_LABELS[scene.kind]
}

/** Back to the page the operator came from; never to another match or an outside address. */
export function directorReturnPath(matchId: string, from: unknown): string {
  const home = `/matches/${matchId}`
  const fallback = `${home}/live`
  if (typeof from !== 'string' || !from.startsWith('/')) return fallback
  if (from === '/' || from === '/control') return from
  try {
    const url = new URL(from, 'http://desk.invalid')
    return url.origin === 'http://desk.invalid' && url.pathname.startsWith(`${home}/`)
      ? url.pathname + url.search
      : fallback
  } catch {
    return fallback
  }
}
