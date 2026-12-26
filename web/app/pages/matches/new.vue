<script setup lang="ts">
import { ArrowLeftRight } from 'lucide-vue-next'
import type { SourceKind } from '~/components/setup/SourceChoice.vue'
import type { CreateMatchSetupInput, RosterEditInput } from '~/lib/coreDomain'
import {
  isYoutubeAddress,
  lastRosterOf,
  shortNamesOf,
  validateMatchSetup,
} from '~/utils/matchSetup'
import { cleanRoster } from '~/utils/rosterText'
import { sizeText } from '~/utils/setupProgress'

/** A match in one page: the film or the stream, and what only a person knows about it. */
definePageMeta({ layout: 'coach' })
useHead({ title: '新增場次 · VollyAI' })

const list = useMatches()
onMounted(() => void (list.loaded.value || list.refresh()))
const setup = useCreateMatchSetup()
const addSource = useMatchSource()

const kind = ref<SourceKind>('local_mp4')
const file = shallowRef<File | null>(null)
const url = ref('')
const choice = useTemplateRef<{ open: () => void }>('choice')
const frame = useTemplateRef<{ snapshot: () => string | null }>('frame')

interface TeamDraft {
  name: string
  /** Only when somebody wants another one than the name gives. */
  shortName: string
  roster: RosterEditInput[]
}
const newTeam = (): TeamDraft => ({ name: '', shortName: '', roster: [] })
/** From left to right, as they stand when the match begins. */
const teams = ref<[TeamDraft, TeamDraft]>([newTeam(), newTeam()])
const keys = ref([0, 1])
function swap() {
  teams.value = [teams.value[1], teams.value[0]]
  keys.value = keys.value.toReversed()
}
const shorts = computed(() => shortNamesOf(teams.value[0].name, teams.value[1].name))
const last = computed(() => teams.value.map(team => lastRosterOf(list.matches.value, team.name)))

const title = ref('')
const venue = ref('')
const scheduledAt = ref('')
const usualTitle = computed(() => {
  const [left, right] = teams.value
  return left.name.trim() && right.name.trim() ? `${left.name.trim()} 對 ${right.name.trim()}` : ''
})
const input = computed<CreateMatchSetupInput>(() => ({
  title: title.value.trim() || usualTitle.value,
  venue: venue.value.trim() || undefined,
  scheduledAt: scheduledAt.value ? new Date(scheduledAt.value).toISOString() : undefined,
  teams: teams.value.map((team, index) => ({
    name: team.name.trim(),
    shortName: team.shortName.trim() || shorts.value[index]!,
    roster: cleanRoster(team.roster),
  })),
}))

/** What is still missing, one thing at a time. */
const missing = computed(() => {
  if (kind.value === 'local_mp4' && !file.value) return '先選影片。'
  if (kind.value === 'youtube' && !isYoutubeAddress(url.value)) return '先貼上 YouTube 的網址。'
  if (!teams.value[0].name.trim() || !teams.value[1].name.trim()) return '填兩隊的名字就能開始。'
  return validateMatchSetup(input.value)[0] ?? ''
})
const ready = computed(() =>
  kind.value === 'local_mp4' && file.value
    ? `${file.value.name}，${sizeText(file.value.size)}`
    : '之後的事會自己完成。',
)
const failed = ref('')
const pending = ref(false)
const label = computed(() =>
  kind.value === 'local_mp4' ? '上傳並開始' : kind.value === 'rtmp' ? '建立並拿推流網址' : '開始',
)

async function create() {
  if (missing.value || pending.value) return
  pending.value = true
  failed.value = ''
  try {
    const picture = frame.value?.snapshot() ?? null
    const { id } = await setup.create(input.value)
    // From here the match exists. A source that fails is tried again on its own page.
    await addSource(id, { kind: kind.value, file: file.value, url: url.value, picture })
    void list.refresh()
    await navigateTo(`/matches/${id}/setup`, { replace: true })
  } catch (cause) {
    console.warn('[new match]', cause)
    failed.value =
      cause instanceof Error && /\p{Script=Han}/u.test(cause.message)
        ? cause.message
        : '沒有建立成功，請再試一次。'
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <form class="new" @submit.prevent="create">
    <div class="new__scroll">
      <div class="new__page">
        <h1 tabindex="-1">新增場次</h1>
        <div class="new__stage">
          <SetupSourceChoice ref="choice" v-model:kind="kind" v-model:file="file" v-model:url="url">
            <template #film="{ file: film }">
              <SetupFilmFrame
                ref="frame"
                class="new__film"
                :file="film"
                @replace="choice?.open()"
              />
            </template>
            <template #empty><SetupEmptyCourt class="new__court" /></template>
          </SetupSourceChoice>

          <div class="new__teams">
            <label
              v-for="(team, index) in teams"
              :key="keys[index]"
              :class="['team', index ? 'right' : 'left']"
            >
              <span>{{ index ? '開場站右邊的隊' : '開場站左邊的隊' }}</span>
              <input v-model="team.name" maxlength="100" autocomplete="off" placeholder="隊名" />
            </label>
            <UiIconButton class="new__swap" label="左右對調" @click="swap"
              ><ArrowLeftRight :size="20"
            /></UiIconButton>
          </div>
          <p v-if="kind !== 'local_mp4' || !file" class="new__later">
            不確定誰站哪邊也沒關係，看到畫面後還能對調。
          </p>
        </div>

        <section class="new__rosters" aria-labelledby="roster-title">
          <h2 id="roster-title">名單</h2>
          <p>可以不填。有背號的話，AI 會自己寫上是誰打的。</p>
          <div>
            <SetupRosterBox
              v-for="(team, index) in teams"
              :key="keys[index]"
              v-model="team.roster"
              :team="team.name.trim() || (index ? '右邊的隊' : '左邊的隊')"
              :last="last[index]"
            />
          </div>
        </section>

        <details class="new__more">
          <summary>更多</summary>
          <div>
            <label class="wide"
              ><span class="field-label">場次名稱</span
              ><input
                v-model="title"
                class="field"
                maxlength="120"
                autocomplete="off"
                :placeholder="usualTitle || '左隊 對 右隊'"
            /></label>
            <label v-for="(team, index) in teams" :key="keys[index]"
              ><span class="field-label">{{ index ? '右邊的簡稱' : '左邊的簡稱' }}</span
              ><input
                v-model="team.shortName"
                class="field"
                maxlength="24"
                autocomplete="off"
                :placeholder="shorts[index]"
            /></label>
            <label
              ><span class="field-label">場地</span
              ><input v-model="venue" class="field" maxlength="160" autocomplete="off"
            /></label>
            <label
              ><span class="field-label">時間</span
              ><input v-model="scheduledAt" class="field" type="datetime-local"
            /></label>
          </div>
        </details>
      </div>
    </div>
    <footer>
      <p v-if="failed" class="bad" role="alert">{{ failed }}</p>
      <p v-else>{{ missing || ready }}</p>
      <UiButton variant="ghost" to="/">取消</UiButton>
      <UiButton type="submit" size="lg" :disabled="Boolean(missing)" :loading="pending">{{
        label
      }}</UiButton>
    </footer>
  </form>
</template>

<style scoped>
.new {
  height: 100%;
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
}
.new__scroll {
  overflow: hidden auto;
}
.new__page {
  width: min(100%, 960px);
  box-sizing: border-box;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s5);
  margin: 0 auto;
  padding: var(--s5) max(var(--gutter), env(safe-area-inset-right)) var(--s7)
    max(var(--gutter), env(safe-area-inset-left));
}
.new h1 {
  margin: 0;
  outline: 0;
  font-size: var(--text-2xl);
  font-weight: var(--weight-figure);
  line-height: var(--leading-tight);
}
.new__stage {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--s4);
}
/* The picture leaves room for the two names below it. */
.new__film {
  --film-height: max(200px, calc(100dvh - 450px));
}
.new__court {
  max-height: 24dvh;
}
.new__teams {
  position: relative;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: calc(var(--tap) + var(--s5));
}
.team {
  display: grid;
  gap: var(--s1);
}
.team span {
  color: var(--text-2);
  font-size: var(--text-md);
}
.team input {
  width: 100%;
  min-width: 0;
  height: 56px;
  box-sizing: border-box;
  padding: 0;
  border: 0;
  border-bottom: 3px solid var(--home);
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--text-2xl);
  font-weight: var(--weight-figure);
}
.team input::placeholder {
  color: var(--line-2);
}
.team.right,
.team.right input {
  text-align: right;
}
.team.right input {
  border-color: var(--away);
}
.new__swap {
  position: absolute;
  bottom: 6px;
  left: calc(50% - var(--tap) / 2);
}
.new__later {
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-md);
}
.new__rosters {
  padding-top: var(--s5);
  border-top: 1px solid var(--line);
}
.new__rosters h2 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.new__rosters p {
  margin: var(--s1) 0 var(--s4);
  color: var(--text-2);
  font-size: var(--text-md);
}
.new__rosters > div {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s6);
}
.new__more {
  border-top: 1px solid var(--line);
}
.new__more summary {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  padding-top: var(--s2);
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
  cursor: pointer;
}
.new__more > div {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s4) var(--s6);
  padding-top: var(--s3);
}
.new__more .wide {
  grid-column: 1 / -1;
}
.new .field {
  --field-label: var(--text-2);
  background: transparent;
  color-scheme: dark;
}
.new .field-label {
  color: var(--text-2);
  font-size: var(--text-md);
  font-weight: var(--weight);
}
.new footer {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--s2);
  padding: var(--s3) max(var(--gutter), calc((100% - 960px) / 2 + var(--gutter)))
    calc(var(--s3) + env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
  background: var(--bg);
}
.new footer p {
  overflow: hidden;
  text-overflow: ellipsis;
  margin: 0;
  color: var(--text-2);
  font-size: var(--text-base);
}
.new footer .bad {
  color: var(--bad);
}
/* On a low screen the picture and the names are worth more than the heading. */
@media (max-height: 640px) {
  .new__page {
    padding-top: var(--s3);
  }
  .new h1 {
    position: absolute;
    clip-path: inset(50%);
  }
}
@media (max-width: 700px) {
  .new__rosters > div,
  .new__more > div {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
