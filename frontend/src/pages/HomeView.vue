<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { KnowledgeBaseList } from '../api/generated';
import { listKnowledgeBases } from '../api/knowledgeBases';
import { useWorkspace } from '../stores/workspace';

const workspace = useWorkspace();
// 首页仅做展示与跳转，课程的新建/选择在课程管理页完成；四张卡片都带说明小字。
type HomeCard = { key: string; label: string; caption?: string; icon: string; route: string };
const icons = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  document: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  search: '<rect x="4" y="9.5" width="6.5" height="10.5" rx="2" fill="currentColor" stroke="none"/><rect x="13.5" y="4" width="6.5" height="16" rx="2" fill="currentColor" stroke="none"/>',
};
const cards = computed<HomeCard[]>(() => [
  { key: 'courses', label: '课程', caption: `${courseTotal.value} 门课程`, icon: icons.folder, route: '/courses' },
  { key: 'documents', label: '资料', caption: '上传与解析 PDF', icon: icons.document, route: '/documents' },
  { key: 'chat', label: '问答', caption: '检索并生成回答', icon: icons.chat, route: '/chat' },
  { key: 'retrieval', label: '策略', caption: '对比三种检索策略', icon: icons.search, route: '/retrieval' },
]);

// 课程总数只用于首页计数条，取一页最小请求即可；列表变更时跟随 revision 刷新。
const courseTotal = ref(0);
let totalRequest: AbortController | undefined;
async function loadTotal() {
  totalRequest?.abort();
  const controller = new AbortController();
  totalRequest = controller;
  try {
    const result = await listKnowledgeBases(1, 1, controller.signal);
    if (!controller.signal.aborted) courseTotal.value = result.total;
  } catch {
    if (!controller.signal.aborted) courseTotal.value = 0;
  }
}
watch(() => workspace.courseListRevision, () => void loadTotal());

// WELCOME! 动画：入场播放一次，此后每 5 秒通过换 key 自动重放。
const heroKey = ref(0);
const welcomeChars = 'WELCOME!'.split('');
let heroTimer: ReturnType<typeof setInterval> | undefined;

onMounted(() => {
  void loadTotal();
  heroTimer = setInterval(() => { heroKey.value++; }, 5000);
});
onUnmounted(() => {
  if (heroTimer) clearInterval(heroTimer);
  totalRequest?.abort();
});
</script>

<template>
  <header class="tech-hero" aria-labelledby="course-hero-title">
    <div class="tech-hero-skyline" aria-hidden="true">
      <svg viewBox="0 0 1200 160" preserveAspectRatio="none">
        <path fill="currentColor" opacity=".45" d="M0 160V110h40V80h25v30h20V60h14v50h36V95h22V45h18v50h30V85h20V35h14v120h40V90h26V60h16v30h32V75h22v85h34V55h18V30h14v125h42V85h24V65h18v20h32V45h20v95h36V90h16V60h20v100h30V75h22V30h14v130h40V100h20V70h16v90h30V85h22V50h18v110h36V95h16V65h20v95h42V80h24V45h14v115h30V90h20V60h16v100h32V110z"/>
      </svg>
    </div>

    <div class="tech-hero-copy">
      <h1 id="course-hero-title" :key="heroKey" class="hero-wave" aria-label="WELCOME!">
        <span v-for="(char, index) in welcomeChars" :key="index" class="hero-char"
          :style="{ '--char-i': index }" aria-hidden="true">{{ char }}</span>
      </h1>
      <p class="tech-hero-sub">欢迎使用课程资料智能问答系统。</p>
    </div>

    <ul class="tech-cards" aria-label="快捷入口">
      <li v-for="card in cards" :key="card.key">
        <RouterLink class="tech-card" :to="card.route">
          <span class="tech-card-inner">
            <span class="tech-card-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" v-html="card.icon"></svg>
            </span>
            <span class="tech-card-label">{{ card.label }}</span>
            <span v-if="card.caption" class="tech-card-caption">{{ card.caption }}</span>
          </span>
        </RouterLink>
      </li>
    </ul>
  </header>
</template>
