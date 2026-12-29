<script setup lang="ts">
import { X } from 'lucide-vue-next'
import type { DataSaverMode } from '~/composables/app/useDataSaver'
import type { DirectorDesk } from '~/composables/director/useDirectorDesk'
import type { DirectorStatusState } from '~/composables/director/useDirectorStatus'
import {
  UNKNOWN,
  clipText,
  showAge,
  showCount,
  showMbps,
  showMs,
  showDurationSeconds,
  showTime,
  showShare,
} from '~/utils/director/directorStatus'

const props = defineProps<{ desk: DirectorDesk; status: DirectorStatusState }>()
const emit = defineEmits<{ close: [] }>()
const { link } = props.desk
const { net, health, speed, fpsHistory, speedHistory, clip, jobs, backlog } = props.status
const saver = useDataSaver()
const SAVER = [
  { value: 'auto', label: '自動' },
  { value: 'on', label: '開' },
  { value: 'off', label: '關' },
]
const saverMode = computed({
  get: () => saver.mode.value as string,
  set: value => saver.setMode(value as DataSaverMode),
})
const LEVELS = { good: '良好', slow: '較慢', bad: '很差', offline: '沒有連線' } as const
const SOCKETS = { open: '已連上', connecting: '連線中', closed: '中斷' } as const
const SHOWN_JOBS = 4

type Row = [label: string, value: string, warn?: boolean]
const stageRows = computed<Row[]>(() => {
  const now = health.value
  return [
    ['掉格（5 秒內）', showCount(now?.dropped)],
    ['卡頓（5 秒內）', showCount(now?.late)],
    ['畫面大小', now ? `${now.size.width} × ${now.size.height}` : UNKNOWN],
    ['全螢幕', now ? (now.fullscreen ? '是' : '否') : UNKNOWN],
    [
      '回應時間',
      link.unanswered.value ? '沒有回應' : showMs(link.answerMs.value),
      link.unanswered.value,
    ],
  ]
})
const pictureRows = computed<Row[]>(() => [
  ...(health.value?.liveDelayS
    ? ([
        ['畫面收到的時間', showTime(health.value.liveShownAt)],
        [
          '傳輸與處理',
          showDurationSeconds(health.value.liveDelayS - (health.value.liveBufferS ?? Number.NaN)),
        ],
        ['播放緩衝', showDurationSeconds(health.value.liveBufferS)],
        ['總延遲', showDurationSeconds(health.value.liveDelayS)],
      ] satisfies Row[])
    : ([['緩衝', showDurationSeconds(health.value?.bufferS)]] satisfies Row[])),
  ['影片流量', showMbps(health.value?.bitrateKbps)],
])
const netRows = computed<Row[]>(() => [
  ['狀況', LEVELS[net.level.value], net.level.value !== 'good'],
  ['來回時間', showMs(net.rttMs.value)],
  ['資料更新', showAge(net.dataAgeMs.value)],
  ['即時通知', SOCKETS[net.socket.value]],
])
const clipRows = computed<Row[]>(() => [
  [
    '下一段',
    clip.value.state === 'none' ? '不用載入' : clipText(clip.value),
    clip.value.state === 'failed',
  ],
  ['已存在這台電腦', `${clipQueue.ready} 段`],
  ['下載中', `${clipQueue.loading} 段`],
  ['排隊', `${clipQueue.waiting} 段`],
  ['下載速度', clipQueue.loading ? showMbps((clipQueue.bytesPerSecond * 8) / 1_000) : UNKNOWN],
])
const groups = computed(() => [
  { title: '大螢幕', rows: stageRows.value },
  { title: '網路', rows: netRows.value },
  { title: '片段', rows: clipRows.value },
])
</script>

<template>
  <aside class="panel" aria-label="效能與網路">
    <section v-for="(group, index) in groups" :key="group.title">
      <h2>{{ group.title }}</h2>
      <div v-if="index === 0" class="trend">
        <p>
          流暢度<b>{{ showCount(health?.fps) }} fps</b>
        </p>
        <DirectorTrend :values="fpsHistory" :top="66" label="最近一分鐘的流暢度" />
      </div>
      <div v-else-if="index === 1" class="trend">
        <p>
          下載速度<b>{{ showMbps(speed) }}</b>
        </p>
        <DirectorTrend :values="speedHistory" label="最近一分鐘的下載速度" />
      </div>
      <dl>
        <div v-for="[label, value, warn] in group.rows" :key="label" :class="{ warn }">
          <dt>{{ label }}</dt>
          <dd>{{ value }}</dd>
        </div>
      </dl>
      <template v-if="index === 0">
        <h2>播出中的畫面</h2>
        <p v-if="health?.liveDelayS" class="note">
          從伺服器收到畫面開始算，不含攝影機傳到伺服器的時間。
        </p>
        <dl>
          <div v-for="[label, value] in pictureRows" :key="label">
            <dt>{{ label }}</dt>
            <dd>{{ value }}</dd>
          </div>
        </dl>
      </template>
      <template v-else-if="index === 1">
        <h2>省流量</h2>
        <UiTabs v-model="saverMode" as="filter" fill :options="SAVER" aria-label="省流量" />
        <p class="note">
          {{ saver.active.value ? '只先載下一段，資料更新較慢。' : '會先載好最新的片段。' }}
        </p>
      </template>
      <template v-else>
        <h2>分析</h2>
        <dl v-if="backlog">
          <div>
            <dt>AI 分析落後</dt>
            <dd>{{ backlog.behindS === null ? UNKNOWN : `${backlog.behindS} 秒` }}</dd>
          </div>
          <div>
            <dt>還沒算完</dt>
            <dd>{{ backlog.rallies }} 球</dd>
          </div>
        </dl>
        <dl v-if="jobs.length">
          <div
            v-for="job in jobs.slice(0, SHOWN_JOBS)"
            :key="job.rallyId"
            :class="{ warn: job.failed }"
          >
            <dt>{{ job.label }}</dt>
            <dd>
              {{ job.state
              }}<template v-if="job.progress !== null && !job.failed">
                {{ showShare(job.progress) }}</template
              >
            </dd>
          </div>
          <div v-if="jobs.length > SHOWN_JOBS">
            <dt>其他</dt>
            <dd>{{ jobs.length - SHOWN_JOBS }} 段</dd>
          </div>
        </dl>
        <p v-else class="note">沒有回合在排隊。</p>
      </template>
    </section>
    <UiIconButton class="panel__close" label="關閉" @click="emit('close')"
      ><X :size="20"
    /></UiIconButton>
  </aside>
</template>

<style scoped>
.panel {
  position: absolute;
  z-index: var(--z-sticky);
  right: var(--side);
  bottom: 0;
  max-height: 100%;
  width: min(860px, calc(100% - var(--side) * 2));
  box-sizing: border-box;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--s5);
  overflow: hidden auto;
  overscroll-behavior: contain;
  padding: var(--s3) 52px var(--s3) var(--s4);
  border: 1px solid var(--line-2);
  border-bottom: 0;
  border-radius: var(--r3) var(--r3) 0 0;
  background: var(--float);
  box-shadow: var(--lift-2);
}
.panel__close {
  position: absolute;
  top: var(--s1);
  right: var(--s1);
}
h2 {
  margin: 0 0 var(--s1);
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
}
dl + h2,
.note + h2 {
  margin-top: var(--s3);
}
dl {
  margin: 0;
}
dl div,
.trend p {
  min-height: 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  margin: 0;
  font-size: var(--text-sm);
}
dt,
.trend p,
.note {
  color: var(--text-2);
}
dd,
.trend b {
  margin: 0;
  color: var(--text);
  font-variant-numeric: tabular-nums;
  font-weight: var(--weight);
  text-align: right;
}
.warn dd {
  color: var(--warn);
}
.note {
  margin: var(--s1) 0 0;
  font-size: var(--text-xs);
}
</style>
