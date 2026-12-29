<script setup lang="ts">
import { toast } from 'vue-sonner'
import type { DeepReadonly } from 'vue'
import {
  deleteAiWorker,
  deleteAiWorkerToken,
  setAiWorkerTokenEnabled,
  type OperationsDashboardSnapshot,
} from '~/lib/match/operationsMonitor'
import { faultsOf, machinesOf, queuesOf, type Fault, type Machine } from '~/utils/match/machines'
import { sizeText } from '~/utils/match/setupProgress'

/** What the computers do: who helps, what is worked on, what failed, and how much room is left. */
const props = defineProps<{
  snapshot: DeepReadonly<OperationsDashboardSnapshot>
  /** How a match is called in the list. */
  nameOf: (matchId: string | null, otherwise: string) => string
}>()
const emit = defineEmits<{ changed: [] }>()
const config = useRuntimeConfig()
const facts = computed(() => props.snapshot.operations as OperationsDashboardSnapshot['operations'])

const machines = computed(() => machinesOf(facts.value.aiWorkers, facts.value.providerWork))
const queues = computed(() => queuesOf(facts.value.providerWork))
const faults = computed(() => faultsOf(facts.value.providerWork))
/** Clips are cut by the site itself, before a computer gets them. */
const cutting = computed(() =>
  facts.value.database.clipJobs
    .filter(group => ['QUEUED', 'RUNNING'].includes(group.labels.status ?? ''))
    .reduce((sum, group) => sum + group.count, 0),
)
const SERVICES: Record<string, string> = {
  minio: '影片的硬碟',
  ovenmediaengine: '接收直播的程式',
  postgres: '資料庫',
  redis: '即時更新',
}
const down = computed(() =>
  Object.entries(props.snapshot.readiness.checks)
    .filter(([, state]) => state !== 'ok')
    .map(([name]) => SERVICES[name] ?? '伺服器的一個程式'),
)
/** Films and results stand on one disk; the fuller one decides. */
const room = computed(() => {
  const [disk] = [facts.value.objectStorage, facts.value.hostStorage]
    .filter(item => item.available)
    .toSorted((left, right) => Number(left.freeBytes) - Number(right.freeBytes))
  if (!disk) return null
  const free = Number(disk.freeBytes)
  const total = Number(disk.totalBytes)
  return { free, total, short: total > 0 && free / total < 0.08 }
})
const versions = computed(() => {
  const version = (component: string) =>
    facts.value.deployment.components.find(item => item.component === component)?.version
  return [
    version('web') && `網站 ${version('web')}`,
    version('analysis-engine') && `分析 ${version('analysis-engine')}`,
  ]
    .filter(Boolean)
    .join('，')
})

function ago(value: string | null) {
  if (!value) return '還沒用過'
  const minutes = Math.floor((Date.now() - Date.parse(value)) / 60_000)
  if (minutes < 2) return '剛剛'
  if (minutes < 60) return `${minutes} 分鐘前`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} 小時前`
  return `${Math.floor(minutes / 60 / 24)} 天前`
}
function machineLine(machine: Machine) {
  if (!machine.online) return `沒有連上，${ago(machine.lastSeenAt)}還在`
  if (!machine.doing) return '待命'
  return machine.tasks.length ? machine.tasks.join('、') : '正在算'
}

const pending = ref('')
async function run(key: string, work: () => Promise<unknown>, done: string) {
  if (pending.value) return
  pending.value = key
  try {
    await work()
    toast.success(done)
    emit('changed')
  } catch (cause) {
    console.warn('[machines]', cause)
    toast.error(
      cause instanceof Error && /\p{Script=Han}/u.test(cause.message)
        ? cause.message
        : '沒有成功，請再試一次。',
    )
  } finally {
    pending.value = ''
  }
}
const retry = (fault: Fault) =>
  run(
    fault.key,
    async () => {
      for (const rallyId of fault.rallyIds) await useCoreDomain().retryProcessing(rallyId)
    },
    '已經重新排隊',
  )

/* Computers that may join. */
const keys = computed(() => facts.value.aiWorkerAccess.tokens)
const joining = ref(false)
const again = shallowRef<{ id: string; name: string } | null>(null)
const suggested = computed(() => {
  const taken = new Set(keys.value.map(item => item.name))
  let number = keys.value.length + 1
  while (taken.has(`電腦 ${number}`)) number += 1
  return `電腦 ${number}`
})
function join(key: { id: string; name: string } | null = null) {
  again.value = key
  joining.value = true
}
/** What is asked before it is done. */
const asked = shallowRef<{
  title: string
  message: string
  label: string
  act: () => Promise<unknown>
} | null>(null)
const base = config.public.restBasePath
const forget = (machine: Machine) =>
  (asked.value = {
    title: `移除「${machine.name}」？`,
    message: '算好的結果都會留著。那台電腦再打開時，會自己回來。',
    label: '移除',
    act: () =>
      run(
        machine.name,
        async () => {
          for (const id of machine.removable) await deleteAiWorker(base, id)
        },
        '已移除',
      ),
  })
const lockOut = (key: { id: string; name: string }) =>
  (asked.value = {
    title: `不再讓「${key.name}」加入？`,
    message: '用這一組加入的電腦會停下來，不會再幫忙算。算好的結果都會留著。',
    label: '刪除',
    act: () => run(key.id, () => deleteAiWorkerToken(base, key.id), '已刪除'),
  })
function confirm() {
  const act = asked.value?.act
  asked.value = null
  void act?.()
}

const youtube = useYoutubeLogin()
</script>

<template>
  <div class="machines">
    <p v-if="down.length" class="machines__down" role="alert">
      {{ down.join('、') }}沒有回應。畫面可能會停住，恢復後會自己繼續。
    </p>

    <section>
      <header>
        <h2>幫忙算的電腦</h2>
        <UiButton variant="secondary" @click="join()">加一台電腦</UiButton>
      </header>
      <p v-if="!machines.length" class="quiet">現在沒有電腦在算，新的影片會先排隊。</p>
      <ul v-else>
        <li v-for="machine in machines" :key="machine.name">
          <UiChip :tone="machine.online ? 'good' : 'neutral'" :label="machine.name" />
          <span class="quiet">{{ machineLine(machine) }}</span>
          <span class="figure" :title="`最多同時做 ${machine.slots} 件`"
            ><template v-if="machine.online"
              >{{ machine.doing }}／{{ machine.slots }} 件</template
            ></span
          >
          <UiButton
            v-if="machine.removable.length"
            variant="ghost"
            :loading="pending === machine.name"
            @click="forget(machine)"
            >移除</UiButton
          >
        </li>
      </ul>
      <details v-if="keys.length">
        <summary>可以加入的電腦（{{ keys.length }}）</summary>
        <ul>
          <li v-for="key in keys" :key="key.id">
            <span>{{ key.name }}</span>
            <span class="quiet"
              >{{ key.enabled ? '' : '已暫停，' }}{{ key.lastUsedAt ? '上次用：' : ''
              }}{{ ago(key.lastUsedAt) }}</span
            >
            <span class="ways">
              <UiButton
                variant="ghost"
                :loading="pending === `${key.id}:pause`"
                @click="
                  run(
                    `${key.id}:pause`,
                    () => setAiWorkerTokenEnabled(base, key.id, !key.enabled),
                    key.enabled ? '已暫停' : '可以加入了',
                  )
                "
                >{{ key.enabled ? '暫停' : '恢復' }}</UiButton
              >
              <UiButton variant="ghost" @click="join(key)">重新拿指令</UiButton>
              <UiButton variant="ghost" :loading="pending === key.id" @click="lockOut(key)"
                >刪除</UiButton
              >
            </span>
          </li>
        </ul>
      </details>
    </section>

    <section>
      <header><h2>正在做</h2></header>
      <p v-if="!queues.length && !cutting" class="quiet">沒有在做的，也沒有在排隊的。</p>
      <ul v-else>
        <li v-if="cutting">
          <span>剪出每一球</span><span class="quiet" /><span class="figure">{{ cutting }} 件</span>
        </li>
        <li v-for="queue in queues" :key="queue.key">
          <span>{{ queue.task }}</span>
          <span class="quiet">{{ nameOf(queue.matchId, queue.title) }}</span>
          <span class="figure"
            ><template v-if="queue.running"
              >做 {{ queue.running }} 件<template v-if="queue.share !== null"
                >，{{ Math.round(queue.share * 100) }}%</template
              ></template
            ><template v-if="queue.running && queue.waiting">，</template
            ><template v-if="queue.waiting">排隊 {{ queue.waiting }} 件</template></span
          >
        </li>
      </ul>
    </section>

    <section v-if="faults.length">
      <header><h2>沒做成的</h2></header>
      <ul>
        <li v-for="fault in faults" :key="fault.key">
          <UiChip tone="bad" :label="fault.task" />
          <span class="quiet">{{ nameOf(fault.matchId, fault.title) }}，{{ ago(fault.at) }}</span>
          <span class="figure">{{ fault.count }} 球</span>
          <UiButton
            v-if="fault.rallyIds.length"
            variant="ghost"
            :loading="pending === fault.key"
            @click="retry(fault)"
            >再試一次</UiButton
          >
        </li>
      </ul>
    </section>

    <section>
      <header><h2>其他</h2></header>
      <ul>
        <li v-if="room">
          <span>硬碟</span>
          <span class="quiet" :class="{ short: room.short }"
            >還有 {{ sizeText(room.free) }}，全部 {{ sizeText(room.total)
            }}{{ room.short ? '。快滿了，請刪掉不要的場次' : '' }}</span
          >
        </li>
        <li>
          <span>YouTube 帳號</span>
          <span class="quiet">{{ youtube.word.value }}</span>
          <span class="ways">
            <UiButton
              variant="ghost"
              :loading="pending === 'youtube'"
              @click="run('youtube', () => youtube.load(true), '看過了')"
              >再看一次</UiButton
            >
            <UiButton variant="ghost" :href="YOUTUBE_LOGIN" target="_blank" rel="noopener"
              >登入 YouTube</UiButton
            >
          </span>
        </li>
        <li v-if="versions">
          <span>版本</span><span class="quiet">{{ versions }}</span>
        </li>
      </ul>
    </section>

    <RunJoinDialog
      :open="joining"
      :suggested="suggested"
      :again="again"
      @close="joining = false"
      @changed="emit('changed')"
    />
    <UiConfirmDialog
      :open="Boolean(asked)"
      :title="asked?.title ?? ''"
      :message="asked?.message ?? ''"
      :confirm-label="asked?.label ?? ''"
      danger
      @close="asked = null"
      @confirm="confirm"
    />
  </div>
</template>

<style scoped>
.machines {
  display: grid;
  gap: var(--s6);
  padding-top: var(--s4);
}
.machines header {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--line);
  padding-bottom: var(--s2);
}
.machines h2 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
.machines ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.machines li {
  min-height: 52px;
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr) auto auto;
  align-items: center;
  column-gap: var(--s4);
  border-bottom: 1px solid var(--line);
  font-size: var(--text-md);
}
.machines li > :first-child {
  overflow: hidden;
  font-size: var(--text-md);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.quiet {
  color: var(--text-2);
  font-size: var(--text-md);
}
li .quiet {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
li .short {
  color: var(--warn);
}
p.quiet {
  margin: 0;
  padding: var(--s4) 0 0;
}
.figure {
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.ways {
  display: flex;
  grid-column: 3 / -1;
  justify-content: flex-end;
}
.machines__down {
  margin: 0;
  padding-left: var(--s3);
  border-left: 3px solid var(--bad);
  line-height: var(--leading);
}
.machines summary {
  min-height: var(--tap);
  display: flex;
  align-items: center;
  color: var(--text-2);
  font-size: var(--text-md);
  cursor: pointer;
}
.machines details[open] summary {
  color: var(--text);
}
.machines li :deep(.ui-button) {
  padding-inline: 10px;
}
@media (max-width: 900px) {
  .machines li {
    grid-template-columns: 140px minmax(0, 1fr) auto auto;
  }
}
</style>
