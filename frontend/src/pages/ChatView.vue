<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import CourseChat from '../components/CourseChat.vue';
import { useCourseOptions } from '../composables/useCourseOptions';
import { useWorkspace } from '../stores/workspace';

const workspace = useWorkspace();
const { courses, pending, failed, read } = useCourseOptions();

// 未选课程时的页内下拉菜单：展开后直接选课程，选中即进入该课程的会话。
const pickerOpen = ref(false);
const pickerBar = ref<HTMLElement | null>(null);

function togglePicker() {
  pickerOpen.value = !pickerOpen.value;
  if (pickerOpen.value && !courses.value.length && !pending.value && !failed.value) void read();
}

function pick(course: { id: string }) {
  pickerOpen.value = false;
  if (course.id !== workspace.knowledgeBaseId) workspace.selectCourse(courses.value.find(c => c.id === course.id) ?? null);
}

function closeOnOutside(event: MouseEvent) {
  if (pickerOpen.value && pickerBar.value && !pickerBar.value.contains(event.target as Node)) pickerOpen.value = false;
}

onMounted(() => document.addEventListener('click', closeOnOutside));
onBeforeUnmount(() => document.removeEventListener('click', closeOnOutside));
</script>

<template>
  <CourseChat v-if="workspace.knowledgeBaseId" :key="workspace.knowledgeBaseId" :course-id="workspace.knowledgeBaseId" />
  <section v-else class="panel">
    <div class="empty-state">
      <h2>选择课程</h2>
      <p>先选择一门课程，再查看该课程的问答会话。</p>
      <div ref="pickerBar" class="chat-course-bar chat-course-bar--picker">
        <button class="button" type="button" :aria-expanded="pickerOpen" @click="togglePicker">选择课程</button>
        <div v-if="pickerOpen" class="chat-course-menu" role="menu" aria-label="选择课程">
          <p v-if="pending" class="chat-course-note" role="status">正在加载课程…</p>
          <p v-else-if="failed" class="chat-course-note">课程列表读取失败。
            <button class="button button--small" type="button" @click="read">重试</button>
          </p>
          <button v-else-if="!courses.length" class="chat-course-note" type="button" @click="read">暂无课程，点击重试</button>
          <button v-else v-for="item in courses" :key="item.id" class="chat-course-option" type="button" role="menuitem"
            :title="item.name" @click="pick(item)">
            {{ item.name }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
