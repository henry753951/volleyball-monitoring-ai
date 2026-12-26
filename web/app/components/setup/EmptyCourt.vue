<template>
  <!-- A court from the side of the camera: two halves, so that left and right are clear without a picture. -->
  <svg class="halves" viewBox="0 0 960 300" fill="none" aria-hidden="true">
    <path d="M190 60H770L900 260H60Z" />
    <path d="M390 60L350 260M570 60L610 260" class="thin" />
    <path d="M480 28V260" class="net" />
  </svg>
</template>

<style scoped>
.halves {
  width: 100%;
  display: block;
}
.halves path {
  stroke: var(--line-2);
  stroke-width: 2;
}
.halves .thin {
  stroke: var(--line);
}
.halves .net {
  stroke: var(--text-2);
  stroke-width: 3;
}
</style>
