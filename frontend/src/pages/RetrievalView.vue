<script setup lang="ts">
import CourseRetrieval from '../components/CourseRetrieval.vue';
import { useWorkspace } from '../stores/workspace';

const workspace = useWorkspace();
</script>

<template>
  <div class="page-heading"><h1>检索调试</h1></div>
  <CourseRetrieval v-if="workspace.knowledgeBaseId" :key="workspace.knowledgeBaseId" :course-id="workspace.knowledgeBaseId" />
  <section v-else class="panel">
    <div class="empty-state">
      <h2>未选择课程</h2>
      <p>请先选择课程，再在其资料范围内运行检索。</p>
      <RouterLink to="/" class="button">前往课程管理</RouterLink>
    </div>
  </section>
</template>
