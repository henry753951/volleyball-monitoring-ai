import type { RosterEditInput, RosterInput, RosterPosition } from '~/lib/app/coreDomain'

/** The words people write for a position, without brackets and in small letters. */
const POSITIONS: Record<Exclude<RosterPosition, 'UNSPECIFIED'>, readonly string[]> = {
  OH: ['oh', 'ws', '主攻', '主攻手', '大砲', '大炮', 'outside', 'outside hitter'],
  MB: ['mb', 'mh', '副攻', '副攻手', '快攻', '快攻手', '攔中', '中間', '中間手', 'middle'],
  OPP: ['opp', 'op', 'oph', '舉對', '對角', '接應', '副舉', '輔舉', 'opposite'],
  S: ['s', 'se', '舉球', '舉球員', '舉球手', '二傳', '二傳手', 'setter'],
  L: ['l', 'li', 'lib', '自由', '自由球員', '自由人', 'libero'],
  DS: ['ds', '防守', '防守專家', '防守球員'],
}
const POSITION_OF = new Map(
  Object.entries(POSITIONS).flatMap(([code, words]) =>
    words.map(word => [word, code as RosterPosition] as const),
  ),
)
const HEADINGS = new Set(
  '背號 號碼 球衣號碼 球衣 姓名 名字 球員 球員姓名 位置 守備位置 編號 序號 no no. # number jersey name player position pos 身高 體重 備註 年級 系級'.split(
    ' ',
  ),
)
/** Said about a player, but neither the name nor the number. */
const ASIDE = new Set(['隊長', 'c', '(c)', '-', '–', '—', '/', '|', '號'])
const MAX_NAME = 120

const key = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase()
const bare = (word: string) => key(word).replace(/^[([{「]+|[)\]}」]+$/g, '')
const numberIn = (word: string) => /^#?(\d{1,3})$/.exec(word)?.[1] ?? null
const orderIn = (word: string) => /^(\d{1,3})[.)、:]$/.exec(word)?.[1] ?? null

export const numberName = (jerseyNumber: string) => `${jerseyNumber} 號`

function wordsOf(line: string) {
  return (
    line
      .normalize('NFKC')
      .replace(/["“”]/g, ' ')
      // Heights and weights stand in many lists.
      .replace(/\d+(?:\.\d+)?\s*(?:cm|kg|公分|公斤)/giu, ' ')
      .replace(/(?:背號|no\.?)\s*[:#]?\s*(?=\d)/giu, ' #')
      .replace(/(#?\d{1,3})\s*號/gu, ' $1 ')
      // A number that is written against a name.
      .replace(/(\d)(?=[\p{Script=Han}([])/gu, '$1 ')
      .replace(/(?<=[\p{Script=Han})\]])(#?\d)/gu, ' $1')
      .replace(/(?<=\S)#/g, ' #')
      .replace(/([([][^)\]]*[)\]])/g, ' $1 ')
      .split(/[\s,;，；、|]+/)
      .filter(Boolean)
  )
}

/** 「1 2 5 8」 is a team of which only the shirts are known: every number is a player. */
function shirtsOf(words: string[]): string[][] {
  const numbers = words.map(numberIn)
  const shirts =
    words.length > 1 && numbers.every(number => number !== null && Number(number) < 100)
  return shirts ? words.map(word => [word]) : [words]
}

/** One player a line, with number, name and position in any order. */
export function parseRosterText(text: string): RosterInput[] {
  const lines = text
    .split(/\r?\n/)
    .map(wordsOf)
    .flatMap(shirtsOf)
    .filter(words => words.length && !words.every(word => HEADINGS.has(bare(word) || word)))
  // A first column that only counts the lines is not the number on a shirt.
  const counted =
    lines.length > 2 &&
    lines.every(
      (words, index) =>
        numberIn(words[0]!) === String(index + 1) &&
        !words[0]!.startsWith('#') &&
        words.slice(1).some(word => numberIn(word) !== null),
    )
  const rows: RosterInput[] = []
  const seen = new Set<string>()
  for (const all of lines) {
    const words = counted ? all.slice(1) : all
    let jerseyNumber = words.find(word => /^#\d{1,3}$/.test(word))?.slice(1) ?? null
    jerseyNumber ??= words.map(numberIn).find(value => value !== null) ?? null
    // 「1. 王小明」 counts only when nothing else can be the number.
    jerseyNumber ??= orderIn(words[0]!)
    let position: RosterPosition = 'UNSPECIFIED'
    const name: string[] = []
    const rest = words.filter(
      word => !/^#?\d+(?:\.\d+)?$/.test(word) && orderIn(word) === null && !ASIDE.has(key(word)),
    )
    rest.forEach((word, index) => {
      const found = POSITION_OF.get(bare(word))
      // One letter inside a name is an initial; a position stands at an end.
      const placed = bare(word).length > 1 || index === 0 || index === rest.length - 1
      if (found && placed && position === 'UNSPECIFIED') position = found
      else if (!found || !placed) name.push(word)
    })
    const row = {
      jerseyNumber: jerseyNumber ?? '',
      name: name.join(' ').slice(0, MAX_NAME) || (jerseyNumber ? numberName(jerseyNumber) : ''),
      position,
    }
    if (!row.name && !row.jerseyNumber) continue
    const same = `${row.jerseyNumber}|${key(row.name)}`
    if (seen.has(same)) continue
    seen.add(same)
    rows.push(row)
  }
  return rows
}

/** What is sent: empty lines are left out, and a player without a name is called by the number. */
export function cleanRoster<T extends RosterInput>(rows: readonly T[]): T[] {
  return rows
    .map(row => {
      const jerseyNumber = row.jerseyNumber.trim()
      const name = row.name.trim() || (jerseyNumber ? numberName(jerseyNumber) : '')
      return { ...row, jerseyNumber, name }
    })
    .filter(row => row.name || row.jerseyNumber)
}

/** Why the server would refuse this list; null when it is fine. */
export function rosterProblem(rows: readonly RosterInput[]): string | null {
  const numbers = new Set<string>()
  const names = new Set<string>()
  for (const row of cleanRoster(rows)) {
    if (!row.jerseyNumber) return `「${row.name}」沒有背號。`
    if (numbers.has(key(row.jerseyNumber))) return `背號 ${row.jerseyNumber} 出現兩次。`
    if (names.has(key(row.name))) return `「${row.name}」出現兩次。`
    numbers.add(key(row.jerseyNumber))
    names.add(key(row.name))
  }
  return null
}

/** Players that another page has added since this one read the list stay in it. */
export function withAddedElsewhere(
  mine: RosterEditInput[],
  known: readonly RosterEditInput[],
  now: readonly RosterEditInput[],
): RosterEditInput[] {
  const numbers = new Set(mine.map(row => Number(row.jerseyNumber)))
  return [
    ...mine,
    ...now.filter(
      row => !known.some(item => item.id === row.id) && !numbers.has(Number(row.jerseyNumber)),
    ),
  ]
}

/** A new list for a team that has one: whoever is still there keeps the entry, with all the hits. */
export function keepRosterIds(
  existing: readonly RosterEditInput[],
  rows: readonly RosterInput[],
): RosterEditInput[] {
  const left = new Map(existing.flatMap(entry => (entry.id ? [[entry.id, entry] as const] : [])))
  const ids = new Map<RosterInput, string>()
  const sameNumber = (one: RosterInput, two: RosterInput) =>
    key(one.jerseyNumber) === key(two.jerseyNumber)
  const sameName = (one: RosterInput, two: RosterInput) => key(one.name) === key(two.name)
  for (const fits of [
    (one: RosterInput, two: RosterInput) => sameNumber(one, two) && sameName(one, two),
    sameNumber,
    sameName,
  ])
    for (const row of rows) {
      if (ids.has(row)) continue
      const entry = [...left.values()].find(item => fits(item, row))
      if (!entry?.id) continue
      ids.set(row, entry.id)
      left.delete(entry.id)
    }
  return rows
    .map(({ jerseyNumber, name, position }) => ({ jerseyNumber, name, position }))
    .map((row, index) => {
      const id = ids.get(rows[index]!)
      return id ? { id, ...row } : row
    })
}
