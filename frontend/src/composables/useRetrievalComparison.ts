import { computed, onScopeDispose, shallowRef } from 'vue';
import type { SearchRequest, SearchResult } from '../api/generated';
import { searchDocuments } from '../api/retrieval';

export type SearchStrategy = SearchRequest['strategy'];
export const searchStrategies = ['bm25', 'dense', 'hybrid'] as const satisfies readonly SearchStrategy[];
export const strategyNames: Record<SearchStrategy, string> = {
  bm25: 'BM25 关键词', dense: 'Dense 向量', hybrid: 'Hybrid 混合',
};

export type SearchConditions = Omit<SearchRequest, 'strategy' | 'top_k'> & { top_k: number };
export type StrategyResult = { strategy: SearchStrategy } & (
  { status: 'pending' | 'cancelled' }
  | { status: 'success'; result: SearchResult; clientMs: number }
  | { status: 'failed'; error: Error; clientMs: number }
);

export interface RetrievalComparison {
  conditions: SearchConditions;
  strategies: StrategyResult[];
}

function validateResult(result: SearchResult, input: SearchConditions, strategy: SearchStrategy) {
  const scope = new Set(input.document_ids);
  if (!result || result.strategy !== strategy || result.query !== input.query || result.top_k !== input.top_k
    || result.document_ids.length !== scope.size || new Set(result.document_ids).size !== scope.size
    || result.document_ids.some(id => !scope.has(id)) || result.hits.length > input.top_k
    || result.hits.some(hit => !scope.has(hit.document_id) || !Number.isInteger(hit.page_no) || hit.page_no < 1)) {
    throw new Error('检索响应与本次条件或资料范围不一致。');
  }
}

export function useRetrievalComparison() {
  const lastRun = shallowRef<RetrievalComparison | null>(null);
  const active = shallowRef<AbortController | null>(null);
  const running = computed(() => active.value !== null);

  function update(controller: AbortController, outcome: StrategyResult) {
    if (active.value !== controller || !lastRun.value) return;
    lastRun.value = {
      ...lastRun.value,
      strategies: lastRun.value.strategies.map(item => item.strategy === outcome.strategy ? outcome : item),
    };
  }

  async function run(input: SearchConditions, selected: readonly SearchStrategy[]) {
    if (active.value) return;
    const strategies = searchStrategies.filter(strategy => selected.includes(strategy));
    if (!strategies.length) return;
    const controller = new AbortController();
    const conditions = { ...input, document_ids: [...input.document_ids] };
    lastRun.value = { conditions, strategies: strategies.map(strategy => ({ strategy, status: 'pending' })) };
    active.value = controller;
    const timeout = AbortSignal.timeout(70_000);
    const signal = AbortSignal.any([controller.signal, timeout]);
    await Promise.all(strategies.map(async strategy => {
      const started = performance.now();
      try {
        const result = await searchDocuments({ ...conditions, strategy }, signal);
        signal.throwIfAborted();
        validateResult(result, conditions, strategy);
        update(controller, { strategy, status: 'success', result, clientMs: performance.now() - started });
      } catch (failure) {
        if (controller.signal.aborted) return;
        const error = timeout.aborted ? new Error('等待检索响应超时。')
          : failure instanceof Error ? failure : new Error('无法读取检索响应。');
        update(controller, { strategy, status: 'failed', error, clientMs: performance.now() - started });
      }
    }));
    if (active.value === controller) active.value = null;
  }

  function cancel() {
    const controller = active.value;
    if (!controller || !lastRun.value) return;
    active.value = null;
    controller.abort();
    lastRun.value = {
      ...lastRun.value,
      strategies: lastRun.value.strategies.map(item => item.status === 'pending'
        ? { strategy: item.strategy, status: 'cancelled' } : item),
    };
  }

  onScopeDispose(cancel);
  return { lastRun, running, run, cancel };
}
