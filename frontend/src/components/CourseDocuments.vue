<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowReactive, watch } from 'vue';
import { getDocument, getDocumentPage, listDocumentChunks, listDocuments } from '../api/documents';
import type { ChunkList, Document, DocumentList, DocumentPage, ImportJob } from '../api/generated';
import { useDocumentRead } from '../composables/useDocumentRead';
import {
  documentStatus, isActiveJob, isImporting, jobStage, jobStatus, useImportProgress, type ImportTarget,
} from '../composables/useImportProgress';
import { useDocumentUploads } from '../stores/documentUploads';
import PdfViewer from './PdfViewer.vue';
import RequestError from './RequestError.vue';
import UploadQueue from './UploadQueue.vue';

const props = defineProps<{ courseId: string }>();
const courseId = props.courseId;
const pageSize = 20;
const chunkPageSize = 20;
const uploads = useDocumentUploads();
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
const totalListPages = computed(() => Math.max(1, Math.ceil((list.data.value?.total ?? 0) / pageSize)));
const totalChunkPages = computed(() => Math.max(1, Math.ceil((chunks.data.value?.total ?? 0) / chunkPageSize)));
const document = detail.data;
const extractedPages = computed(() => document.value?.page_count ?? 0);
const acceptances = computed(() => (uploads.batches[courseId] ?? []).flatMap(entry => entry.accepted ? [entry.accepted] : []));
let disposed = false;
onScopeDispose(() => { disposed = true; });

function assertCourse(doc: Document) {
  if (doc?.knowledge_base_id !== courseId || !doc.id) {
    throw new Error('收到的资料不属于当前课程。');
  }
}

async function readList(page = listPage.value) {
  const keepData = page === listPage.value;
  listPage.value = page;
  const loaded = await list.load(async signal => {
    const result = await listDocuments(courseId, page, pageSize, signal);
    result.items.forEach(assertCourse);
    if (!signal.aborted) {
      for (const doc of result.items) observed.set(doc.id, doc);
    }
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
    assertCourse(doc);
    if (doc.id !== id) throw new Error('资料详情与当前选择不一致。');
    if (!signal.aborted) observed.set(doc.id, doc);
    return doc;
  }, true);
}

function readPageText() {
  const id = selectedId.value;
  const page = pageNumber.value;
  if (!id || page > extractedPages.value) {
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
  if (!id) return;
  chunkPage.value = page;
  void chunks.load(async signal => {
    const result = await listDocumentChunks(id, page, chunkPageSize, signal);
    if (result.items.some(item => item.document_id !== id || item.knowledge_base_id !== courseId)) {
      throw new Error('片段与当前资料不一致。');
    }
    return result;
  });
}

function selectDocument(id: string) {
  if (id === selectedId.value) return;
  detail.reset();
  pageText.reset();
  chunks.reset();
  selectedId.value = id;
  pageNumber.value = 1;
  chunkPage.value = 1;
  showingPdf.value = false;
  readDetail();
  readChunks();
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

function jobFor(doc: Document, accepted?: ImportJob) {
  const observedJob = progress.jobs.get(doc.id);
  const matches = (job: ImportJob | undefined) => job
    && (doc.active_job_id === null || doc.active_job_id === job.id)
    && (isImporting(doc) || !isActiveJob(job));
  return matches(observedJob) ? observedJob : matches(accepted) ? accepted : undefined;
}

const selectedJob = computed(() => {
  const doc = document.value;
  if (!doc) return;
  return jobFor(doc, acceptances.value.find(item => item.document.id === doc.id)?.job);
});
const uploadStatuses = computed(() => Object.fromEntries(acceptances.value.map(({ document: uploaded, job }) => {
  const latest = observed.get(uploaded.id) ?? uploaded;
  const task = jobFor(latest, job);
  return [latest.id, isImporting(latest) && task ? jobStatus[task.status] : documentStatus[latest.status]];
})));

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
        if (isImporting(doc) && !observed.has(doc.id)) observed.set(doc.id, doc);
      }
    }
    return result;
  });
}

onMounted(() => void readList());

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}
</script>

<template>
  <div class="documents-stack">
    <UploadQueue :course-id="courseId" :import-statuses="uploadStatuses" @inspect="selectDocument" />
    <RequestError v-if="discovery.error.value" :error="discovery.error.value"
      unavailable-message="资料列表接口尚未实现（HTTP 501），无法恢复其余分页的导入任务。">
      <button type="button" class="button button--small" @click="discoverImports">重新检查其余分页的任务</button>
    </RequestError>
    <RequestError v-if="progress.error.value" :error="progress.error.value"
      unavailable-message="导入进度接口尚未实现（HTTP 501）。已受理的资料仍可从列表查看。">
      <button type="button" class="button button--small" @click="progress.retry">重新查询进度</button>
    </RequestError>

    <div class="documents-layout">
      <section class="panel" aria-labelledby="documents-list-heading" :aria-busy="list.pending.value">
        <div class="panel-heading">
          <h2 id="documents-list-heading">资料列表</h2>
          <button class="button button--small" type="button" :disabled="list.pending.value"
            @click="readList()">刷新列表</button>
        </div>
        <p v-if="list.pending.value && !list.data.value" class="panel-message" role="status">正在加载资料…</p>
        <RequestError v-else-if="list.error.value" :error="list.error.value"
          unavailable-message="资料列表接口尚未实现（HTTP 501）。">
          <button type="button" class="button button--small" @click="readList()">重试</button>
        </RequestError>
        <template v-else-if="list.data.value">
          <div v-if="!list.data.value.items.length" class="empty-state">
            <h3>暂无资料</h3>
            <p>上传课程 PDF 后，可在这里查看导入状态和原文。</p>
          </div>
          <ul v-else class="course-list">
            <li v-for="item in list.data.value.items" :key="item.id">
              <button class="button document-row" type="button" :aria-pressed="selectedId === item.id"
                @click="selectDocument(item.id)">
                <span class="course-row-name">{{ item.file_name }}</span>
                <span class="course-row-meta">{{ documentStatus[item.status] }} · {{ formatFileSize(item.file_size_bytes) }}</span>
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
      </section>

      <section class="panel" aria-labelledby="document-details-heading">
        <div class="panel-heading">
          <h2 id="document-details-heading">资料详情</h2>
          <button v-if="document && document.status !== 'deleting' && document.status !== 'deleted'"
            class="button button--small" type="button" :aria-expanded="showingPdf"
            @click="showingPdf = !showingPdf">{{ showingPdf ? '关闭原文' : '查看原文' }}</button>
        </div>
        <div v-if="!selectedId" class="empty-state">
          <h3>未选择资料</h3>
          <p>从资料列表选择文件，查看导入状态、原文和片段。</p>
        </div>
        <p v-else-if="detail.pending.value && !document" class="panel-message" role="status">正在加载资料详情…</p>
        <RequestError v-else-if="detail.error.value" :error="detail.error.value"
          unavailable-message="资料详情接口尚未实现（HTTP 501）。">
          <button type="button" class="button button--small" @click="readDetail">重试</button>
        </RequestError>
        <div v-else-if="document" class="document-content">
          <div class="document-overview">
            <h3>{{ document.file_name }}</h3>
            <p class="document-status-note">{{ formatFileSize(document.file_size_bytes) }} · {{ documentStatus[document.status] }}</p>
          </div>
          <div v-if="selectedJob" class="import-progress" :data-state="selectedJob.status" aria-label="导入任务">
            <p>{{ jobStatus[selectedJob.status] }} · {{ jobStage[selectedJob.stage] }}</p>
            <dl>
              <div><dt>已处理页</dt><dd>{{ selectedJob.pages_processed }} / {{ selectedJob.pages_total ?? '未知' }}</dd></div>
              <div><dt>已向量化片段</dt><dd>{{ selectedJob.chunks_embedded }} / {{ selectedJob.chunks_total ?? '未知' }}</dd></div>
            </dl>
          </div>
          <p v-if="selectedJob?.error || document.error" class="request-error" role="alert">
            {{ selectedJob?.error?.message ?? document.error?.message }}
          </p>
          <ul v-if="document.warnings.length" class="document-warnings">
            <li v-for="warning in document.warnings" :key="`${warning.page_no}-${warning.code}`">
              第 {{ warning.page_no }} 页 · {{ warning.message }}
            </li>
          </ul>

          <PdfViewer v-if="showingPdf" :key="document.id" v-model:page-number="pageNumber" :document-id="document.id" />

          <section class="document-section" aria-labelledby="page-text-heading">
            <h4 id="page-text-heading">逐页文字</h4>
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

          <section class="document-section" aria-labelledby="document-chunks-heading">
            <h4 id="document-chunks-heading">文本片段</h4>
            <p v-if="chunks.pending.value" class="document-status-note" role="status">正在读取片段…</p>
            <RequestError v-else-if="chunks.error.value" :error="chunks.error.value"
              unavailable-message="片段查询接口尚未实现（HTTP 501）。">
              <button class="button button--small" type="button" @click="readChunks()">重试</button>
            </RequestError>
            <template v-else-if="chunks.data.value">
              <p v-if="!chunks.data.value.items.length" class="document-status-note">当前资料暂无片段。</p>
              <ul v-else class="chunk-list">
                <li v-for="chunk in chunks.data.value.items" :key="chunk.id">
                  <details>
                    <summary>片段 {{ chunk.ordinal + 1 }} · 第 {{ chunk.page_no }} 页</summary>
                    <p class="document-status-note">码点 {{ chunk.char_start }} 至 {{ chunk.char_end }}（右端不含）</p>
                    <pre class="document-text">{{ chunk.text }}</pre>
                    <button class="button button--small" type="button" @click="pageNumber = chunk.page_no">
                      前往第 {{ chunk.page_no }} 页
                    </button>
                  </details>
                </li>
              </ul>
              <nav v-if="totalChunkPages > 1" class="pagination" aria-label="片段分页">
                <button class="button button--small" type="button" :disabled="chunkPage <= 1"
                  @click="readChunks(chunkPage - 1)">上一页</button>
                <span>第 {{ chunkPage }} / {{ totalChunkPages }} 页</span>
                <button class="button button--small" type="button" :disabled="chunkPage >= totalChunkPages"
                  @click="readChunks(chunkPage + 1)">下一页</button>
              </nav>
            </template>
          </section>
        </div>
      </section>
    </div>
  </div>
</template>
