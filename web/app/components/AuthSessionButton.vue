<script setup lang="ts">
const viewerState = useViewerState()
const pending = ref(false)
// The server never knows who is signed in; show it once both sides agree.
const mounted = ref(false)
onMounted(() => (mounted.value = true))

async function logout() {
  if (pending.value) return
  pending.value = true
  try {
    await $fetch('/api/v1/auth/logout', { credentials: 'include', method: 'POST' })
  } finally {
    viewerState.clear()
    pending.value = false
    // Do not carry the protected page into the login screen. If a browser
    // still has a legacy cookie, login's session probe would otherwise send
    // the user straight back to the page they just tried to leave.
    await navigateTo({ path: '/login', query: { logged_out: '1' } })
  }
}
</script>

<template>
  <button
    v-if="mounted && viewerState.viewer.value"
    class="auth-session-button"
    type="button"
    @click="logout"
  >
    {{ pending ? '登出中' : '登出' }}
  </button>
</template>

<style scoped>
.auth-session-button {
  min-height: 44px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--r2);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
  white-space: nowrap;
}
.auth-session-button:hover {
  background: var(--edge);
}
.auth-session-button:focus-visible {
  outline-color: var(--ball);
  outline-offset: -2px;
}
</style>
