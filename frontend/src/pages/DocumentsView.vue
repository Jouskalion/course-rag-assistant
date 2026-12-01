<script setup lang="ts">
import { useRoute } from 'vue-router';
import CourseDocuments from '../components/CourseDocuments.vue';
import CourseMindMaps from '../components/CourseMindMaps.vue';
import UiIcon from '../components/UiIcon.vue';
import WorkspacePage from '../components/WorkspacePage.vue';

const route = useRoute();
</script>

<template>
  <WorkspacePage title="资料管理" icon="documents" description="管理课程原文，或把幻灯片整理成知识导图。"
    empty-hint="选择课程后，就可以查看课程资料和思维导图。" v-slot="{ courseId }">
    <nav class="resource-tabs" aria-label="资料工具">
      <RouterLink to="/documents"><UiIcon name="files" />课程资料</RouterLink>
      <RouterLink to="/documents/maps"><UiIcon name="map" />思维导图</RouterLink>
    </nav>
    <CourseMindMaps v-if="route.path === '/documents/maps'" :key="'map-' + courseId" :course-id="courseId" />
    <CourseDocuments v-else :key="courseId" :course-id="courseId" />
  </WorkspacePage>
</template>
