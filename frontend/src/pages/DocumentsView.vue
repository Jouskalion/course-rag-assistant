<script setup lang="ts">
import CourseDocuments from '../components/CourseDocuments.vue';
import { useWorkspace } from '../stores/workspace';

const workspace = useWorkspace();
</script>

<template>
  <template v-if="workspace.knowledgeBaseId">
    <div class="page-heading">
      <h1>课程：{{ workspace.course?.name }}</h1>
    </div>
    <CourseDocuments :key="workspace.knowledgeBaseId" :course-id="workspace.knowledgeBaseId" />
  </template>
  <section v-else class="panel">
    <div class="empty-state">
      <p>您需要先进入课程。</p>
      <RouterLink to="/courses" class="button">选择课程</RouterLink>
    </div>
  </section>
</template>
