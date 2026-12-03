<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowReactive, watch } from 'vue';
import { assertDocumentIdentity, getDocument, getDocumentPage, listDocumentChunks, listDocuments } from '../api/documents';
import type { ChunkList, Document, DocumentList, DocumentPage, ImportAccepted, ImportJob } from '../api/generated';
import { useDocumentCleanup } from '../composables/useDocumentCleanup';
import { useDocumentRead } from '../composables/useDocumentRead';
import {
  documentStatus, isActiveJob, isImporting, jobStage, jobStatus, useImportProgress, type ImportTarget,
} from '../composables/useImportProgress';
import {
  canRetryImport, cleanupFailed, instantKey, isCleaning, useDocumentActions, type DocumentAction,
} from '../stores/documentActions';
import { useDocumentUploads } from '../stores/documentUploads';
import PdfViewer from './PdfViewer.vue';
import RequestError from './RequestError.vue';
import UploadQueue from './UploadQueue.vue';

const props = defineProps<{ courseId: string; courseName: string }>();
const courseId = props.courseId;
const pageSize = 20;
const chunkPageSize = 20;
const uploads = useDocumentUploads();
const actions = useDocumentActions();
const observed = shallowReactive(new Map<string, Document>());
const list = useDocumentRead<DocumentList>();
const detail = useDocumentRead<Document>();
const pageText = useDocumentRead<DocumentPage>();
const chunks = useDocumentRead<ChunkList>();
const discovery = useDocumentRead<DocumentList>();

const listPage = ref(1);
const chunkPage = ref(1);
const pageNumber = ref(1);
const selectedId = ref<string | null>(null);
const showingPdf = ref(false);
const deleteDialog = ref<HTMLDialogElement | null>(null);
const deleteTarget = ref<Document | null>(null);
const totalListPages = computed(() => Math.max(1, Math.ceil((list.data.value?.total ?? 0) / pageSize)));
const totalChunkPages = computed(() => Math.max(1, Math.ceil((chunks.data.value?.total ?? 0) / chunkPageSize)));
const listItems = computed(() => (list.data.value?.items ?? [])
  .map(item => observed.get(item.id) ?? item).filter(item => item.status !== 'deleted'));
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
    showToast(`已删除「${doc.file_name}」，清理完成。`, true);
  }
  return doc;
}

async function readList(page = listPage.value) {
  const keepData = page === listPage.value;
  listPage.value = page;
  const loaded = await list.load(async signal => {
    const result = await listDocuments(courseId, page, pageSize, signal);
    result.items.forEach(assertCourse);
    if (!signal.aborted) result.items.forEach(doc => rememberDocument(doc));
    return result;
  }, keepData);
  if (!disposed && loaded) {
    if (page > totalListPages.value) void readList(totalListPages.value);
    if (totalListPages.value > 1 && !discovery.data.value && !discovery.pending.value && !discovery.error.value) {
      discoverImports();
    }
  }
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

const cleanup = useDocumentCleanup(courseId, cleanupTargets, doc => {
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
  const doc = document.value;
  if (!doc || disabledActions.value || isCleaning(doc)) return;
  deleteTarget.value = doc;
  deleteDialog.value?.showModal();
}

function submitDelete() {
  if (!document.value || deleteTarget.value?.id !== document.value.id || disabledActions.value) return;
  deleteDialog.value?.close();
  runAction('delete');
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
// 左侧二级菜单栏底部的“上传课程资料”按钮：经由 UploadQueue 暴露的 openFilePicker 打开文件选择框。
const uploadPanel = ref<InstanceType<typeof UploadQueue> | null>(null);

// 上传批次不再有面板：监听批次完成（全部离开 selected/queued/uploading），
// 用右上角弹窗提示结果并自动清批，避免残留批次阻塞下一次上传。
const uploadBatch = computed(() => uploads.batches[courseId] ?? []);
// 右上角结果弹窗：上传完成/失败、删除完成等统一走这里（与课程页 action-toast 同款）。
const pageToast = ref<{ text: string; ok: boolean } | null>(null);
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function showToast(text: string, ok: boolean) {
  pageToast.value = { text, ok };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { pageToast.value = null; }, 5000);
}
onScopeDispose(() => clearTimeout(toastTimer));
watch(uploadBatch, entries => {
  if (!entries.length || entries.some(entry => ['selected', 'queued', 'uploading'].includes(entry.state))) return;
  const failed = entries.filter(entry => entry.error);
  if (failed.length) {
    showToast(`上传失败：${failed.map(entry => entry.name).join('、')}。${failed[0]?.error?.message ?? ''}`, false);
  } else {
    showToast(`已上传 ${entries.length} 份资料，正在导入。`, true);
  }
  uploads.clearBatch(courseId, true);
}, { deep: true });

watch([selectedId, pageNumber, extractedPages], readPageText);
watch(() => acceptances.value.map(item => item.document.id), (ids, previous) => {
  if (ids.some(id => !previous.includes(id))) {
    void readList(1);
    if (selectedId.value && ids.includes(selectedId.value)) readDetail();
  }
});

function discoverImports() {
  // Discover active tasks on other pages without changing the visible server-side pagination.
  void discovery.load(async signal => {
    const result = await listDocuments(courseId, 1, 100, signal);
    result.items.forEach(assertCourse);
    if (!signal.aborted) {
      for (const doc of result.items) {
        if (isImporting(doc) || doc.status === 'deleting') rememberDocument(doc);
      }
    }
    return result;
  });
}

onMounted(() => {
  if (!list.pending.value) void readList();
});

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}
</script>

<template>
  <div class="documents-stack">
    <!-- 上传入口：只保留隐藏的文件输入框；选完文件自动上传，结果以右上角弹窗提示。 -->
    <UploadQueue ref="uploadPanel" :course-id="courseId" @notify="showToast" />
    <transition name="toast">
      <div v-if="pageToast" class="action-toast" :data-variant="pageToast.ok ? 'success' : 'error'" role="status">
        <span v-if="pageToast.ok" class="action-toast-check" aria-hidden="true">✓</span>{{ pageToast.text }}
      </div>
    </transition>
    <RequestError v-if="discovery.error.value" :error="discovery.error.value"
      unavailable-message="资料列表接口尚未实现（HTTP 501），无法恢复其余分页的导入任务。">
      <button type="button" class="button button--small" @click="discoverImports">重新检查其余分页的任务</button>
    </RequestError>
    <RequestError v-if="progress.error.value" :error="progress.error.value"
      unavailable-message="导入进度接口尚未实现（HTTP 501）。已受理的资料仍可从列表查看。">
      <button type="button" class="button button--small" @click="progress.retry">重新查询进度</button>
    </RequestError>
    <RequestError v-if="cleanup.error.value" :error="cleanup.error.value">
      <p>暂时无法确认删除清理状态。</p>
      <button type="button" class="button button--small" @click="cleanup.retry()">重新查询清理状态</button>
    </RequestError>

    <div class="documents-layout">
      <!-- 左侧二级菜单栏（资料列表）：外层 aside 只在网格里占位，内容包在内层
           fixed 容器中钉在视口上，不随页面垂直滚动条移动；顶部课程名置中+刷新图标，
           右缘花边分隔，底部上传按钮固定（留一点底边距）。 -->
      <aside class="doc-sidebar" :aria-busy="list.pending.value">
        <div class="doc-sidebar-inner">
        <div class="doc-sidebar-head">
          <h2 class="doc-course-title">{{ props.courseName }}</h2>
        </div>
        <div class="doc-grid-wrap">
          <p v-if="list.pending.value && !list.data.value" class="panel-message" role="status">正在加载资料…</p>
          <RequestError v-else-if="list.error.value" :error="list.error.value"
            unavailable-message="资料列表接口尚未实现（HTTP 501）。">
            <button type="button" class="button button--small" @click="readList()">重试</button>
          </RequestError>
          <template v-else-if="list.data.value">
            <p v-if="!listItems.length" class="doc-sidebar-empty">暂无资料，可点击下方按钮上传 PDF。</p>
            <ul v-else class="doc-grid">
              <li v-for="item in listItems" :key="item.id">
                <button class="doc-tile" type="button" :aria-pressed="selectedId === item.id"
                  :title="item.file_name" @click="selectDocument(item.id)">
                  <span class="doc-tile-name">{{ item.file_name }}</span>
                </button>
              </li>
            </ul>
            <nav v-if="totalListPages > 1" class="pagination" aria-label="资料列表分页">
              <button class="button button--small" type="button" :disabled="list.pending.value || listPage <= 1"
                @click="readList(listPage - 1)">上一页</button>
              <span>第 {{ listPage }} / {{ totalListPages }} 页</span>
              <button class="button button--small" type="button" :disabled="list.pending.value || listPage >= totalListPages"
                @click="readList(listPage + 1)">下一页</button>
            </nav>
          </template>
        </div>
        <button class="doc-upload-button" type="button" @click="uploadPanel?.openFilePicker()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7 9m5-5l5 5M4 20h16" /></svg>
          上传课程资料
        </button>
        </div>
      </aside>

      <section class="panel document-detail-panel" aria-labelledby="document-details-heading">
        <!-- 未选择资料时连“详情”标题也不显示，只留一句提示。 -->
        <div v-if="selectedId" class="panel-heading">
          <h2 id="document-details-heading">详情</h2>
        </div>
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

          <!-- 查看原文：移到详情区最底部，展开后 PDF 原文渲染在按钮下方。 -->
          <div v-if="readable" class="document-pdf-toggle">
            <button class="button button--small" type="button" :aria-expanded="showingPdf"
              @click="showingPdf = !showingPdf">{{ showingPdf ? '关闭原文' : '查看原文' }}</button>
          </div>
          <PdfViewer v-if="readable && showingPdf" :key="document.id" v-model:page-number="pageNumber" :document-id="document.id" />
        </div>
      </section>
    </div>
    <dialog ref="deleteDialog" class="course-dialog" aria-labelledby="delete-document-title"
      aria-describedby="delete-document-description" @close="deleteTarget = null">
      <h2 id="delete-document-title">删除资料</h2>
      <p id="delete-document-description">确认删除「{{ deleteTarget?.file_name }}」？原 PDF、提取文字和片段会被清理。</p>
      <div class="dialog-actions">
        <button class="button" type="button" autofocus @click="deleteDialog?.close()">取消</button>
        <button class="button button--danger" type="button" :disabled="disabledActions" @click="submitDelete">确认删除</button>
      </div>
    </dialog>
  </div>
</template>
