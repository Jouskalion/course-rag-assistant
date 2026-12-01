<script setup lang="ts">
import CourseDocuments from '../components/CourseDocuments.vue';
import WorkspacePage from '../components/WorkspacePage.vue';
</script>

<template>
  <WorkspacePage title="资料管理" icon="documents"
    description="上传课程 PDF，查看导入进度、原文和索引片段。" empty-hint="选择课程后，就可以上传或查看这门课的 PDF。" v-slot="{ courseId }">
    <CourseDocuments :key="courseId" :course-id="courseId" />
  </WorkspacePage>
</template>
