<script setup lang="ts">
import HealthPanel from './components/HealthPanel.vue';
import { useWorkspace } from './stores/workspace';

const workspace = useWorkspace();
const sections = [
  { path: '/', label: '首页', icon: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/>' },
  { path: '/courses', label: '课程管理', icon: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>' },
  { path: '/documents', label: '资料管理', icon: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>' },
  { path: '/chat', label: '课程问答', icon: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>' },
  { path: '/retrieval', label: '检索调试', icon: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>' },
];
</script>

<template>
  <div class="app-shell app-shell--tech">
    <aside class="icon-rail">
      <nav aria-label="主导航">
        <RouterLink v-for="section in sections" :key="section.path" :to="section.path" :aria-label="section.label">
          <svg viewBox="0 0 24 24" aria-hidden="true" v-html="section.icon"></svg>
          <span class="rail-tip" aria-hidden="true">{{ section.label }}</span>
        </RouterLink>
      </nav>
    </aside>

    <main class="main-area" id="main-content">
      <div v-if="$route.path !== '/'" class="workspace-context">
        <span>当前课程</span>
        <strong>{{ workspace.course?.name ?? '未选择' }}</strong>
      </div>
      <RouterView />
    </main>

    <HealthPanel />
  </div>
</template>
