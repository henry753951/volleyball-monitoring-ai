import {
  onBeforeUnmount,
  onMounted,
  readonly,
  ref,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from 'vue'
import { stageChannelName, type StageMessage } from '~/lib/stage/stageLink'

const SILENT_AFTER_MS = 3_500

/** Whether the big screen of this match runs on this computer. It only listens, never sends. */
export function useStageRunning(matchId: MaybeRefOrGetter<string>) {
  const running = ref(false)
  let channel: BroadcastChannel | null = null
  let silence: ReturnType<typeof setTimeout> | undefined

  function stop() {
    clearTimeout(silence)
    channel?.close()
    channel = null
    running.value = false
  }
  function receive(event: MessageEvent<StageMessage>) {
    if (event.data?.type === 'bye') {
      clearTimeout(silence)
      running.value = false
      return
    }
    if (event.data?.type !== 'alive') return
    running.value = true
    clearTimeout(silence)
    silence = setTimeout(() => (running.value = false), SILENT_AFTER_MS)
  }
  onMounted(() =>
    watch(
      () => toValue(matchId),
      id => {
        stop()
        if (!id || typeof BroadcastChannel === 'undefined') return
        channel = new BroadcastChannel(stageChannelName(id))
        channel.addEventListener('message', receive)
      },
      { immediate: true },
    ),
  )
  onBeforeUnmount(stop)
  return readonly(running)
}
