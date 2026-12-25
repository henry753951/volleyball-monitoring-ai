/**
 * Paints what lies on the picture in front of the audience onto a small copy of it: the drawings
 * of the AI, the court in the corner and every text marked with `data-copy`.
 */
export function copyGraphics(
  context: CanvasRenderingContext2D,
  host: HTMLElement | null,
  width: number,
  height: number,
) {
  const frame = host?.getBoundingClientRect()
  if (!host || !frame?.width || !frame.height) return
  const scale = { x: width / frame.width, y: height / frame.height }
  const place = (element: Element) => {
    const box = element.getBoundingClientRect()
    return {
      x: (box.left - frame.left) * scale.x,
      y: (box.top - frame.top) * scale.y,
      width: box.width * scale.x,
      height: box.height * scale.y,
    }
  }
  for (const element of host.querySelectorAll<HTMLElement>('video, canvas, [data-copy]')) {
    if (element.closest('.waiting')) continue
    const box = place(element)
    if (box.width < 1 || box.height < 1) continue
    if (element instanceof HTMLVideoElement) {
      if (element.readyState >= 2) context.drawImage(element, box.x, box.y, box.width, box.height)
      continue
    }
    if (element instanceof HTMLCanvasElement) {
      if (!element.classList.contains('off') && element.width)
        context.drawImage(element, box.x, box.y, box.width, box.height)
      continue
    }
    const style = getComputedStyle(element)
    context.globalAlpha = Number(style.opacity) || 0
    if (element.dataset.copy === 'box') {
      context.fillStyle = style.backgroundColor
      context.fillRect(box.x, box.y, box.width, box.height)
    } else {
      // The transform of the whole screen is in the box, but not in the size of the font.
      const zoom = box.height / (element.offsetHeight || 1)
      context.fillStyle = style.color
      context.font = `${style.fontWeight} ${Number.parseFloat(style.fontSize) * zoom}px ${style.fontFamily}`
      context.textBaseline = 'middle'
      context.textAlign = 'left'
      context.fillText(element.textContent ?? '', box.x, box.y + box.height / 2, box.width + 2)
    }
    context.globalAlpha = 1
  }
}
