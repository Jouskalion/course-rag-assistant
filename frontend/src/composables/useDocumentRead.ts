import { onScopeDispose, ref, shallowRef } from 'vue';

export function useDocumentRead<T>() {
  const data = shallowRef<T | null>(null);
  const error = shallowRef<Error | null>(null);
  const pending = ref(false);
  let request: AbortController | undefined;

  function reset() {
    request?.abort();
    data.value = null;
    error.value = null;
    pending.value = false;
  }

  async function load(fetchData: (signal: AbortSignal) => Promise<T>, keepData = false) {
    request?.abort();
    const current = new AbortController();
    request = current;
    if (!keepData) data.value = null;
    error.value = null;
    pending.value = true;
    try {
      const result = await fetchData(current.signal);
      if (current.signal.aborted) return false;
      data.value = result;
      return true;
    } catch (failure) {
      if (!current.signal.aborted) {
        error.value = failure instanceof Error ? failure : new Error('无法读取资料。');
      }
      return false;
    } finally {
      if (!current.signal.aborted) pending.value = false;
    }
  }

  onScopeDispose(() => request?.abort());
  return { data, error, pending, load, reset };
}
