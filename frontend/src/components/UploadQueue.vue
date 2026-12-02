<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue';
import { listDocuments } from '../api/documents';
import type { DocumentList } from '../api/generated';
import { useDocumentRead } from '../composables/useDocumentRead';
import { useDocumentUploads, type UploadEntry } from '../stores/documentUploads';
import RequestError from './RequestError.vue';
import UiIcon from './UiIcon.vue';

const props = defineProps<{
  courseId: string;
  importStatuses: Readonly<Record<string, string>>;
  deletedDocuments: ReadonlySet<string>;
}>();
const emit = defineEmits<{ inspect: [documentId: string] }>();
const uploads = useDocumentUploads();
const fileInput = ref<HTMLInputElement | null>(null);
const dragDepth = ref(0);
const selectionError = ref('');
const batch = computed(() => uploads.batches[props.courseId] ?? []);
const hasSelection = computed(() => batch.value.some(entry => entry.state === 'selected'));
const isUploading = computed(() => batch.value.some(entry => entry.state === 'queued' || entry.state === 'uploading'));
const unconfirmed = computed(() => batch.value.filter(entry => entry.state === 'unconfirmed'));
const hasUnconfirmed = computed(() => unconfirmed.value.length > 0);
const reviewKey = computed(() => JSON.stringify([props.courseId, batch.value.map(entry => [entry.requestId, entry.state])]));
const {
  data: reviewedList, pending: reviewPending, error: reviewError, load: loadReview, reset: resetReview,
} = useDocumentRead<DocumentList>();
const reviewNotice = ref('');
const reviewMatches = computed(() => unconfirmed.value.map(entry => ({
  entry,
  documents: reviewedList.value?.items.filter(doc => doc.file_name === entry.name) ?? [],
})));
const status: Record<UploadEntry['state'], string> = {
  selected: '待提交',
  queued: '等待提交',
  uploading: '正在上传，等待后端响应',
  accepted: '后端已受理',
  rejected: '上传被拒绝',
  unconfirmed: '上传结果未知',
};

function stageFiles(files: FileList | null) {
  dragDepth.value = 0;
  if (files?.length) selectionError.value = uploads.selectFiles(props.courseId, Array.from(files)) ?? '';
}

function chooseFiles(event: Event) {
  const input = event.target as HTMLInputElement;
  stageFiles(input.files);
  input.value = '';
}

function enterDropZone(event: DragEvent) {
  if (event.dataTransfer?.types.includes('Files')) dragDepth.value++;
}

watch(reviewKey, () => {
  resetReview();
  reviewNotice.value = '';
}, { flush: 'sync' });
onScopeDispose(resetReview);

function refreshForReview(keepData = false) {
  const courseId = props.courseId;
  reviewNotice.value = '';
  return loadReview(async signal => {
    // A course can have up to 100 documents. Check the whole course even when the main list is paginated.
    const result = await listDocuments(courseId, 1, 100, signal);
    if (result.page !== 1 || result.total !== result.items.length
      || result.items.some(doc => doc.knowledge_base_id !== courseId)) {
      throw new Error('未取得当前课程的完整资料列表，请重新刷新。');
    }
    return result;
  }, keepData);
}

function listContents(list: DocumentList) {
  return JSON.stringify(list.items.map(doc => [doc.id, doc.file_name, doc.file_size_bytes]));
}

async function clearBatch() {
  if (isUploading.value || reviewPending.value) return;
  if (!hasUnconfirmed.value) {
    uploads.clearBatch(props.courseId);
    return;
  }
  const reviewed = reviewedList.value;
  if (!reviewed || reviewError.value) return;
  const key = reviewKey.value;
  const courseId = props.courseId;
  if (!await refreshForReview(true) || reviewKey.value !== key || !reviewedList.value) return;
  if (listContents(reviewed) !== listContents(reviewedList.value)) {
    reviewNotice.value = '资料列表已变化，请核对刷新后的结果再确认。';
    return;
  }
  uploads.clearBatch(courseId, true);
}
</script>

<template>
  <section class="upload-shelf" :class="{ 'has-batch': batch.length }" aria-labelledby="upload-heading">
    <div :class="batch.length ? 'panel-heading' : 'sr-only'">
      <h2 id="upload-heading"><UiIcon name="upload" />上传资料</h2>
    </div>
    <div class="document-content">
      <div v-if="!batch.length" class="upload-zone" :class="{ 'is-dragging': dragDepth > 0 }"
        @dragenter.prevent="enterDropZone" @dragover.prevent @dragleave.prevent="dragDepth = Math.max(0, dragDepth - 1)"
        @drop.prevent="stageFiles($event.dataTransfer?.files ?? null)">
        <span class="upload-symbol"><UiIcon name="upload" /></span>
        <div><strong>{{ dragDepth ? '松开以选择文件' : '将课程资料拖到这里' }}</strong>
          <p id="pdf-upload-limits" class="document-status-note">支持 PDF、PPT 和 PPTX。每批最多 5 份，每份不超过 20 MiB。</p>
        </div>
        <button class="button button--primary" type="button" aria-describedby="pdf-upload-limits" @click="fileInput?.click()">
          <UiIcon name="add" />选择文件
        </button>
        <input ref="fileInput" type="file" accept=".pdf,.ppt,.pptx,application/pdf,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation" multiple hidden @change="chooseFiles" />
      </div>
      <p v-if="selectionError" class="field-error" role="alert">{{ selectionError }}</p>

      <template v-if="batch.length">
        <ul class="upload-entries">
          <li v-for="entry in batch" :key="entry.requestId">
            <div class="upload-entry-heading">
              <strong>{{ entry.name }}</strong>
              <span class="upload-entry-status" :data-state="entry.state" role="status">
                {{ status[entry.state] }}<template v-if="entry.accepted && importStatuses[entry.accepted.document.id]">
                  · {{ importStatuses[entry.accepted.document.id] }}
                </template>
              </span>
            </div>
            <RequestError v-if="entry.error" :error="entry.error"
              unavailable-message="上传接口尚未实现（HTTP 501）。">
              <template v-if="entry.state === 'unconfirmed'">
                <p>使用原请求编号重传，服务端可复用同一份资料。</p>
                <button type="button" class="button button--small"
                  @click="uploads.resendUpload(courseId, entry.requestId)">重传此请求</button>
              </template>
            </RequestError>
            <button v-if="entry.state === 'uploading'" class="button button--small" type="button"
              @click="uploads.stopWaiting(courseId, entry.requestId)">停止等待</button>
            <button v-if="entry.accepted && !deletedDocuments.has(entry.accepted.document.id)" class="button button--small" type="button"
              @click="emit('inspect', entry.accepted.document.id)">查看资料</button>
          </li>
        </ul>
        <template v-if="hasUnconfirmed">
          <p class="document-status-note">优先重传原请求。清除本批前，请刷新当前课程的资料列表并核对。原请求仍可能在后端处理。</p>
          <RequestError v-if="reviewError" :error="reviewError"
            unavailable-message="资料列表接口尚未实现（HTTP 501），暂时无法核对这批上传。" />
          <div v-else-if="reviewedList" class="import-progress">
            <p>本次刷新共读取 {{ reviewedList.total }} 份资料。请核对下列同名记录。</p>
            <ul class="upload-review-results">
              <li v-for="{ entry, documents } in reviewMatches" :key="entry.requestId">
                {{ entry.name }}
                <span v-if="!documents.length"> · 本次刷新未找到同名资料</span>
                <ul v-else>
                  <li v-for="doc in documents" :key="doc.id">
                    {{ doc.file_size_bytes }} 字节 · {{ new Date(doc.created_at).toLocaleString('zh-CN') }}
                  </li>
                </ul>
              </li>
            </ul>
          </div>
          <p v-if="reviewNotice" class="document-status-note" role="status">{{ reviewNotice }}</p>
        </template>
        <div class="button-group">
          <button v-if="hasSelection" class="button button--primary" type="button"
            @click="uploads.submitBatch(courseId)">上传所选文件</button>
          <button v-if="hasUnconfirmed" class="button" type="button" :disabled="isUploading || reviewPending"
            @click="refreshForReview()">{{ reviewPending ? '正在刷新资料…' : '刷新资料以核对' }}</button>
          <button v-if="!hasUnconfirmed || (reviewedList && !reviewError)" class="button" type="button"
            :disabled="isUploading || reviewPending" @click="clearBatch">
            {{ hasSelection ? '取消选择' : hasUnconfirmed ? '我已核对，清除本批' : '清除本批结果' }}
          </button>
        </div>
      </template>
    </div>
  </section>
</template>
