import { computed, getCurrentInstance, onMounted, readonly, ref } from 'vue'
import { netHealth, netLevel, type NetLevel } from '~/lib/app/netHealth'

export type DataSaverMode = 'auto' | 'on' | 'off'

const STORAGE_KEY = 'vollyai-data-saver'
const ENTER_KBPS = 6_000
const LEAVE_KBPS = 10_000
const LEAVE_AFTER_MS = 60_000

export interface AutoSaverState {
  active: boolean
  /** Since when the line has been good enough to leave. */
  goodSince: number | null
}

/** Saves at once on a slow line and returns only after a good minute, so it does not flicker. */
export function nextAutoSaver(
  state: AutoSaverState,
  line: { level: NetLevel; downKbps: number | null },
  now: number,
): AutoSaverState {
  const poor =
    line.level === 'bad' ||
    line.level === 'offline' ||
    (line.downKbps !== null && line.downKbps < ENTER_KBPS)
  if (poor)
    return state.active && state.goodSince === null ? state : { active: true, goodSince: null }
  if (!state.active) return state
  if (line.downKbps !== null && line.downKbps <= LEAVE_KBPS)
    return state.goodSince === null ? state : { active: true, goodSince: null }
  const goodSince = state.goodSince ?? now
  if (now - goodSince >= LEAVE_AFTER_MS) return { active: false, goodSince: null }
  return state.goodSince === goodSince ? state : { active: true, goodSince }
}

const mode = ref<DataSaverMode>('auto')
const auto = ref(false)
/** The browser's own setting. Safari does not have it. */
const asked = ref(false)
let state: AutoSaverState = { active: false, goodSince: null }
let started = false

export const dataSaverActive = computed(
  () => mode.value === 'on' || (mode.value === 'auto' && (asked.value || auto.value)),
)

function check() {
  const line = netHealth.snapshot()
  const now = Date.now()
  state = nextAutoSaver(state, { level: netLevel(line, now), downKbps: line.downKbps }, now)
  auto.value = state.active
}

export function startDataSaver() {
  if (started || typeof window === 'undefined') return
  started = true
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'on' || stored === 'off') mode.value = stored
  } catch {
    /* Private windows may refuse; the choice then lasts for this visit. */
  }
  asked.value = Boolean(
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData,
  )
  netHealth.subscribe(check)
  // Leaving needs time to pass, not another measurement.
  setInterval(check, 10_000)
  check()
}

function setMode(value: DataSaverMode) {
  mode.value = value
  try {
    localStorage.setItem(STORAGE_KEY, value)
  } catch {
    /* As above. */
  }
}

/**
 * On: no automatic download beyond the next clip, overlay off until asked for, slower refreshes, no
 * preview that plays by itself.
 */
export function useDataSaver() {
  if (getCurrentInstance()) onMounted(startDataSaver)
  else startDataSaver()
  return { mode: readonly(mode), active: dataSaverActive, setMode }
}
