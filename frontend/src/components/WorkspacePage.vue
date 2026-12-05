<script setup lang="ts">
import UiIcon from './UiIcon.vue';
import { useWorkspace } from '../stores/workspace';

defineProps<{ title: string; description: string; emptyHint: string; compact?: boolean }>();
const workspace = useWorkspace();
</script>

<template>
  <header v-if="!compact || !workspace.course" class="page-heading">
    <div><h1>{{ title }}</h1><p>{{ description }}</p></div>
    <RouterLink v-if="workspace.course" to="/" class="workspace-context context-link" title="前往课程首页切换课程">
      <UiIcon name="book" /><span>当前课程</span><strong>{{ workspace.course.name }}</strong><UiIcon name="chevron" />
    </RouterLink>
  </header>
  <slot v-if="workspace.knowledgeBaseId" :course-id="workspace.knowledgeBaseId" />
  <section v-else class="panel">
    <div class="empty-state empty-state--workspace">
      <span class="empty-symbol"><UiIcon name="courses" /></span>
      <h2>先选择一门课程</h2>
      <p>{{ emptyHint }}</p>
      <RouterLink to="/" class="button button--primary">前往课程管理<UiIcon name="next" /></RouterLink>
    </div>
  </section>
</template>
