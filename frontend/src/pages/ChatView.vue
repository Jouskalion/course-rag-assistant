<script setup lang="ts">
import CourseChat from '../components/CourseChat.vue';
import { useWorkspace } from '../stores/workspace';

const workspace = useWorkspace();
</script>

<template>
  <div class="page-heading"><h1>课程问答</h1></div>
  <CourseChat v-if="workspace.knowledgeBaseId" :key="workspace.knowledgeBaseId" :course-id="workspace.knowledgeBaseId" />
  <section v-else class="panel">
    <div class="empty-state">
      <h2>未选择课程</h2>
      <p>请先选择一门课程，再创建会话或查看历史问答。</p>
      <RouterLink to="/" class="button">前往课程管理</RouterLink>
    </div>
  </section>
</template>
