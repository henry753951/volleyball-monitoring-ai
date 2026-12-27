import { useElementSize } from '@vueuse/core'
import { computed, onScopeDispose, ref, type CSSProperties, type Ref } from 'vue'

const aspect = 16 / 9
const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value))

/** Keep the window inside the actual video, even after rotating the device. */
export function useTwinWindow(hostRef: Ref<HTMLElement | null>) {
  const { width, height } = useElementSize(hostRef)
  // Positions are fractions of the available travel, so an edge stays anchored.
  const placement = ref({ x: 1, y: 0, fraction: 0.34 })
  const bounds = computed(() => {
    const max = Math.min(width.value, height.value * aspect)
    const min = Math.min(215, max)
    const pad = Math.min(10, (max - min) / (2 * aspect))
    return { min, max: Math.min(width.value - 2 * pad, (height.value - 2 * pad) * aspect), pad }
  })
  function geometry(fraction: number) {
    const { min, max, pad } = bounds.value
    const w = Math.max(min, Math.min(max, width.value * fraction))
    const h = w / aspect
    return {
      w,
      h,
      pad,
      dx: Math.max(0, width.value - w - 2 * pad),
      dy: Math.max(0, height.value - h - 2 * pad),
    }
  }
  const box = computed(() => {
    const { x, y, fraction } = placement.value
    const { w, h, pad, dx, dy } = geometry(fraction)
    return { w, h, left: pad + dx * x, top: pad + dy * y }
  })
  const style = computed<CSSProperties>(() => ({
    position: 'absolute',
    left: box.value.left + 'px',
    top: box.value.top + 'px',
    width: box.value.w + 'px',
    height: box.value.h + 'px',
  }))

  let stop: (() => void) | undefined
  function begin(e: PointerEvent, resize: boolean) {
    const target = e.currentTarget
    if (
      stop ||
      e.button !== 0 ||
      !(target instanceof HTMLElement) ||
      !hostRef.value ||
      !width.value ||
      !height.value
    )
      return
    e.preventDefault()
    e.stopPropagation()
    const start = box.value
    const original = placement.value
    const rect = hostRef.value.getBoundingClientRect()
    const scaleX = rect.width ? width.value / rect.width : 1
    const scaleY = rect.height ? height.value / rect.height : 1
    const id = e.pointerId
    const move = (event: PointerEvent) => {
      if (event.pointerId !== id || !width.value || !height.value) return
      const x = (event.clientX - e.clientX) * scaleX
      const y = (event.clientY - e.clientY) * scaleY
      const change = Math.abs(x) >= Math.abs(y) ? x : y * aspect
      const { w, dx, dy, pad } = geometry(
        resize ? (start.w + change) / width.value : original.fraction,
      )
      placement.value = {
        x: dx ? clamp(start.left - pad + (resize ? 0 : x), dx) / dx : original.x,
        y: dy ? clamp(start.top - pad + (resize ? 0 : y), dy) / dy : original.y,
        fraction: resize ? w / width.value : original.fraction,
      }
    }
    const finish = (event: PointerEvent) => {
      if (event.pointerId === id) stop?.()
    }
    target.setPointerCapture?.(id)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    target.addEventListener('lostpointercapture', finish)
    stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      target.removeEventListener('lostpointercapture', finish)
      if (target.hasPointerCapture?.(id)) target.releasePointerCapture(id)
      stop = undefined
    }
  }
  onScopeDispose(() => stop?.())
  return {
    style,
    box,
    startMove: (e: PointerEvent) => begin(e, false),
    startResize: (e: PointerEvent) => begin(e, true),
    reset() {
      stop?.()
      placement.value = { x: 1, y: 0, fraction: 0.34 }
    },
  }
}
