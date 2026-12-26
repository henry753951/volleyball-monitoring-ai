import { computed, toValue, type MaybeRefOrGetter } from 'vue'

export interface MatchTitleSource {
  title?: string | null
  teams?: ReadonlyArray<{ name?: string | null; shortName?: string | null }> | null
}

export interface MatchDisplay {
  home: string
  away: string
  /** What a match is called everywhere: 「Iran 對 Taipei」. */
  label: string
  /** The stored title, word for word: operators tell their films apart by it. */
  note: string | null
}

const plain = (text: string) =>
  text
    .toLocaleLowerCase()
    .replace(/\bvs?\b\.?|對/gu, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** Only for display; the stored title never changes. */
export function matchDisplay(match: MatchTitleSource | null | undefined): MatchDisplay {
  const name = (index: number, fallback: string) =>
    match?.teams?.[index]?.name?.trim() || match?.teams?.[index]?.shortName?.trim() || fallback
  const home = name(0, '主隊')
  const away = name(1, '客隊')
  const title = match?.title?.trim() ?? ''
  const label = match?.teams?.length ? `${home} 對 ${away}` : title
  return {
    home,
    away,
    label,
    note: title && plain(title) !== plain(label) ? title : null,
  }
}

export function useMatchTitle(match: MaybeRefOrGetter<MatchTitleSource | null | undefined>) {
  return computed(() => matchDisplay(toValue(match)))
}
