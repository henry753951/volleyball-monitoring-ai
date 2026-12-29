/** The kinds of hit that have a colour of their own. */
export type HitGroup = 'serve' | 'receive' | 'set' | 'attack' | 'block' | 'other'

/**
 * The same values as `--hit-*` in assets/css/tokens.css (a test compares them), for canvas and SSR.
 * In CSS and SVG use `hitVar`.
 */
export const HIT_COLORS: Readonly<Record<HitGroup, string>> = {
  serve: '#ff9f0a',
  receive: '#59cdb4',
  set: '#c07bf0',
  attack: '#f36bc4',
  block: '#b9c2cc',
  other: '#7d8794',
}

const GROUPS: Readonly<Record<string, HitGroup>> = {
  serve: 'serve',
  serving: 'serve',
  reception: 'receive',
  receive: 'receive',
  receiving: 'receive',
  serve_receive: 'receive',
  spike_receive: 'receive',
  dig: 'receive',
  digging: 'receive',
  defense: 'receive',
  defensive: 'receive',
  set: 'set',
  setting: 'set',
  attack: 'attack',
  attacking: 'attack',
  spike: 'attack',
  spiking: 'attack',
  block: 'block',
  blocking: 'block',
}

/** Any action key the data uses, e.g. `spiking` or `serve_receive`. */
export function hitGroup(key: string | null | undefined): HitGroup {
  return (key && Object.hasOwn(GROUPS, key) && GROUPS[key]) || 'other'
}

/** A literal colour, for canvas. */
export function hitColor(key: string | null | undefined) {
  return HIT_COLORS[hitGroup(key)]
}

/** For styles: `:style="{ background: hitVar(event.actionKey) }"`. */
export function hitVar(key: string | null | undefined) {
  return `var(--hit-${hitGroup(key)})`
}
