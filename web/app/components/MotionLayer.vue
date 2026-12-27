<script setup lang="ts">
import { captions, closeUp } from '~/lib/twin/graphics'
import { useElementSize, useEventListener, usePreferredReducedMotion } from '@vueuse/core'
import { drawMotionFigure } from '~/utils/motionFigure'
import {
  motionEnabled,
  motionFocus,
  motionPerson,
  smoothedPerson,
  monoTrail,
  motionTerm,
  type MotionScope,
  type MotionFrame,
  type MotionMedia,
  type MotionPerson,
} from '~/utils/motionLayers'
const props = defineProps<{
  scope: MotionScope
  runId: string | null
  frame: number
  video: HTMLVideoElement | null
  hits: readonly {
    frame: number
    trackId: number | null
    person?: { jersey: string | null } | null
    side?: 'left' | 'right' | null
    group?: string
    label?: string
  }[]
  focus?: number | null
  color?: string
  kits?: { left: string; right: string }
  scoreCorner?: 'left' | 'right'
  highlight?: { trackId: number; progress: number; impact?: number } | null
  showBall?: boolean
}>()
const opts = useMotionSettings(props.scope)
const emit = defineEmits<{ ready: [frames: MotionFrame[]] }>()
const enabled = computed(() => motionEnabled(opts.value) || !!props.highlight)
const preload = computed(
  () => props.scope !== 'annotation' && opts.value.autoHighlight && !dataSaverActive.value,
)
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const size = useElementSize(canvas)
type Polygons = number[][][]
interface Segments {
  people: Record<string, Polygons>
  parts: Record<string, Record<string, Polygons>>
  net: Polygons
  court: Polygons
  ball: Polygons
}
interface SegmentMedia {
  version: 1
  sha256: string
  runId: string
  frames: Segments[]
}
function useOptionalMedia<T extends MotionMedia | SegmentMedia>(segments: boolean) {
  const media = shallowRef<T | null>(null)
  const status = ref('')
  watch(
    () =>
      (
        segments
          ? enabled.value && !props.highlight && opts.value.masks && opts.value.view === 'video'
          : enabled.value || preload.value
      )
        ? props.runId
        : null,
    async (id, _, clean) => {
      media.value = null
      status.value = ''
      if (!id || !import.meta.client) return
      const abort = new AbortController()
      clean(() => abort.abort())
      const name = segments ? '分割' : '動作'
      status.value = name + '載入中'
      try {
        const url =
          '/api/v1/analysis-runs/' +
          encodeURIComponent(id) +
          '/motion' +
          (segments ? '?layer=segments' : '')
        const response = await fetch(url, { credentials: 'include', signal: abort.signal })
        if (abort.signal.aborted) return
        if (response.status === 404) {
          status.value = '本回合尚無' + name + '資料'
          return
        }
        if (!response.ok) throw new Error('media')
        const data = (await response.json()) as T
        if (abort.signal.aborted) return
        if (
          data.runId !== id ||
          data.version !== 1 ||
          !Array.isArray(data.frames) ||
          !data.frames.length
        )
          throw new Error('format')
        media.value = data
        status.value = ''
      } catch {
        if (!abort.signal.aborted) status.value = name + '暫時讀不到'
      }
    },
    { immediate: true },
  )
  return { media, status }
}
const { media, status } = useOptionalMedia<MotionMedia>(false)
const { media: segments, status: segmentStatus } = useOptionalMedia<SegmentMedia>(true)
watch(media, m => emit('ready', m?.frames ?? []))
const links = [
  [5, 6],
  [5, 7],
  [7, 9],
  [6, 8],
  [8, 10],
  [5, 11],
  [6, 12],
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
] as const
const colors = ['#ffc875', '#57e2bf', '#90bfff', '#ed9cde', '#70cbfd', '#bfadfe']
const info = ref('')
const reduced = usePreferredReducedMotion()
const renderer = shallowRef<typeof import('~/lib/twin/renderer').paintMesh>()
const virtualView = computed(
  () => !!props.highlight || opts.value.view === 'figure' || opts.value.view === 'split',
)
watchEffect(() => {
  if (
    !import.meta.client ||
    !media.value ||
    !(virtualView.value || preload.value) ||
    renderer.value
  )
    return
  void import('~/lib/twin/renderer')
    .then(module => {
      renderer.value = module.paintMesh
    })
    .catch(() => {
      /* Keep Canvas 2D available offline. */
    })
})
const words: Record<string, string> = {
  attack: 'SPIKE',
  serve: 'SERVE',
  block: 'BLOCK',
  set: 'SET',
  receive: 'DIG',
}
function ease(x: number) {
  const t = Math.max(0, Math.min(1, x))
  return t * t * (3 - 2 * t)
}
const hint = computed(() => (props.scope === 'stage' ? '' : status.value || segmentStatus.value))
function paint() {
  const c = canvas.value,
    ctx = c?.getContext('2d')
  if (!c || !ctx) return
  // During a seek the browser can briefly drop to HAVE_METADATA. Hold the
  // previous composite until the camera frame arrives instead of cutting to full 3D.
  if (
    (props.highlight || opts.value.view === 'split') &&
    props.video &&
    (props.video.seeking || props.video.readyState < 2)
  )
    return
  const ratio = Math.min(2, window.devicePixelRatio || 1, 1920 / Math.max(1, size.width.value))
  const w = Math.round(size.width.value * ratio),
    h = Math.round(size.height.value * ratio)
  if (c.width !== w) c.width = w
  if (c.height !== h) c.height = h
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, w, h)
  info.value = ''

  const m = media.value,
    idx = props.frame,
    o = opts.value
  if (!m || !w || !h || !enabled.value || m.runId !== props.runId) return
  const fr = m.frames[idx]
  if (!fr) return
  const id = motionFocus(props.hits, idx, props.highlight?.trackId ?? props.focus)
  const raw = motionPerson(m.frames, idx, id)
  const p = raw && o.smooth ? smoothedPerson(m.frames, idx, raw) : raw
  const tone = props.color ?? '#29b18c'
  const seg = segments.value?.sha256 === m.sha256 ? segments.value.frames[idx] : null
  if (o.info && !props.highlight) {
    const bits = ['團隊預測 ' + motionTerm(fr.group), '球階段 ' + motionTerm(fr.phase)]
    if (p) {
      bits.push(
        '細項 ' + motionTerm(p.detail),
        '大類 ' + motionTerm(p.action) + ' ' + Math.round(p.prob * 100) + '%',
      )
      if (p.skill !== 'none') bits.push('技術 ' + motionTerm(p.skill))
      bits.push(motionTerm(p.body))
      if (p.height !== null) bits.push('離地 ' + Math.round(p.height * 100) + ' cm')
    }
    if (fr.ball && props.showBall !== false) bits.push('Mono 球高 ' + fr.ball[2]?.toFixed(2) + ' m')
    info.value = bits.join('　')
  }
  if (
    props.scope !== 'stage' &&
    (virtualView.value || o.view === 'follow') &&
    (!p || (virtualView.value && (!p.xyz || !p.ground)))
  ) {
    info.value = id === null ? '這段沒有對應的擊球球員，顯示原片' : '這一幀缺少球員資料，顯示原片'
  }
  if (virtualView.value && p?.xyz && p.ground && p.xyz.length >= 17) {
    const hi = props.highlight
    const fx = hi && reduced.value !== 'reduce' ? hi : null
    const split = (!!hi || o.view === 'split') && props.video && props.video.readyState >= 2
    const half = split ? Math.round(w * 0.5) : 0
    const impact = fx?.impact
    const push = fx ? ease(1 - Math.abs(fx.progress * 2 - 1)) : 0
    const hit = props.hits
      .filter(hit => hit.trackId === id)
      .sort((a, b) => Math.abs(a.frame - idx) - Math.abs(b.frame - idx))[0]
    const angle = hi
      ? impact != null
        ? (p.ground[0]! >= 9 ? -1 : 1) * 76 * Math.sin(Math.PI * ease(impact))
        : 0
      : o.angle
    const zoom = hi ? 1 + push * 0.09 : o.zoom ? 1.27 : 1
    ctx.save()
    if (fx) {
      const reveal = ease(Math.min(fx.progress, 1 - fx.progress) * 11)
      ctx.beginPath()
      ctx.rect(0, 0, w * reveal, h)
      ctx.clip()
    }
    if (split && props.video) closeUp(ctx, props.video, half, h, p.box, m.width, m.height, zoom)
    ctx.save()
    ctx.translate(half, 0)
    ctx.beginPath()
    ctx.rect(0, 0, w - half, h)
    ctx.clip()
    drawMotionFigure(ctx, w - half, h, {
      joints: p.xyz,
      ground: p.ground,
      angle,
      zoom,
      skeleton: !hi && o.skeleton,
      projection: !hi && o.projection,
      ball: props.showBall === false ? null : fr.ball,
      trail: props.showBall === false ? [] : monoTrail(m.frames, idx),
      color: (hit?.side && props.kits?.[hit.side]) || tone,
      jersey: hit?.person?.jersey,
      word: words[hit?.group ?? ''],
      impact,
      render: renderer.value,
    })
    ctx.restore()
    captions(ctx, w, h, !!split, angle, p.height, impact, hit?.label, props.scoreCorner)
    ctx.restore()
    return
  }
  const factor = props.scope === 'stage' ? Math.max : Math.min
  let scale = factor(w / m.width, h / m.height),
    dx = (w - m.width * scale) / 2,
    dy = (h - m.height * scale) / 2
  if (o.view === 'follow' && p && props.video && props.video.readyState >= 2) {
    const [l = 0, t = 0, r = 0, b = 0] = p.box
    const z = Math.min(
      o.zoom ? 4 : 2.8,
      Math.max(1.1, (m.height / Math.max(1, b - t)) * (o.zoom ? 0.84 : 0.58)),
    )
    const areaW = m.width * scale,
      areaH = m.height * scale
    const x = Math.max(0, Math.min(m.width - m.width / z, (l + r) * 0.5 - m.width / z / 2))
    const y = Math.max(0, Math.min(m.height - m.height / z, (b + t) * 0.5 - (m.height / z) * 0.57))
    const v = props.video
    ctx.drawImage(
      v,
      (x * v.videoWidth) / m.width,
      (y * v.videoHeight) / m.height,
      v.videoWidth / z,
      v.videoHeight / z,
      dx,
      dy,
      areaW,
      areaH,
    )
    scale *= z
    dx -= x * scale
    dy -= y * scale
  }
  ctx.save()
  ctx.setTransform(scale, 0, 0, scale, dx, dy)
  const unit = Math.max((1.2 * ratio) / scale, 1.35)
  function polygon(paths: Polygons | undefined, color: string, fill: boolean) {
    if (!paths?.length || !ctx) return
    ctx.beginPath()
    for (const path of paths) {
      path.forEach(([x, y], i) => {
        if (i === 0) ctx.moveTo(x!, y!)
        else ctx.lineTo(x!, y!)
      })
      ctx.closePath()
    }
    if (fill) {
      ctx.fillStyle = color
      ctx.fill('evenodd')
    } else {
      ctx.strokeStyle = color
      ctx.lineWidth = unit
      ctx.stroke()
    }
  }
  if (seg && o.masks && o.view === 'video') {
    polygon(seg.court, '#67ebc9a0', false)
    polygon(seg.net, '#a5cfff35', true)
    polygon(seg.ball, '#ffe186', false)
  }
  function person(person: MotionPerson) {
    if (!ctx) return
    const color = person.sourceId === p?.sourceId ? '#ffe58d' : '#7fffe1'
    if (o.masks && seg && o.view === 'video') {
      if (o.parts) {
        for (const [i, path] of Object.entries(seg.parts[person.sourceId] ?? {}))
          polygon(path, (colors[Number(i) - 1] ?? color) + '9c', true)
      } else polygon(seg.people[person.sourceId], color + '52', true)
      polygon(seg.people[person.sourceId], color, false)
    }
    if (o.skeleton) {
      ctx.lineWidth = unit * 1.45
      ctx.strokeStyle = color
      ctx.beginPath()
      for (const [a, b] of links) {
        const from = person.uv[a],
          to = person.uv[b]
        if (!from || !to) continue
        ctx.moveTo(from[0]!, from[1]!)
        ctx.lineTo(to[0]!, to[1]!)
      }
      ctx.stroke()
      for (const [x, y] of person.uv.slice(5)) {
        ctx.beginPath()
        ctx.arc(x!, y!, unit * 1.6, 0, Math.PI * 2)
        ctx.fillStyle = '#10232b'
        ctx.fill()
        ctx.strokeStyle = color
        ctx.lineWidth = unit * 0.8
        ctx.stroke()
      }
    }
    if (o.projection && person.foot) {
      ctx.beginPath()
      ctx.ellipse(person.foot[0]!, person.foot[1]!, unit * 8, unit * 3.3, 0, 0, Math.PI * 2)
      ctx.fillStyle = '#081c2c99'
      ctx.fill()
      ctx.lineWidth = unit * 1.5
      ctx.strokeStyle = color
      ctx.stroke()
    }
  }
  if (o.view === 'video' && o.everyone && props.focus == null) {
    for (const other of fr.people) person(o.smooth ? smoothedPerson(m.frames, idx, other) : other)
  } else if (p) person(p)
  ctx.restore()
}
useEventListener(() => props.video, ['loadeddata', 'seeked'], paint)
watch(
  [
    canvas,
    renderer,
    reduced,
    size.width,
    size.height,
    media,
    segments,
    () => props.frame,
    () => props.highlight,
    () => props.focus,
    () => props.hits,
    () => props.color,
    () => props.kits,
    () => props.scoreCorner,
    () => props.showBall,
    () => props.video,
    () => JSON.stringify(opts.value),
  ],
  paint,
  { flush: 'post' },
)
</script>
<template>
  <div
    v-if="enabled"
    class="motion-layer"
    :data-view="highlight ? 'split' : opts.view"
    :data-impact="highlight?.impact"
    :data-ready="!!media"
    :data-frame="frame"
    :data-renderer="virtualView && renderer ? 'mesh' : undefined"
    aria-hidden="true"
  >
    <canvas ref="canvas" />
    <span v-if="hint || info" class="motion-info" data-copy="text">{{ hint || info }}</span>
  </div>
</template>
<style scoped>
.motion-layer,
.motion-layer canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: hidden;
}
.motion-layer {
  container-type: inline-size;
}
.motion-layer span {
  position: absolute;
  background: rgb(12 16 20 / 86%);
  color: white;
  font-size: clamp(11px, 1.55cqw, 26px);
  line-height: 1.45;
  padding: 0.32em 0.65em;
  border-left: 3px solid #86d9b4;
  max-width: 88%;
  font-variant-numeric: tabular-nums;
}
.motion-info {
  bottom: 4%;
  left: 3%;
}
</style>
