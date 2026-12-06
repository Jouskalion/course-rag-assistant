<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref } from 'vue';
import { listAllDocuments } from '../api/documents';
import type { Document } from '../api/generated';
import { useDocumentRead } from '../composables/useDocumentRead';
import { useCourseOptions } from '../composables/useCourseOptions';
import { searchStrategies, useRetrievalComparison } from '../composables/useRetrievalComparison';
import { useWorkspace } from '../stores/workspace';
import RequestError from './RequestError.vue';
import RetrievalResults from './RetrievalResults.vue';
import type { KnowledgeBase } from '../api/generated';

const { courseId } = defineProps<{ courseId: string }>();
const workspace = useWorkspace();
const documents = useDocumentRead<Document[]>();
const { lastRun, running, run, cancel } = useRetrievalComparison();
const { courses, pending: coursesPending, failed: coursesFailed, read: readCourses } = useCourseOptions();
const maxDocuments = 100;
const query = ref('');
const topK = ref(6);
const selected = ref<string[]>([]);
const selectedIds = computed(() => new Set(selected.value));
const eligible = computed(() => (documents.data.value ?? []).filter(item => item.status === 'ready' && item.enabled));
const eligibleIds = computed(() => new Set(eligible.value.map(item => item.id)));
const unavailableCount = computed(() => selected.value.filter(id => !eligibleIds.value.has(id)).length);
const documentNames = computed(() => new Map(documents.data.value?.map(item => [item.id, item.file_name])));
const queryLength = computed(() => Array.from(query.value.trim()).length);
const canSearch = computed(() => !running.value && !!documents.data.value && !documents.pending.value && !documents.error.value
  && selected.value.length > 0 && selected.value.length <= maxDocuments && !unavailableCount.value
  && queryLength.value >= 1 && queryLength.value <= 2000);

function readDocuments() {
  if (running.value) return;
  void documents.load(signal => listAllDocuments(courseId, AbortSignal.any([signal, AbortSignal.timeout(15_000)])), true);
}

onMounted(readDocuments);

function toggle(id: string, event: Event) {
  const input = event.target as HTMLInputElement;
  if (running.value || documents.pending.value || documents.error.value || !eligibleIds.value.has(id)
    || (input.checked && selected.value.length >= maxDocuments)) {
    input.checked = selectedIds.value.has(id);
    return;
  }
  selected.value = input.checked ? [...selectedIds.value, id] : selected.value.filter(item => item !== id);
}

// 全选是清单里第一个勾选项：勾上=全选，取消=清空。
const allSelected = computed(() => eligible.value.length > 0 && eligible.value.every(item => selectedIds.value.has(item.id)));

function toggleSelectAll() {
  if (running.value || documents.pending.value || documents.error.value || !eligible.value.length
    || eligible.value.length > maxDocuments) return;
  selected.value = allSelected.value ? [] : eligible.value.map(item => item.id);
}

function submit() {
  if (!canSearch.value) return;
  // 固定三策略并行对比；提交入口只有搜索条右侧的放大镜按钮。
  void run({ knowledge_base_id: courseId, document_ids: selected.value, query: query.value.trim(), top_k: topK.value },
    searchStrategies);
}

// 步进器上下箭头：在 1–10 内加减 1；数字本身不可直接输入。
function stepTopK(delta: number) {
  if (running.value) return;
  topK.value = Math.min(10, Math.max(1, topK.value + delta));
}

// 资料范围下拉菜单：挂在设置行正下方、宽度与设置行一致，点外部关闭。
const scopeMenu = ref<{ left: number; top: number; width: number } | null>(null);

function toggleScopeMenu(event: MouseEvent) {
  if (scopeMenu.value) {
    scopeMenu.value = null;
    return;
  }
  const row = (event.currentTarget as HTMLElement).closest('.retrieval-setting-row');
  const rect = (row ?? (event.currentTarget as HTMLElement)).getBoundingClientRect();
  scopeMenu.value = { left: rect.left, top: rect.bottom + 8, width: rect.width };
}

// 选择课程：与资料范围同款下拉，列出全部课程，点选即切换当前课程（组件随之重挂）。
const currentCourseName = computed(() => workspace.course?.name ?? courseId);
const courseMenu = ref<{ left: number; top: number; width: number } | null>(null);

function toggleCourseMenu(event: MouseEvent) {
  if (courseMenu.value) {
    courseMenu.value = null;
    return;
  }
  const row = (event.currentTarget as HTMLElement).closest('.retrieval-setting-row');
  const rect = (row ?? (event.currentTarget as HTMLElement)).getBoundingClientRect();
  courseMenu.value = { left: rect.left, top: rect.bottom + 8, width: rect.width };
  if (!courses.value.length && !coursesPending.value && !coursesFailed.value) void readCourses();
}

function pickCourse(course: KnowledgeBase) {
  courseMenu.value = null;
  if (course.id !== workspace.knowledgeBaseId) workspace.selectCourse(course);
}

function onGlobalPointerDown(event: PointerEvent) {
  const target = event.target as HTMLElement;
  const insideMenu = target.closest('.retrieval-scope-menu');
  const insideTrigger = target.closest('.retrieval-scope-trigger');
  if (scopeMenu.value && !insideMenu && !insideTrigger) scopeMenu.value = null;
  if (courseMenu.value && !insideMenu && !insideTrigger) courseMenu.value = null;
}

onScopeDispose(() => window.document.removeEventListener('pointerdown', onGlobalPointerDown, true));
window.document.addEventListener('pointerdown', onGlobalPointerDown, true);
</script>

<template>
  <div class="retrieval-workspace">
    <section class="panel">
      <form class="retrieval-form" @submit.prevent="submit">
        <!-- 居中的搜索胶囊条：placeholder 即“检索问题”，右侧蓝色放大镜按钮提交；超限时右上角弹窗。 -->
        <div class="retrieval-searchbar">
          <input v-model="query" class="retrieval-searchbar-input" type="text" placeholder="检索问题"
            :aria-invalid="queryLength > 2000" aria-label="检索问题">
          <button class="retrieval-searchbar-go" type="submit" aria-label="运行对比"
            :title="running ? '检索中…' : '运行对比'" :disabled="!canSearch">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></svg>
          </button>
        </div>
        <p v-if="queryLength > 2000" class="chat-limit-toast chat-limit-toast--right" role="status">最多接收 2000 个字符输入</p>
        <fieldset class="retrieval-fields" :disabled="running">
          <!-- 设置行：左侧彩色段放设置项名，分割点略偏右；右侧浅色段放值。
               结果条数：数字左右各一个上下箭头，数字不可直接输入。 -->
          <div class="retrieval-setting-row">
            <div class="retrieval-row-name">结果条数</div>
            <div class="retrieval-row-value">
              <button type="button" class="retrieval-topk-arrow" aria-label="增加" @click="stepTopK(1)">
                <svg viewBox="0 0 8 5" aria-hidden="true"><path d="M4 0l4 5H0z" /></svg>
              </button>
              <span class="retrieval-topk-value">{{ topK }}</span>
              <button type="button" class="retrieval-topk-arrow" aria-label="减少" @click="stepTopK(-1)">
                <svg viewBox="0 0 8 5" aria-hidden="true"><path d="M4 5L0 0h8z" /></svg>
              </button>
            </div>
          </div>
          <!-- 选择课程：与资料范围同款下拉，点选即更换当前课程。 -->
          <div class="retrieval-setting-row">
            <div class="retrieval-row-name">选择课程</div>
            <div class="retrieval-row-value">
              <button type="button" class="retrieval-scope-trigger" aria-haspopup="menu" :aria-expanded="!!courseMenu"
                @click.stop="toggleCourseMenu($event)">
                <span class="retrieval-scope-label" :title="currentCourseName">{{ currentCourseName }}</span>
                <svg viewBox="0 0 12 7" aria-hidden="true"><path d="M1 1l5 5 5-5" /></svg>
              </button>
            </div>
          </div>
          <!-- 资料范围：无框文字“已选 N 份”居中，下拉箭头钉在行最右，点开下拉菜单。 -->
          <div class="retrieval-setting-row">
            <div class="retrieval-row-name">资料范围</div>
            <div class="retrieval-row-value">
              <button type="button" class="retrieval-scope-trigger" aria-haspopup="menu" :aria-expanded="!!scopeMenu"
                @click.stop="toggleScopeMenu($event)">
                <span class="retrieval-scope-label">已选 {{ selected.length }} 份</span>
                <svg viewBox="0 0 12 7" aria-hidden="true"><path d="M1 1l5 5 5-5" /></svg>
              </button>
            </div>
          </div>
        </fieldset>
        <p v-if="documents.pending.value" class="document-status-note" role="status">正在读取课程资料…</p>
        <RequestError v-else-if="documents.error.value" :error="documents.error.value"
          unavailable-message="资料列表接口尚未实现（HTTP 501）。">
          <button class="button button--small" type="button" @click="readDocuments">重新读取资料</button>
        </RequestError>
        <p v-else-if="!eligible.length" class="document-status-note">本课程暂无已就绪且已启用的资料。请在资料页完成导入并启用。</p>
        <p v-if="unavailableCount && !documents.pending.value && !documents.error.value" class="field-error" role="status">
          已选资料有 {{ unavailableCount }} 份当前不可检索，请调整范围。
        </p>
        <!-- 仅在检索进行中显示“停止等待”；空闲时不占用版面。 -->
        <div v-if="running" class="retrieval-actions">
          <div class="button-group">
            <button class="button" type="button" @click="cancel">停止等待</button>
          </div>
        </div>
      </form>
    </section>

    <!-- 资料范围下拉菜单：宽度与设置行一致；全选为清单第一个勾选项。 -->
    <Teleport to="body">
      <div v-if="scopeMenu" class="doc-tree-menu retrieval-scope-menu" role="menu" aria-label="选择资料"
        :style="{ left: `${scopeMenu.left}px`, top: `${scopeMenu.top}px`, width: `${scopeMenu.width}px` }">
        <div v-if="documents.pending.value" class="chat-course-note" role="status">正在读取课程资料…</div>
        <div v-else-if="documents.error.value" class="chat-course-note">资料列表读取失败。</div>
        <div v-else-if="!eligible.length" class="chat-course-note">本课程暂无可检索资料。</div>
        <div v-else class="retrieval-scope-options">
          <label class="chat-choice retrieval-scope-all">
            <input type="checkbox" :checked="allSelected"
              :disabled="running || documents.pending.value || eligible.length > maxDocuments" @change="toggleSelectAll">
            <span>全选</span>
          </label>
          <label v-for="item in eligible" :key="item.id" class="chat-choice">
            <input type="checkbox" :checked="selectedIds.has(item.id)"
              :disabled="!selectedIds.has(item.id) && selected.length >= maxDocuments" @change="toggle(item.id, $event)">
            <span :title="item.file_name">{{ item.file_name }}</span>
          </label>
        </div>
      </div>
    </Teleport>

    <!-- 选择课程下拉菜单：与资料范围同款容器，课程以选项按钮列出，点选切换。 -->
    <Teleport to="body">
      <div v-if="courseMenu" class="doc-tree-menu retrieval-scope-menu" role="menu" aria-label="更换课程"
        :style="{ left: `${courseMenu.left}px`, top: `${courseMenu.top}px`, width: `${courseMenu.width}px` }">
        <div v-if="coursesPending" class="chat-course-note" role="status">正在加载课程…</div>
        <div v-else-if="coursesFailed" class="chat-course-note">
          课程列表读取失败。
          <button class="button button--small" type="button" @click="readCourses">重试</button>
        </div>
        <div v-else-if="!courses.length" class="chat-course-note">
          暂无课程。
          <button class="button button--small" type="button" @click="readCourses">重试</button>
        </div>
        <div v-else class="retrieval-scope-options">
          <button v-for="item in courses" :key="item.id" class="chat-course-option" type="button" role="menuitem"
            :aria-pressed="item.id === courseId" :title="item.name" @click="pickCourse(item)">
            {{ item.name }}
          </button>
        </div>
      </div>
    </Teleport>
    <RetrievalResults :comparison="lastRun" :running="running" :document-names="documentNames" />
  </div>
</template>
