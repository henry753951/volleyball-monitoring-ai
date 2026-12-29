import { getCurrentInstance, onMounted, onUnmounted, readonly, ref } from 'vue'
import { netHealth, netLevel, type NetLevel, type NetSocketState } from '~/lib/app/netHealth'

const online = ref(true)
const socket = ref<NetSocketState>('connecting')
const rttMs = ref<number | null>(null)
const downKbps = ref<number | null>(null)
const dataAgeMs = ref<number | null>(null)
const failures = ref(0)
const level = ref<NetLevel>('good')
let readers = 0
let timer: ReturnType<typeof setInterval> | undefined
let stop: (() => void) | undefined

function update() {
  const now = Date.now()
  const value = netHealth.snapshot()
  online.value = value.online
  socket.value = value.socket
  rttMs.value = value.rttMs
  downKbps.value = value.downKbps
  failures.value = value.failures
  dataAgeMs.value =
    value.dataAt === null ? null : Math.max(0, Math.floor((now - value.dataAt) / 1_000) * 1_000)
  level.value = netLevel(value, now)
}

/** The state of the line, measured from the page's own traffic. `dataAgeMs` moves once a second. */
export function useNetHealth() {
  if (getCurrentInstance()) {
    onMounted(() => {
      readers += 1
      if (readers === 1) {
        stop = netHealth.subscribe(update)
        timer = setInterval(update, 1_000)
      }
      update()
    })
    onUnmounted(() => {
      readers -= 1
      if (readers) return
      stop?.()
      clearInterval(timer)
    })
  }
  return {
    online: readonly(online),
    socket: readonly(socket),
    rttMs: readonly(rttMs),
    downKbps: readonly(downKbps),
    dataAgeMs: readonly(dataAgeMs),
    failures: readonly(failures),
    level: readonly(level),
  }
}
