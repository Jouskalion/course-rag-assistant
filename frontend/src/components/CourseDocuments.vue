<script setup lang="ts">
import { computed, onMounted, onScopeDispose, reactive, ref, shallowReactive, watch } from 'vue';
import { assertDocumentIdentity, getDocument, getDocumentPage, listDocumentChunks, listDocuments } from '../api/documents';
import { listKnowledgeBases } from '../api/knowledgeBases';
import type { ChunkList, Document, DocumentPage, ImportAccepted, ImportJob, KnowledgeBase } from '../api/generated';
import { useDocumentCleanup } from '../composables/useDocumentCleanup';
import { useDocumentRead } from '../composables/useDocumentRead';
import {
  documentStatus, isActiveJob, isImporting, jobStage, jobStatus, useImportProgress, type ImportTarget,
} from '../composables/useImportProgress';
import {
  canRetryImport, cleanupFailed, instantKey, isCleaning, useDocumentActions, type DocumentAction,
} from '../stores/documentActions';
import { useDocumentUploads } from '../stores/documentUploads';
import { useWorkspace } from '../stores/workspace';
import PdfViewer from './PdfViewer.vue';
import RequestError from './RequestError.vue';
import UploadQueue from './UploadQueue.vue';

const props = defineProps<{ courseId: string; courseName: string }>();
const courseId = props.courseId;
const workspace = useWorkspace();
const treePageSize = 100;
const chunkPageSize = 20;
const uploads = useDocumentUploads();
const actions = useDocumentActions();
const observed = shallowReactive(new Map<string, Document>());
const list = useDocumentRead<Document[]>();
const detail = useDocumentRead<Document>();
const pageText = useDocumentRead<DocumentPage>();
const chunks = useDocumentRead<ChunkList>();

const listPage = ref(1);
const chunkPage = ref(1);
const pageNumber = ref(1);
const selectedId = ref<string | null>(null);
const showingPdf = ref(false);
const deleteDialog = ref<HTMLDialogElement | null>(null);
const deleteTarget = ref<Document | null>(null);
const totalChunkPages = computed(() => Math.max(1, Math.ceil((chunks.data.value?.total ?? 0) / chunkPageSize)));

// 课程树：外层为全部课程（文件夹），内层为各课程的 PDF 资料。
const allCourses = ref<KnowledgeBase[]>([]);
const treeRaw = shallowReactive(new Map<string, Document[]>());
const expanded = reactive(new Set<string>());
const treePending = ref(false);
const treeError = ref<Error | null>(null);
const courseTree = computed(() => allCourses.value.map(course => ({
  course,
  docs: (treeRaw.get(course.id) ?? [])
    .map(doc => observed.get(doc.id) ?? doc)
    .filter(doc => doc.status !== 'deleted'),
})));
function toggleExpand(id: string) {
  if (expanded.has(id)) expanded.delete(id);
  else expanded.add(id);
}
async function loadCourseDocs(cid: string) {
  const docs: Document[] = [];
  const signal = new AbortController().signal;
  for (let page = 1; page <= 10; page++) {
    const result = await listDocuments(cid, page, treePageSize, signal);
    docs.push(...result.items);
    if (docs.length >= result.total) break;
  }
  if (cid === courseId) docs.forEach(doc => rememberDocument(doc));
  treeRaw.set(cid, docs);
}
async function loadTree() {
  treePending.value = true;
  treeError.value = null;
  try {
    const courses: KnowledgeBase[] = [];
    for (let page = 1; page <= 5; page++) {
      const result = await listKnowledgeBases(page, treePageSize);
      courses.push(...result.items);
      if (courses.length >= result.total) break;
    }
    allCourses.value = courses;
    if (!expanded.size) {
      const initial = courseId || courses[0]?.id;
      if (initial) expanded.add(initial);
    }
    await Promise.all(courses.map(course => loadCourseDocs(course.id)));
  } catch (failure) {
    treeError.value = failure instanceof Error ? failure : new Error('无法加载课程列表。');
  } finally {
    treePending.value = false;
  }
}
const document = computed(() => detail.data.value && (observed.get(detail.data.value.id) ?? detail.data.value));
const extractedPages = computed(() => document.value?.page_count ?? 0);
const readable = computed(() => !!document.value && !isCleaning(document.value));
const courseActions = computed(() => [...actions.results.values()].filter(item => item.before.knowledge_base_id === courseId));
const selectedAction = computed(() => selectedId.value ? actions.results.get(selectedId.value) : undefined);
const actionLocked = computed(() => selectedAction.value?.phase === 'pending' || selectedAction.value?.phase === 'checking'
  || selectedAction.value?.phase === 'unknown' || selectedAction.value?.phase === 'trackingCleanup');
const disabledActions = computed(() => actionLocked.value || detail.pending.value);
const deletedDocuments = computed(() => new Set([...observed.values()].filter(doc => doc.status === 'deleted').map(doc => doc.id)));
const acceptances = computed(() => (uploads.batches[courseId] ?? []).flatMap(entry => entry.accepted ? [entry.accepted] : []));
let disposed = false;
onScopeDispose(() => { disposed = true; });

function assertCourse(doc: Document) {
  if (doc?.knowledge_base_id !== courseId || !doc.id) {
    throw new Error('收到的资料不属于当前课程。');
  }
}

function rememberDocument(doc: Document, checkImportTransition = true) {
  const previous = observed.get(doc.id);
  if (previous && (previous.status === 'deleted' || instantKey(previous.updated_at) > instantKey(doc.updated_at))) {
    return previous;
  }
  observed.set(doc.id, doc);
  actions.recordCleanupOutcome(doc);
  const job = progress.jobs.get(doc.id);
  if (checkImportTransition && doc.active_job_id && isImporting(doc) && (
    (previous && !isImporting(previous))
    || (job?.id === doc.active_job_id && job.finished_at && !isActiveJob(job)
      && instantKey(doc.updated_at) > instantKey(job.finished_at))
  )) {
    progress.restart({ documentId: doc.id, jobId: doc.active_job_id });
  }
  if (selectedId.value === doc.id && isCleaning(doc) && (!previous || !isCleaning(previous))) {
    deleteDialog.value?.close();
    clearReading();
  }
  if (doc.status === 'deleted') {
    if (selectedId.value === doc.id) selectDocument(null);
    showToast(`已删除 ${doc.file_name} ，清理完成。`, true);
  }
  return doc;
}

async function readList() {
  if (!courseId) return;
  const loaded = await list.load(async signal => {
    const docs: Document[] = [];
    for (let page = 1; page <= 10; page++) {
      const result = await listDocuments(courseId, page, treePageSize, signal);
      result.items.forEach(assertCourse);
      docs.push(...result.items);
      if (docs.length >= result.total || signal.aborted) break;
    }
    if (!signal.aborted) docs.forEach(doc => rememberDocument(doc));
    return docs;
  }, true);
  if (!disposed && Array.isArray(loaded)) treeRaw.set(courseId, loaded);
  return loaded;
}

function readDetail() {
  const id = selectedId.value;
  if (!id) return;
  void detail.load(async signal => {
    const doc = await getDocument(id, signal);
    assertDocumentIdentity(doc, courseId, id);
    if (signal.aborted) return doc;
    const latest = rememberDocument(doc);
    if (latest.status === 'deleted') void readList();
    return latest;
  }, true);
}

function readPageText() {
  const id = selectedId.value;
  const page = pageNumber.value;
  if (!id || !readable.value || page > extractedPages.value) {
    pageText.reset();
    return;
  }
  void pageText.load(async signal => {
    const result = await getDocumentPage(id, page, signal);
    if (result?.document_id !== id || result.page_no !== page) throw new Error('提取文字与当前页不一致。');
    return result;
  });
}

function readChunks(page = chunkPage.value) {
  const id = selectedId.value;
  const current = id ? observed.get(id) : undefined;
  if (!id || (current && isCleaning(current))) return;
  chunkPage.value = page;
  chunkIndex.value = 0;
  void chunks.load(async signal => {
    const result = await listDocumentChunks(id, page, chunkPageSize, signal);
    if (result.items.some(item => item.document_id !== id || item.knowledge_base_id !== courseId)) {
      throw new Error('片段与当前资料不一致。');
    }
    return result;
  });
}

// 单框片段展示：chunkIndex 指向当前页内的片段下标；跨页时加载相邻页并落在首/末片段。
const chunkIndex = ref(0);
const currentChunk = computed(() => {
  const items = chunks.data.value?.items ?? [];
  return items[Math.min(chunkIndex.value, items.length - 1)];
});
async function stepChunk(delta: number) {
  const items = chunks.data.value?.items ?? [];
  const next = chunkIndex.value + delta;
  if (next >= 0 && next < items.length) {
    chunkIndex.value = next;
    return;
  }
  const targetPage = chunkPage.value + (delta > 0 ? 1 : -1);
  if (targetPage < 1 || targetPage > totalChunkPages.value) return;
  chunkPage.value = targetPage;
  chunkIndex.value = 0;
  await chunks.load(async signal => {
    const result = await listDocumentChunks(selectedId.value!, targetPage, chunkPageSize, signal);
    if (result.items.some(item => item.document_id !== selectedId.value || item.knowledge_base_id !== courseId)) {
      throw new Error('片段与当前资料不一致。');
    }
    return result;
  });
  if (delta < 0) chunkIndex.value = Math.max(0, (chunks.data.value?.items.length ?? 1) - 1);
}

function clearReading() {
  pageText.reset();
  chunks.reset();
  pageNumber.value = 1;
  chunkPage.value = 1;
  chunkIndex.value = 0;
  showingPdf.value = false;
}

function selectDocument(id: string | null) {
  if (id === selectedId.value || (id && deletedDocuments.value.has(id))) return;
  detail.reset();
  clearReading();
  selectedId.value = id;
  if (id) {
    readDetail();
    readChunks();
  }
}

const targets = computed<ImportTarget[]>(() => {
  const pending = new Map<string, ImportTarget>();
  for (const doc of observed.values()) {
    if (doc.active_job_id && isImporting(doc)) {
      pending.set(doc.id, { documentId: doc.id, jobId: doc.active_job_id });
    }
  }
  for (const { document: uploaded, job } of acceptances.value) {
    const latest = observed.get(uploaded.id) ?? uploaded;
    if (isImporting(latest) && isActiveJob(job) && !pending.has(uploaded.id)) {
      pending.set(uploaded.id, { documentId: uploaded.id, jobId: job.id });
    }
  }
  return [...pending.values()];
});

const progress = useImportProgress(targets, documentId => {
  void readList();
  if (selectedId.value === documentId) {
    readDetail();
    readPageText();
    readChunks();
  }
});

const cleanupTargets = computed(() => {
  const targets = new Map<string, number | undefined>();
  for (const doc of observed.values()) {
    if (doc.status !== 'deleting') continue;
    const result = actions.results.get(doc.id);
    if (result?.phase === 'trackingCleanup') {
      targets.set(doc.id, result.deadline);
    } else if (!cleanupFailed(doc) || (result?.phase === 'accepted' && result.action === 'cleanup'
      && doc.updated_at === result.before.updated_at)) {
      // B04 returns the previous DELETE_FAILED snapshot when cleanup is requeued.
      targets.set(doc.id, undefined);
    }
  }
  return targets;
});

const cleanup = useDocumentCleanup(cleanupTargets, doc => {
  const previous = observed.get(doc.id);
  const latest = rememberDocument(doc);
  if (latest.updated_at !== previous?.updated_at && (latest.status === 'deleted' || cleanupFailed(latest))) void readList();
}, actions.expireCleanupCheck);

watch(courseActions, (results, previous) => {
  let refresh = false;
  for (const result of results) {
    if (previous?.includes(result)) continue;
    if (result.phase === 'accepted' || result.phase === 'checked' || result.phase === 'trackingCleanup') {
      // 启用/停用完成即以右上角弹窗提示结果。
      if ((result.action === 'enable' || result.action === 'disable')
        && (result.phase === 'accepted' || result.phase === 'checked')) {
        showToast(result.document.enabled ? '已启用。' : '已停用。', true);
      }
      const verifyRetriedImport = result.action === 'retry' && (result.phase === 'accepted'
        || (result.phase === 'checked' && instantKey(result.document.updated_at) > instantKey(result.before.updated_at)));
      const doc = rememberDocument(result.document, !verifyRetriedImport);
      if (verifyRetriedImport && doc.active_job_id && !isCleaning(doc)) {
        progress.restart({ documentId: doc.id, jobId: doc.active_job_id }, true);
      }
      if (result.phase === 'trackingCleanup') actions.recordCleanupOutcome(doc);
      if (doc.status === 'deleting') cleanup.retry(doc.id);
      if (doc.id === selectedId.value) {
        readDetail();
        if (!isCleaning(doc) && result.action === 'retry') {
          readPageText();
          readChunks();
        }
      }
      refresh = true;
    } else if (result.phase === 'rejected') {
      if (result.before.id === selectedId.value) readDetail();
      refresh = true;
    }
  }
  if (refresh) void readList();
}, { immediate: true });

function runAction(action: DocumentAction) {
  const doc = document.value;
  if (!doc || disabledActions.value) return;
  if ((action === 'enable' || action === 'disable') && (doc.status !== 'ready' || doc.enabled === (action === 'enable'))) return;
  if (action === 'retry' && !canRetryImport(doc)) return;
  if (action === 'cleanup' && (!cleanupFailed(doc) || cleanupTargets.value.has(doc.id))) return;
  if (action === 'delete' && isCleaning(doc)) return;
  void actions.run(doc, action);
}

function confirmDelete() {
  const doc = deleteTarget.value ?? document.value;
  if (!doc || isCleaning(doc)) return;
  if (doc.id === selectedId.value && disabledActions.value) return;
  deleteTarget.value = doc;
  deleteDialog.value?.showModal();
}

async function submitDelete() {
  const doc = deleteTarget.value;
  if (!doc || isCleaning(doc)) return;
  // 先清空 target 再关闭对话框：对话框的 @close 也会置空 deleteTarget，顺序反了会读到 null。
  deleteTarget.value = null;
  deleteDialog.value?.close();
  await actions.run(doc, 'delete');
  const result = actions.results.get(doc.id);
  if (result && (result.phase === 'accepted' || result.phase === 'checked' || result.phase === 'trackingCleanup')) {
    rememberDocument(result.document);
  }
  void loadCourseDocs(doc.knowledge_base_id);
}

function documentLabel(doc: Document) {
  if (doc.status === 'deleting') {
    const phase = actions.results.get(doc.id)?.phase;
    if (phase === 'trackingCleanup') return '正在核对清理结果';
    if (phase === 'cleanupUnconfirmed') return '清理结果待确认';
    if (cleanupFailed(doc) && !cleanupTargets.value.has(doc.id)) return '清理失败';
  }
  const status = documentStatus[doc.status];
  return status;
}

function jobFor(doc: Document, accepted?: ImportAccepted) {
  if (isCleaning(doc)) return;
  const observedJob = progress.jobs.get(doc.id);
  const matches = (job: ImportJob | undefined) => {
    if (!job || (doc.active_job_id !== null && doc.active_job_id !== job.id)) return false;
    if (isImporting(doc)) return isActiveJob(job);
    if (doc.status === 'ready') return job.status === 'completed';
    // B records the same instant on the document and job when import fails or is interrupted.
    return job.status === doc.status && !!job.finished_at && instantKey(job.finished_at) === instantKey(doc.updated_at);
  };
  const uploadJob = accepted?.document.updated_at === doc.updated_at ? accepted.job : undefined;
  return matches(observedJob) ? observedJob : matches(uploadJob) ? uploadJob : undefined;
}

const selectedJob = computed(() => {
  const doc = document.value;
  if (!doc) return;
  return jobFor(doc, acceptances.value.find(item => item.document.id === doc.id));
});
// 每门课程一个隐藏文件输入框（UploadQueue）：课程行右侧的 ＋ 图标直接打开选择框，
// 上传目标就是该课程，与“当前进入的课程”无关。
const uploadPanels = new Map<string, InstanceType<typeof UploadQueue>>();
function setUploadPanel(courseId: string, panel: unknown) {
  const maybe = panel as { openFilePicker?: () => void } | null | undefined;
  if (maybe && typeof maybe.openFilePicker === 'function') {
    uploadPanels.set(courseId, maybe as InstanceType<typeof UploadQueue>);
  } else {
    uploadPanels.delete(courseId);
  }
}
function openCourseUpload(courseId: string) {
  uploadPanels.get(courseId)?.openFilePicker();
}

// 上传批次不再有面板：监听所有课程的批次完成（全部离开 selected/queued/uploading），
// 用右上角弹窗提示结果并自动清批，避免残留批次阻塞下一次上传；同时刷新对应课程的树。
// 右上角结果弹窗：上传完成/失败、删除完成等统一走这里（与课程页 action-toast 同款）。
const pageToast = ref<{ text: string; ok: boolean } | null>(null);
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function showToast(text: string, ok: boolean) {
  pageToast.value = { text, ok };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { pageToast.value = null; }, 5000);
}
onScopeDispose(() => clearTimeout(toastTimer));
watch(() => uploads.batches, batches => {
  for (const [cid, entries] of Object.entries(batches)) {
    const batch = entries ?? [];
    if (!batch.length || batch.some(entry => ['selected', 'queued', 'uploading'].includes(entry.state))) continue;
    const failed = batch.filter(entry => entry.error);
    if (failed.length) {
      showToast(`上传失败：${failed.map(entry => entry.name).join('、')}。${failed[0]?.error?.message ?? ''}`, false);
    } else {
      showToast(`已上传 ${batch.length} 份资料，正在导入。`, true);
    }
    uploads.clearBatch(cid, true);
    void loadCourseDocs(cid);
  }
}, { deep: true });

watch([selectedId, pageNumber, extractedPages], readPageText);
watch(() => acceptances.value.map(item => item.document.id), (ids, previous) => {
  if (ids.some(id => !previous.includes(id))) {
    void readList();
    if (selectedId.value && ids.includes(selectedId.value)) readDetail();
  }
});

// —— 课程树的文件操作 ——

// 点击树中的文件：属于当前课程直接选中；否则切换到所属课程，重挂后自动选中。
function openTreeDocument(doc: Document, showPdf = false) {
  if (doc.status === 'deleted') return;
  if (doc.knowledge_base_id !== courseId) {
    const target = allCourses.value.find(course => course.id === doc.knowledge_base_id);
    if (!target) return;
    workspace.pendingDocumentId = doc.id;
    workspace.pendingShowPdf = showPdf;
    workspace.selectCourse(target);
    return;
  }
  selectDocument(doc.id);
  if (showPdf) showingPdf.value = true;
}

// ⋯ 操作菜单：fixed 定位挂在按钮右侧（Teleport 到 body，避免被滚动容器裁剪）。
const treeMenu = ref<{ doc: Document; x: number; y: number } | null>(null);
function toggleTreeMenu(doc: Document, event: MouseEvent) {
  if (treeMenu.value?.doc.id === doc.id) {
    treeMenu.value = null;
    return;
  }
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  treeMenu.value = { doc, x: rect.right + 8, y: rect.top };
}
function closeTreeMenu() { treeMenu.value = null; }
function onGlobalPointerDown(event: PointerEvent) {
  const target = event.target as HTMLElement;
  if (treeMenu.value && !target.closest('.doc-tree-menu') && !target.closest('.doc-tree-more')) {
    treeMenu.value = null;
  }
}
onMounted(() => window.document.addEventListener('pointerdown', onGlobalPointerDown, true));
onScopeDispose(() => window.document.removeEventListener('pointerdown', onGlobalPointerDown));

function menuViewOriginal() {
  const doc = treeMenu.value?.doc;
  closeTreeMenu();
  if (doc) openTreeDocument(doc, true);
}

async function menuToggleEnabled() {
  const doc = treeMenu.value?.doc;
  closeTreeMenu();
  if (!doc || doc.status !== 'ready' || isCleaning(doc)) return;
  await actions.run(doc, doc.enabled ? 'disable' : 'enable');
  const result = actions.results.get(doc.id);
  if (result && (result.phase === 'accepted' || result.phase === 'checked')) {
    rememberDocument(result.document);
    showToast(result.document.enabled ? '已启用。' : '已停用。', true);
  }
}

function menuDelete() {
  const doc = treeMenu.value?.doc;
  closeTreeMenu();
  if (!doc || isCleaning(doc)) return;
  deleteTarget.value = doc;
  deleteDialog.value?.showModal();
}

onMounted(() => {
  void loadTree();
  if (courseId) void readList();
  // 跨课程点击文件后切换了课程，组件重挂：自动选中暂存的资料。
  const pendingId = workspace.pendingDocumentId;
  if (pendingId) {
    workspace.pendingDocumentId = null;
    showingPdf.value = workspace.pendingShowPdf;
    workspace.pendingShowPdf = false;
    selectDocument(pendingId);
  }
});

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}
</script>

<template>
  <div class="documents-stack">
    <transition name="toast">
      <div v-if="pageToast" class="action-toast" :data-variant="pageToast.ok ? 'success' : 'error'" role="status">
        <span v-if="pageToast.ok" class="action-toast-check" aria-hidden="true">✓</span>{{ pageToast.text }}
      </div>
    </transition>
    <RequestError v-if="progress.error.value" :error="progress.error.value"
      unavailable-message="导入进度接口尚未实现（HTTP 501）。已受理的资料仍可从列表查看。">
      <button type="button" class="button button--small" @click="progress.retry">重新查询进度</button>
    </RequestError>
    <RequestError v-if="cleanup.error.value" :error="cleanup.error.value">
      <p>暂时无法确认删除清理状态。</p>
      <button type="button" class="button button--small" @click="cleanup.retry()">重新查询清理状态</button>
    </RequestError>

    <div class="documents-layout">
      <!-- 左侧二级菜单栏（课程树）：外层是全部课程（文件夹+名称，可展开收起），
           内层是各课程的 PDF 资料；悬停文件项显示 ⋯，展开 查看原件/启用禁用/删除 菜单。
           内容包在内层 fixed 容器中钉在视口上，不随页面垂直滚动条移动。 -->
      <aside class="doc-sidebar">
        <div class="doc-sidebar-inner">
        <div class="doc-tree-wrap">
          <p v-if="treePending && !allCourses.length" class="panel-message" role="status">正在加载…</p>
          <p v-else-if="treeError" class="panel-message">{{ treeError.message }}</p>
          <ul v-else class="doc-tree">
            <li v-for="group in courseTree" :key="group.course.id">
              <div class="doc-tree-folder-row">
                <button class="doc-tree-folder" type="button" :aria-expanded="expanded.has(group.course.id)"
                  @click="toggleExpand(group.course.id)">
                  <svg class="doc-tree-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                  <svg class="doc-tree-folder-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                  </svg>
                  <span class="doc-tree-course" :title="group.course.name">{{ group.course.name }}</span>
                </button>
                <!-- ＋ 图标：为该课程上传资料 -->
                <button class="doc-tree-folder-add" type="button" aria-label="上传课程资料" title="上传课程资料"
                  @click.stop="openCourseUpload(group.course.id)">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                </button>
                <UploadQueue :ref="el => setUploadPanel(group.course.id, el)" :course-id="group.course.id"
                  @notify="showToast" />
              </div>
              <ul v-if="expanded.has(group.course.id)" class="doc-tree-files">
                <li v-for="doc in group.docs" :key="doc.id">
                  <div class="doc-tree-item" :class="{ 'doc-tree-item--selected': selectedId === doc.id }">
                    <button class="doc-tree-file" type="button" :title="doc.file_name"
                      @click="openTreeDocument(doc)">
                      <svg class="doc-tree-file-icon" viewBox="0 0 24 24" aria-hidden="true"
                        :data-disabled="doc.enabled === false ? 'true' : undefined">
                        <path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />
                        <path d="M14 3v5h5" />
                        <!-- 停用状态：图标上加几条横杠 -->
                        <g v-if="doc.enabled === false" class="doc-tree-file-slash">
                          <path d="M9 12.5h6M9 15.5h6M9 18.5h3.5" />
                        </g>
                      </svg>
                      <span class="doc-tree-file-name">{{ doc.file_name }}</span>
                    </button>
                    <button class="doc-tree-more" type="button" aria-label="更多操作"
                      @click.stop="toggleTreeMenu(doc, $event)">⋯</button>
                  </div>
                </li>
              </ul>
            </li>
          </ul>
        </div>
        </div>
      </aside>

      <!-- ⋯ 操作菜单：固定定位挂在触发按钮右侧。 -->
      <Teleport to="body">
        <div v-if="treeMenu" class="doc-tree-menu" :style="{ left: `${treeMenu.x}px`, top: `${treeMenu.y}px` }">
          <button type="button" @click="menuViewOriginal">查看原件</button>
          <button type="button" @click="menuToggleEnabled">{{ treeMenu.doc.enabled ? '禁用' : '启用' }}</button>
          <button type="button" class="doc-tree-menu-danger" @click="menuDelete">删除</button>
        </div>
      </Teleport>

      <section class="panel document-detail-panel" aria-label="资料详情">
        <p v-if="!selectedId" class="empty-state">从左侧选择一个文件以查看详情。</p>
        <p v-else-if="detail.pending.value && !document" class="panel-message" role="status">正在加载资料详情…</p>
        <RequestError v-else-if="detail.error.value" :error="detail.error.value"
          unavailable-message="资料详情接口尚未实现（HTTP 501）。">
          <button type="button" class="button button--small" @click="readDetail">重试</button>
        </RequestError>
        <div v-else-if="document" class="document-content">
          <!-- 文件名行：左侧文件名+大小/状态，右侧纯图标操作（停用/启用、删除）。 -->
          <div class="document-overview">
            <div class="document-overview-info">
              <h3>{{ document.file_name }}</h3>
              <p class="document-status-note">{{ formatFileSize(document.file_size_bytes) }} · {{ documentLabel(document) }}</p>
            </div>
            <div class="doc-icon-actions">
              <button v-if="document.status === 'ready'" class="doc-icon-action" type="button" :disabled="disabledActions"
                :data-state="document.enabled ? 'on' : 'off'"
                :title="document.enabled ? '停用' : '启用'" :aria-label="document.enabled ? '停用' : '启用'"
                @click="runAction(document.enabled ? 'disable' : 'enable')">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v8" /><path d="M6.2 6.8a8.2 8.2 0 1 0 11.6 0" /></svg>
              </button>
              <button v-if="readable" class="doc-icon-action doc-icon-action--danger" type="button" :disabled="disabledActions"
                title="删除" aria-label="删除" @click="confirmDelete">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
              </button>
            </div>
          </div>
          <section class="document-section"
            :aria-busy="selectedAction?.phase === 'pending' || selectedAction?.phase === 'checking' || selectedAction?.phase === 'trackingCleanup'">
            <div v-if="canRetryImport(document) || (cleanupFailed(document) && !cleanupTargets.has(document.id))" class="button-group">
              <button v-if="canRetryImport(document)" class="button button--small" type="button" :disabled="disabledActions"
                @click="runAction('retry')">重试导入</button>
              <button v-if="cleanupFailed(document) && !cleanupTargets.has(document.id)" class="button button--small"
                type="button" :disabled="disabledActions" @click="runAction('cleanup')">重试清理</button>
            </div>
            <p v-if="selectedAction?.phase === 'pending'" class="document-status-note" role="status">正在提交资料操作…</p>
            <p v-else-if="selectedAction?.phase === 'checking'" class="document-status-note" role="status">正在核对资料状态…</p>
            <p v-else-if="selectedAction?.phase === 'trackingCleanup'" class="document-status-note" role="status">
              正在查询本次清理结果。核对期间请勿重复提交。
            </p>
            <RequestError v-else-if="selectedAction?.phase === 'unknown'" :error="selectedAction.error">
              <p>操作结果未知，服务端仍可能继续处理。请先读取当前资料状态，再决定是否再次操作。</p>
              <button class="button button--small" type="button" @click="actions.check(document.id, courseId)">核对资料状态</button>
            </RequestError>
            <RequestError v-else-if="selectedAction?.phase === 'cleanupUnconfirmed'" :error="selectedAction.error">
              <p>服务端仍可能继续清理。可再次核对，或根据当前资料状态决定是否重试清理。</p>
              <button class="button button--small" type="button" @click="actions.check(document.id, courseId)">再次核对</button>
            </RequestError>
            <RequestError v-else-if="selectedAction?.phase === 'rejected'" :error="selectedAction.error" />
            <p v-else-if="selectedAction?.phase === 'checked'" class="document-status-note" role="status">
              {{ selectedAction.action === 'cleanup' ? '已核对本次清理结果。'
                : '已重新读取当前资料状态。原请求仍可能继续处理，请根据当前状态决定下一步。' }}
            </p>
            <p v-if="document.status === 'deleting' && cleanupTargets.has(document.id) && selectedAction?.phase !== 'trackingCleanup'"
              class="notice" role="status">
              删除已受理，正在清理原文件及衍生数据。
            </p>
            <p v-else-if="selectedAction?.phase === 'accepted' && selectedAction.action === 'retry' && isImporting(document)"
              class="notice" role="status">导入任务已受理，可查看最新进度。</p>
          </section>
          <div v-if="selectedJob" class="import-progress" :data-state="selectedJob.status" aria-label="导入任务">
            <p>{{ jobStatus[selectedJob.status] }} · {{ jobStage[selectedJob.stage] }}</p>
            <dl>
              <div><dt>已处理页</dt><dd>{{ selectedJob.pages_processed }} / {{ selectedJob.pages_total ?? '未知' }}</dd></div>
              <div><dt>已向量化片段</dt><dd>{{ selectedJob.chunks_embedded }} / {{ selectedJob.chunks_total ?? '未知' }}</dd></div>
            </dl>
          </div>
          <p v-if="(readable && (selectedJob?.error || document.error))
            || (cleanupFailed(document) && !cleanupTargets.has(document.id) && selectedAction?.phase !== 'cleanupUnconfirmed')"
            class="request-error" role="alert">
            {{ document.error?.message ?? selectedJob?.error?.message }}
          </p>
          <ul v-if="readable && document.warnings.length" class="document-warnings">
            <li v-for="warning in document.warnings" :key="`${warning.page_no}-${warning.code}`">
              第 {{ warning.page_no }} 页 · {{ warning.message }}
            </li>
          </ul>

          <section v-if="readable" class="document-section" aria-labelledby="page-text-heading">
            <h4 id="page-text-heading">提取文字</h4>
            <p v-if="!extractedPages" class="document-status-note">当前资料暂无已提取页面。</p>
            <template v-else>
              <nav class="pdf-controls" aria-label="提取文字翻页">
                <button class="button button--small" type="button" :disabled="pageNumber <= 1"
                  @click="pageNumber--">上一页</button>
                <span>第 {{ pageNumber }} / {{ extractedPages }} 页</span>
                <button class="button button--small" type="button" :disabled="pageNumber >= extractedPages"
                  @click="pageNumber++">下一页</button>
              </nav>
              <p v-if="pageText.pending.value" class="document-status-note" role="status">正在读取本页文字…</p>
              <RequestError v-else-if="pageText.error.value" :error="pageText.error.value"
                unavailable-message="逐页文字接口尚未实现（HTTP 501）。">
                <button class="button button--small" type="button" @click="readPageText">重试</button>
              </RequestError>
              <template v-else-if="pageText.data.value">
                <p class="document-status-note">{{ pageText.data.value.char_count }} 个字符</p>
                <pre v-if="pageText.data.value.text" class="document-text">{{ pageText.data.value.text }}</pre>
                <p v-else class="document-status-note">本页没有可提取文字。</p>
              </template>
            </template>
          </section>

          <section v-if="readable" class="document-section" aria-labelledby="document-chunks-heading">
            <h4 id="document-chunks-heading">文本片段</h4>
            <p v-if="chunks.pending.value" class="document-status-note" role="status">正在读取片段…</p>
            <RequestError v-else-if="chunks.error.value" :error="chunks.error.value"
              unavailable-message="片段查询接口尚未实现（HTTP 501）。">
              <button class="button button--small" type="button" @click="readChunks()">重试</button>
            </RequestError>
            <template v-else-if="chunks.data.value">
              <p v-if="!chunks.data.value.items.length" class="document-status-note">当前资料暂无片段。</p>
              <!-- 单框展示：直接显示当前片段的文字，右下角标注片段号；箭头按钮切换片段。 -->
              <template v-else>
                <div class="chunk-viewer">
                  <pre class="document-text">{{ currentChunk?.text }}</pre>
                  <span v-if="currentChunk" class="chunk-viewer-ordinal">片段 {{ currentChunk.ordinal + 1 }}</span>
                </div>
                <div v-if="chunks.data.value.items.length > 1 || totalChunkPages > 1" class="chunk-viewer-nav">
                  <button class="button button--small" type="button" aria-label="上一个片段"
                    :disabled="(chunkIndex <= 0 && chunkPage <= 1)" @click="stepChunk(-1)">←</button>
                  <button class="button button--small" type="button" aria-label="下一个片段"
                    :disabled="(chunkIndex >= chunks.data.value.items.length - 1 && chunkPage >= totalChunkPages)"
                    @click="stepChunk(1)">→</button>
                </div>
              </template>
            </template>
          </section>

          <!-- 查看原件入口在左侧树的 ⋯ 菜单里；勾选后 PDF 原文渲染在详情区最底部。 -->
          <PdfViewer v-if="readable && showingPdf" :key="document.id" v-model:page-number="pageNumber" :document-id="document.id" />
        </div>
      </section>
    </div>
    <dialog ref="deleteDialog" class="course-dialog" aria-labelledby="delete-document-title"
      aria-describedby="delete-document-description" @close="deleteTarget = null">
      <h2 id="delete-document-title">删除资料</h2>
      <p id="delete-document-description">确认删除 {{ deleteTarget?.file_name }} ？原 PDF、提取文字和片段会被清理。</p>
      <div class="dialog-actions">
        <button class="button" type="button" autofocus @click="deleteDialog?.close()">取消</button>
        <button class="button button--danger" type="button" :disabled="disabledActions" @click="submitDelete">确认删除</button>
      </div>
    </dialog>
  </div>
</template>
