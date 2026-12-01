<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import type { Conversation, KnowledgeBase, KnowledgeBaseList } from '../api/generated';
import { ApiFailure } from '../api/http';
import {
  createKnowledgeBase, deleteKnowledgeBase, getKnowledgeBase, listKnowledgeBases, updateKnowledgeBase,
} from '../api/knowledgeBases';
import { listConversations } from '../api/qa';
import RequestError from '../components/RequestError.vue';
import UiIcon from '../components/UiIcon.vue';
import { useWorkspace } from '../stores/workspace';

const pageSize = 20;
const localDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const workspace = useWorkspace();
const course = computed(() => workspace.course);

const page = ref(1);
const list = ref<KnowledgeBaseList | null>(null);
const listPending = ref(true);
const listError = ref<Error | null>(null);
const lastPage = computed(() => Math.max(1, Math.ceil((list.value?.total ?? 0) / pageSize)));
const confirmedRefreshRevision = ref<number | null>(null);
const canConfirmCreation = computed(() => confirmedRefreshRevision.value === workspace.courseListRevision
  && !listPending.value && !listError.value);

const detailPending = ref(false);
const detailError = ref<Error | null>(null);
const recent = ref<Conversation | null>(null);
const recentPending = ref(false);
const recentError = ref<Error | null>(null);
const notice = ref('');

let listRequest: AbortController | undefined;
let detailRequest: AbortController | undefined;
let recentRequest: AbortController | undefined;
let disposed = false;

async function loadCourses(targetPage = page.value): Promise<boolean> {
  listRequest?.abort();
  const controller = new AbortController();
  const revision = workspace.courseListRevision;
  listRequest = controller;
  page.value = targetPage;
  listPending.value = true;
  listError.value = null;
  try {
    const result = await listKnowledgeBases(targetPage, pageSize, controller.signal);
    if (controller.signal.aborted || revision !== workspace.courseListRevision) return false;
    const finalPage = Math.max(1, Math.ceil(result.total / pageSize));
    if (targetPage > finalPage) {
      return await loadCourses(finalPage);
    }
    list.value = result;
    return true;
  } catch (error) {
    if (!controller.signal.aborted && revision === workspace.courseListRevision) listError.value = asError(error);
    return false;
  } finally {
    if (!controller.signal.aborted && revision === workspace.courseListRevision) listPending.value = false;
  }
}

async function refreshUnconfirmedCreation() {
  const revision = workspace.courseListRevision;
  confirmedRefreshRevision.value = null;
  if (await loadCourses(1) && revision === workspace.courseListRevision) {
    confirmedRefreshRevision.value = revision;
  }
}

function confirmCreationReviewed() {
  if (!canConfirmCreation.value) return;
  workspace.unconfirmedCourseName = null;
  confirmedRefreshRevision.value = null;
}

async function loadDetail(id: string) {
  detailRequest?.abort();
  const controller = new AbortController();
  const revision = workspace.courseListRevision;
  const isCurrent = () => !controller.signal.aborted && workspace.knowledgeBaseId === id
    && workspace.courseListRevision === revision;
  detailRequest = controller;
  detailPending.value = true;
  detailError.value = null;
  try {
    const result = await getKnowledgeBase(id, controller.signal);
    if (isCurrent()) workspace.selectCourse(result);
  } catch (error) {
    if (!isCurrent()) return;
    if (error instanceof ApiFailure && error.status === 404) {
      workspace.selectCourse(null);
      notice.value = '该课程已不存在，已清除当前选择。';
      void loadCourses();
    } else {
      detailError.value = asError(error);
    }
  } finally {
    if (isCurrent()) detailPending.value = false;
  }
}

async function loadRecent(id: string) {
  recentRequest?.abort();
  const controller = new AbortController();
  recentRequest = controller;
  recentPending.value = true;
  recentError.value = null;
  try {
    const result = await listConversations(id, 1, 1, controller.signal);
    if (!controller.signal.aborted && workspace.knowledgeBaseId === id) recent.value = result.items[0] ?? null;
  } catch (error) {
    if (!controller.signal.aborted && workspace.knowledgeBaseId === id) recentError.value = asError(error);
  } finally {
    if (!controller.signal.aborted) recentPending.value = false;
  }
}

watch([() => workspace.knowledgeBaseId, () => workspace.courseListRevision], ([id]) => {
  detailRequest?.abort();
  detailPending.value = false;
  detailError.value = null;
  if (id) void loadDetail(id);
}, { immediate: true });

watch(() => workspace.knowledgeBaseId, id => {
  recentRequest?.abort();
  recentPending.value = false;
  recentError.value = null;
  recent.value = null;
  if (id) void loadRecent(id);
}, { immediate: true });

watch(() => workspace.courseListRevision, () => void loadCourses());
onMounted(() => void loadCourses());
onUnmounted(() => {
  disposed = true;
  listRequest?.abort();
  detailRequest?.abort();
  recentRequest?.abort();
});

function selectCourse(item: KnowledgeBase) {
  if (item.id === workspace.knowledgeBaseId) return;
  notice.value = '';
  workspace.selectCourse(item);
}

type DialogAction = { kind: 'create' } | { kind: 'edit' | 'delete'; target: KnowledgeBase };
const dialog = ref<HTMLDialogElement | null>(null);
const action = ref<DialogAction | null>(null);
const name = ref('');
const description = ref('');
const submitted = ref(false);
const saving = computed(() => workspace.courseWritePending);
const actionError = ref<Error | null>(null);
const dialogTitle = computed(() => {
  if (action.value?.kind === 'edit') return '编辑课程';
  if (action.value?.kind === 'delete') return '删除课程';
  return '新建课程';
});
// Match the course controller's String.strip() before counting Unicode code points.
const nameWhitespace = '[\t-\r\u001c- \u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000]';
const nameEdges = new RegExp('^' + nameWhitespace + '+|' + nameWhitespace + '+$', 'g');
const normalizedName = computed(() => name.value.replace(nameEdges, ''));
const nameLength = computed(() => Array.from(normalizedName.value).length);
const descriptionLength = computed(() => Array.from(description.value).length);
const nameInvalid = computed(() => nameLength.value < 1 || nameLength.value > 80);
const descriptionInvalid = computed(() => descriptionLength.value > 500);

async function openDialog(nextAction: DialogAction) {
  action.value = nextAction;
  name.value = nextAction.kind === 'edit' ? nextAction.target.name : '';
  description.value = nextAction.kind === 'edit' ? nextAction.target.description : '';
  submitted.value = false;
  actionError.value = null;
  notice.value = '';
  await nextTick();
  dialog.value?.showModal();
}

function preventCloseWhileSaving(event: Event) {
  if (saving.value) event.preventDefault();
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error('请求失败，请重试。');
}

function wasCreationRejected(error: unknown): boolean {
  // These responses reject the request before the course is saved.
  return error instanceof ApiFailure && error.status !== null
    && [400, 401, 403, 404, 405, 413, 415, 422, 501].includes(error.status);
}

async function submit() {
  const current = action.value;
  if (!current || saving.value || (current.kind === 'create' && workspace.unconfirmedCourseName)) return;
  submitted.value = true;
  actionError.value = null;
  if (current.kind !== 'delete' && (nameInvalid.value || descriptionInvalid.value)) {
    const field = nameInvalid.value ? '#course-name' : '#course-description';
    dialog.value?.querySelector<HTMLElement>(field)?.focus();
    return;
  }

  const updatedName = normalizedName.value;
  workspace.courseWritePending = true;
  try {
    if (current.kind === 'delete') {
      await deleteKnowledgeBase(current.target.id);
      if (workspace.knowledgeBaseId === current.target.id) workspace.selectCourse(null);
      notice.value = '课程已删除。';
    } else {
      if (current.kind === 'edit') {
        const updated = await updateKnowledgeBase(current.target.id, {
          name: updatedName, description: description.value,
        });
        if (workspace.knowledgeBaseId === updated.id) workspace.selectCourse(updated);
        notice.value = '课程已更新。';
      } else {
        const created = await createKnowledgeBase(
          description.value ? { name: updatedName, description: description.value } : { name: updatedName },
        );
        if (typeof created?.id !== 'string' || !created.id) throw new Error('后端未返回新建课程编号。');
        if (!disposed) workspace.selectCourse(created);
        notice.value = '课程已创建。';
      }
    }

    if (!disposed) {
      dialog.value?.close();
      if (current.kind === 'create') page.value = 1;
    }
    workspace.invalidateCourses();
  } catch (error) {
    if (current.kind === 'create' && !wasCreationRejected(error)) {
      workspace.unconfirmedCourseName = updatedName;
      if (!disposed) dialog.value?.close();
      return;
    }
    if (!disposed) actionError.value = asError(error);
    if (current.kind !== 'create' && error instanceof ApiFailure && error.status === 404) {
      if (workspace.knowledgeBaseId === current.target.id) workspace.selectCourse(null);
      workspace.invalidateCourses();
    }
  } finally {
    workspace.courseWritePending = false;
  }
}
</script>

<template>
  <header class="course-hero" aria-labelledby="course-hero-title">
    <div class="course-hero-copy">
      <h1 id="course-hero-title">课程管理</h1>
      <p>整理课程资料，围绕资料提问，随时查阅引用原文。</p>
      <button class="button button--primary course-hero-action" type="button"
        :disabled="!!listError || !list || saving || !!workspace.unconfirmedCourseName"
        @click="openDialog({ kind: 'create' })">
        <UiIcon name="add" />新建课程
      </button>
    </div>
  </header>

  <div v-if="workspace.unconfirmedCourseName" class="request-error notice">
    <p role="alert">
      无法确认「{{ workspace.unconfirmedCourseName }}」是否已创建。请刷新并核对课程列表，再决定是否重新提交。
    </p>
    <div class="button-group">
      <button type="button" class="button button--small" :disabled="listPending"
        @click="refreshUnconfirmedCreation">刷新课程列表</button>
      <button v-if="canConfirmCreation" type="button" class="button button--small"
        @click="confirmCreationReviewed">已核对课程列表</button>
    </div>
  </div>
  <p v-if="saving" class="notice" role="status">正在提交课程变更…</p>
  <p v-if="notice" class="notice" role="status">{{ notice }}</p>
  <div class="course-grid">
    <section class="panel course-library-panel" aria-labelledby="course-list-heading" :aria-busy="listPending">
      <div class="panel-heading">
        <h2 id="course-list-heading"><UiIcon name="courses" />课程列表</h2>
        <span v-if="list && !listError" class="count-pill">共 {{ list.total }} 门</span>
      </div>
      <p v-if="listPending" class="panel-message" role="status">正在加载课程…</p>
      <RequestError v-else-if="listError" :error="listError" unavailable-message="当前后端尚未实现课程列表接口。">
        <button type="button" class="button button--small" @click="loadCourses()">重试</button>
      </RequestError>
      <template v-else-if="list">
        <div v-if="!list.items.length" class="empty-state empty-state--library">
          <span class="empty-symbol"><UiIcon name="documents" /></span>
          <h3>创建你的第一门课程</h3>
          <p>每门课程都有独立的资料库和问答记录。</p>
          <button type="button" class="text-action" :disabled="saving || !!workspace.unconfirmedCourseName"
            @click="openDialog({ kind: 'create' })">新建课程<UiIcon name="next" /></button>
        </div>
        <ul v-else class="course-list">
          <li v-for="item in list.items" :key="item.id">
            <button type="button" class="course-row" :aria-pressed="item.id === workspace.knowledgeBaseId"
              @click="selectCourse(item)">
              <span class="row-symbol"><UiIcon name="book" /></span>
              <span class="course-row-copy"><span class="course-row-name">{{ item.name }}</span>
                <span class="course-row-meta">{{ item.document_count }} 份资料</span></span>
              <UiIcon class="row-indicator" :name="item.id === workspace.knowledgeBaseId ? 'check' : 'chevron'" />
            </button>
          </li>
        </ul>
        <nav v-if="lastPage > 1" class="pagination" aria-label="课程列表分页">
          <button type="button" class="button button--small" :disabled="page <= 1"
            @click="loadCourses(page - 1)">上一页</button>
          <span>第 {{ page }} / {{ lastPage }} 页</span>
          <button type="button" class="button button--small" :disabled="page >= lastPage"
            @click="loadCourses(page + 1)">下一页</button>
        </nav>
      </template>
    </section>

    <section class="panel" aria-labelledby="course-detail-heading">
      <div class="panel-heading">
        <h2 id="course-detail-heading"><UiIcon :name="course ? 'book' : 'guide'" />{{ course ? '课程详情' : '使用指南' }}</h2>
        <div v-if="course" class="button-group">
          <button type="button" class="button button--small" :disabled="saving || detailPending || !!detailError"
            @click="openDialog({ kind: 'edit', target: course })"><UiIcon name="edit" />编辑</button>
          <button type="button" class="button button--small button--danger-text"
            :disabled="saving || detailPending || !!detailError || course.document_count > 0"
            @click="openDialog({ kind: 'delete', target: course })">删除</button>
        </div>
      </div>
      <ol v-if="!course" class="course-guide">
        <li><span class="guide-symbol"><UiIcon name="courses" /></span>
          <div><h3>建立课程</h3><p>新建一门课程，或从列表选择已有课程。</p></div></li>
        <li><span class="guide-symbol"><UiIcon name="documents" /></span>
          <div><h3>导入资料</h3><p>上传 PDF 或 PowerPoint，查看导入进度。</p></div></li>
        <li><span class="guide-symbol"><UiIcon name="chat" /></span>
          <div><h3>提问与溯源</h3><p>选定资料提问，点击回答中的引用查看原页。</p></div></li>
      </ol>
      <template v-else>
        <p v-if="detailPending" class="panel-message" role="status">正在加载课程详情…</p>
        <RequestError v-else-if="detailError" :error="detailError">
          <button type="button" class="button button--small" @click="loadDetail(course.id)">重试</button>
        </RequestError>
        <div v-else class="course-detail">
          <h3>{{ course.name }}</h3>
          <p class="course-description">{{ course.description || '暂无课程说明。' }}</p>
          <dl class="course-stats">
            <div><dt>资料总数</dt><dd>{{ course.document_count }}</dd></div>
            <div><dt>可用于问答的资料</dt><dd>{{ course.ready_document_count }}</dd></div>
          </dl>
          <div class="button-group course-shortcuts">
            <RouterLink to="/documents" class="button button--primary"><UiIcon name="documents" />管理资料</RouterLink>
            <RouterLink to="/chat" class="button"><UiIcon name="chat" />进入问答</RouterLink>
          </div>
          <p v-if="course.document_count > 0" class="muted">课程仍有资料，暂时无法删除。</p>

          <section class="recent-section" aria-labelledby="recent-heading">
            <h4 id="recent-heading">最近会话</h4>
            <p v-if="recentPending" class="muted" role="status">正在加载会话…</p>
            <RequestError v-else-if="recentError" :error="recentError">
              <button type="button" class="button button--small" @click="loadRecent(course.id)">重试</button>
            </RequestError>
            <template v-else-if="recent">
              <RouterLink to="/chat" class="recent-title" @click="workspace.selectConversation(recent)">
                {{ recent.title }}<UiIcon name="next" />
              </RouterLink>
              <time class="muted" :datetime="recent.updated_at">{{ localDate.format(new Date(recent.updated_at)) }}</time>
            </template>
            <p v-else class="muted">这门课程还没有会话。</p>
          </section>
        </div>
      </template>
    </section>
  </div>

  <dialog ref="dialog" class="course-dialog" aria-labelledby="dialog-title" @cancel="preventCloseWhileSaving">
    <form v-if="action" @submit.prevent="submit" novalidate>
      <h2 id="dialog-title">{{ dialogTitle }}</h2>
      <template v-if="action.kind === 'delete'">
        <p>确定删除「{{ action.target.name }}」？</p>
        <p class="muted">只有没有资料、导图、会话和活动任务的课程可以删除。</p>
      </template>
      <template v-else>
        <label for="course-name">课程名称</label>
        <input id="course-name" v-model="name" type="text" required autofocus :disabled="saving"
          :aria-invalid="submitted && nameInvalid" aria-describedby="course-name-hint" />
        <p id="course-name-hint" class="field-hint" :class="{ 'field-error': submitted && nameInvalid }">
          {{ submitted && nameInvalid ? '去掉首尾空白后，名称须为 1 至 80 个字符。' : `${nameLength} / 80` }}
        </p>
        <label for="course-description">课程说明 <span class="muted">（可选）</span></label>
        <textarea id="course-description" v-model="description" rows="4" :disabled="saving"
          :aria-invalid="submitted && descriptionInvalid" aria-describedby="course-description-hint" />
        <p id="course-description-hint" class="field-hint"
          :class="{ 'field-error': submitted && descriptionInvalid }">
          {{ submitted && descriptionInvalid ? '说明不能超过 500 个字符。' : `${descriptionLength} / 500` }}
        </p>
      </template>
      <RequestError v-if="actionError" :error="actionError" />
      <div class="dialog-actions">
        <button type="button" class="button" :autofocus="action.kind === 'delete'" :disabled="saving"
          @click="dialog?.close()">取消</button>
        <button type="submit" class="button"
          :class="action.kind === 'delete' ? 'button--danger' : 'button--primary'" :disabled="saving">
          {{ saving ? '正在提交…' : action.kind === 'delete' ? '确认删除' : '保存课程' }}
        </button>
      </div>
    </form>
  </dialog>
</template>
