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
  /** The stored title when it adds something, for a second line. */
  note: string | null
}

/** Operators put remarks for themselves in brackets and note where a film came from. */
function withoutRemark(title: string) {
  const text = title
    .replace(/（[^（）]*）|\([^()]*\)|【[^【】]*】|\[[^[\]]*\]/gu, ' ')
    .replace(/\s*[·•|｜-]\s*imported\b.*$/iu, '')
    .replace(/\s+/gu, ' ')
    .trim()
  // A title that is only a remark is kept: something is better than nothing.
  return text || title.trim()
}

const plain = (text: string) =>
  text
    .toLocaleLowerCase()
    .replace(/\bvs?\b\.?|對/gu, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** Names given to a match while trying something out. */
const TRIAL = /^(?:test|測試)$/u

/** Only for display; the stored title never changes. */
export function matchDisplay(match: MatchTitleSource | null | undefined): MatchDisplay {
  const name = (index: number, fallback: string) =>
    match?.teams?.[index]?.name?.trim() || match?.teams?.[index]?.shortName?.trim() || fallback
  const home = name(0, '主隊')
  const away = name(1, '客隊')
  const title = withoutRemark(match?.title ?? '')
  const said = [plain(`${home} ${away}`), plain(`${away} ${home}`)]
  const label = match?.teams?.length ? `${home} 對 ${away}` : title
  return {
    home,
    away,
    label,
    note:
      title && title !== label && !said.includes(plain(title)) && !TRIAL.test(plain(title))
        ? title
        : null,
  }
}

export function useMatchTitle(match: MaybeRefOrGetter<MatchTitleSource | null | undefined>) {
  return computed(() => matchDisplay(toValue(match)))
}
