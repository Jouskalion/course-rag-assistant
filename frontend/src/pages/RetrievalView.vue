<script setup lang="ts">
import CourseRetrieval from '../components/CourseRetrieval.vue';
import WorkspacePage from '../components/WorkspacePage.vue';
</script>

<template>
  <WorkspacePage title="检索调试" icon="retrieval"
    description="比较关键词、向量和混合检索，查看各策略命中的原文片段。" empty-hint="选择课程后，即可在其资料范围内比较检索结果。" v-slot="{ courseId }">
    <CourseRetrieval :key="courseId" :course-id="courseId" />
  </WorkspacePage>
</template>
