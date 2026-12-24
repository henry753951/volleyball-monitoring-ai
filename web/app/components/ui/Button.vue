<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'

defineOptions({ inheritAttrs: false })

/**
 * `default`, `outline`, `destructive` and `size="icon"` are the names the desktop tools use;
 * new code uses `primary`, `secondary`, `ghost`, `danger`, `link` and UiIconButton.
 */
const props = withDefaults(
  defineProps<{
    variant?:
      | 'primary'
      | 'secondary'
      | 'ghost'
      | 'danger'
      | 'link'
      | 'default'
      | 'outline'
      | 'destructive'
    /** md 44px (36px in the desktop tools), lg 48px, sm 32px for desktop tools only. */
    size?: 'md' | 'lg' | 'sm' | 'default' | 'icon' | 'icon-lg' | 'icon-sm'
    type?: 'button' | 'submit' | 'reset'
    disabled?: boolean
    /** Keeps the width and blocks a second press. */
    loading?: boolean
    /** Fills the width it is given. */
    block?: boolean
    to?: RouteLocationRaw
    replace?: boolean
    href?: string
  }>(),
  {
    variant: 'primary',
    size: 'md',
    type: 'button',
    disabled: false,
    loading: false,
    block: false,
    replace: false,
  },
)

const VARIANT: Record<string, string> = { default: 'primary', destructive: 'danger' }
const off = computed(() => props.disabled || props.loading)
const classes = computed(() => [
  'ui-button',
  `ui-button--${VARIANT[props.variant] ?? props.variant}`,
  `ui-button--${props.size === 'default' ? 'md' : props.size}`,
  { 'is-loading': props.loading, 'is-off': off.value, 'ui-button--block': props.block },
])
</script>

<template>
  <RouterLink
    v-if="to && !off"
    v-bind="$attrs"
    :to="to"
    :replace="replace"
    :class="classes"
    draggable="false"
    ><slot
  /></RouterLink>
  <a v-else-if="href && !off" v-bind="$attrs" :href="href" :class="classes" draggable="false"
    ><slot
  /></a>
  <button
    v-else
    v-bind="$attrs"
    :type="props.type"
    :disabled="off"
    :aria-busy="loading || undefined"
    :class="classes"
  >
    <slot />
    <span v-if="loading" class="ui-button__wait" aria-hidden="true" />
  </button>
</template>

<style scoped>
.ui-button {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-width: 0;
  min-height: var(--control);
  padding: 0.5rem var(--control-pad);
  border: 1px solid transparent;
  border-radius: var(--control-radius);
  background: var(--fill);
  color: var(--on-fill);
  font: inherit;
  font-size: var(--control-text);
  font-weight: var(--control-weight);
  line-height: 1;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--t-fast) ease-out,
    color var(--t-fast) ease-out,
    border-color var(--t-fast) ease-out,
    transform var(--t-press) ease-out;
}
.ui-button :deep(svg) {
  flex: none;
}
.ui-button:active:not(.is-off) {
  transform: scale(0.98);
}
.ui-button.is-off {
  opacity: 0.42;
  cursor: not-allowed;
}
.ui-button--secondary {
  background: var(--surface-2);
  color: var(--text);
}
.ui-button--ghost {
  background: transparent;
  color: var(--text-2);
}
.ui-button--outline {
  border-color: var(--line-2);
  background: transparent;
  color: var(--text);
}
.ui-button--danger {
  background: var(--danger);
  color: #fff;
}
.ui-button--link {
  min-height: auto;
  padding: 0;
  background: transparent;
  color: var(--text);
  text-decoration: underline;
  text-decoration-color: var(--line-2);
  text-underline-offset: 4px;
}
/* A tap must not leave a hover colour behind on an iPad. */
@media (hover: hover) {
  .ui-button--primary:hover:not(.is-off) {
    background: var(--fill-hover);
  }
  .ui-button--secondary:hover:not(.is-off) {
    background: var(--surface-3);
  }
  .ui-button--ghost:hover:not(.is-off),
  .ui-button--outline:hover:not(.is-off) {
    background: var(--hover);
    color: var(--text);
  }
  .ui-button--danger:hover:not(.is-off) {
    background: var(--danger-hover);
  }
  .ui-button--link:hover:not(.is-off) {
    text-decoration-color: currentColor;
  }
}
.ui-button--lg {
  min-height: var(--tap-lg);
  padding-inline: 20px;
  font-size: var(--text-base);
}
.ui-button--sm {
  min-height: var(--control-sm);
  padding: 0.375rem 0.75rem;
  font-size: var(--control-text-sm);
}
.ui-button--icon {
  width: var(--control);
  flex: none;
  padding: 0;
}
.ui-button--icon-lg {
  width: var(--tap-lg);
  min-height: var(--tap-lg);
  flex: none;
  padding: 0;
}
.ui-button--icon-sm {
  width: var(--control-sm);
  min-height: var(--control-sm);
  flex: none;
  padding: 0;
}
.ui-button--block {
  width: 100%;
}
.ui-button.is-loading {
  opacity: 0.8;
  cursor: progress;
}
.ui-button.is-loading > :deep(:not(.ui-button__wait)) {
  opacity: 0.35;
}
.ui-button__wait {
  width: 14px;
  height: 14px;
  flex: none;
  border: 2px solid currentColor;
  border-top-color: transparent;
  border-radius: 50%;
  animation: ui-button-wait 0.8s linear infinite;
}
@keyframes ui-button-wait {
  to {
    transform: rotate(1turn);
  }
}
@media (prefers-reduced-motion: reduce) {
  .ui-button__wait {
    animation-duration: 4s;
  }
}
</style>
