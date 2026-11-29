import { defineStore } from 'pinia';
import { shallowReactive } from 'vue';
import { assertDocumentIdentity, deleteDocument, getDocument, retryDocument, updateDocument } from '../api/documents';
import type { Document } from '../api/generated';
import { ApiFailure } from '../api/http';

export type DocumentAction = 'enable' | 'disable' | 'delete' | 'retry' | 'cleanup';

type ActionResult = {
  action: DocumentAction;
  before: Document;
} & (
  | { phase: 'pending' | 'checking' }
  | { phase: 'accepted' | 'checked'; document: Document }
  | { phase: 'trackingCleanup'; document: Document; deadline: number }
  | { phase: 'rejected' | 'unknown' | 'cleanupUnconfirmed'; error: Error }
);

const cleanupCheckDurationMs = 60_000;

export function isCleaning(doc: Document) {
  return doc.status === 'deleting' || doc.status === 'deleted';
}

export function canRetryImport(doc: Document) {
  return (doc.status === 'failed' || doc.status === 'interrupted') && doc.error?.retryable === true;
}

export function cleanupFailed(doc: Document) {
  return doc.status === 'deleting' && doc.error?.code === 'DELETE_FAILED';
}

// UTC instants from Spring can carry different numbers of fractional digits.
export function instantKey(value: string) {
  return value.replace(/(?:\.(\d+))?Z$/, (_match, fraction: string | undefined) => `.${(fraction ?? '').padEnd(9, '0')}Z`);
}

function reachedCleanupOutcome(before: Document, current: Document) {
  return current.status === 'deleted'
    || (cleanupFailed(current) && instantKey(current.updated_at) > instantKey(before.updated_at));
}

export const useDocumentActions = defineStore('documentActions', () => {
  const results = shallowReactive(new Map<string, ActionResult>());

  async function run(before: Document, action: DocumentAction) {
    const { id, knowledge_base_id: courseId } = before;
    const previous = results.get(id);
    if (previous?.phase === 'pending' || previous?.phase === 'unknown'
      || previous?.phase === 'checking' || previous?.phase === 'trackingCleanup') return;
    results.set(id, { before, action, phase: 'pending' });

    // A retry can parse the whole original file before responding, like the initial upload.
    const signal = AbortSignal.timeout(action === 'retry' ? 5 * 60_000 : 30_000);
    try {
      let document: Document;
      switch (action) {
        case 'enable':
        case 'disable':
          document = await updateDocument(id, { enabled: action === 'enable' }, signal);
          break;
        case 'delete':
          document = await deleteDocument(id, signal);
          break;
        case 'retry':
        case 'cleanup':
          document = await retryDocument(id, signal);
          break;
      }
      signal.throwIfAborted();
      assertDocumentIdentity(document, courseId, id);
      results.set(id, { before, action, phase: 'accepted', document });
    } catch (failure) {
      const rejected = failure instanceof ApiFailure && failure.status !== null
        && [400, 401, 403, 404, 405, 409, 415, 422, 501].includes(failure.status);
      const error = signal.aborted ? new Error('等待操作响应超时。')
        : failure instanceof Error ? failure : new Error('无法读取操作响应。');
      results.set(id, { before, action, phase: rejected ? 'rejected' : 'unknown', error });
    }
  }

  async function check(id: string, courseId: string) {
    const previous = results.get(id);
    if ((previous?.phase !== 'unknown' && previous?.phase !== 'cleanupUnconfirmed')
      || previous.before.knowledge_base_id !== courseId) return;
    const { before, action } = previous;
    results.set(id, { before, action, phase: 'checking' });
    try {
      const document = await getDocument(id, AbortSignal.timeout(15_000));
      assertDocumentIdentity(document, courseId, id);
      if (action !== 'cleanup' || reachedCleanupOutcome(before, document)) {
        results.set(id, { before, action, phase: 'checked', document });
        return;
      }
    } catch (failure) {
      if (action !== 'cleanup') {
        const error = failure instanceof Error ? failure : new Error('无法核对当前资料状态。');
        results.set(id, { before, action, phase: 'unknown', error });
        return;
      }
    }
    results.set(id, { before, action, phase: 'trackingCleanup', document: before, deadline: Date.now() + cleanupCheckDurationMs });
  }

  function recordCleanupOutcome(document: Document) {
    const current = results.get(document.id);
    if ((current?.phase !== 'trackingCleanup' && current?.phase !== 'cleanupUnconfirmed')
      || !reachedCleanupOutcome(current.before, document)) return;
    results.set(document.id, { before: current.before, action: current.action, phase: 'checked', document });
  }

  function expireCleanupCheck(id: string, deadline: number) {
    const current = results.get(id);
    if (current?.phase !== 'trackingCleanup' || current.deadline !== deadline) return;
    results.set(id, {
      before: current.before, action: current.action, phase: 'cleanupUnconfirmed',
      error: new Error('核对时限内未能确认本次清理结果。'),
    });
  }

  return { results, run, check, recordCleanupOutcome, expireCleanupCheck };
});
