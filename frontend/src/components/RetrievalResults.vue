<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import type { SearchHit } from '../api/generated';
import { ApiFailure } from '../api/http';
import { strategyNames, type RetrievalComparison, type SearchStrategy } from '../composables/useRetrievalComparison';
import OriginalViewer from './OriginalViewer.vue';
import { pageLabel, sourceLabel } from '../api/sourceFormat';
import RequestError from './RequestError.vue';
import SourcePassage from './SourcePassage.vue';

const props = defineProps<{ comparison: RetrievalComparison; running: boolean; documentNames: ReadonlyMap<string, string> }>();
const modelError = (error: Error) => error instanceof ApiFailure && error.payload?.error.code === 'MODEL_NOT_CONFIGURED';
const scopeError = (error: Error) => error instanceof ApiFailure
  && (error.payload?.error.code === 'SOURCE_UNAVAILABLE' || error.payload?.error.code === 'SCOPE_MISMATCH');
const descriptions: Record<SearchStrategy, string> = {
  bm25: '按关键词相关性排序。', dense: '按归一化向量点积排序。', hybrid: '按两路候选名次的 RRF 融合分排序。',
};
const scores = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 });
const times = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const formatScore = (value: number) => scores.format(value);
const formatTime = (value: number | null) => value === null ? '未提供' : `${times.format(value)} ms`;
const successCount = computed(() => props.comparison.strategies.filter(item => item.status === 'success').length);
const failureCount = computed(() => props.comparison.strategies.filter(item => item.status === 'failed').length);
const cancelledCount = computed(() => props.comparison.strategies.filter(item => item.status === 'cancelled').length);
const selectedHit = shallowRef<SearchHit | null>(null);
const dialog = ref<HTMLDialogElement | null>(null);
const page = ref(1);
const showLocation = ref(false);

async function showSource(hit: SearchHit) {
  showLocation.value = false;
  selectedHit.value = hit;
  page.value = hit.page_no;
  await nextTick();
  if (selectedHit.value === hit && !dialog.value?.open) dialog.value?.showModal();
}

function closeSource() {
  dialog.value?.close();
  selectedHit.value = null;
}

watch(() => props.comparison.conditions, closeSource);

function exportResults() {
  if (props.running || !successCount.value) return;
  const { conditions, strategies } = props.comparison;
  const payload = {
    ...conditions,
    strategies: strategies.map(entry => {
      if (entry.status === 'success') return { strategy: entry.strategy, status: entry.status, client_ms: entry.clientMs, result: entry.result };
      if (entry.status === 'failed') {
        const error = entry.error instanceof ApiFailure ? entry.error : null;
        return { strategy: entry.strategy, status: entry.status, client_ms: entry.clientMs,
          error: { message: entry.error.message, http_status: error?.status ?? null, response: error?.payload ?? null } };
      }
      return { strategy: entry.strategy, status: entry.status };
    }),
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'retrieval-results.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
</script>

<template>
  <section class="panel" aria-labelledby="retrieval-results-heading">
    <div class="panel-heading">
      <h2 id="retrieval-results-heading">{{ comparison.strategies.length > 1 ? '策略对比' : '检索结果' }}</h2>
      <button class="button button--small" type="button" :disabled="running || !successCount" @click="exportResults">导出结果（JSON）</button>
    </div>
    <div class="retrieval-summary">
      <p class="retrieval-excerpt">{{ comparison.conditions.query }}</p>
      <details>
        <summary>本次范围 · {{ comparison.conditions.document_ids.length }} 份资料 · 每种策略最多 {{ comparison.conditions.top_k }} 个片段</summary>
        <ul>
          <li v-for="id in comparison.conditions.document_ids" :key="id">{{ documentNames.get(id) ?? id }}</li>
        </ul>
      </details>
      <p class="document-status-note" role="status">
        已返回 {{ successCount }} / {{ comparison.strategies.length }} 种策略<template v-if="failureCount"> · {{ failureCount }} 种失败</template><template v-if="cancelledCount"> · {{ cancelledCount }} 种已停止等待</template>
      </p>
      <p v-if="comparison.strategies.length > 1" class="document-status-note">各策略分数的含义不同，只用于各自排序。并行执行时，耗时可能受缓存与并发影响。</p>
      <p v-if="cancelledCount" class="document-status-note">已停止等待的请求仍可能在服务端执行。</p>
    </div>
  </section>

  <div class="retrieval-columns">
    <section v-for="entry in comparison.strategies" :key="entry.strategy" class="panel" :aria-labelledby="`retrieval-${entry.strategy}-heading`">
      <div class="panel-heading"><h2 :id="`retrieval-${entry.strategy}-heading`">{{ strategyNames[entry.strategy] }}</h2></div>
      <div class="retrieval-result">
        <p class="document-status-note">{{ descriptions[entry.strategy] }}</p>
        <p v-if="entry.status === 'pending'" class="document-status-note" role="status">正在检索…</p>
        <p v-else-if="entry.status === 'cancelled'" class="document-status-note">已停止等待。</p>
        <template v-else-if="entry.status === 'failed'">
          <RequestError :error="entry.error" unavailable-message="检索接口尚未实现（HTTP 501）。">
            <p v-if="modelError(entry.error)">后端模型未配置，此策略需要问题向量。</p>
            <p v-else-if="scopeError(entry.error)">请刷新资料并重新选择可检索范围。</p>
          </RequestError>
          <p class="document-status-note">客户端等待 {{ formatTime(entry.clientMs) }}</p>
        </template>
        <template v-else-if="entry.status === 'success'">
          <dl class="retrieval-metrics">
            <div><dt>后端检索（不含向量化）</dt><dd>{{ formatTime(entry.result.retrieval_ms) }}</dd></div>
            <div><dt>后端问题向量化</dt><dd>{{ formatTime(entry.result.query_embedding_ms) }}</dd></div>
            <div><dt>客户端等待</dt><dd>{{ formatTime(entry.clientMs) }}</dd></div>
          </dl>
          <p v-if="!entry.result.hits.length" class="document-status-note">本次未检索到片段。</p>
          <ol v-else class="retrieval-hits">
            <li v-for="(hit, index) in entry.result.hits" :key="hit.source_id" class="retrieval-hit">
              <div>
                <p class="document-status-note">第 {{ index + 1 }} 名 · {{ hit.source_id }} · {{ pageLabel(hit.file_name, hit.page_no) }}</p>
                <h3>{{ hit.file_name }}</h3>
              </div>
              <dl class="retrieval-metrics">
                <div v-if="hit.rrf_score !== null"><dt>RRF 融合分</dt><dd>{{ formatScore(hit.rrf_score) }}</dd></div>
                <div v-if="hit.bm25_score !== null"><dt>BM25 分数</dt><dd>{{ formatScore(hit.bm25_score) }}<template v-if="hit.bm25_rank !== null"> · 候选第 {{ hit.bm25_rank }} 名</template></dd></div>
                <div v-if="hit.dense_score !== null"><dt>向量点积</dt><dd>{{ formatScore(hit.dense_score) }}<template v-if="hit.dense_rank !== null"> · 候选第 {{ hit.dense_rank }} 名</template></dd></div>
              </dl>
              <blockquote class="retrieval-excerpt retrieval-hit-text" tabindex="0" aria-label="原文片段">{{ hit.text }}</blockquote>
              <button class="button button--small" type="button" @click="showSource(hit)">打开原文{{ pageLabel(hit.file_name, hit.page_no) }}</button>
            </li>
          </ol>
        </template>
      </div>
    </section>
  </div>

  <dialog ref="dialog" class="course-dialog chat-citation-dialog" aria-labelledby="retrieval-source-heading" @cancel.prevent="closeSource">
    <div v-if="selectedHit" class="chat-citation-content">
      <div class="chat-history-heading reader-heading">
        <h2 id="retrieval-source-heading">资料原文</h2>
        <button class="button button--small" type="button" autofocus @click="closeSource">关闭</button>
      </div>
      <p class="chat-citation-name">{{ selectedHit.file_name }} · 命中{{ pageLabel(selectedHit.file_name, selectedHit.page_no) }}</p>
      <details class="source-excerpt"><summary>查看命中片段</summary>
        <blockquote class="chat-excerpt chat-message-text">{{ selectedHit.text }}</blockquote>
      </details>
      <div class="reader-modes" role="group" aria-label="阅读方式">
        <button type="button" :aria-pressed="showLocation" @click="showLocation = true">页内定位</button>
        <button type="button" :aria-pressed="!showLocation" @click="showLocation = false">{{ sourceLabel(selectedHit.file_name) }}</button>
      </div>
      <SourcePassage v-if="showLocation" :document-id="selectedHit.document_id" :page-no="selectedHit.page_no"
        :excerpt="selectedHit.text" :start="selectedHit.char_start" :end="selectedHit.char_end" />
      <OriginalViewer v-else v-model:page-number="page" :document-id="selectedHit.document_id"
        :reference-page="selectedHit.page_no" reference-label="回到命中页" />
    </div>
  </dialog>
</template>
