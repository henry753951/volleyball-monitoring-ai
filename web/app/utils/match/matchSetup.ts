import type { CreateMatchSetupInput, RosterInput } from '~/lib/app/coreDomain'
import { rosterProblem } from './rosterText'

const MAX_SHORT_NAME = 24
const key = (value: string) =>
  value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase()

export function validateMatchSetup(input: CreateMatchSetupInput): string[] {
  const errors: string[] = []
  if (!input.title.trim()) errors.push('請輸入場次名稱。')
  if (input.teams.length !== 2) return [...errors, '一場比賽要有兩隊。']
  const [first, second] = input.teams
  if (!first!.name.trim()) errors.push('請填左邊的隊名。')
  if (!second!.name.trim()) errors.push('請填右邊的隊名。')
  if (key(first!.name) && key(first!.name) === key(second!.name)) errors.push('兩隊的名稱要不同。')
  else if (key(first!.shortName) && key(first!.shortName) === key(second!.shortName))
    errors.push('兩隊的簡稱要不同。')
  for (const team of input.teams) {
    const problem = rosterProblem(team.roster)
    if (problem) errors.push(`${team.name.trim() || '球隊'}的名單：${problem}`)
  }
  return errors
}

/** Short names that nobody has to write: the names, cut where they are too long, never the same. */
export function shortNamesOf(first: string, second: string): [string, string] {
  const cut = (name: string, length = MAX_SHORT_NAME) =>
    [...name.trim()].slice(0, length).join('').trim()
  const names: [string, string] = [cut(first), cut(second)]
  if (names[0] && key(names[0]) === key(names[1]))
    return [`${cut(first, MAX_SHORT_NAME - 2)} 1`, `${cut(second, MAX_SHORT_NAME - 2)} 2`]
  return names
}

/** What a match is called while nobody gives it another title. */
export const usualTitle = (first: string, second: string) =>
  first.trim() && second.trim() ? `${first.trim()} 對 ${second.trim()}` : ''

/** A title made of the names follows them, whichever stands first; one that somebody wrote stays. */
export function retitled(title: string, before: readonly string[], after: readonly string[]) {
  for (const [first, second] of [
    [0, 1],
    [1, 0],
  ] as const)
    if (title && title === usualTitle(before[first] ?? '', before[second] ?? ''))
      return usualTitle(after[first] ?? '', after[second] ?? '') || title
  return title
}

interface ListedMatch {
  readonly teams: readonly { readonly id: string; readonly name: string }[]
  readonly rosterEntries: readonly (Readonly<RosterInput> & { readonly teamId: string })[]
}
/** The roster of the newest match in which a team of this name has one. */
export function lastRosterOf(matches: readonly ListedMatch[], name: string): RosterInput[] {
  if (!key(name)) return []
  for (const match of matches) {
    const team = match.teams.find(item => key(item.name) === key(name))
    const entries = team ? match.rosterEntries.filter(entry => entry.teamId === team.id) : []
    if (entries.length)
      return entries.map(entry => ({
        jerseyNumber: entry.jerseyNumber,
        name: entry.name,
        position: entry.position,
      }))
  }
  return []
}

/** Only these addresses can be read. */
export function isYoutubeAddress(value: string) {
  try {
    return ['youtube.com', 'www.youtube.com', 'youtu.be', 'm.youtube.com'].includes(
      new URL(value.trim()).hostname.toLowerCase(),
    )
  } catch {
    return false
  }
}

/** For a field of the kind `datetime-local`. */
export function localDateTime(value: string | null | undefined) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
