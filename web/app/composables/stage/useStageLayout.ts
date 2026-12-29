import { useResizeObserver } from '@vueuse/core'
import {
  computed,
  inject,
  onBeforeUnmount,
  provide,
  shallowReactive,
  useId,
  type InjectionKey,
  type ComputedRef,
} from 'vue'
import type { Rect } from '~/utils/stage/quietPlace'
import { placeStage, type Placed, type StageBlock, type StagePart } from '~/utils/stage/stageLayout'

interface StageLayout {
  parts: Map<string, StagePart>
  blocks: Map<string, StageBlock>
  placed: ComputedRef<Map<string, Placed>>
}
const LAYOUT: InjectionKey<StageLayout> = Symbol('stage-layout')
const SCOPE: InjectionKey<readonly string[]> = Symbol('stage-scope')

/** One screen. Everything in it that asks for a place finds one that is free. */
export function provideStageLayout() {
  const parts = shallowReactive(new Map<string, StagePart>())
  const blocks = shallowReactive(new Map<string, StageBlock>())
  const placed = computed(() => placeStage([...parts.values()], [...blocks.values()]))
  const layout = { parts, blocks, placed }
  provide(LAYOUT, layout)
  provide(SCOPE, [])
  return {
    ...layout,
    block: (id: string, rect: Rect | null) =>
      rect ? blocks.set(id, { id, scope: [], rect }) : blocks.delete(id),
  }
}
/** One of several pictures that lie over each other. */
export function provideStageScope() {
  provide(SCOPE, [...inject(SCOPE, []), useId() ?? ''])
}
export function useStageLayout() {
  const layout = inject(LAYOUT, null)
  const scope = inject(SCOPE, [])
  const own = new Set<string>()
  const drop = (id: string) => {
    own.delete(id)
    layout?.parts.delete(id)
    layout?.blocks.delete(id)
  }
  onBeforeUnmount(() => own.forEach(drop))
  return {
    layout,
    scope,
    /** Something that stands where it stands. */
    block(id: string, rect: Rect | null) {
      if (!rect) return drop(id)
      own.add(id)
      layout?.blocks.set(id, { id, scope, rect })
    },
    part(id: string, part: Omit<StagePart, 'id' | 'scope'> | null) {
      if (!part) return drop(id)
      own.add(id)
      layout?.parts.set(id, { ...part, id, scope })
    },
    /** What a word that looks for a free place has to keep clear of. */
    taken(): Rect[] {
      if (!layout) return []
      const seen = (other: readonly string[]) => other.every((id, index) => id === scope[index])
      return [
        ...[...layout.blocks.values()].filter(item => seen(item.scope)).map(item => item.rect),
        ...[...layout.parts.values()]
          .filter(item => seen(item.scope))
          .flatMap(item => layout.placed.value.get(item.id) ?? []),
      ]
    },
  }
}
export { useResizeObserver as useStageSize }
