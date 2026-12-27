/** Graphic treatment is confined to the broadcast replay, never used as measurements. */
export function spotlight(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  impact?: number,
  label?: string,
) {
  const field = ctx.createRadialGradient(w * 0.54, h * 0.46, 0, w * 0.56, h * 0.46, h * 0.84)
  const hot = impact != null
  field.addColorStop(0, hot ? '#207a88' : '#235a70')
  field.addColorStop(0.64, hot ? '#0a253e' : '#0e2238')
  field.addColorStop(1, '#060e1b')
  ctx.fillStyle = field
  ctx.fillRect(0, 0, w, h)
  if (!hot) return
  ctx.save()
  ctx.translate(w * 0.54, h * 0.41)
  ctx.rotate(-0.12)
  const size = h / 90
  ctx.fillStyle = '#99fddd38'
  ctx.beginPath()
  for (let j = -46; j < 52; j += 1)
    for (let i = -54; i < 54; i++) {
      const r = Math.max(0, 1 - Math.hypot(i + 24, j + 15) / 32) * 0.43 * size
      if (r < size * 0.08) continue
      ctx.moveTo(size * i + r, size * j)
      ctx.arc(size * i, size * j, r, 0, 2 * Math.PI)
    }
  ctx.fill()
  for (let i = 0; i < 88; i++) {
    ctx.rotate((2 * Math.PI) / 88)
    const near = h * (0.22 + 0.19 * Math.abs(Math.sin(86 * i)) + 0.07 * impact)
    ctx.fillStyle = i % 9 === 0 ? '#ddff6fb5' : '#aefbfc40'
    ctx.beginPath()
    ctx.moveTo(near, 0)
    ctx.lineTo(h, -size * (i % 5 === 0 ? 1.2 : 0.34))
    ctx.lineTo(h, size * 0.2)
    ctx.fill()
  }
  ctx.textAlign = 'center'
  ctx.font = 'italic 1000 ' + h * 0.21 + 'px Arial,sans-serif'
  const word = label || 'REPLAY'
  ctx.fillStyle = '#07162e'
  ctx.fillText(word, -w * 0.04, h * 0.037, w * 0.94)
  ctx.fillStyle = '#ddff70'
  ctx.fillText(word, -w * 0.044, h * 0.025, w * 0.94)
  ctx.strokeStyle = '#eaff9277'
  ctx.lineWidth = h * 0.002
  ctx.strokeText(word, -w * 0.044, h * 0.197, w * 0.94)
  ctx.restore()
}

export function closeUp(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  w: number,
  h: number,
  box: number[],
  width: number,
  height: number,
  zoom: number,
) {
  const [l, t, r, b] = box as [number, number, number, number]
  const sh = Math.min(height, (width * h) / w, Math.max(height * 0.25, (b - t) * 1.55) / zoom)
  const sw = (sh * w) / h
  const x = Math.max(0, Math.min(width - sw, (l + r) * 0.5 - sw * 0.5))
  const y = Math.max(0, Math.min(height - sh, (b + t) * 0.5 - sh * 0.54))
  const rx = video.videoWidth / width,
    ry = video.videoHeight / height
  ctx.drawImage(video, x * rx, y * ry, sw * rx, sh * ry, 0, 0, w, h)
  const gradient = ctx.createLinearGradient(0, 0, 0, h)
  gradient.addColorStop(0, '#0008178c')
  gradient.addColorStop(0.18, '#00081700')
  gradient.addColorStop(0.75, '#00081700')
  gradient.addColorStop(1, '#00081799')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, w, h)
}

export function captions(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  split: boolean,
  angle: number,
  height: number | null,
  impact?: number,
  tag?: string,
  scoreCorner?: 'left' | 'right',
) {
  const unit = Math.min(h / 640, w / 900)
  ctx.save()
  ctx.scale(unit, unit)
  const right = w / unit,
    bottom = h / unit - (scoreCorner ? 44 : 0)
  const titleEdge = scoreCorner === 'right' ? right / 2 + 28 : right - 28
  ctx.font = 'bold 18px sans-serif'
  ctx.textAlign = scoreCorner === 'right' ? 'left' : 'right'
  ctx.fillStyle = '#c5e9ef'
  ctx.fillText('DIGITAL TWIN', titleEdge, 44)
  ctx.fillStyle = '#83f8da'
  ctx.font = 'bold 16px sans-serif'
  ctx.fillText('虛擬重建   /   ' + (angle === 0 ? '正側' : Math.round(angle) + '°'), titleEdge, 70)
  if (split) {
    ctx.fillStyle = '#abffe3'
    ctx.fillRect(right / 2 - 1, 0, 2, h / unit)
    if (scoreCorner !== 'left') {
      ctx.fillRect(28, 30, 5, 21)
      ctx.fillStyle = '#fff'
      ctx.textAlign = 'left'
      ctx.font = 'bold 20px sans-serif'
      ctx.fillText('真人特寫', 45, 48)
    }
    ctx.textAlign = 'left'
    if (impact != null && tag) {
      ctx.save()
      ctx.translate(38, bottom - 48)
      ctx.transform(1, -0.055, -0.14, 1, 0, 0)
      ctx.font = '1000 62px sans-serif'
      ctx.lineWidth = 10
      ctx.strokeStyle = '#06192c'
      ctx.strokeText(tag, 0, 0)
      ctx.fillStyle = '#0d948f'
      ctx.fillText(tag, -4, -4)
      ctx.fillStyle = '#e6ff73'
      ctx.fillText(tag, -7, -7)
      ctx.restore()
    }
  }
  if (height != null && height > 0.05) {
    ctx.textAlign = 'right'
    ctx.fillStyle = '#c1dbdf'
    ctx.font = 'bold 16px sans-serif'
    ctx.fillText('估計離地', right - 28, bottom - 68)
    ctx.fillStyle = '#f6fffe'
    ctx.font = 'italic bold 33px sans-serif'
    ctx.fillText(Math.round(height * 100) + ' cm', right - 28, bottom - 28)
  }
  ctx.restore()
}
