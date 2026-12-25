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
  [
    '球速',
    '發球由 3D 球路估算。殺球用「從擊球點飛到下一次碰球或落地的距離」除以時間來算，誤差大約一成；吊球、被攔到和距離太短的不算。',
  ],
  [
    '發球、接發、舉球、殺球',
    '先看球員的擊球動作，再用球路和排球規則修正。球從對面飛過來的第一球是接發，不會當成發球；漏掉的發球會從 3D 球路補回來。',
  ],
  [
    '左邊右邊是哪一隊',
    '開場先當作建立比賽時填的第一隊在左邊，站反了就在標記頁按一次「對調左右」。之後 AI 比對兩邊的球衣，換場會自己跟著換。',
  ],
  [
    '誰得分',
    '看下一球由誰發球：得分的隊發下一球。不是看落點。所以比分要等下一球發出來、分析完才會加，會比畫面晚。局末看是不是只差一分就贏，再不行才看兩隊得分後的反應。每一球用的是哪一種，都直接寫在那一球下面。都看不出來就是「未知」，不加分，可以在標記頁改。',
  ],
  ['一局結束', '看兩隊有沒有換邊，不是數到 25 分。所以換邊後打了幾球才會確定。'],
  [
    '練習球',
    '沒有任何擊球的片段，和換局後正式開打前的片段，都不算分，也不進集錦和統計。它們留在標記頁的「要檢查」，按哪隊得分就會變回正式的一球。',
  ],
  [
    '發球得分、殺球得分',
    '得分那隊最後一次發球或殺球之後，對方最多只碰到一次球，而且球很快就落地，才算。對方有接起來再打，就不算。',
  ],
  ['畫面延遲', '從伺服器收到畫面，到你看到它。不含攝影機傳到伺服器的時間，這段這裡量不到。'],
  ['球員名字', 'AI 看球衣背號，對照球員名單。看不清楚的只顯示隊名，可以自己指定。'],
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
