<script setup lang="ts">
import CourseRetrieval from '../components/CourseRetrieval.vue';
import { useWorkspace } from '../stores/workspace';

const workspace = useWorkspace();
</script>

<template>
  <CourseRetrieval v-if="workspace.knowledgeBaseId" :key="workspace.knowledgeBaseId" :course-id="workspace.knowledgeBaseId" />
  <section v-else class="panel">
    <div class="empty-state">
      <p>您需要先进入课程。</p>
      <RouterLink to="/courses" class="button">选择课程</RouterLink>
    </div>
  </section>
</template>
