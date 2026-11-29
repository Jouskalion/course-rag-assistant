<script setup lang="ts">
import CourseDocuments from '../components/CourseDocuments.vue';
import { useWorkspace } from '../stores/workspace';

const workspace = useWorkspace();
</script>

<template>
  <div class="page-heading">
    <h1>资料管理</h1>
  </div>
  <CourseDocuments v-if="workspace.knowledgeBaseId" :key="workspace.knowledgeBaseId"
    :course-id="workspace.knowledgeBaseId" />
  <section v-else class="panel">
    <div class="empty-state">
      <h2>未选择课程</h2>
      <p>请先选择一门课程，再上传或查看该课程的 PDF。</p>
      <RouterLink to="/" class="button">前往课程管理</RouterLink>
    </div>
  </section>
</template>
