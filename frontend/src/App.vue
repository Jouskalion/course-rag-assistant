<script setup lang="ts">
import HealthPanel from './components/HealthPanel.vue';
import { useWorkspace } from './stores/workspace';

const workspace = useWorkspace();
const sections = [
  { path: '/', label: '课程管理' },
  { path: '/documents', label: '资料管理' },
  { path: '/chat', label: '课程问答' },
  { path: '/retrieval', label: '检索调试' },
];
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar">
      <RouterLink to="/" class="brand" aria-label="课程资料智能问答系统首页">
        <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
        <span>课程资料<br />智能问答系统</span>
      </RouterLink>

      <nav class="site-nav" aria-label="主导航">
        <RouterLink v-for="section in sections" :key="section.path" :to="section.path">
          {{ section.label }}
        </RouterLink>
      </nav>

      <HealthPanel />
    </aside>

    <main class="main-area" id="main-content">
      <div class="workspace-context">
        <span>当前课程</span>
        <strong>{{ workspace.course?.name ?? '未选择' }}</strong>
      </div>
      <RouterView />
    </main>
  </div>
</template>
