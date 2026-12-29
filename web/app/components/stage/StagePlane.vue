<script setup lang="ts">
/**
 * The colour of a team as a surface: its own name in large letters drifts through it, one leaning
 * band crosses it, and a light runs over it once when it arrives. No gradients.
 * The side is no class: the boards have rules for `.away` that would reach in here.
 */
defineProps<{ name: string; side: 'home' | 'away'; low?: boolean }>()
</script>

<template>
  <span class="plane" :class="{ low }" :data-side="side" aria-hidden="true">
    <u v-for="line in 3" :key="line"
      ><b v-for="copy in 2" :key="copy">{{ `${name} `.repeat(4) }}</b></u
    ><i /><s />
  </span>
</template>

<style scoped>
.plane {
  --own: var(--home);
  --ink: 90%;
  --light: 15%;
  position: absolute;
  z-index: -1;
  inset: 0;
  overflow: hidden;
  background: var(--own);
}
.plane[data-side='away'] {
  --own: var(--away);
  /* The second colour is often a pale one, on which the same steps would not be seen. */
  --ink: 86%;
  --light: 26%;
}
u {
  /* As wide as its text: half of that is exactly one copy, so the loop has no seam. */
  width: max-content;
  height: 300px;
  display: flex;
  color: color-mix(in srgb, var(--own) var(--ink), #000);
  text-decoration: none;
  white-space: pre;
  animation: drift 260s linear infinite;
}
u:nth-of-type(2) {
  animation-direction: reverse;
}
u b {
  flex: none;
  font-size: 300px;
  font-stretch: 100%;
  font-weight: 880;
  line-height: 300px;
  letter-spacing: -0.03em;
  text-transform: uppercase;
}
i {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 58%;
  width: 150px;
  background: color-mix(in srgb, #fff var(--light), transparent);
  transform: skewX(-8.4deg);
}
/* On a low strip only pieces of the letters are seen, so they stay further back. */
.low u {
  margin-top: -52px;
  color: color-mix(in srgb, var(--own) calc(var(--ink) + 3%), #000);
}
.plane[data-side='away'] u {
  margin-left: -340px;
}
.plane[data-side='away'] i {
  left: 26%;
}
s {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 220px;
  background: #ffffff59;
  transform: translateX(-420px) skewX(-8.4deg);
  animation: light 0.85s 0.3s cubic-bezier(0.4, 0, 0.2, 1) both;
}
@keyframes drift {
  to {
    transform: translateX(-50%);
  }
}
@keyframes light {
  to {
    transform: translateX(2100px) skewX(-8.4deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .plane * {
    animation: none !important;
  }
}
</style>
