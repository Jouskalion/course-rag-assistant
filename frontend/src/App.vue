<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import campusMark from './assets/campus-mark.svg';
import HealthPanel from './components/HealthPanel.vue';
import RequestError from './components/RequestError.vue';
import UiIcon, { type IconName } from './components/UiIcon.vue';
import { useWorkspaceRestore } from './composables/useWorkspaceRestore';

const route = useRoute();
const router = useRouter();
const recovery = useWorkspaceRestore();
const main = ref<HTMLElement | null>(null);
const sections: { path: string; label: string; icon: IconName }[] = [
  { path: '/', label: '课程首页', icon: 'dashboard' },
  { path: '/documents', label: '课程资料', icon: 'documents' },
  { path: '/chat', label: '课程问答', icon: 'chat' },
  { path: '/documents/maps', label: '思维导图', icon: 'map' },
  { path: '/study', label: '学习工作台', icon: 'book' },
];
const sectionPath = computed(() => route.path.startsWith('/study/') ? '/study' : route.path);
const currentLabel = computed(() => sections.find(entry => entry.path === sectionPath.value)?.label ?? '检索调试');
watch(() => route.path, async () => {
  await nextTick();
  main.value?.focus({ preventScroll: true });
});
</script>

<template>
  <a class="skip-link" href="#main-content" @click.prevent="main?.focus()">跳到主要内容</a>
  <div class="app-shell">
    <aside class="workspace-rail">
      <RouterLink to="/" class="brand" aria-label="课程知识库首页">
        <img class="brand-mark" :src="campusMark" alt="" width="48" height="48" />
        <span class="brand-name"><strong>课程知识库</strong><span lang="en">Coursefolio</span></span>
      </RouterLink>
      <nav class="site-nav" aria-label="主导航">
        <span class="rail-heading">学习空间</span>
        <RouterLink v-for="item in sections" :key="item.path" :to="item.path" :title="item.label"
          :aria-label="item.label" :aria-current="sectionPath === item.path ? 'page' : undefined"
          :class="{ current: sectionPath === item.path }">
          <UiIcon :name="item.icon" /><span>{{ item.label }}</span>
        </RouterLink>
      </nav>
      <div class="rail-bottom">
        <nav class="rail-utilities" aria-label="工作区工具">
          <RouterLink to="/retrieval" title="检索调试" aria-label="检索调试" :class="{ current: route.path === '/retrieval' }">
            <UiIcon name="retrieval" /><span>检索调试</span>
          </RouterLink>
        </nav>
      </div>
    </aside>
    <div class="workspace-body">
      <header class="workspace-bar">
        <div class="workspace-trail"><UiIcon name="courses" /><RouterLink to="/">课程知识库</RouterLink>
          <span aria-hidden="true">/</span><strong>{{ currentLabel }}</strong></div>
        <HealthPanel />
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
