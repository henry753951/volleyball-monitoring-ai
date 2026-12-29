interface ScreenArea {
  availHeight: number
  availLeft: number
  availTop: number
  availWidth: number
}
interface ScreenDetails {
  currentScreen: ScreenArea
  screens: ScreenArea[]
}

/** Opens the big screen on a second display when the browser can tell where that is. */
export async function openStageWindow(url: string): Promise<boolean> {
  let area: ScreenArea | null = null
  const details = (window as Window & { getScreenDetails?: () => Promise<ScreenDetails> })
    .getScreenDetails
  if (details && (screen as Screen & { isExtended?: boolean }).isExtended) {
    try {
      const { currentScreen, screens } = await details.call(window)
      area = screens.find(item => item !== currentScreen) ?? null
    } catch {
      // Without the permission the window opens here and is dragged over by hand.
    }
  }
  const features = area
    ? `popup,left=${area.availLeft},top=${area.availTop},width=${area.availWidth},height=${area.availHeight}`
    : 'popup,width=1280,height=720'
  return window.open(url, 'vollyai-stage', features) !== null
}

/**
 * Brings the big screen to the front without loading it again: the audience may be watching. Only
 * the window that opened it can do so; from another one the browser answers with a new empty window.
 */
export function raiseStageWindow(): boolean {
  const opened = window.open('', 'vollyai-stage')
  if (!opened) return false
  try {
    if (opened.location.href === 'about:blank') {
      opened.close()
      return false
    }
  } catch {
    return false
  }
  opened.focus()
  return true
}
