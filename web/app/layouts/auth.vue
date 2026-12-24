<template>
  <div class="auth-layout"><slot /></div>
</template>

<style>
.auth-layout {
  min-height: 100dvh;
  display: grid;
  background: var(--bg);
  color: var(--text);
}
</style>
