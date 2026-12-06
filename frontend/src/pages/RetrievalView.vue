<script setup lang="ts">
import { onScopeDispose, ref } from 'vue';
import CourseRetrieval from '../components/CourseRetrieval.vue';
import type { KnowledgeBase } from '../api/generated';
import { useCourseOptions } from '../composables/useCourseOptions';
import { useWorkspace } from '../stores/workspace';

const workspace = useWorkspace();

// 未选择课程时不再跳课程页，直接在页面内用下拉菜单选课（与问答页共用课程列表读取）。
const { courses, pending: coursesPending, failed: coursesFailed, read: readCourses } = useCourseOptions();
const menu = ref<{ x: number; y: number } | null>(null);

function toggleMenu(event: MouseEvent) {
  if (menu.value) {
    menu.value = null;
    return;
  }
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  menu.value = { x: rect.right + 8, y: rect.top };
  if (!courses.value.length && !coursesPending.value && !coursesFailed.value) void readCourses();
}

function pickCourse(course: KnowledgeBase) {
  menu.value = null;
  if (course.id !== workspace.knowledgeBaseId) workspace.selectCourse(course);
}

function onGlobalPointerDown(event: PointerEvent) {
  const target = event.target as HTMLElement;
  if (menu.value && !target.closest('.doc-tree-menu') && !target.closest('.retrieval-course-switch')) menu.value = null;
}

onScopeDispose(() => window.document.removeEventListener('pointerdown', onGlobalPointerDown, true));
window.document.addEventListener('pointerdown', onGlobalPointerDown, true);
</script>

<template>
  <CourseRetrieval v-if="workspace.knowledgeBaseId" :key="workspace.knowledgeBaseId" :course-id="workspace.knowledgeBaseId" />
  <section v-else class="panel">
    <div class="empty-state">
      <p>选择课程后即可运行检索策略对比。</p>
      <button class="button retrieval-course-switch" type="button" aria-haspopup="menu"
        :aria-expanded="!!menu" @click.stop="toggleMenu($event)">选择课程</button>
    </div>
  </section>

  <!-- 课程下拉菜单：挂在“选择课程”按钮右侧，向右展开直接列出课程。 -->
  <Teleport to="body">
    <div v-if="menu" class="doc-tree-menu" role="menu" aria-label="选择课程"
      :style="{ left: `${menu.x}px`, top: `${menu.y}px` }">
      <p v-if="coursesPending" class="chat-course-note" role="status">正在加载课程…</p>
      <p v-else-if="coursesFailed" class="chat-course-note">课程列表读取失败。
        <button class="button button--small" type="button" @click="readCourses">重试</button>
      </p>
      <button v-else-if="!courses.length" class="chat-course-note" type="button" @click="readCourses">暂无课程，点击重试</button>
      <button v-else v-for="item in courses" :key="item.id" class="chat-course-option" type="button" role="menuitem"
        :aria-pressed="item.id === workspace.knowledgeBaseId" :title="item.name" @click="pickCourse(item)">
        {{ item.name }}
      </button>
    </div>
  </Teleport>
</template>
