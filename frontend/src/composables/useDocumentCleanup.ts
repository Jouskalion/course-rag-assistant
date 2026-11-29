import { computed, onScopeDispose, shallowReactive, watch, type ComputedRef } from 'vue';
import { assertDocumentIdentity, getDocument } from '../api/documents';
import type { Document } from '../api/generated';

export function useDocumentCleanup(
  courseId: string,
  targets: ComputedRef<ReadonlyMap<string, number | undefined>>,
  onRead: (doc: Document) => void,
  onDeadline: (id: string, deadline: number) => void,
) {
  const scope = new AbortController();
  const failures = shallowReactive(new Map<string, Error>());
  const pendingIds = computed(() => [...targets.value.keys()].filter(id => !failures.has(id)));
  const error = computed(() => [...targets.value.keys()].map(id => failures.get(id)).find(Boolean));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let polling = false;

  function schedule() {
    clearTimeout(timer);
    if (!scope.signal.aborted && !polling && pendingIds.value.length) {
      timer = setTimeout(() => void poll(), 2000);
    }
  }

  async function poll() {
    polling = true;
    try {
      await Promise.all(pendingIds.value.map(async id => {
        const deadline = targets.value.get(id);
        const isCurrent = () => !scope.signal.aborted && targets.value.has(id) && targets.value.get(id) === deadline;
        try {
          // On returning after the deadline, check once before unlocking an unresolved operation.
          const remaining = deadline === undefined ? 0 : deadline - Date.now();
          const timeout = remaining > 0 ? Math.min(remaining, 15_000) : 15_000;
          const signal = AbortSignal.any([scope.signal, AbortSignal.timeout(timeout)]);
          const doc = await getDocument(id, signal);
          signal.throwIfAborted();
          assertDocumentIdentity(doc, courseId, id);
          if (isCurrent()) onRead(doc);
        } catch (failure) {
          if (isCurrent() && deadline === undefined) {
            failures.set(id, failure instanceof Error ? failure : new Error('无法读取清理状态。'));
          }
        } finally {
          if (deadline !== undefined && Date.now() >= deadline && isCurrent()) onDeadline(id, deadline);
        }
      }));
    } finally {
      polling = false;
      schedule();
    }
  }

  function retry(id?: string) {
    if (id) failures.delete(id);
    else failures.clear();
    schedule();
  }

  // Changes to a document snapshot do not reset the timer unless the target set changes.
  watch(() => pendingIds.value.join(','), schedule, { immediate: true });
  onScopeDispose(() => {
    scope.abort();
    clearTimeout(timer);
  });

  return { error, retry };
}
