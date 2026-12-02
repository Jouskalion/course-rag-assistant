<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import NeonCity from '../components/NeonCity.vue';

// 首页：WELCOME 标题 + 3D 霓虹城市导航（见 NeonCity.vue），只做展示与跳转。
const now = ref(new Date());
const pad2 = (value: number) => String(value).padStart(2, '0');
const clockText = computed(() => {
  const time = now.value;
  return `${pad2(time.getHours())}:${pad2(time.getMinutes())}:${pad2(time.getSeconds())}`;
});
const clockChars = computed(() => clockText.value.split(''));
let clockTimer: ReturnType<typeof setInterval> | undefined;

// WELCOME! 动画：入场播放一次，此后每 5 秒通过换 key 自动重放。
const heroKey = ref(0);
const welcomeChars = 'WELCOME!'.split('');
let heroTimer: ReturnType<typeof setInterval> | undefined;

onMounted(() => {
  clockTimer = setInterval(() => { now.value = new Date(); }, 1000);
  heroTimer = setInterval(() => { heroKey.value++; }, 5000);
});
onUnmounted(() => {
  if (clockTimer) clearInterval(clockTimer);
  if (heroTimer) clearInterval(heroTimer);
});
</script>

<template>
  <header class="tech-hero" aria-labelledby="course-hero-title">
    <div class="tech-hero-copy">
      <h1 id="course-hero-title" :key="heroKey" class="hero-wave" aria-label="WELCOME!">
        <span v-for="(char, index) in welcomeChars" :key="index" class="hero-char"
          :style="{ '--char-i': index }" aria-hidden="true">{{ char }}</span>
      </h1>
    </div>

    <NeonCity class="tech-city" />
  </header>

  <div class="tech-counter" role="timer" :aria-label="`当前时间 ${clockText}`">
    <span class="tech-digits">
      <span v-for="(char, index) in clockChars" :key="index" class="tech-digit"
        :class="{ 'tech-digit--sep': char === ':' }" aria-hidden="true">{{ char }}</span>
    </span>
  </div>
</template>
