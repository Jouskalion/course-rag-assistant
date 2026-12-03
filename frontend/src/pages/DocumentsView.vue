<script setup lang="ts">
import CourseDocuments from '../components/CourseDocuments.vue';
import { useWorkspace } from '../stores/workspace';

const workspace = useWorkspace();
</script>

<template>
  <CourseDocuments v-if="workspace.knowledgeBaseId" :key="workspace.knowledgeBaseId"
    :course-id="workspace.knowledgeBaseId" :course-name="workspace.course?.name ?? ''" />
  <section v-else class="panel">
    <div class="empty-state">
      <p>您需要先进入课程。</p>
      <RouterLink to="/courses" class="button">选择课程</RouterLink>
    </div>
  </section>
</template>
