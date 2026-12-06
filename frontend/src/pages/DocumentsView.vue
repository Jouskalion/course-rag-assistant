<script setup lang="ts">
import CourseDocuments from '../components/CourseDocuments.vue';
import { useWorkspace } from '../stores/workspace';

const workspace = useWorkspace();
</script>

<template>
  <!-- 左侧课程树展示全部课程，资料页不再要求先进入课程；courseId 仅决定当前上传目标与默认展开项。 -->
  <CourseDocuments :key="workspace.knowledgeBaseId ?? 'none'"
    :course-id="workspace.knowledgeBaseId ?? ''" :course-name="workspace.course?.name ?? ''" />
</template>
