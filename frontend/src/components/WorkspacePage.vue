<script setup lang="ts">
import UiIcon, { type IconName } from './UiIcon.vue';
import { useWorkspace } from '../stores/workspace';

defineProps<{ title: string; description: string; icon: IconName; emptyHint: string }>();
const workspace = useWorkspace();
</script>

<template>
  <header class="page-heading">
    <span class="page-symbol"><UiIcon :name="icon" /></span>
    <div><h1>{{ title }}</h1><p>{{ description }}</p></div>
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
