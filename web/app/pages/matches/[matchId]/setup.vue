<script setup lang="ts">
import { useIntervalFn } from '@vueuse/core'
import { ArrowLeftRight } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import type { SourceKind } from '~/components/setup/SourceChoice.vue'
import type { CoachMatchState } from '~/lib/coach/coachDomain'
import type { CaptureSession, Match, RosterEditInput } from '~/lib/app/coreDomain'
import { createMediaSourceClient, type RtmpSourceCredentials } from '~/lib/media/mediaSourceClient'
import { isScanActive } from '~/lib/match/rallyScan'
import { isDefaultKit } from '~/lib/match/shirtColors'
import { isLiveCaptureSource } from '~/lib/media/mediaTimeline'
import {
  isYoutubeAddress,
  lastRosterOf,
  localDateTime,
  retitled,
  shortNamesOf,
} from '~/utils/match/matchSetup'
import { reviewReasons } from '~/utils/annotate/rallyReview'
import {
  cleanRoster,
  withAddedElsewhere,
  keepRosterIds,
  rosterProblem,
} from '~/utils/match/rosterText'
import { analysisStep, canSearch, currentCapture, sourceStep } from '~/utils/match/setupProgress'
import { playableRallies, rallyClipUrl } from '~/utils/stage/stagePresentation'
import { stillFrame } from '~/utils/media/stillFrame'

/** What happens with a match by itself, and everything a person may still say about it. */
definePageMeta({ layout: 'coach' })
useHead({ title: '場次設定 · VollyAI' })

const route = useRoute()
const matchId = computed(() => String(route.params.matchId))
const domain = useCoreDomain()
const sources = createMediaSourceClient()
const list = useMatches()
const coach = useCoachMatchState(matchId)
const state = computed(() => (coach.data.value as CoachMatchState | null)?.match ?? null)

const core = shallowRef<Match | null>(null)
const coreError = shallowRef<unknown>(null)
async function loadCore() {
  try {
    core.value = await domain.match(matchId.value)
    coreError.value = core.value ? null : new Error('not found')
  } catch (cause) {
    coreError.value = cause
  }
}
onMounted(() => {
  void loadCore()
  if (!list.loaded.value) void list.refresh()
})
const refresh = () => Promise.all([loadCore(), coach.refresh()])

/** The server's words when they are for people; it also has others. */
const words = (cause: unknown, otherwise: string) => {
  console.warn('[setup]', cause)
  return cause instanceof Error && /\p{Script=Han}/u.test(cause.message) ? cause.message : otherwise
}

/* What happens now. */
const upload = useUpload(matchId)
const uploads = useUploads()
const capture = computed(() => {
  const found = currentCapture(core.value?.captureSessions ?? [])
  // The state of the match is asked more often.
  const now = state.value?.captures.find(item => item.id === found?.id)
  return found && now
    ? {
        ...found,
        status: now.status,
        health: now.health,
        startedAt: now.started_at ?? found.startedAt,
      }
    : found
})
const active = computed(() =>
  ['STARTING', 'LIVE', 'STOPPING'].includes(capture.value?.status.toUpperCase() ?? ''),
)
const live = computed(() => isLiveCaptureSource(capture.value?.sourceKind))
useIntervalFn(() => {
  if (active.value && document.visibilityState !== 'hidden') void loadCore()
}, 5_000)
watch(
  () => [upload.value?.state, state.value?.captures.map(item => item.id + item.status).join()],
  (now, before) => {
    if (before && core.value) void loadCore()
    if (now[0] === 'received' && before?.[0] !== 'received') void coach.refresh()
  },
)

const rallies = computed(() => state.value?.rallies ?? [])
const ready = computed(
  () => rallies.value.filter(item => item.submission.analysis?.status === 'completed').length,
)
const checks = usePointChecks(state)
const review = computed(() => reviewReasons(rallies.value, checks.value).size)
/** A rally that failed does not get ready any more; it stands with those to look at. */
const settled = computed(
  () =>
    rallies.value.filter(
      item =>
        item.submission.analysis?.status === 'completed' || item.processing_status === 'failed',
    ).length,
)
const looking = useRallyScan(matchId, () => capture.value?.id ?? null, active)
const scan = looking.scan
const searchable = computed(() => canSearch(capture.value, scan.value))
const step = computed(() =>
  analysisStep(
    sourceStep(upload.value, capture.value),
    rallies.value.length,
    settled.value,
    scan.value,
    searchable.value,
  ),
)
/** While it arrives, it can be told to stop looking for rallies. */
const following = computed(() =>
  scan.value?.live && isScanActive(scan.value) ? Boolean(scan.value.following) : null,
)
const onAir = computed(() => live.value && active.value && step.value.state === 'running')
const watchable = computed(
  () => onAir.value || Boolean(state.value && playableRallies(state.value).length),
)

/* A source for a match that has none, or whose source failed. */
const failedSource = useFailedSource()
const failedHere = computed(() =>
  failedSource.value?.matchId === matchId.value ? failedSource.value : null,
)
const kind = ref<SourceKind>(failedHere.value?.kind ?? 'local_mp4')
const file = shallowRef<File | null>(null)
const url = ref(failedHere.value?.url ?? '')
const choice = useTemplateRef<{ open: () => void }>('choice')
const frame = useTemplateRef<{ snapshot: () => string | null }>('frame')
const addSource = useMatchSource()
const another = ref(false)
const choosing = computed(
  () => Boolean(core.value) && (another.value || step.value.state === 'none'),
)
const canAdd = computed(() =>
  kind.value === 'local_mp4'
    ? Boolean(file.value)
    : kind.value === 'rtmp' || isYoutubeAddress(url.value),
)
const working = ref('')
const problem = ref('')
/** One thing at a time, and what went wrong stands where the button is. */
async function run(name: string, work: () => Promise<unknown>, otherwise: string) {
  if (working.value) return false
  working.value = name
  problem.value = ''
  try {
    await work()
    return true
  } catch (cause) {
    problem.value = words(cause, otherwise)
    return false
  } finally {
    working.value = ''
  }
}
const add = () =>
  run(
    'add',
    async () => {
      uploads.forget(matchId.value)
      await addSource(matchId.value, {
        kind: kind.value,
        file: file.value,
        url: url.value,
        picture: frame.value?.snapshot() ?? null,
      })
      if (!failedHere.value) another.value = false
      await refresh()
    },
    '沒有加入成功，請再試一次。',
  )
const again = () =>
  run(
    'again',
    async () => {
      if (upload.value && ['failed', 'stopped'].includes(upload.value.state)) {
        void uploads.retry(matchId.value)
        return
      }
      if (!capture.value) return
      await sources.retryMediaSource(capture.value.id, capture.value.sourceKind)
      await refresh()
    },
    '沒有成功，請再試一次。',
  )
const search = () => run('search', looking.start, '沒有開始找，請再試一次。')
const follow = (enabled: boolean) =>
  run('follow', () => looking.follow(enabled), '沒有改成功，請再試一次。')
/** Another film or stream; what is there stays. */
function chooseAnother() {
  problem.value = ''
  uploads.forget(matchId.value)
  another.value = true
  void nextTick(() => page.value?.scrollTo({ top: 0, behavior: 'smooth' }))
}
const page = useTemplateRef<HTMLElement>('page')
/** Another one can be added when nothing runs and nothing is being chosen. */
const canAddAnother = computed(
  () =>
    !active.value &&
    !another.value &&
    upload.value?.state !== 'sending' &&
    step.value.state !== 'none',
)
const filmPart = computed(
  () =>
    Boolean(capture.value) &&
    (following.value !== null ||
      canAddAnother.value ||
      failedBeside.value.length > 0 ||
      (searchable.value && rallies.value.length > 0)),
)
const failedCaptures = computed(
  () => core.value?.captureSessions?.filter(item => item.status.toUpperCase() === 'FAILED') ?? [],
)
/** The one that failed is told about at the top; here are those beside it. */
const failedBeside = computed(() =>
  failedCaptures.value.filter(
    item => item.id !== capture.value?.id || step.value.state !== 'failed',
  ),
)
const hasFootage = (item: CaptureSession) => Boolean(item.timeline?.availableRanges.length)
const readAgainFrom = (item: CaptureSession) =>
  run(
    `again:${item.id}`,
    async () => {
      await sources.retryMediaSource(item.id, item.sourceKind)
      await refresh()
    },
    '沒有成功，請再試一次。',
  )
const removeSource = (id: string) =>
  run(
    `remove:${id}`,
    async () => {
      await sources.clearMediaSource(id)
      await refresh()
    },
    '沒有移除成功，請再試一次。',
  )
function sourceName(item: CaptureSession) {
  const what = item.sourceKind.toLowerCase()
  if (what.startsWith('youtube')) return 'YouTube'
  return isLiveCaptureSource(what) ? '直播' : item.sourceLabel?.trim() || '影片'
}

/* The stream. */
const credentials = shallowRef<RtmpSourceCredentials | null>(null)
const streamId = computed(() =>
  active.value && capture.value?.sourceKind.toLowerCase() === 'rtmp' ? capture.value.id : null,
)
const credentialsFailed = ref(false)
async function loadCredentials() {
  const id = streamId.value
  credentials.value = null
  credentialsFailed.value = false
  if (!id) return
  try {
    const answer = await sources.rtmpCredentials(id)
    if (id === streamId.value) credentials.value = answer
  } catch (cause) {
    console.warn('[setup]', cause)
    credentialsFailed.value = true
  }
}
watch(streamId, loadCredentials, { immediate: true })
const addresses = computed(() =>
  credentials.value
    ? [
        ['推流網址', credentials.value.rtmp_url],
        ['金鑰', credentials.value.stream_key],
        ['完整網址', credentials.value.publish_url],
      ]
    : [],
)
async function copy(name: string, value: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast.success(`${name}已複製`)
  } catch {
    toast.error('複製不了，請自己選取文字。')
  }
}
/** Nobody has streamed yet, so there is nothing to lose. */
const giveUp = () =>
  run(
    'giveup',
    async () => {
      if (!capture.value) return
      await domain.stopCapture(capture.value.id)
      another.value = true
      await refresh()
    },
    '沒有成功，請再試一次。',
  )
const stopping = ref(false)
async function stop() {
  const id = capture.value?.id
  stopping.value = false
  if (!id) return
  await run(
    'stop',
    async () => {
      await domain.stopCapture(id)
      await refresh()
    },
    '沒有停止成功，請再試一次。',
  )
}

/* Who stands where. */
const liveSrc = useLiveManifest(() => (onAir.value ? (capture.value?.id ?? null) : null))
const moving = ref(false)
const still = ref<string | null>(null)
const firstClip = computed(() => {
  const [first] = state.value ? playableRallies(state.value) : []
  return first ? rallyClipUrl(first) : null
})
watch(
  firstClip,
  async clip => {
    if (clip) still.value = await stillFrame(clip, 2)
  },
  { immediate: true },
)
const picture = computed(() => still.value ?? upload.value?.picture ?? null)
/** Beside a live picture stands who is there now; beside the first rally, who began there. */
const sides = computed(() => {
  const match = core.value
  if (!match) return null
  const now = onAir.value ? state.value?.sets.at(-1)?.side_assignment : null
  const left =
    match.teams.find(team => team.id === now?.left_team_id) ??
    match.teams.find(team => team.id === match.sets[0]?.sideAssignments[0]?.leftTeamId) ??
    match.teams[0]
  const right = match.teams.find(team => team.id !== left?.id)
  if (!left || !right) return null
  // The colours go with the team: home is the first one of the match state.
  const homeId = state.value?.teams[0]?.id ?? left.id
  const side = (id: string) => (id === homeId ? 'home' : 'away') as 'home' | 'away'
  return {
    left: { ...left, side: side(left.id) },
    right: { ...right, side: side(right.id) },
  }
})
const swapping = ref(false)
const swapProblem = ref('')
async function swap() {
  if (swapping.value) return
  swapping.value = true
  swapProblem.value = ''
  try {
    await domain.swapStartingSides(matchId.value)
    await refresh()
    void list.refresh()
  } catch (cause) {
    swapProblem.value = words(cause, '沒有對調成功，請再試一次。')
  } finally {
    swapping.value = false
  }
}

/* The shirts. */
const SHIRTS = [
  ['白', '#eef1f5'],
  ['黑或灰', '#8f99a6'],
  ['紅', '#e5484d'],
  ['橘', '#f2842b'],
  ['黃', '#f0c02e'],
  ['綠', '#3dbb6c'],
  ['藍', '#3d8bff'],
  ['紫', '#9b6cf0'],
] as const
const shirts = useShirtColors(state)
const kitProblem = ref('')
const by = computed(() => kitsBy(matchId.value))
const kitWord = computed(() => {
  if (by.value === 'person') return '這是你選的顏色。'
  if (shirts.reading.value) return '正在看球衣的顏色。'
  if (by.value === 'shirts' || !isDefaultKit(matchKits.value)) return '從球衣看出來的顏色。'
  if (shirts.unclear.value) return '球衣看不清楚，請自己選。'
  return '分析第一球後自動認色。'
})
const canRead = computed(() => ready.value > 0 && (by.value !== null || !shirts.reading.value))
async function recolor(side: 'home' | 'away', color: string) {
  kitProblem.value = ''
  try {
    await saveKits(matchId.value, { ...storedKits(matchId.value), [side]: color })
  } catch (cause) {
    kitProblem.value = words(cause, '顏色沒有存成功，請再試一次。')
  }
}
async function readAgain() {
  kitProblem.value = ''
  try {
    await readShirtsAgain(matchId.value)
  } catch (cause) {
    kitProblem.value = words(cause, '沒有成功，請再試一次。')
  }
}

/* The rosters. They are only filled from the server while nobody has changed them here. */
const rosters = ref<Record<string, RosterEditInput[]>>({})
const changed = ref<string[]>([])
const entriesOf = (match: Match, teamId: string): RosterEditInput[] =>
  match.rosterEntries
    .filter(entry => entry.teamId === teamId)
    .map(({ id, jerseyNumber, name, position }) => ({ id, jerseyNumber, name, position }))
/** Moves when a list was put in from outside, so that its box starts anew. */
const rosterTurn = ref(0)
const lastOf = computed(
  () =>
    new Map(
      (core.value?.teams ?? []).map(team => [
        team.id,
        lastRosterOf(
          list.matches.value.filter(match => match.id !== matchId.value),
          team.name,
        ),
      ]),
    ),
)
function setRoster(teamId: string, rows: RosterEditInput[]) {
  rosters.value = { ...rosters.value, [teamId]: rows }
  if (!changed.value.includes(teamId)) changed.value = [...changed.value, teamId]
}
const rosterProblemHere = computed(() =>
  changed.value.some(teamId => rosterProblem(rosters.value[teamId] ?? [])),
)
const saving = ref('')
const rosterFailed = ref('')
async function saveRosters() {
  if (saving.value || !core.value) return
  saving.value = 'roster'
  rosterFailed.value = ''
  try {
    for (const teamId of changed.value) {
      const known = entriesOf(core.value, teamId)
      const now = (await domain.match(matchId.value)) ?? core.value
      const match = await domain.updateMatchRoster({
        matchId: matchId.value,
        teamId,
        roster: withAddedElsewhere(
          keepRosterIds(entriesOf(now, teamId), cleanRoster(rosters.value[teamId] ?? [])),
          known,
          entriesOf(now, teamId),
        ),
      })
      changed.value = changed.value.filter(id => id !== teamId)
      core.value = { ...core.value, rosterEntries: match.rosterEntries }
    }
    toast.success('名單已儲存')
    void list.refresh()
  } catch (cause) {
    rosterFailed.value = words(cause, '名單沒有存成功，請再試一次。')
  } finally {
    saving.value = ''
  }
}

/* Title, place and time. */
const form = ref({ title: '', venue: '', scheduledAt: '', names: ['', ''] })
const formOf = (match: Match) => ({
  title: match.title,
  venue: match.venue ?? '',
  scheduledAt: localDateTime(match.scheduledAt),
  names: match.teams.map(team => team.name),
})
const namesChanged = computed(() =>
  Boolean(core.value?.teams.some((team, index) => team.name !== form.value.names[index]?.trim())),
)
/** What keeps the names from being saved, in words. */
const namesProblem = computed(() => {
  const [first, second] = form.value.names.map(name => name.trim().toLowerCase())
  if (!first || !second) return '兩隊都要有名字。'
  return first === second ? '兩隊的名字不能一樣。' : ''
})
/** The saved title with other names; what somebody typed over it stays. */
const titleWith = (names: readonly string[]) =>
  core.value
    ? retitled(
        core.value.title,
        core.value.teams.map(team => team.name),
        names,
      )
    : ''
function rename(index: number, name: string) {
  const { names, title } = form.value
  const next = names.map((item, at) => (at === index ? name : item))
  form.value = {
    ...form.value,
    names: next,
    title: title === titleWith(names) ? titleWith(next) : title,
  }
}
const formChanged = ref(false)
const formFailed = ref('')
async function saveForm() {
  if (saving.value || !core.value || !form.value.title.trim() || namesProblem.value) return
  saving.value = 'form'
  formFailed.value = ''
  try {
    const { names } = form.value
    const shorts = shortNamesOf(names[0]!, names[1]!)
    const match = await domain.updateMatch({
      matchId: matchId.value,
      title: form.value.title.trim(),
      venue: form.value.venue.trim() || null,
      scheduledAt: form.value.scheduledAt ? new Date(form.value.scheduledAt).toISOString() : null,
      status: core.value.status,
      ...(namesChanged.value
        ? {
            teams: core.value.teams.map((team, index) => ({
              id: team.id,
              name: names[index]!.trim(),
              shortName: shorts[index]!,
            })),
          }
        : {}),
    })
    formChanged.value = false
    core.value = {
      ...core.value,
      title: match.title,
      teams: match.teams,
      venue: match.venue,
      scheduledAt: match.scheduledAt,
    }
    toast.success('已儲存')
    void list.refresh()
  } catch (cause) {
    formFailed.value = words(cause, '沒有存成功，請再試一次。')
  } finally {
    saving.value = ''
  }
}
watch(core, match => {
  if (!match) return
  if (!formChanged.value) form.value = formOf(match)
  const next = { ...rosters.value }
  for (const team of match.teams) {
    if (changed.value.includes(team.id)) continue
    const entries = entriesOf(match, team.id)
    if (JSON.stringify(entries) === JSON.stringify(next[team.id])) continue
    next[team.id] = entries
    rosterTurn.value += 1
  }
  rosters.value = next
})

const deleting = ref(false)
const deletePending = ref(false)
const deleteError = shallowRef<Error | null>(null)
async function remove() {
  deletePending.value = true
  deleteError.value = null
  try {
    await domain.deleteMatch(matchId.value)
    uploads.forget(matchId.value)
    void list.refresh()
    await navigateTo('/', { replace: true })
  } catch (cause) {
    deleteError.value = new Error(words(cause, '沒有刪除成功，請再試一次。'))
  } finally {
    deletePending.value = false
  }
}
</script>

<template>
  <div ref="page" class="setup">
    <h1 class="page-heading" tabindex="-1">場次設定</h1>
    <UiState
      v-if="!core && coreError"
      kind="error"
      title="這場比賽讀不到"
      line="請看一下網路，再試一次。"
      :error="coreError"
      @retry="refresh"
    />
    <div v-else-if="!core" class="setup__page"><UiSkeleton :count="5" row="96px" /></div>
    <div v-else class="setup__page">
      <section class="now" aria-label="現在" aria-live="polite">
        <div class="now__word">
          <h2 :class="{ bad: step.state === 'failed' }">{{ step.title }}</h2>
          <p v-if="step.line">{{ step.line }}</p>
        </div>
        <div v-if="watchable" class="now__ways">
          <UiButton :to="`/matches/${matchId}/live`">看比賽</UiButton>
          <UiButton
            variant="secondary"
            :to="{ path: `/director/${matchId}`, query: { from: route.fullPath } }"
            >導播台</UiButton
          >
        </div>
        <div
          v-if="step.state === 'running' && step.share !== null"
          class="now__share"
          role="progressbar"
          :aria-valuenow="Math.floor(step.share * 100)"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="step.title"
        >
          <i :style="{ transform: `scaleX(${step.share})` }" />
        </div>
        <p v-if="failedHere && step.state === 'none'" class="bad" role="alert">
          {{ failedHere.error }}
        </p>
        <p v-if="problem" class="bad" role="alert">{{ problem }}</p>
        <div v-if="upload?.state === 'sending'" class="now__acts">
          <UiButton variant="secondary" @click="uploads.cancel(matchId)">取消上傳</UiButton>
        </div>
        <template v-else-if="step.state === 'failed' && !another">
          <SetupYoutubeLogin v-if="capture?.sourceKind.toLowerCase().startsWith('youtube')" />
          <div class="now__acts">
            <UiButton :loading="working === 'again'" @click="again">{{
              capture ? '重新處理' : '再試一次'
            }}</UiButton>
            <UiButton
              v-if="capture && !hasFootage(capture)"
              variant="ghost"
              :loading="working === `remove:${capture.id}`"
              @click="removeSource(capture.id)"
              >移除</UiButton
            >
            <UiButton v-else variant="ghost" @click="chooseAnother">換一個來源</UiButton>
          </div>
        </template>
        <div v-else-if="searchable && !rallies.length && !another" class="now__acts">
          <UiButton :loading="working === 'search'" @click="search">重新找每一球</UiButton>
        </div>
        <form v-if="choosing" class="now__source" @submit.prevent="add">
          <SetupSourceChoice ref="choice" v-model:kind="kind" v-model:file="file" v-model:url="url">
            <template #film="{ file: film }"
              ><SetupFilmFrame ref="frame" class="now__film" :file="film" @replace="choice?.open()"
            /></template>
          </SetupSourceChoice>
          <UiButton type="submit" :disabled="!canAdd" :loading="working === 'add'">{{
            kind === 'local_mp4' ? '上傳並開始' : kind === 'rtmp' ? '拿推流網址' : '開始'
          }}</UiButton>
        </form>
        <dl
          v-if="rallies.length || step.state === 'done' || (active && step.state === 'running')"
          class="now__counts"
        >
          <div>
            <dt>找到</dt>
            <dd>{{ rallies.length }}<small>球</small></dd>
          </div>
          <div>
            <dt>分析好</dt>
            <dd>{{ ready }}<small>球</small></dd>
          </div>
          <div>
            <dt>要你確認</dt>
            <dd>
              {{ review }}<small>球</small>
              <UiButton v-if="review" variant="link" :to="`/annotate/${matchId}`">去看</UiButton>
            </dd>
          </div>
        </dl>
      </section>

      <section v-if="live && active" class="part">
        <h2>直播</h2>
        <div class="part__body">
          <dl v-if="credentials" class="address">
            <div v-for="[name, value] in addresses" :key="name">
              <dt>{{ name }}</dt>
              <dd>{{ value }}</dd>
              <UiButton variant="secondary" @click="copy(name!, value!)">複製</UiButton>
            </div>
          </dl>
          <p v-if="credentials" class="hint">金鑰不要給別人。</p>
          <p v-else-if="credentialsFailed" class="bad">
            推流網址讀不到。<UiButton variant="link" @click="loadCredentials">再試一次</UiButton>
          </p>
          <div v-if="!capture || !hasFootage(capture)">
            <UiButton variant="ghost" class="giveup" :loading="working === 'giveup'" @click="giveUp"
              >不推流了，換一個來源</UiButton
            >
          </div>
          <div v-else-if="capture.status.toUpperCase() !== 'STOPPING'" class="end">
            <UiButton variant="danger" :loading="working === 'stop'" @click="stopping = true"
              >比賽結束，停止錄影</UiButton
            >
          </div>
        </div>
      </section>

      <section v-if="sides" class="part">
        <h2>誰站左邊</h2>
        <div class="part__body">
          <div class="court" :class="{ empty: !liveSrc && !picture }">
            <StageFeed v-if="liveSrc" :src="liveSrc" on-air @playing="moving = $event" />
            <p v-if="liveSrc && !moving" role="status">正在連接直播畫面</p>
            <img v-else-if="!liveSrc && picture" :src="picture" alt="比賽開始時的畫面" />
            <SetupEmptyCourt v-else-if="!liveSrc" />
          </div>
          <div class="sides">
            <div
              v-for="side in [sides.left, sides.right]"
              :key="side.id"
              :class="['side', side.side]"
            >
              <strong>{{ side.name }}</strong>
              <div class="shirts" role="group" :aria-label="`${side.name}的球衣顏色`">
                <button
                  v-for="[name, color] in SHIRTS"
                  :key="color"
                  type="button"
                  :aria-label="name"
                  :title="name"
                  :aria-pressed="matchKits[side.side] === color"
                  :disabled="matchKits[side.side === 'home' ? 'away' : 'home'] === color"
                  @click="recolor(side.side, color)"
                >
                  <i :style="{ background: color }" />
                </button>
                <label
                  >別的顏色<input
                    type="color"
                    :value="matchKits[side.side]"
                    :aria-label="`${side.name}的其他顏色`"
                    @change="recolor(side.side, ($event.target as HTMLInputElement).value)"
                /></label>
              </div>
            </div>
            <UiButton class="turn" variant="secondary" :loading="swapping" @click="swap"
              ><ArrowLeftRight :size="18" />反了，對調</UiButton
            >
          </div>
          <p v-if="swapProblem" class="bad" role="alert">{{ swapProblem }}</p>
          <p v-if="kitProblem" class="bad" role="alert">{{ kitProblem }}</p>
          <p class="hint">
            {{ kitWord }}
            <UiButton v-if="canRead" variant="link" @click="readAgain">重新讀球衣</UiButton>
          </p>
        </div>
      </section>

      <section v-if="live && active && capture && hasFootage(capture)" class="part">
        <h2>球場線</h2>
        <div class="part__body">
          <p class="hint">
            平常會自動找。機器固定不動、線卻對不準時，看著畫面鎖定一次，整場都照用。
          </p>
          <UiButton class="turn" variant="secondary" :to="`/annotate/${matchId}?court=open`"
            >看球場線準不準</UiButton
          >
        </div>
      </section>

      <section class="part">
        <h2>名單</h2>
        <div class="part__body">
          <p class="hint">有背號才能自動標人名。不知道名字就只打背號，例如 1 2 5 8 12。</p>
          <div v-if="sides" class="rosters">
            <div v-for="side in [sides.left, sides.right]" :key="side.id">
              <h3>{{ side.name }}</h3>
              <SetupRosterBox
                v-if="rosters[side.id]"
                :key="`${side.id}:${rosterTurn}`"
                :model-value="rosters[side.id]!"
                :team="side.name"
                :last="lastOf.get(side.id)"
                @update:model-value="setRoster(side.id, $event)"
              />
            </div>
          </div>
          <p v-if="rosterFailed" class="bad" role="alert">{{ rosterFailed }}</p>
          <div v-if="changed.length" class="acts">
            <UiButton
              :loading="saving === 'roster'"
              :disabled="rosterProblemHere"
              @click="saveRosters"
              >儲存名單</UiButton
            >
          </div>
        </div>
      </section>

      <section v-if="filmPart" class="part">
        <h2>影片</h2>
        <div class="part__body">
          <label v-if="following !== null" class="follow"
            ><UiSwitch
              :model-value="following"
              :disabled="working === 'follow'"
              @update:model-value="follow"
            /><span>自動找每一球</span></label
          >
          <template v-if="searchable && rallies.length">
            <p class="hint">
              {{ scan ? '沒有找完整場。' : '還沒用 AI 找過。' }}
            </p>
            <div class="acts">
              <UiButton variant="secondary" :loading="working === 'search'" @click="search"
                >重新找每一球</UiButton
              >
            </div>
          </template>
          <ul v-if="failedBeside.length" class="failed">
            <li v-for="item in failedBeside" :key="item.id">
              <span>{{ sourceName(item) }}</span
              ><span class="hint">{{
                hasFootage(item) ? '中途斷了，前面的還在' : '沒有讀進來'
              }}</span>
              <UiButton
                v-if="!active"
                variant="ghost"
                :loading="working === `again:${item.id}`"
                @click="readAgainFrom(item)"
                >重新處理</UiButton
              >
              <UiButton
                v-if="!hasFootage(item)"
                variant="ghost"
                :loading="working === `remove:${item.id}`"
                @click="removeSource(item.id)"
                >移除</UiButton
              >
            </li>
          </ul>
          <div v-if="canAddAnother" class="acts">
            <UiButton variant="ghost" class="giveup" @click="chooseAnother"
              >加另一個影片或直播</UiButton
            >
          </div>
        </div>
      </section>

      <section class="part">
        <h2>場次資料</h2>
        <form class="part__body" @submit.prevent="saveForm" @input="formChanged = true">
          <div class="fields">
            <label v-for="(name, index) in form.names" :key="index"
              ><span class="field-label">{{ index ? '隊伍二' : '隊伍一' }}</span
              ><input
                :value="name"
                class="field"
                maxlength="100"
                autocomplete="off"
                @input="rename(index, ($event.target as HTMLInputElement).value)"
            /></label>
            <label class="wide"
              ><span class="field-label">場次名稱</span
              ><input v-model="form.title" class="field" maxlength="120" autocomplete="off"
            /></label>
            <label
              ><span class="field-label">場地</span
              ><input v-model="form.venue" class="field" maxlength="160" autocomplete="off"
            /></label>
            <label
              ><span class="field-label">時間</span
              ><input v-model="form.scheduledAt" class="field" type="datetime-local"
            /></label>
          </div>
          <p v-if="namesProblem" class="bad" role="alert">{{ namesProblem }}</p>
          <p v-if="formFailed" class="bad" role="alert">{{ formFailed }}</p>
          <div v-if="formChanged" class="acts">
            <UiButton
              type="submit"
              :loading="saving === 'form'"
              :disabled="!form.title.trim() || Boolean(namesProblem)"
              >儲存</UiButton
            >
          </div>
        </form>
      </section>

      <div class="part last">
        <UiButton variant="ghost" class="delete" @click="deleting = true">刪除場次</UiButton>
      </div>
    </div>

    <UiConfirmDialog
      :open="stopping"
      title="比賽結束了嗎？"
      message="停止後不能再接著錄。"
      confirm-label="停止錄影"
      danger
      @close="stopping = false"
      @confirm="stop"
    />
    <MatchDeleteDialog
      :open="deleting"
      :match="core"
      :pending="deletePending"
      :error="deleteError"
      @close="deleting = false"
      @confirm="remove"
    />
  </div>
</template>

<style scoped>
.setup {
  height: 100%;
  overflow: hidden auto;
}
.setup__page {
  width: min(100%, 1080px);
  box-sizing: border-box;
  margin: 0 auto;
  padding: var(--s6) max(var(--gutter), env(safe-area-inset-right)) var(--s7)
    max(var(--gutter), env(safe-area-inset-left));
}
.setup h2,
.setup h3,
.setup p,
.setup dl,
.setup dd {
  margin: 0;
}
.hint {
  color: var(--text-2);
  font-size: var(--text-md);
  line-height: var(--leading);
}
.bad {
  color: var(--bad);
}
.now {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--s4) var(--s5);
  align-items: start;
  padding-bottom: var(--s6);
}
.now > * {
  grid-column: 1 / -1;
}
.now > .now__word {
  grid-column: 1;
}
.now > .now__ways {
  grid-column: 2;
  display: flex;
  gap: var(--s2);
}
.now h2 {
  font-size: var(--text-2xl);
  font-weight: var(--weight-figure);
  font-variant-numeric: tabular-nums;
  line-height: var(--leading-tight);
}
.now__word p {
  margin-top: var(--s2);
  color: var(--text-2);
  font-size: var(--text-base);
  font-variant-numeric: tabular-nums;
}
.now__share {
  height: 4px;
  overflow: hidden;
  background: var(--surface-2);
}
.now__share i {
  height: 100%;
  display: block;
  background: var(--fill);
  transform-origin: left;
  transition: transform var(--t-slow) var(--ease-out);
}
.now__acts,
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
.now__source {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s4);
  justify-items: start;
}
.now__source > :first-child {
  width: 100%;
}
.now__film {
  --film-height: 44dvh;
}
.now__counts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3) var(--s7);
}
.now__counts dt {
  color: var(--text-2);
  font-size: var(--text-md);
}
.now__counts dd {
  display: flex;
  align-items: baseline;
  gap: var(--s1);
  font-family: var(--figures);
  font-size: var(--text-3xl);
  font-weight: var(--weight-figure);
  font-variant-numeric: tabular-nums;
  line-height: var(--leading-tight);
}
.now__counts small {
  color: var(--text-2);
  font-size: var(--text-md);
  font-weight: var(--weight);
}
.now__counts .ui-button {
  margin-left: var(--s2);
  font-size: var(--text-base);
}
.part {
  display: grid;
  grid-template-columns: 160px minmax(0, 1fr);
  gap: var(--s5);
  padding: var(--s6) 0;
  border-top: 1px solid var(--line);
}
.part > h2 {
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.part__body {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s4);
}
.address > div {
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s3);
  padding: var(--s2) 0;
  border-bottom: 1px solid var(--line);
}
.address dt {
  color: var(--text-2);
  font-size: var(--text-md);
}
.address dd {
  overflow-wrap: anywhere;
  font-size: var(--text-base);
  user-select: all;
}
.end {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3);
}
.court {
  position: relative;
  overflow: hidden;
  width: 100%;
  max-height: 50dvh;
  aspect-ratio: 16 / 9;
  background: #000;
}
.court.empty {
  max-height: none;
  aspect-ratio: auto;
  background: none;
}
.court p {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  color: var(--text-2);
}
.court img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: contain;
}
.sides {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: var(--s4);
}
.turn {
  grid-area: 1 / 2;
  align-self: start;
}
.side:last-of-type {
  grid-area: 1 / 3;
}
.side {
  --kit: var(--home);
  display: grid;
  align-content: start;
  gap: var(--s2);
  padding-top: var(--s3);
  border-top: 4px solid var(--kit);
}
.side.away {
  --kit: var(--away);
}
.side strong {
  overflow: hidden;
  font-size: var(--text-xl);
  font-weight: var(--weight-figure);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.side:last-of-type strong {
  text-align: right;
}
.shirts {
  display: flex;
  flex-wrap: wrap;
  margin-inline: -8px;
}
.side:last-of-type .shirts {
  justify-content: flex-end;
}
.shirts button {
  width: var(--tap);
  height: var(--tap);
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: var(--r2);
  background: none;
  cursor: pointer;
}
.shirts button i {
  width: 24px;
  height: 24px;
  border-radius: var(--r1);
}
.shirts button[aria-pressed='true'] i {
  outline: 2px solid var(--text);
  outline-offset: 3px;
}
.shirts button:disabled {
  opacity: 0.25;
  cursor: not-allowed;
}
.shirts label {
  position: relative;
  min-height: var(--tap);
  display: flex;
  align-items: center;
  padding: 0 8px;
  color: var(--text-2);
  font-size: var(--text-md);
  text-decoration: underline;
  text-decoration-color: var(--line-2);
  text-underline-offset: 4px;
  cursor: pointer;
}
.shirts label:focus-within {
  outline: 2px solid var(--focus);
}
.shirts input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.follow {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  gap: var(--s3);
  font-size: var(--text-md);
  cursor: pointer;
}
.failed {
  margin: 0;
  padding: 0;
  list-style: none;
}
.failed li {
  min-height: 52px;
  display: grid;
  grid-template-columns: minmax(0, 200px) minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--s3);
  border-bottom: 1px solid var(--line);
}
.failed li > :first-child {
  overflow: hidden;
  font-size: var(--text-md);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rosters {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s5);
}
.rosters h3 {
  margin-bottom: var(--s2);
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
}
.fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s4) var(--s5);
}
.fields .wide {
  grid-column: 1 / -1;
}
.fields .field {
  background: transparent;
  color-scheme: dark;
}
.fields .field-label {
  color: var(--text-2);
  font-size: var(--text-md);
  font-weight: var(--weight);
}
.last {
  display: block;
}
.giveup,
.last .delete {
  margin-left: calc(var(--control-pad) * -1);
}
.last .delete {
  color: var(--bad);
}
@media (max-width: 900px) {
  .part {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--s4);
  }
}
@media (max-width: 700px) {
  .now > .now__word,
  .now > .now__ways {
    grid-column: 1 / -1;
  }
  .rosters,
  .fields {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
