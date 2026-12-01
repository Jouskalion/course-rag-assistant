<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import campusMark from './assets/campus-mark.svg';
import HealthPanel from './components/HealthPanel.vue';
import UiIcon, { type IconName } from './components/UiIcon.vue';
import { useWorkspace } from './stores/workspace';
import { useWorkspaceRestore } from './composables/useWorkspaceRestore';
import RequestError from './components/RequestError.vue';

const workspace = useWorkspace();
const route = useRoute();
const router = useRouter();
const recovery = useWorkspaceRestore();
const main = ref<HTMLElement | null>(null);
const sections: { path: string; label: string; icon: IconName }[] = [
  { path: '/', label: '课程管理', icon: 'courses' },
  { path: '/documents', label: '资料管理', icon: 'documents' },
  { path: '/chat', label: '课程问答', icon: 'chat' },
  { path: '/retrieval', label: '检索调试', icon: 'retrieval' },
];
const section = computed(() => sections.find(item => item.path === route.path || (item.path !== '/' && route.path.startsWith(item.path + '/'))));
watch(() => route.path, async () => {
  await nextTick();
  main.value?.focus({ preventScroll: true });
});
</script>

<template>
  <a class="skip-link" href="#main-content" @click.prevent="main?.focus()">跳到主要内容</a>
  <div class="app-shell">
    <aside class="sidebar">
      <RouterLink to="/" class="brand" aria-label="课程资料智能问答系统首页">
        <img :src="campusMark" class="brand-mark" alt="" width="48" height="48" />
        <span class="brand-name"><strong>课程资料</strong><span>智能问答系统</span></span>
      </RouterLink>
      <nav class="site-nav" aria-label="主导航">
        <RouterLink v-for="item in sections" :key="item.path" :to="item.path" :class="{ current: section?.path === item.path }">
          <UiIcon :name="item.icon" /><span>{{ item.label }}</span>
        </RouterLink>
      </nav>
      <HealthPanel />
    </aside>

    <div class="workspace-body">
      <header class="workspace-bar">
        <div class="workspace-bar-inner">
          <div class="breadcrumb" aria-label="所在位置">
            <UiIcon name="dashboard" /><span>学习工作台</span><UiIcon name="chevron" />
            <strong>{{ route.path === '/documents/maps' ? '思维导图' : section?.label }}</strong>
          </div>
          <div v-if="route.path === '/'" class="workspace-context" :title="workspace.course?.name">
            <UiIcon name="book" /><span>当前课程</span><strong>{{ workspace.course?.name ?? '未选择' }}</strong>
          </div>
          <RouterLink v-else to="/" class="workspace-context context-link"
            :title="workspace.course ? '切换课程 · ' + workspace.course.name : '前往选择课程'">
            <UiIcon name="book" /><span>当前课程</span><strong>{{ workspace.course?.name ?? '未选择' }}</strong>
            <UiIcon name="chevron" />
          </RouterLink>
        </div>
      </header>
      <main id="main-content" ref="main" class="main-area" tabindex="-1">
        <p v-if="recovery.pending.value" class="panel panel-message" role="status">正在打开上次的课程…</p>
        <RequestError v-else-if="recovery.error.value" :error="recovery.error.value">
          <div class="button-group">
            <button class="button button--small" type="button" @click="recovery.restore">重试打开课程</button>
            <button class="button button--small" type="button" @click="recovery.forget(); router.push('/')">重新选择课程</button>
          </div>
        </RequestError>
        <RouterView v-else v-slot="{ Component }">
          <div :key="route.path" class="route-page"><component :is="Component" /></div>
        </RouterView>
      </main>
    </div>
  </div>
</template>
