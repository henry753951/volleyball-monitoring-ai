export const OVERLAY_PREFERENCES_STORAGE_KEY = 'volleyball.overlay.preferences.v2'

/** What is drawn on the video of the marking page. */
export interface OverlayLayers {
  /** The way of the ball. */
  ball: boolean
  /** Whoever plays the ball. */
  hitter: boolean
  everyone: boolean
  /** The court as the AI found it. */
  lines: boolean
}
export const OVERLAY_LAYERS: ReadonlyArray<{ key: keyof OverlayLayers; label: string }> = [
  { key: 'ball', label: '球的路線' },
  { key: 'hitter', label: '打球的人' },
  { key: 'everyone', label: '其他球員的框' },
  { key: 'lines', label: '球場線' },
]
export const DEFAULT_OVERLAY_LAYERS: OverlayLayers = {
  ball: true,
  hitter: true,
  everyone: false,
  lines: false,
}

export interface OverlayPreferences {
  enabled: boolean
  layers: OverlayLayers
}
export const defaultOverlayPreferences = (): OverlayPreferences => ({
  enabled: true,
  layers: { ...DEFAULT_OVERLAY_LAYERS },
})

export function readOverlayPreferences(): OverlayPreferences {
  const found = defaultOverlayPreferences()
  if (typeof localStorage === 'undefined') return found
  try {
    const kept = JSON.parse(localStorage.getItem(OVERLAY_PREFERENCES_STORAGE_KEY) ?? 'null')
    if (typeof kept?.enabled === 'boolean') found.enabled = kept.enabled
    for (const { key } of OVERLAY_LAYERS)
      if (typeof kept?.layers?.[key] === 'boolean') found.layers[key] = kept.layers[key]
  } catch {
    // Something else wrote there: the usual ones.
  }
  return found
}

export function writeOverlayPreferences(preferences: OverlayPreferences) {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(OVERLAY_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences))
  } catch {
    // Display preferences must never block annotation or replay.
  }
}
