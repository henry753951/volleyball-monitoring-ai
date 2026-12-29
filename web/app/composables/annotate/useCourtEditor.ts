import { computed, onScopeDispose, readonly, ref, shallowRef } from 'vue'
import type { CourtSettings, createCoachDomainClient } from '~/lib/coach/coachDomain'
import {
  COURT_PLANS,
  fitPins,
  fromStored,
  holdingPins,
  inPicture,
  inReach,
  likelyLayout,
  movePin,
  nextPoint,
  project,
  sidesRatio,
  sortCorners,
  toStored,
  type CourtLayout,
  type CourtMatrix,
  type Pins,
  type Place,
} from '~/utils/court/courtFit'

const ASK_EVERY_MS = 400
const LOOK_AGAIN_MS = 10_000
const MOST_STEPS = 80
/** Measured on the live host, where two rallies are analysed at once. */
const RALLY_SECONDS = 35
/** Wrong by this factor, the shape is no court of 18 by 9 metres any more. */
const ODD_SHAPE = 1.7

interface Draft {
  layout: CourtLayout
  pins: Pins
}
export interface CourtMoment {
  captureSessionId: string
  atUs: string
}

/** Says where the court lies in the picture: found by the model, or placed point by point. */
export function useCourtEditor(options: {
  matchId: string
  coach: Pick<
    ReturnType<typeof createCoachDomainClient>,
    'courtLines' | 'setCourtLines' | 'findCourtLines' | 'courtSearch' | 'rerunCourtLines'
  >
  /** Width over height of the picture. */
  aspect: () => number
  /** What is on screen. */
  moment: () => CourtMoment | null
  notify: (message: { level: 'success' | 'error'; title: string }) => void
}) {
  const open = ref(false)
  const saved = shallowRef<CourtSettings | null>(null)
  const draft = shallowRef<Draft>({ layout: 'side', pins: {} })
  const steps = shallowRef<Draft[]>([])
  const hidden = shallowRef<ReadonlySet<string>>(new Set())
  const wanted = ref<string | null>(null)
  const selected = ref<string | null>(null)
  const searching = ref(false)
  /** The model was asked and found nothing. */
  const notFound = ref(false)
  const busy = ref(false)
  const changed = ref(false)
  let search = 0
  onScopeDispose(() => (search += 1))

  const plan = computed(() => fitPins(draft.value.pins, draft.value.layout))
  const points = computed(() => COURT_PLANS[draft.value.layout].points)
  const placed = computed(() => points.value.filter(item => draft.value.pins[item.key]).length)
  const target = computed(() => {
    if (plan.value || placed.value >= 4 || searching.value) return null
    const own = points.value.find(item => item.key === wanted.value)
    if (own && !draft.value.pins[own.key]) return own
    return nextPoint(draft.value.pins, draft.value.layout, hidden.value)
  })
  const matrix = computed<CourtMatrix | null>(() =>
    plan.value ? toStored(plan.value, draft.value.layout, options.aspect()) : null,
  )
  const problem = computed(() => {
    if (plan.value) {
      const ratio = sidesRatio(plan.value, options.aspect())
      return ratio > ODD_SHAPE || ratio < 1 / ODD_SHAPE ? '形狀不像球場' : null
    }
    return placed.value >= 4 ? '這四點圍不成球場' : null
  })
  /** Every point that is drawn: placed by hand, or where it follows from the others. */
  const handles = computed(() =>
    points.value.flatMap(item => {
      const pin = draft.value.pins[item.key]
      const place = pin ?? (plan.value ? project(plan.value, item.at) : null)
      return place && (pin || inReach(place))
        ? [{ ...item, place, pinned: Boolean(pin), visible: inPicture(place) }]
        : []
    }),
  )

  function change(next: Draft, remember = true) {
    if (remember) steps.value = [...steps.value.slice(1 - MOST_STEPS), draft.value]
    draft.value = next
    changed.value = true
  }
  function show(court: CourtMatrix) {
    const { layout, plan: own } = fromStored(court, options.aspect())
    draft.value = { layout, pins: holdingPins(own, layout) }
    selected.value = null
    wanted.value = null
  }
  function place(at: Place) {
    const point = target.value
    if (!point) return
    const { layout } = draft.value
    const pins = sortCorners({ ...draft.value.pins, [point.key]: at }, options.aspect())
    const onlyCorners = points.value.every(item => item.corner || !pins[item.key])
    wanted.value = null
    change({ pins, layout: onlyCorners ? likelyLayout(pins, options.aspect(), layout) : layout })
  }
  let moving: string | null = null
  /** A whole drag is one step to take back. */
  function move(key: string, to: Place) {
    const { layout, pins } = draft.value
    change({ layout, pins: movePin(pins, layout, key, to) }, moving !== key)
    moving = key
    selected.value = key
  }
  const settle = () => (moving = null)
  function nudge(by: Place) {
    const at = handles.value.find(item => item.key === selected.value)?.place
    if (at) move(selected.value!, { x: at.x + by.x, y: at.y + by.y })
  }
  function undo() {
    const before = steps.value.at(-1)
    if (!before) return
    settle()
    steps.value = steps.value.slice(0, -1)
    draft.value = before
    wanted.value = null
    if (!handles.value.some(item => item.key === selected.value)) selected.value = null
  }
  /** Taken for a court that lies the other way. The corners stay where they are. */
  function turn() {
    const layout = draft.value.layout === 'side' ? 'end' : 'side'
    const before = COURT_PLANS[draft.value.layout].points
    const corners = before.flatMap(item => {
      const at = draft.value.pins[item.key] ?? (plan.value ? project(plan.value, item.at) : null)
      return item.corner && at ? [[item.key, at] as const] : []
    })
    change({ layout, pins: Object.fromEntries(corners) })
    selected.value = null
  }
  /** A point on the small plan: the next one to place, or the one to correct. */
  function pick(key: string) {
    if (plan.value || draft.value.pins[key]) selected.value = key
    else {
      hidden.value = new Set([...hidden.value].filter(item => item !== key))
      wanted.value = key
    }
  }
  function skip() {
    if (!target.value) return
    hidden.value = new Set([...hidden.value, target.value.key])
    wanted.value = null
  }
  function restart() {
    search += 1
    searching.value = false
    notFound.value = false
    selected.value = null
    wanted.value = null
    hidden.value = new Set()
    change({ layout: draft.value.layout, pins: {} })
  }

  async function find() {
    const moment = options.moment()
    if (!moment) return
    const own = ++search
    searching.value = true
    notFound.value = false
    try {
      const jobId = await options.coach.findCourtLines({ matchId: options.matchId, ...moment })
      for (;;) {
        const answer = await options.coach.courtSearch(options.matchId, jobId)
        if (own !== search) return
        if (answer.state === 'working') {
          await new Promise(resolve => setTimeout(resolve, ASK_EVERY_MS))
          if (own !== search) return
          continue
        }
        if (answer.courtToImage) {
          steps.value = [...steps.value, draft.value]
          show(answer.courtToImage)
          changed.value = true
        } else notFound.value = true
        return
      }
    } catch (cause) {
      console.warn('[court]', cause)
      if (own === search) notFound.value = true
    } finally {
      if (own === search) searching.value = false
    }
  }

  let timer: ReturnType<typeof setTimeout> | null = null
  const stopLooking = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  onScopeDispose(stopLooking)
  /** Rallies are analysed in the background; the count follows while somebody looks. */
  function follow() {
    stopLooking()
    if (open.value && saved.value?.working)
      timer = setTimeout(() => void refresh().then(again).then(follow), LOOK_AGAIN_MS)
  }
  /** What was in the works when the court was changed has come out with the old one. */
  let unfinished = false
  async function again() {
    if (!unfinished || !saved.value || saved.value.working) return
    unfinished = false
    if (saved.value.outdated) await analyse()
  }
  async function analyse() {
    try {
      saved.value = await options.coach.rerunCourtLines(options.matchId)
    } catch (cause) {
      // The court is saved; the panel shows how many are left, with a button.
      console.warn('[court]', cause)
    }
  }
  /** Rallies that a change is analysed again for, and about how long that takes. */
  function effect(from: CourtMoment | null) {
    const rallies = (saved.value?.analysed ?? []).filter(
      item =>
        !from ||
        (item.captureSessionId === from.captureSessionId && BigInt(item.atUs) >= BigInt(from.atUs)),
    ).length
    return { rallies, minutes: Math.ceil((rallies * RALLY_SECONDS) / 60) }
  }
  async function refresh() {
    try {
      saved.value = await options.coach.courtLines(options.matchId)
    } catch (cause) {
      console.warn('[court]', cause)
    }
  }
  /** The lock that holds for what is on screen. */
  function lockNow() {
    const moment = options.moment()
    const locks = saved.value?.locks ?? []
    return (
      locks.findLast(
        lock =>
          moment &&
          lock.captureSessionId === moment.captureSessionId &&
          BigInt(lock.fromUs) <= BigInt(moment.atUs),
      ) ??
      locks.find(lock => lock.captureSessionId === null) ??
      null
    )
  }
  function showLock() {
    const lock = lockNow()
    if (lock) show(lock.courtToImage)
  }
  async function start() {
    open.value = true
    await refresh()
    if (!open.value) return
    // What somebody has begun is still there.
    if (!changed.value && mode.value === 'locked') showLock()
    follow()
  }
  function close() {
    open.value = false
    selected.value = null
    search += 1
    searching.value = false
    stopLooking()
  }

  async function write(work: () => Promise<CourtSettings>, title: string) {
    if (busy.value) return false
    busy.value = true
    try {
      saved.value = await work()
      follow()
      options.notify({ level: 'success', title })
      return true
    } catch (cause) {
      console.warn('[court]', cause)
      options.notify({ level: 'error', title: '沒有存成，請再試一次' })
      return false
    } finally {
      busy.value = false
    }
  }
  const mode = computed(() => saved.value?.mode ?? 'auto')
  function forget() {
    changed.value = false
    notFound.value = false
    steps.value = []
    selected.value = null
  }
  /** Back to the model; what was locked stays to go back to. */
  async function automatic() {
    search += 1
    searching.value = false
    if (
      mode.value === 'locked' &&
      !(await write(
        () => options.coach.setCourtLines({ matchId: options.matchId, mode: 'auto' }),
        '改成自動偵測',
      ))
    )
      return
    forget()
    draft.value = { layout: draft.value.layout, pins: {} }
  }
  /** Holds for the whole match, or from a moment on; what was analysed before follows. */
  async function lock(from: CourtMoment | null = null) {
    if (matrix.value) await apply(matrix.value, from)
  }
  /** The court on screen was locked for a part of the match only. */
  const partly = computed(
    () =>
      mode.value === 'locked' &&
      !changed.value &&
      Boolean(saved.value?.locks.some(item => item.captureSessionId !== null)),
  )
  async function everywhere() {
    const court = lockNow()?.courtToImage
    if (court) await apply(court, null)
  }
  async function apply(court: CourtMatrix, from: CourtMoment | null) {
    const done = await write(
      () =>
        options.coach.setCourtLines({
          matchId: options.matchId,
          mode: 'locked',
          courtToImage: [...court],
          ...(from ? { captureSessionId: from.captureSessionId, fromUs: from.atUs } : {}),
        }),
      from ? '球場線鎖定了' : '整場都用這個球場線',
    )
    if (!done) return
    forget()
    unfinished = true
    busy.value = true
    await analyse()
    busy.value = false
    follow()
  }
  /** To the locked mode: what was locked before holds again, else the model begins. */
  async function lockMode() {
    if (mode.value === 'locked' || changed.value || searching.value) return
    if (!saved.value?.locks.length) return find()
    const done = await write(
      () => options.coach.setCourtLines({ matchId: options.matchId, mode: 'locked' }),
      '球場線鎖定了',
    )
    if (done) showLock()
  }
  const rerun = () => write(() => options.coach.rerunCourtLines(options.matchId), '開始重新分析')

  return {
    open: readonly(open),
    saved: readonly(saved),
    mode,
    draft: readonly(draft),
    plan,
    matrix,
    points,
    placed,
    target,
    handles,
    selected: readonly(selected),
    searching: readonly(searching),
    notFound: readonly(notFound),
    busy: readonly(busy),
    changed: readonly(changed),
    problem,
    canUndo: computed(() => steps.value.length > 0),
    start,
    close,
    refresh,
    find,
    restart,
    place,
    move,
    settle,
    nudge,
    undo,
    turn,
    pick,
    skip,
    select: (key: string | null) => (selected.value = key),
    automatic,
    lockMode,
    lock,
    partly,
    everywhere,
    effect,
    rerun,
  }
}
export type CourtEditor = ReturnType<typeof useCourtEditor>
