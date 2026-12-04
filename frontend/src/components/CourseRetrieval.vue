<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { listAllDocuments } from '../api/documents';
import type { Document } from '../api/generated';
import { useDocumentRead } from '../composables/useDocumentRead';
import { searchStrategies, useRetrievalComparison } from '../composables/useRetrievalComparison';
import RequestError from './RequestError.vue';
import RetrievalResults from './RetrievalResults.vue';

const { courseId } = defineProps<{ courseId: string }>();
const documents = useDocumentRead<Document[]>();
const { lastRun, running, run, cancel } = useRetrievalComparison();
const maxDocuments = 100;
const query = ref('');
const topK = ref<number | string>(6);
const selected = ref<string[]>([]);
const selectedIds = computed(() => new Set(selected.value));
const eligible = computed(() => (documents.data.value ?? []).filter(item => item.status === 'ready' && item.enabled));
const eligibleIds = computed(() => new Set(eligible.value.map(item => item.id)));
const unavailableCount = computed(() => selected.value.filter(id => !eligibleIds.value.has(id)).length);
const documentNames = computed(() => new Map(documents.data.value?.map(item => [item.id, item.file_name])));
const queryLength = computed(() => Array.from(query.value.trim()).length);
const validTopK = computed(() => typeof topK.value === 'number' && Number.isInteger(topK.value) && topK.value >= 1 && topK.value <= 10);
const canSearch = computed(() => !running.value && !!documents.data.value && !documents.pending.value && !documents.error.value
  && selected.value.length > 0 && selected.value.length <= maxDocuments && !unavailableCount.value
  && queryLength.value >= 1 && queryLength.value <= 2000 && validTopK.value);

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

function selectAll() {
  if (!running.value && !documents.pending.value && !documents.error.value && eligible.value.length <= maxDocuments) {
    selected.value = eligible.value.map(item => item.id);
  }
}

function submit() {
  if (!canSearch.value || typeof topK.value !== 'number') return;
  // 固定三策略并行对比，不再提供单策略选择。
  void run({ knowledge_base_id: courseId, document_ids: selected.value, query: query.value.trim(), top_k: topK.value },
    searchStrategies);
}

// 步进器上下箭头：在 1–10 内加减 1；未输入时先落回默认 6。
function stepTopK(delta: number) {
  if (running.value) return;
  const current = typeof topK.value === 'number' && Number.isInteger(topK.value) ? topK.value : 6;
  topK.value = Math.min(10, Math.max(1, current + delta));
}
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
          <!-- 设置行：左边设置项名，右边数字步进器（数字 + 上下箭头），参考系统设置样式。 -->
          <div class="retrieval-topk-row">
            <label for="retrieval-top-k">结果条数</label>
            <div class="retrieval-topk-stepper">
              <input id="retrieval-top-k" v-model.number="topK" class="retrieval-topk-input" type="number" min="1" max="10" step="1"
                :aria-invalid="!validTopK">
              <div class="retrieval-topk-arrows">
                <button type="button" class="retrieval-topk-arrow" aria-label="增加" @click="stepTopK(1)">
                  <svg viewBox="0 0 8 5" aria-hidden="true"><path d="M4 0l4 5H0z" /></svg>
                </button>
                <button type="button" class="retrieval-topk-arrow" aria-label="减少" @click="stepTopK(-1)">
                  <svg viewBox="0 0 8 5" aria-hidden="true"><path d="M4 5L0 0h8z" /></svg>
                </button>
              </div>
            </div>
          </div>
        </fieldset>

        <fieldset class="chat-fieldset retrieval-scope" :disabled="running || documents.pending.value">
          <legend>资料范围（已选 {{ selected.length }} 份，最多 {{ maxDocuments }} 份）</legend>
          <p v-if="documents.pending.value" class="document-status-note" role="status">正在读取课程资料…</p>
          <RequestError v-else-if="documents.error.value" :error="documents.error.value"
            unavailable-message="资料列表接口尚未实现（HTTP 501）。" />
          <p v-else-if="!eligible.length" class="document-status-note">本课程暂无已就绪且已启用的资料。请在资料页完成导入并启用。</p>
          <template v-else>
            <div class="button-group">
              <button v-if="eligible.length <= maxDocuments" class="button button--small" type="button" @click="selectAll">选择全部可用资料</button>
              <button class="button button--small" type="button" :disabled="!selected.length" @click="selected = []">清空选择</button>
              <button v-if="unavailableCount" class="button button--small" type="button"
                @click="selected = selected.filter(id => eligibleIds.has(id))">移除不可用资料</button>
            </div>
            <p v-if="eligible.length > maxDocuments" class="document-status-note">有 {{ eligible.length }} 份可用资料，请选择本次要检索的资料。</p>
            <div class="retrieval-document-picks">
              <label v-for="item in eligible" :key="item.id" class="chat-choice">
                <input type="checkbox" :checked="selectedIds.has(item.id)" :disabled="!selectedIds.has(item.id) && selected.length >= maxDocuments"
                  @change="toggle(item.id, $event)">
                <span>{{ item.file_name }}</span>
              </label>
            </div>
          </template>
          <p v-if="unavailableCount && !documents.pending.value && !documents.error.value" class="field-error" role="status">
            已选资料有 {{ unavailableCount }} 份当前不可检索，请调整范围。
          </p>
        </fieldset>

        <div class="retrieval-actions">
          <div class="button-group">
            <button v-if="running" class="button" type="button" @click="cancel">停止等待</button>
            <button class="button button--primary" type="submit" :disabled="!canSearch">
              {{ running ? '检索中…' : '运行对比' }}
            </button>
          </div>
        </div>
      </form>
    </section>
    <RetrievalResults v-if="lastRun" :comparison="lastRun" :running="running" :document-names="documentNames" />
  </div>
</template>
