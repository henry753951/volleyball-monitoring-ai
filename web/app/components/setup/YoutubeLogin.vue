<script setup lang="ts">
/** Only there while YouTube wants a login. */
const { missing, load } = useYoutubeLogin()
const pending = ref(false)
const looked = ref(false)
async function again() {
  pending.value = true
  await load(true).catch(() => undefined)
  pending.value = false
  looked.value = true
}
</script>

<template>
  <div v-if="missing" class="login">
    <p>
      {{ looked ? 'YouTube 還是沒登入。' : 'YouTube 還沒登入，有些影片會讀不到。' }}
    </p>
    <UiButton variant="secondary" :href="YOUTUBE_LOGIN" target="_blank" rel="noopener"
      >登入 YouTube</UiButton
    >
    <UiButton variant="ghost" :loading="pending" @click="again">登入好了</UiButton>
  </div>
</template>

<style scoped>
.login {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s3);
}
.login p {
  margin: 0;
  color: var(--warn);
  font-size: var(--text-md);
}
</style>
