<script setup lang="ts">
import { computed, ref } from 'vue';
import type { SearchHit } from '../api/generated';
import { ApiFailure } from '../api/http';
import { strategyNames, type RetrievalComparison, type SearchStrategy } from '../composables/useRetrievalComparison';
import RequestError from './RequestError.vue';

const props = defineProps<{ comparison: RetrievalComparison | null; running: boolean; documentNames: ReadonlyMap<string, string> }>();
const modelError = (error: Error) => error instanceof ApiFailure && error.payload?.error.code === 'MODEL_NOT_CONFIGURED';
const scopeError = (error: Error) => error instanceof ApiFailure
  && (error.payload?.error.code === 'SOURCE_UNAVAILABLE' || error.payload?.error.code === 'SCOPE_MISMATCH');
const scores = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 });
const times = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const formatScore = (value: number) => scores.format(value);
const formatTime = (value: number | null) => value === null ? '未提供' : `${times.format(value)} ms`;
const successCount = computed(() => props.comparison?.strategies.filter(item => item.status === 'success').length ?? 0);

// 折叠态摘要里展示各策略自己的主分数。
const scoreKey: Record<SearchStrategy, 'bm25_score' | 'dense_score' | 'rrf_score'> = {
  bm25: 'bm25_score', dense: 'dense_score', hybrid: 'rrf_score' };
const scoreLabels: Record<SearchStrategy, string> = {
  bm25: 'BM25 分数', dense: '向量点积', hybrid: 'RRF 融合分' };
const primaryScore = (strategy: SearchStrategy, hit: SearchHit) => hit[scoreKey[strategy]];

// 前三名编号用金/蓝/棕（奖牌色）标示。
const rankClass = (index: number) => index === 0 ? 'retrieval-hit-rank--gold'
  : index === 1 ? 'retrieval-hit-rank--blue'
  : index === 2 ? 'retrieval-hit-rank--brown' : '';

// 片段小卡片折叠状态：键 = 策略-序号。
const openHits = ref(new Set<string>());

function toggleHit(key: string) {
  const next = new Set(openHits.value);
  if (next.has(key)) next.delete(key); else next.add(key);
  openHits.value = next;
}

function exportResults() {
  if (props.running || !props.comparison || !successCount.value) return;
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
    <div class="panel-heading retrieval-heading-center">
      <h2 id="retrieval-results-heading">统计</h2>
    </div>
    <!-- 未检索时的占位提示。 -->
    <p v-if="!comparison" class="retrieval-stats-placeholder">在上方输入检索内容，自动比对各策略检索效果。</p>
  </section>

  <template v-if="comparison">
    <div class="retrieval-columns">
      <section v-for="entry in comparison.strategies" :key="entry.strategy" class="panel retrieval-strategy-card"
        :aria-labelledby="`retrieval-${entry.strategy}-heading`">
        <header class="retrieval-card-head">
          <h2 :id="`retrieval-${entry.strategy}-heading`">{{ strategyNames[entry.strategy] }}</h2>
          <dl v-if="entry.status === 'success'" class="retrieval-stats">
            <div><dt>后端检索</dt><dd>{{ formatTime(entry.result.retrieval_ms) }}</dd></div>
            <div><dt>问题向量化</dt><dd>{{ formatTime(entry.result.query_embedding_ms) }}</dd></div>
            <div><dt>客户端等待</dt><dd>{{ formatTime(entry.clientMs) }}</dd></div>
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
                <!-- 片段小卡片：折叠态只有序号与展开按钮；展开顶部是文件名与相关度分数，与原文隔开。 -->
                <button type="button" class="retrieval-hit-summary"
                  :aria-expanded="openHits.has(`${entry.strategy}-${index}`)"
                  :aria-label="`展开第 ${index + 1} 个片段`"
                  @click="toggleHit(`${entry.strategy}-${index}`)">
                  <span class="retrieval-hit-rank" :class="rankClass(index)">{{ index + 1 }}.</span>
                  <svg class="retrieval-hit-caret" viewBox="0 0 12 7" aria-hidden="true"><path d="M1 1l5 5 5-5" /></svg>
                </button>
                <div class="retrieval-hit-collapse" :class="{ 'retrieval-hit-collapse--open': openHits.has(`${entry.strategy}-${index}`) }">
                  <div class="retrieval-hit-body">
                    <div class="retrieval-hit-info">
                      <p class="retrieval-hit-file-full" :title="hit.file_name">{{ hit.file_name }}</p>
                      <p class="retrieval-hit-score-line">
                        相关度（{{ scoreLabels[entry.strategy] }}）：{{ primaryScore(entry.strategy, hit) === null ? '—' : formatScore(primaryScore(entry.strategy, hit)!) }}
                      </p>
                    </div>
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
</template>
