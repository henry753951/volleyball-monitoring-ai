<script setup lang="ts">
const viewerState = useViewerState()
const pending = ref(false)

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
  <button v-if="viewerState.viewer.value" class="auth-session-button" type="button" @click="logout">
    {{ pending ? '登出中' : '登出' }}
  </button>
</template>

<style scoped>
.auth-session-button {
  min-height: 44px;
  padding: 0 12px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
  font-size: 0.92rem;
  font-weight: 650;
  white-space: nowrap;
}
.auth-session-button:hover {
  background: #ffffff1a;
}
.auth-session-button:focus-visible {
  outline: 3px solid var(--ball) !important;
  outline-offset: -3px;
}
</style>
