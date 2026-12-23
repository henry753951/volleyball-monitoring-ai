<script setup lang="ts">
import type { StageScore } from '~/utils/stagePresentation'

defineProps<{ score: StageScore; tag: string; live?: boolean }>()
</script>

<template>
  <div class="bug">
    <div v-for="side in ['home', 'away'] as const" :key="side" class="bug__team" :class="side">
      <i />
      <span>{{ score[side].team.shortName || score[side].team.name }}</span>
      <em>{{ score[side].sets }}</em>
      <Transition name="flip" mode="out-in"
        ><b :key="score[side].points">{{ score[side].points }}</b></Transition
      >
    </div>
    <div class="bug__set">
      <span>第 {{ score.setNumber }} 局</span><strong :class="{ live }">{{ tag }}</strong>
    </div>
  </div>
</template>

<style scoped>
.bug {
  position: absolute;
  top: 44px;
  left: 40px;
  width: 500px;
  overflow: hidden;
  border-radius: 6px;
  background: #070b12;
  box-shadow: 0 18px 50px #0008;
}
.bug__team {
  height: 66px;
  display: grid;
  grid-template-columns: 10px 1fr 52px 96px;
  align-items: center;
  border-bottom: 1px solid #ffffff1f;
}
.bug__team i {
  height: 100%;
  background: var(--home);
}
.bug__team.away i {
  background: var(--away);
}
.bug__team span {
  padding-left: 20px;
  font-size: 42px;
  font-weight: 700;
}
.bug__team em {
  color: #ffd60a;
  font-size: 34px;
  font-style: normal;
  font-weight: 600;
  text-align: center;
}
.bug__team b {
  height: 100%;
  display: grid;
  place-items: center;
  background: #fff;
  color: #070b12;
  font-size: 52px;
  font-weight: 700;
}
.bug__set {
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px 0 30px;
  color: #c9d2de;
  font-size: 23px;
  font-weight: 600;
}
.bug__set strong {
  font-weight: 700;
}
.bug__set .live {
  padding: 2px 12px;
  border-radius: 4px;
  background: #e5202e;
  color: #fff;
}
.flip-enter-active,
.flip-leave-active {
  transition:
    transform 0.28s cubic-bezier(0.3, 0, 0.2, 1),
    opacity 0.28s;
}
.flip-enter-from {
  opacity: 0;
  transform: translateY(60%);
}
.flip-leave-to {
  opacity: 0;
  transform: translateY(-60%);
}
</style>
