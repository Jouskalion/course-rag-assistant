<script setup lang="ts">
import UiIcon, { type IconName } from './UiIcon.vue';
const items: { to: string; title: string; detail: string; icon: IconName; tone: string }[] = [
  { to: '/knowledge', title: '自动整理知识点', detail: '按概念、公式、定理和案例浏览课件片段，回到来源页码。', icon: 'layers', tone: 'brand' },
  { to: '/chat', title: '基于课件的问答', detail: '在选定资料中检索依据，点击回答中的页码查看原文。', icon: 'chat', tone: 'accent' },
  { to: '/documents/maps', title: '一键生成思维导图', detail: '把多份课件整理成主题树，展开分支或导出复习大纲。', icon: 'map', tone: 'violet' },
];
</script>
<template>
  <section class="card feature-card"><h2 class="section-title">上传后你会得到</h2>
    <RouterLink v-for="item in items" :key="item.to" :to="item.to" class="feature-link card-hover">
      <span class="feature-symbol" :data-tone="item.tone"><UiIcon :name="item.icon" /></span>
      <span><strong>{{ item.title }}</strong><small>{{ item.detail }}</small></span>
    </RouterLink>
  </section>
</template>
