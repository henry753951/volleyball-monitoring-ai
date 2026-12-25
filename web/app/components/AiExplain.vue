<script setup lang="ts">
/** Where every figure of the match comes from, in the words of a coach. */
const open = ref(false)
const ROWS = [
  ['每一球的開始和結束', 'AI 看球員移動、動作和球，影片一進來就自己切好。'],
  ['畫面上的黃色球路', 'AI 在每一格影片找到球，再連成線。'],
  [
    '球場上的球路',
    '俯視和 3D 用同一份資料：AI 從影片估算每一刻球的位置和高度，俯視就是從正上方看。沒有 3D 資料的回合，只能把每次擊球的球員位置連起來。',
  ],
  ['球速', '由 3D 球路估算，只顯示發球；殺球太快，估出來不準，所以不顯示。'],
  ['發球、接發、舉球、殺球', '先看球員的擊球動作，再用球路和排球規則修正。'],
  ['哪一隊', '看球衣和站在哪一邊，換場也會自己跟著換。'],
  ['得分', '看下一球由誰發球。看不出來就顯示「未知」，可以在標記頁改。'],
  ['球員名字', '要由人指定。沒指定時只顯示隊名。'],
] as const
</script>

<template>
  <UiButton variant="ghost" @click="open = true">AI 怎麼判斷</UiButton>
  <UiAnimatedModal :open="open" title="AI 怎麼判斷" @close="open = false">
    <dl class="explain">
      <div v-for="[name, how] in ROWS" :key="name">
        <dt>{{ name }}</dt>
        <dd>{{ how }}</dd>
      </div>
    </dl>
  </UiAnimatedModal>
</template>

<style scoped>
.explain {
  display: grid;
  gap: var(--s3);
  margin: 0;
  padding: var(--s4);
}
.explain dt {
  font-weight: var(--weight-strong);
}
.explain dd {
  margin: 2px 0 0;
  color: var(--text-2);
  line-height: 1.55;
}
</style>
