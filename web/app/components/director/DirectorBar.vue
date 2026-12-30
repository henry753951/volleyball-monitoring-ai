<script setup lang="ts">
import { ChevronLeft, CircleHelp, Ellipsis, ExternalLink, MonitorUp } from 'lucide-vue-next'
import type { DirectorDesk } from '~/composables/director/useDirectorDesk'

const props = defineProps<{
  matchId: string
  title: string
  back: string
  desk: DirectorDesk
  canOpen: boolean
  /** On a desk the name stands over the list and the tools in the bar below. */
  part?: 'title' | 'tools'
  compact?: boolean
  picking?: boolean
}>()
const emit = defineEmits<{ open: []; raise: []; status: []; backToPreview: [] }>()
const help = defineModel<boolean>('help', { required: true })
const explain = ref(false)
const { link } = props.desk
const menu = ref(false)
/** Loading the big screen again is seen by the audience, so it is asked twice. */
const sure = ref(false)
watch(menu, () => (sure.value = false))

const pages = computed(() =>
  [
    { path: 'live', label: '比賽' },
    { path: 'players', label: '球員' },
    { path: 'stats', label: '統計' },
  ].map(page => ({ ...page, to: `/matches/${props.matchId}/${page.path}` })),
)
const KEYS = [
  ['Enter', '播出下一個，或再播一次'],
  ['空白鍵', '暫停、繼續播出中的影片'],
  ['R', '播出中的影片從頭播'],
  ['Esc', '回到比賽畫面'],
  ['1 – 9、0、-、=', '選其他畫面'],
  ['← →', '前一球、後一球'],
  ['L', '最新一球'],
  ['Q W E T', '轉播、教練、技術、我的'],
  ['S Z', '套用到播出、復原'],
  ['A', 'AI 圖層'],
  ['C B', '3D 小球場、球的軌跡'],
  ['V F', '球速、場地線'],
  ['P N', '球員框、姓名'],
] as const

function reload() {
  if (!sure.value) {
    sure.value = true
    return
  }
  menu.value = false
  emit('open')
}
function raise() {
  menu.value = false
  emit('raise')
}
</script>

<template>
  <component :is="part === 'tools' ? 'div' : 'header'" class="bar" :class="part">
    <template v-if="part !== 'tools'">
      <UiIconButton v-if="picking" label="返回預覽" data-own-enter @click="emit('backToPreview')"
        ><ChevronLeft :size="22"
      /></UiIconButton>
      <UiIconButton v-else label="返回" :to="back"><ChevronLeft :size="22" /></UiIconButton>
      <h1>{{ picking ? '選球與畫面' : title }}</h1>
    </template>
    <template v-if="part !== 'title'">
      <p v-if="link.unanswered.value" class="bar__air warn" role="status">大螢幕沒有回應</p>
      <slot />
      <DirectorPair
        v-if="compact || ['paired', 'away'].includes(link.remote.status.value)"
        :remote="link.remote"
      />
      <UiPopover
        :open="help"
        :side="part ? 'top' : 'bottom'"
        align="end"
        aria-label="說明"
        @update:open="help = $event"
      >
        <template #trigger
          ><UiIconButton label="說明" v-if="!compact" class="bar__keys"
            ><CircleHelp :size="20" /></UiIconButton
        ></template>
        <dl class="keys">
          <div v-for="[key, what] in KEYS" :key="key">
            <dt>{{ what }}</dt>
            <dd>
              <UiKbd>{{ key }}</UiKbd>
            </dd>
          </div>
        </dl>
        <div class="menu why">
          <UiRow button title="AI 怎麼判斷" @click="((help = false), (explain = true))" />
        </div>
      </UiPopover>
      <UiAiExplain v-model:open="explain" bare />
      <UiPopover
        :open="menu"
        :side="part ? 'top' : 'bottom'"
        align="end"
        aria-label="更多"
        @update:open="menu = $event"
      >
        <template #trigger
          ><UiIconButton label="更多"><Ellipsis :size="22" /></UiIconButton
        ></template>
        <nav class="menu" aria-label="開啟比賽頁面">
          <UiRow
            v-if="compact"
            button
            title="效能與網路"
            @click="((menu = false), emit('status'))"
          />
          <small>在新分頁開啟</small>
          <UiRow
            v-for="page in pages"
            :key="page.path"
            :to="page.to"
            :title="page.label"
            target="_blank"
            :chevron="false"
            ><template #trail><ExternalLink :size="16" aria-hidden="true" /></template
          ></UiRow>
        </nav>
        <div v-if="canOpen" class="menu">
          <small>大螢幕</small>
          <template v-if="link.connected.value">
            <UiRow button title="叫到最前面" @click="raise" />
            <UiRow
              button
              :title="sure ? '再按一次就重新載入' : '重新載入'"
              sub="觀眾會看到畫面中斷"
              @click="reload"
            />
          </template>
          <UiRow v-else button title="開啟大螢幕" @click="((menu = false), emit('open'))"
            ><template #trail><MonitorUp :size="18" aria-hidden="true" /></template
          ></UiRow>
        </div>
      </UiPopover>
    </template>
  </component>
</template>

<style scoped>
.bar {
  height: var(--bar);
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--s1);
  padding: 0 var(--side) 0 var(--s1);
}
.bar h1 {
  min-width: 0;
  flex: 1;
  margin: 0;
  overflow: hidden;
  font-size: var(--text-base);
  font-weight: var(--weight-strong);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bar.title {
  height: 48px;
}
.bar.tools {
  height: auto;
  padding: 0 var(--s2) 0 0;
}
.bar__air {
  min-width: 0;
  max-width: 44vw;
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin: 0 var(--s3) 0 0;
  padding: 4px 0;
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--text-md);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bar__air::before {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
  background: var(--line-2);
  content: '';
}
.bar__air.on {
  color: var(--text);
}
.bar__air.on::before {
  background: var(--onair);
}
.bar__air.warn {
  color: var(--warn);
}
.bar__air.warn::before {
  background: var(--warn);
}
/* The keys belong to a keyboard. */
@media (any-pointer: coarse) and (not (any-pointer: fine)) {
  .bar__keys {
    display: none;
  }
}
.keys {
  width: 250px;
  margin: 0;
  padding: var(--s1) var(--s2);
}
.keys div {
  min-height: 34px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
}
.keys dt {
  font-size: var(--text-md);
}
.keys dd {
  margin: 0;
}
.menu {
  width: 230px;
}
.menu + .menu {
  margin-top: var(--s1);
  border-top: 1px solid var(--line);
}
.menu small {
  display: block;
  padding: var(--s3) var(--s4) var(--s1);
  color: var(--text-2);
  font-size: var(--text-xs);
}
.menu :deep(.ui-row) {
  min-height: var(--tap);
  border-radius: var(--r1);
}
.menu :deep(svg) {
  color: var(--text-2);
}
</style>
