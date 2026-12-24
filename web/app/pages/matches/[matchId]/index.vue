<script setup lang="ts">
definePageMeta({
  middleware: to => navigateTo(`/matches/${String(to.params.matchId)}/live`, { replace: true }),
})
</script>

<template><span /></template>
