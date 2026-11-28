<script setup lang="ts">
import { useWorkspace } from '../stores/workspace';

defineProps<{ title: string; status: string }>();
const workspace = useWorkspace();
</script>

<template>
  <div class="page-heading">
    <h1>{{ title }}</h1>
  </div>
  <section class="panel">
    <div class="empty-state">
      <h2>{{ workspace.course ? '功能尚未开放' : '未选择课程' }}</h2>
      <p>{{ workspace.course ? status : '请先在课程管理中选择一门课程。' }}</p>
      <RouterLink v-if="!workspace.course" to="/" class="button">前往课程管理</RouterLink>
    </div>
  </section>
</template>
