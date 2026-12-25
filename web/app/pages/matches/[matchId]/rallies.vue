<script setup lang="ts">
/** The rallies are part of the match page now; old links still lead there. */
definePageMeta({
  middleware: to =>
    navigateTo(
      { path: `/matches/${String(to.params.matchId)}/live`, query: to.query },
      { replace: true },
    ),
})
</script>

<template><div /></template>
