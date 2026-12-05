<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useQaWrites } from '../stores/qaWrites';
import type { Conversation, KnowledgeBase, KnowledgeBaseList } from '../api/generated';
import { ApiFailure } from '../api/http';
import {
  createKnowledgeBase, deleteKnowledgeBase, getKnowledgeBase, listKnowledgeBases, updateKnowledgeBase,
} from '../api/knowledgeBases';
import { listConversations } from '../api/qa';
import RequestError from '../components/RequestError.vue';
import HomeDocuments from '../components/HomeDocuments.vue';
import UiIcon from '../components/UiIcon.vue';
import OverviewUpload from '../components/OverviewUpload.vue';
import FeatureLinks from '../components/FeatureLinks.vue';
import { listMaps } from '../api/mindMaps';
import { useDocumentRead } from '../composables/useDocumentRead';
import { useMaterials } from '../stores/materials';
import { useWorkspace } from '../stores/workspace';

const router = useRouter();
const qaWrites = useQaWrites();
const pageSize = 20;
const localDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const workspace = useWorkspace();
const course = computed(() => workspace.course);

const questionLocked = computed(() => {
  const phase = course.value && qaWrites.conversations.get(course.value.id)?.phase;
  return phase === 'pending' || phase === 'unknown';
});
const quickQuestionValid = computed(() => {
  const length = Array.from(workspace.newQuestion.question.trim()).length;
  return length > 0 && length <= 2000;
});
function askFromDesk() {
  const selected = course.value;
  if (!selected?.ready_document_count || !quickQuestionValid.value || questionLocked.value) return;
  const question = workspace.newQuestion.question.trim();
  workspace.beginQuestion(null);
  workspace.newQuestion.title = '';
  void qaWrites.saveConversation(selected.id, {
    kind: 'create', draftId: workspace.newQuestion.id, firstQuestion: question,
    body: { knowledge_base_id: selected.id, scope: 'all', title: Array.from(question).slice(0, 36).join('') },
  });
  void router.push('/chat');
}

const catalog = ref<HTMLElement | null>(null);
const uploader = ref<InstanceType<typeof OverviewUpload> | null>(null);
const materials = useMaterials();
const mapCount = useDocumentRead<number>();
const sessionTotal = ref<number | null>(null);
const search = ref('');
const expanded = ref(false);
const matches = useDocumentRead<KnowledgeBase[]>();
const filtered = computed(() => {
  const term = search.value.trim().toLocaleLowerCase();
  if (term) return (matches.data.value ?? []).filter(item => (item.name+' '+item.description).toLocaleLowerCase().includes(term));
  return expanded.value ? list.value?.items ?? [] : (list.value?.items ?? []).slice(0, 4);
});
watch([() => !!search.value.trim(), () => workspace.courseListRevision], ([enabled]) => {
  matches.reset();
  if (enabled) void findCourses();
});
function findCourses() {
  return matches.load(async signal => {
    const all: KnowledgeBase[] = [];
    let total = 0;
    for (let n = 1; n === 1 || all.length < total; n++) {
      const result = await listKnowledgeBases(n, pageSize, signal);
      total = result.total;
      all.push(...result.items);
      if (!result.items.length) break;
    }
    return all;
  });
}
function focusCatalog() {
  expanded.value = true;
  catalog.value?.scrollIntoView({ block: 'start' });
  catalog.value?.querySelector<HTMLElement>('input')?.focus({ preventScroll: true });
}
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
const recent = ref<Conversation[]>([]);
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
    const result = await listConversations(id, 1, 3, controller.signal);
    if (!controller.signal.aborted && workspace.knowledgeBaseId === id) { recent.value = result.items; sessionTotal.value = result.total; }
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
  recent.value = [];
  sessionTotal.value = null;
  mapCount.reset();
  if (id) {
    void loadRecent(id);
    void mapCount.load(async signal => (await listMaps(id, signal)).items.length);
  }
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
        if (!disposed) { workspace.selectCourse(created); uploader.value?.resume(created); }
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
  <header class="spec-page-head">
    <div><h1 class="page-title">课程概览</h1><p class="page-desc">上传课件后，系统自动整理知识点并建立可提问的知识索引。</p></div>
    <div class="button-group"><button class="btn btn-outline" @click="uploader?.browse()">批量导入</button>
      <button class="btn btn-primary course-hero-action" :disabled="!!listError || !list || saving || !!workspace.unconfirmedCourseName" @click="openDialog({ kind: 'create' })">新建课程</button></div>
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

  <div class="metric-grid">
    <div class="card card-hover metric"><div>课程总数<span class="tag tag-brand">课程库</span></div><b>{{ list?.total ?? '—' }}</b><small>当前工作区的全部课程</small></div>
    <div class="card card-hover metric"><div>课程会话<span class="tag tag-accent">AI 问答</span></div><b>{{ sessionTotal ?? '—' }}</b><small>{{ course?.name ?? '选课后查看会话数' }}</small></div>
    <div class="card card-hover metric"><div>知识点片段<span class="tag tag-success">已索引</span></div><b>{{ course?.ready_chunk_count ?? '—' }}</b><small>{{ course ? '来自 ' + materials.published.length + ' 份已解析资料' : '选课后查看课件索引' }}</small></div>
    <div class="card card-hover metric"><div>思维导图<span class="tag tag-violet">已保存</span></div><b>{{ mapCount.data.value ?? '—' }}</b><small>{{ course ? '当前课程的导图版本' : '选课后查看导图版本' }}</small></div>
  </div>
  <div class="overview-middle"><OverviewUpload ref="uploader" :courses="list?.items ?? []" @create="openDialog({ kind: 'create' })" @catalog="focusCatalog" /><FeatureLinks /></div>
  <section ref="catalog" class="card course-table" aria-labelledby="course-list-heading">
    <header class="catalog-head"><h2 id="course-list-heading" class="section-title">最近课程</h2>
      <div class="button-group"><label class="searchbox"><UiIcon name="search"/><input v-model="search" type="search" placeholder="搜索课程" aria-label="搜索课程" /></label>
      <button class="btn btn-outline btn-sm" @click="expanded = !expanded; if (!expanded) { search = ''; loadCourses(1); }">{{ expanded ? '收起' : '查看全部' }}</button></div></header>
    <p v-if="listPending || (search && matches.pending.value)" class="panel-message" role="status">正在加载课程…</p>
    <RequestError v-else-if="listError || matches.error.value" :error="(listError ?? matches.error.value)!"><button class="btn btn-outline btn-sm" @click="search ? findCourses() : loadCourses()">重试</button></RequestError>
    <template v-else>
      <div class="table-scroll"><table class="table"><thead><tr><th>课程名称</th><th>课件</th><th>知识点片段</th><th>状态</th><th>更新时间</th><th>操作</th></tr></thead>
        <tbody><tr v-for="item in filtered" :key="item.id" :class="{ 'selected-course': item.id === course?.id }">
          <td><button type="button" class="course-row table-name" :aria-pressed="item.id === course?.id" @click="selectCourse(item)"><strong class="course-row-name">{{ item.name }}</strong><small v-if="item.description">{{ item.description }}</small></button></td>
          <td>{{ item.document_count }} 份</td><td>{{ item.ready_chunk_count }} 个</td>
          <td><span class="tag" :class="item.ready_document_count ? 'tag-success' : 'tag-outline'"><i class="dotc"></i>{{ item.ready_document_count ? '可提问' : '待导入' }}</span></td>
          <td><time :datetime="item.updated_at">{{ localDate.format(new Date(item.updated_at)) }}</time></td>
          <td><div class="button-group"><button class="btn btn-soft btn-sm" @click="selectCourse(item); router.push(item.ready_document_count ? '/chat' : '/documents')">{{ item.ready_document_count ? '提问' : '导入' }}</button>
            <button class="icon-btn" :aria-label="'编辑课程 ' + item.name" title="编辑课程" @click="openDialog({kind:'edit',target:item})"><UiIcon name="edit"/></button></div></td>
        </tr></tbody></table></div>
      <p v-if="!filtered.length" class="panel-message">{{ search ? '没有匹配的课程。' : '还没有课程。点击「新建课程」开始。' }}</p>
      <nav v-if="expanded && !search && lastPage > 1" class="pagination" aria-label="课程列表分页"><button class="btn btn-outline btn-sm" :disabled="page <= 1" @click="loadCourses(page-1)">上一页</button><span>{{ page }} / {{ lastPage }}</span><button class="btn btn-outline btn-sm" :disabled="page >= lastPage" @click="loadCourses(page+1)">下一页</button></nav>
    </template>
    <div v-if="course" class="catalog-actions"><span>当前课程 <strong>{{ course.name }}</strong></span>
      <RouterLink to="/documents" class="text-action">课程资料</RouterLink><button class="text-action" :disabled="saving || detailPending || !!detailError" @click="openDialog({kind:'edit',target:course})">编辑课程</button>
      <button class="text-action danger-link" :disabled="saving || detailPending || !!detailError || course.document_count > 0" @click="openDialog({kind:'delete',target:course})">删除</button></div>
    <RequestError v-if="detailError && course" :error="detailError"><button class="btn btn-outline" @click="loadDetail(course.id)">重新读取</button></RequestError>
  </section>
  <section v-if="course" class="overview-continuation card">
    <header class="catalog-head"><h2 class="section-title">继续学习</h2><div class="button-group"><RouterLink to="/study/assignment" class="btn btn-soft btn-sm">学习工作台</RouterLink><RouterLink to="/retrieval" class="btn btn-outline btn-sm">检索调试</RouterLink></div></header>
    <div class="continue-grid"><div><h3>最近问答</h3><RequestError v-if="recentError" :error="recentError"><button class="text-action" @click="loadRecent(course.id)">重试</button></RequestError>
      <p v-else-if="recentPending">正在加载会话…</p>
      <ul v-else-if="recent.length" class="recent-list"><li v-for="item in recent" :key="item.id"><RouterLink to="/chat" class="recent-title" @click="workspace.selectConversation(item)">{{ item.title }}</RouterLink></li></ul>
      <p v-else>这门课还没有会话。</p>
      <form v-if="course.ready_document_count" class="quick-question" @submit.prevent="askFromDesk"><input id="desk-question" v-model="workspace.newQuestion.question" placeholder="向当前课程提问" aria-label="向课程提问" /><button class="btn btn-primary btn-sm" aria-label="发送课程问题" :disabled="questionLocked || !quickQuestionValid">发送</button></form>
    </div><HomeDocuments :key="course.id" :course-id="course.id" /></div>
  </section>

  <dialog ref="dialog" class="course-dialog" aria-labelledby="dialog-title" @cancel="preventCloseWhileSaving" @close="uploader?.clearFiles()">
    <form v-if="action" @submit.prevent="submit" novalidate>
      <h2 id="dialog-title">{{ dialogTitle }}</h2>
      <template v-if="action.kind === 'delete'">
        <p>确定删除「{{ action.target.name }}」？</p>
        <p class="muted">请先清空课程中的资料、导图、学习记录、会话和活动任务。</p>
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
