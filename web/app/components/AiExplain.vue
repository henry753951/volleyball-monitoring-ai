<script setup lang="ts">
/** Where every figure of the match comes from, in the words of a coach. */
defineProps<{ /** Opened by a button of its own somewhere else. */ bare?: boolean }>()
const open = defineModel<boolean>('open', { default: false })
const TODO = [
  ['比賽前', '填兩隊的名字和誰站左邊，選影片或開始推流。名單可以不填；有背號，AI 才寫得出名字。'],
  [
    '比賽中',
    '不用做什麼。有空就看標記頁的「不確定」：AI 不敢肯定的球會自己排進去，對的按「沒錯」，錯的按另一隊。想放大螢幕，再開導播台。直播打完要按「比賽結束，停止錄影」。',
  ],
  [
    '比賽後',
    '在標記頁把「不確定」按完，比分就算數。擊球錯了，點時間軸上那個圓點直接改；缺人名的，選一次背號，同一位在其他球也會自己標上。',
  ],
  [
    '什麼都不做',
    '每一球還是會自己切好、分析好，也會算比分。只是 AI 看錯的地方會留著，看不出誰得分的球不加分。',
  ],
] as const
const ROWS = [
  ['每一球的開始和結束', 'AI 看球員移動、動作和球，影片一進來就自己切好。'],
  ['畫面上的黃色球路', 'AI 在每一格影片找到球，再連成線。'],
  [
    '球場上的球路',
    '俯視和 3D 用同一份資料：AI 從影片估算每一刻球的位置和高度，俯視就是從正上方看。沒有 3D 資料的回合，只能把每次擊球的球員位置連起來。',
  ],
  [
    '球速',
    '用 3D 球路量球剛離手的那一小段。那一段沒看到球時，改用飛行的距離除以時間。45 km/h 以下的殺球多半是吊球或一出手就被攔到，轉播上不寫。',
  ],
  [
    '發球、接發、舉球、殺球',
    '先看球員的擊球動作，再用球路和排球規則修正。球從對面飛過來的第一球是接發，不會當成發球；漏掉的發球會從 3D 球路補回來。',
  ],
  [
    '左邊右邊是哪一隊',
    '開場照你新增場次時填的左邊和右邊。站反了，在「場次設定」按「反了，對調」。之後 AI 比對兩邊的球衣，換場會自己跟著換；換錯了，在標記頁從那一球對調。',
  ],
  [
    '誰得分',
    '看下一球由誰發球：得分的隊發下一球。不是看落點。所以比分要等下一球發出來、分析完才會加，會比畫面晚。局末看是不是只差一分就贏，再不行才看兩隊得分後的反應。每一球用的是哪一種，都直接寫在那一球下面。球落地看得清楚時，會再拿落點對一次，不一致就列進「不確定」。都看不出來就是「未知」，不加分，可以在標記頁改。',
  ],
  ['一局結束', '看兩隊有沒有換邊，不是數到 25 分。所以換邊後打了幾球才會確定。'],
  [
    '練習球',
    '沒有任何擊球的片段，和換局後正式開打前的片段，都不算分，也不進集錦和統計。它們留在標記頁的「不算分」，按哪隊得分就會變回正式的一球。',
  ],
  [
    '發球得分、殺球得分',
    '得分那隊最後一次發球或殺球之後，對方沒能再組織一次攻擊，就算那一球得分。對方碰到但沒救起來也算。',
  ],
  [
    '精彩回顧',
    '每局自動挑幾球，看回合長度、球速、關鍵分和得分方式。在導播台「集錦」上面的「挑球規則」可以換一組或自己調，列表上的星號會跟著變。',
  ],
  ['重播的主角', '看得分那一下誰的手在球旁邊，光就在誰身上。認不出名字也會有光，只是不寫名字。'],
  ['畫面延遲', '從伺服器收到畫面，到你看到它。不含攝影機傳到伺服器的時間，這段這裡量不到。'],
  [
    '球員名字',
    'AI 看球衣背號，對照球員名單，所以名單要有背號。看不清楚時再看發球順序：同一隊連續發球是同一個人，輪完六輪又輪到他。還是不知道的只顯示隊名；你指定一次，其他球也會跟著標上，而且一律以你的為準。',
  ],
] as const
</script>

<template>
  <UiButton v-if="!bare" variant="ghost" @click="open = true">AI 怎麼判斷</UiButton>
  <UiAnimatedModal :open="open" title="AI 怎麼判斷" @close="open = false">
    <h3 class="explain__part">你要做的事</h3>
    <dl class="explain">
      <div v-for="[when, what] in TODO" :key="when">
        <dt>{{ when }}</dt>
        <dd>{{ what }}</dd>
      </div>
    </dl>
    <h3 class="explain__part">AI 做的事</h3>
    <dl class="explain">
      <div v-for="[name, how] in ROWS" :key="name">
        <dt>{{ name }}</dt>
        <dd>{{ how }}</dd>
      </div>
    </dl>
  </UiAnimatedModal>
</template>

<style scoped>
.explain__part {
  margin: 0;
  padding: var(--s4) var(--s4) 0;
  font-size: var(--text-lg);
  font-weight: var(--weight-strong);
}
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
