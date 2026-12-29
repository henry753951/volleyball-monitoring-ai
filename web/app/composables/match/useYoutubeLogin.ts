import { computed, onMounted, shallowRef, ref } from 'vue'
import { createMediaSourceClient, type YoutubeAuthStatus } from '~/lib/media/mediaSourceClient'

export const YOUTUBE_LOGIN = '/youtube-browser/'

/** YouTube gives some films only to somebody who is logged in. */
export function useYoutubeLogin() {
  const status = shallowRef<YoutubeAuthStatus | null>(null)
  const failed = ref(false)
  async function load(fresh = false) {
    const client = createMediaSourceClient()
    try {
      status.value = await (fresh ? client.refreshYoutubeAuth() : client.youtubeAuthStatus())
      failed.value = false
    } catch (cause) {
      console.warn('[youtube]', cause)
      failed.value = true
      if (fresh) throw cause
    }
  }
  onMounted(() => void load())
  const ready = computed(
    () => status.value?.sessionState !== 'login_required' && Boolean(status.value?.cookieAvailable),
  )
  return {
    load,
    /** False only when the server said so. */
    missing: computed(() => status.value !== null && !ready.value),
    word: computed(() => {
      if (failed.value) return '現在讀不到'
      if (!status.value) return ''
      return ready.value ? '已登入，可以讀影片' : '還沒登入，有些影片會讀不到'
    }),
  }
}
