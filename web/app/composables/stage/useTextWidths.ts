import type { TextWidths } from '~/utils/stage/stageText'

const SAMPLE_PX = 100

/** Measures a text in the stage typeface, again once the font has arrived. */
export function useTextWidths(text: () => string, weight = 850) {
  const widths = ref<TextWidths>({ narrow: 0.5 * text().length, wide: 0.8 * text().length })
  let probe: HTMLSpanElement | null = null
  function measure() {
    if (!probe) return
    probe.textContent = text()
    const at = (stretch: number) => {
      probe!.style.fontStretch = `${stretch}%`
      return probe!.getBoundingClientRect().width / SAMPLE_PX
    }
    widths.value = { narrow: at(62) || 0.01, wide: at(125) || 0.01 }
  }
  onMounted(async () => {
    probe = document.createElement('span')
    probe.setAttribute('aria-hidden', 'true')
    probe.className = 'stage-type'
    probe.style.cssText = `position:fixed;top:0;left:0;visibility:hidden;white-space:pre;font-size:${SAMPLE_PX}px;font-weight:${weight}`
    document.body.append(probe)
    measure()
    await document.fonts.load(`${weight} 100px 'Archivo Variable'`, text()).catch(() => undefined)
    measure()
  })
  watch(text, measure)
  onBeforeUnmount(() => probe?.remove())
  return widths
}
