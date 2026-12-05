<script setup lang="ts">
import { useRoute } from 'vue-router';
import CourseDocuments from '../components/CourseDocuments.vue';
import { defineAsyncComponent } from 'vue';
import WorkspacePage from '../components/WorkspacePage.vue';

const CourseMindMaps = defineAsyncComponent(() => import('../components/CourseMindMaps.vue'));
const route = useRoute();
</script>

<template>
  <WorkspacePage :compact="route.path === '/documents/maps'" :title="route.path === '/documents/maps' ? '思维导图' : '课程资料'"
    :description="route.path === '/documents/maps' ? '选取课件整理知识点，沿分支回到对应的幻灯片。' : '导入 PDF 和 PowerPoint，查看原文或选择一份资料开始提问。'"
    empty-hint="选择课程后，就可以查看课程资料和思维导图。" v-slot="{ courseId }">
    <CourseMindMaps v-if="route.path === '/documents/maps'" :key="'map-' + courseId" :course-id="courseId" />
    <CourseDocuments v-else :key="courseId" :course-id="courseId" />
  </WorkspacePage>
</template>
