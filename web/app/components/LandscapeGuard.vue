<template>
  <div class="surface-dark guard">
    <p>請把裝置轉成橫向</p>
    <small>這個畫面需要較寬的空間。</small>
  </div>
</template>

<style scoped>
.guard {
  position: fixed;
  z-index: var(--z-guard);
  /* The bar stays, so there is always a way out: an installed app has no back button. */
  inset: calc(var(--bar) + env(safe-area-inset-top)) 0 0;
  display: none;
  align-content: center;
  justify-items: center;
  gap: var(--s2);
  padding: var(--s6);
  background: var(--bg);
  text-align: center;
}
.guard p {
  margin: 0;
  font-size: var(--text-xl);
  font-weight: var(--weight-strong);
}
.guard small {
  color: var(--text-2);
  font-size: var(--text-md);
}
@media (orientation: portrait) and (max-width: 1024px) {
  .guard {
    display: grid;
  }
}
</style>
