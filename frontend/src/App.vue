<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import HealthPanel from './components/HealthPanel.vue';

const sections = [
  { path: '/', label: '首页', icon: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/>' },
  { path: '/courses', label: '课程', icon: '<path d="M12 2.5l2.4 7.1 7.1 2.4-7.1 2.4L12 21.5l-2.4-7.1L2.5 12l7.1-2.4z" fill="#ffd24a" stroke="none"/>' },
  { path: '/documents', label: '资料', icon: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>' },
  { path: '/chat', label: '问答', icon: '<path d="M21 11.5a8.38 8.38 0 0 1-8.5 8.5 8.38 8.38 0 0 1-3.7-.9L3 21l1.9-5.8a8.38 8.38 0 0 1-.9-3.7 8.5 8.5 0 0 1 8.5-8.5 8.38 8.38 0 0 1 8.5 8.5z" fill="#ffffff" stroke="#ffffff"/><circle cx="8.3" cy="11.5" r="1.4" fill="#1f2023" stroke="none"/><circle cx="12.5" cy="11.5" r="1.4" fill="#1f2023" stroke="none"/><circle cx="16.7" cy="11.5" r="1.4" fill="#1f2023" stroke="none"/>' },
  { path: '/retrieval', label: '策略', icon: '<rect x="4" y="9.5" width="6.5" height="10.5" rx="2" fill="currentColor" stroke="none"/><rect x="13.5" y="4" width="6.5" height="16" rx="2" fill="currentColor" stroke="none"/>' },
  { path: '/guide', label: '教学', icon: '<circle cx="12" cy="12" r="9"/><path d="M9.4 9.1a2.7 2.7 0 1 1 3.7 2.5c-.9.4-1.1 1-1.1 1.9v.7"/><circle cx="12" cy="17.2" r="1.1" fill="currentColor" stroke="none"/>' },
];

// 图标栏滑动指示块：随当前路由平滑移动到对应图标。
// 每个图标项高 2.75rem、间距 .5rem，步进 3.25rem；方向（桌面竖排/手机横排）由 CSS 决定。
const route = useRoute();
const activeIndex = computed(() => sections.findIndex((s) => s.path === route.path));
const indicatorStyle = computed(() => ({
  '--rail-step': `${(Math.max(activeIndex.value, 0) * 3.25).toFixed(2)}rem`,
}));

// 页面黑屏过渡：导航前把遮罩淡入到全黑，等它盖住画面后再真正切换视图，
// 切换完成后遮罩淡出，形成"入黑→出黑"的转场而不是生硬跳变。
const router = useRouter();
const veil = ref(false);
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
router.beforeEach(async (to, from) => {
  if (prefersReducedMotion.matches || from.matched.length === 0 || to.path === from.path) return true;
  veil.value = true;
  await new Promise((resolve) => setTimeout(resolve, 180));
  return true;
});
watch(() => route.path, () => {
  void nextTick(() => {
    requestAnimationFrame(() => { veil.value = false; });
  });
});
</script>

<template>
  <div class="app-shell app-shell--tech">
    <aside class="icon-rail">
      <nav aria-label="主导航">
        <span class="rail-indicator" :style="indicatorStyle" aria-hidden="true"></span>
        <RouterLink v-for="section in sections" :key="section.path" :to="section.path" :aria-label="section.label">
          <svg viewBox="0 0 24 24" aria-hidden="true" v-html="section.icon"></svg>
          <span class="rail-tip" aria-hidden="true">{{ section.label }}</span>
        </RouterLink>
      </nav>
    </aside>

    <main class="main-area" id="main-content">
      <RouterView />
    </main>

    <HealthPanel />
    <div class="page-veil" :class="{ 'page-veil--on': veil }" aria-hidden="true"></div>
  </div>
</template>
