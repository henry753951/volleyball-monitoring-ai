<script setup lang="ts">
import { FetchError } from 'ofetch'
import { isUnauthenticated } from '~/utils/app/authBoundary'

useHead({ title: '登入 · VollyAI' })

const route = useRoute()
const viewerState = useViewerState()
const username = ref('')
const password = ref('')
const pending = ref(false)
const error = ref<string | null>(null)

const redirectTarget = computed(() => {
  const value = typeof route.query.redirect === 'string' ? route.query.redirect : '/'
  return value.startsWith('/') && !value.startsWith('//') ? value : '/'
})
/** The check at the start got no answer; it says nothing about the account. */
const unreachable = computed(
  () => Boolean(viewerState.error.value) && !isUnauthenticated(viewerState.error.value),
)

onMounted(async () => {
  if (route.query.logged_out === '1') return
  if (await viewerState.refresh()) await navigateTo(redirectTarget.value)
})

async function submit() {
  if (pending.value || !username.value.trim() || !password.value) return
  pending.value = true
  error.value = null
  try {
    await $fetch('/api/v1/auth/login', {
      body: { password: password.value, username: username.value.trim() },
      credentials: 'include',
      method: 'POST',
    })
    await viewerState.refresh()
    await navigateTo(redirectTarget.value)
  } catch (cause) {
    const status = cause instanceof FetchError ? cause.statusCode : undefined
    error.value =
      status === 400 || status === 401 || status === 403
        ? '帳號或密碼不對。'
        : status === 429
          ? '試太多次了，請等一下再登入。'
          : '連不上伺服器，請再試一次。'
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <main class="login">
    <section aria-labelledby="login-title">
      <p class="login__brand">VollyAI</p>
      <h1 id="login-title">登入</h1>
      <form @submit.prevent="submit">
        <label>
          <span>帳號</span>
          <input
            v-model="username"
            autocapitalize="none"
            autocomplete="username"
            autocorrect="off"
            autofocus
            required
            spellcheck="false"
            type="text"
          />
        </label>
        <label>
          <span>密碼</span>
          <input v-model="password" autocomplete="current-password" required type="password" />
        </label>
        <p v-if="error" class="login__error" role="alert">{{ error }}</p>
        <p v-else-if="unreachable" class="login__line" role="status">現在連不上伺服器。</p>
        <UiButton type="submit" size="lg" block :loading="pending">登入</UiButton>
      </form>
    </section>
  </main>
</template>

<style scoped>
.login {
  display: grid;
  place-items: center;
  padding: var(--s6) var(--gutter);
}
.login section {
  width: min(100%, 360px);
}
.login__brand {
  margin: 0 0 var(--s7);
  font-family: var(--figures);
  font-size: var(--text-xl);
  font-stretch: 106%;
  font-weight: var(--weight-figure);
}
.login h1 {
  margin: 0 0 var(--s5);
  font-size: var(--text-2xl);
  font-weight: var(--weight-strong);
  line-height: var(--leading-tight);
}
.login form {
  display: grid;
  gap: var(--s4);
}
.login label {
  display: grid;
  gap: var(--s2);
  font-size: var(--text-md);
  font-weight: var(--weight-strong);
}
/* 16px, or an iPad zooms in on the field. */
.login input {
  width: 100%;
  min-height: var(--tap-lg);
  box-sizing: border-box;
  padding: 0 var(--s3);
  border: 1px solid var(--line-2);
  border-radius: var(--r2);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-size: var(--text-base);
  font-weight: var(--weight);
}
.login input:focus-visible {
  outline-offset: 0;
}
.login form p {
  margin: 0;
  font-size: var(--text-md);
}
.login__error {
  color: var(--bad);
}
.login__line {
  color: var(--text-2);
}
</style>
