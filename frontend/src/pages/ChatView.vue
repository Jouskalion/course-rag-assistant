<script setup lang="ts">
import CourseChat from '../components/CourseChat.vue';
import WorkspacePage from '../components/WorkspacePage.vue';
</script>

<template>
  <WorkspacePage compact title="AI 问答"
    description="围绕选定的课程资料提问，从回答中的引用回到原文。" empty-hint="选择课程后，即可新建会话或继续上次的问答。" v-slot="{ courseId }">
    <CourseChat :key="courseId" :course-id="courseId" />
  </WorkspacePage>
</template>
