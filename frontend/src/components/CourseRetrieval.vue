<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { listAllDocuments } from '../api/documents';
import type { Document } from '../api/generated';
import { useDocumentRead } from '../composables/useDocumentRead';
import { searchStrategies, strategyNames, useRetrievalComparison, type SearchStrategy } from '../composables/useRetrievalComparison';
import RequestError from './RequestError.vue';
import RetrievalResults from './RetrievalResults.vue';
import UiIcon from './UiIcon.vue';

const { courseId } = defineProps<{ courseId: string }>();
const documents = useDocumentRead<Document[]>();
const { lastRun, running, run, cancel } = useRetrievalComparison();
const maxDocuments = 100;
const query = ref('');
const topK = ref<number | string>(6);
const mode = ref<SearchStrategy | 'compare'>('compare');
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
  void run({ knowledge_base_id: courseId, document_ids: selected.value, query: query.value.trim(), top_k: topK.value },
    mode.value === 'compare' ? searchStrategies : [mode.value]);
}
</script>

<template>
  <div class="retrieval-workspace">
    <section class="panel" aria-labelledby="retrieval-conditions-heading">
      <div class="panel-heading">
        <h2 id="retrieval-conditions-heading"><UiIcon name="retrieval" />检索条件</h2>
        <button class="button button--small" type="button" :disabled="running || documents.pending.value" @click="readDocuments"><UiIcon name="refresh" />刷新资料</button>
      </div>
      <form class="retrieval-form" @submit.prevent="submit">
        <fieldset class="retrieval-fields" :disabled="running">
          <div class="retrieval-query">
            <label for="retrieval-query">检索问题</label>
            <textarea id="retrieval-query" v-model="query" class="chat-input" rows="3" placeholder="输入要在资料中检索的问题"
              :aria-invalid="queryLength > 2000" aria-describedby="retrieval-length" />
            <p id="retrieval-length" class="document-status-note" :class="{ 'field-error': queryLength > 2000 }">{{ queryLength }} / 2000</p>
          </div>
          <fieldset id="retrieval-mode" class="strategy-picker">
            <legend>检索策略</legend>
            <div class="strategy-options">
              <label><input v-model="mode" type="radio" name="retrieval-mode" value="compare" /><span>三策略对比</span></label>
              <label v-for="strategy in searchStrategies" :key="strategy">
                <input v-model="mode" type="radio" name="retrieval-mode" :value="strategy" /><span>{{ strategyNames[strategy] }}</span>
              </label>
            </div>
          </fieldset>
          <div>
            <label for="retrieval-top-k">每种策略的片段上限</label>
            <input id="retrieval-top-k" v-model.number="topK" class="chat-input" type="number" min="1" max="10" step="1" required
              :aria-invalid="!validTopK" aria-describedby="retrieval-top-k-hint">
            <p id="retrieval-top-k-hint" class="document-status-note" :class="{ 'field-error': !validTopK }">1–10 的整数，默认 6。</p>
          </div>
        </fieldset>

        <fieldset class="chat-fieldset retrieval-scope" :disabled="running || documents.pending.value">
          <legend>资料范围（已选 {{ selected.length }} 份，最多 {{ maxDocuments }} 份）</legend>
          <p v-if="documents.pending.value" class="document-status-note" role="status">正在读取课程资料…</p>
          <RequestError v-else-if="documents.error.value" :error="documents.error.value"
            unavailable-message="资料列表接口尚未实现（HTTP 501）。" />
          <p v-else-if="!eligible.length" class="document-status-note">还没有可用资料。
            <RouterLink to="/documents">前往资料管理</RouterLink>完成导入并启用。</p>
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
          <p class="document-status-note">BM25 不调用模型。Dense 和 Hybrid 在范围内有片段时需要问题向量。</p>
          <div class="button-group">
            <button v-if="running" class="button" type="button" @click="cancel">停止等待</button>
            <button class="button button--primary" type="submit" :disabled="!canSearch">
              <UiIcon name="retrieval" />{{ running ? '检索中…' : mode === 'compare' ? '运行对比' : '运行检索' }}
            </button>
          </div>
        </div>
      </form>
    </section>
    <RetrievalResults v-if="lastRun" :comparison="lastRun" :running="running" :document-names="documentNames" />
  </div>
</template>
