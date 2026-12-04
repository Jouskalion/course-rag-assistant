<script setup lang="ts">
import { computed, ref } from 'vue';
import type { SearchHit } from '../api/generated';
import { ApiFailure } from '../api/http';
import { strategyNames, type RetrievalComparison, type SearchStrategy } from '../composables/useRetrievalComparison';
import RequestError from './RequestError.vue';

const props = defineProps<{ comparison: RetrievalComparison; running: boolean; documentNames: ReadonlyMap<string, string> }>();
const modelError = (error: Error) => error instanceof ApiFailure && error.payload?.error.code === 'MODEL_NOT_CONFIGURED';
const scopeError = (error: Error) => error instanceof ApiFailure
  && (error.payload?.error.code === 'SOURCE_UNAVAILABLE' || error.payload?.error.code === 'SCOPE_MISMATCH');
const scores = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 });
const times = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const formatScore = (value: number) => scores.format(value);
const formatTime = (value: number | null) => value === null ? '未提供' : `${times.format(value)} ms`;
const successCount = computed(() => props.comparison.strategies.filter(item => item.status === 'success').length);

// 折叠态摘要里展示各策略自己的主分数。
const scoreKey: Record<SearchStrategy, 'bm25_score' | 'dense_score' | 'rrf_score'> = {
  bm25: 'bm25_score', dense: 'dense_score', hybrid: 'rrf_score' };
const primaryScore = (strategy: SearchStrategy, hit: SearchHit) => hit[scoreKey[strategy]];

// 片段小卡片折叠状态：键 = 策略-序号。
const openHits = ref(new Set<string>());

function toggleHit(key: string) {
  const next = new Set(openHits.value);
  if (next.has(key)) next.delete(key); else next.add(key);
  openHits.value = next;
}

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
    </div>
  </section>

  <div class="retrieval-columns">
    <section v-for="entry in comparison.strategies" :key="entry.strategy" class="panel retrieval-strategy-card"
      :aria-labelledby="`retrieval-${entry.strategy}-heading`">
      <header class="retrieval-card-head">
        <h2 :id="`retrieval-${entry.strategy}-heading`">{{ strategyNames[entry.strategy] }}</h2>
        <dl v-if="entry.status === 'success'" class="retrieval-stat-chips">
          <div class="retrieval-stat-chip"><dt>后端检索</dt><dd>{{ formatTime(entry.result.retrieval_ms) }}</dd></div>
          <div class="retrieval-stat-chip"><dt>问题向量化</dt><dd>{{ formatTime(entry.result.query_embedding_ms) }}</dd></div>
          <div class="retrieval-stat-chip"><dt>客户端等待</dt><dd>{{ formatTime(entry.clientMs) }}</dd></div>
        </dl>
      </header>
      <div class="retrieval-card-body">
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
          <p v-if="!entry.result.hits.length" class="document-status-note">本次未检索到片段。</p>
          <ol v-else class="retrieval-hits">
            <li v-for="(hit, index) in entry.result.hits" :key="hit.source_id" class="retrieval-hit">
              <!-- 片段小卡片：折叠态显示名次、文件名与主分数，展开看分数明细与原文。 -->
              <button type="button" class="retrieval-hit-summary"
                :aria-expanded="openHits.has(`${entry.strategy}-${index}`)"
                @click="toggleHit(`${entry.strategy}-${index}`)">
                <span class="retrieval-hit-rank">第 {{ index + 1 }} 名</span>
                <span class="retrieval-hit-file" :title="hit.file_name">{{ hit.file_name }}</span>
                <span v-if="primaryScore(entry.strategy, hit) !== null" class="retrieval-hit-score">
                  {{ formatScore(primaryScore(entry.strategy, hit)!) }}
                </span>
                <svg class="retrieval-hit-caret" viewBox="0 0 12 7" aria-hidden="true"><path d="M1 1l5 5 5-5" /></svg>
              </button>
              <div class="retrieval-hit-collapse" :class="{ 'retrieval-hit-collapse--open': openHits.has(`${entry.strategy}-${index}`) }">
                <div class="retrieval-hit-body">
                  <p class="retrieval-hit-meta">PDF 第 {{ hit.page_no }} 页</p>
                  <dl class="retrieval-metrics">
                    <div v-if="hit.rrf_score !== null"><dt>RRF 融合分</dt><dd>{{ formatScore(hit.rrf_score) }}</dd></div>
                    <div v-if="hit.bm25_score !== null"><dt>BM25 分数</dt><dd>{{ formatScore(hit.bm25_score) }}<template v-if="hit.bm25_rank !== null"> · 候选第 {{ hit.bm25_rank }} 名</template></dd></div>
                    <div v-if="hit.dense_score !== null"><dt>向量点积</dt><dd>{{ formatScore(hit.dense_score) }}<template v-if="hit.dense_rank !== null"> · 候选第 {{ hit.dense_rank }} 名</template></dd></div>
                  </dl>
                  <blockquote class="retrieval-excerpt retrieval-hit-text" tabindex="0" aria-label="原文片段">{{ hit.text }}</blockquote>
                </div>
              </div>
            </li>
          </ol>
        </template>
      </div>
    </section>
  </div>

  <!-- 导出按钮置于页面最底部。 -->
  <div class="retrieval-export-row">
    <button class="button" type="button" :disabled="running || !successCount" @click="exportResults">导出结果 JSON</button>
  </div>
</template>
