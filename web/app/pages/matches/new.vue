<script setup lang="ts">
// Matches are made at the control desk; this is only the old address.
definePageMeta({
  middleware: () => navigateTo({ path: '/control', query: { view: 'matches' } }, { replace: true }),
})
</script>

<template><span /></template>
