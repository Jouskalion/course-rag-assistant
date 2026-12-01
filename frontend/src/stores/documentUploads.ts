import { defineStore } from 'pinia';
import { reactive } from 'vue';
import { uploadDocument } from '../api/documents';
import type { ImportAccepted } from '../api/generated';
import { ApiFailure } from '../api/http';

const maxBatchSize = 5;
const maxFileBytes = 20 * 1024 * 1024;
const maxConcurrentUploads = 2;
// The current backend can parse the whole document before returning the upload response.
const uploadTimeoutMs = 5 * 60 * 1000;

type UploadState = 'selected' | 'queued' | 'uploading' | 'accepted' | 'rejected' | 'unconfirmed';

export interface UploadEntry {
  requestId: string;
  name: string;
  file: File | null;
  state: UploadState;
  accepted: ImportAccepted | null;
  error: Error | null;
  hadUnconfirmedOutcome: boolean;
}

function isPending(entry: UploadEntry) {
  return entry.state === 'queued' || entry.state === 'uploading';
}

function wasRejected(error: Error) {
  return error instanceof ApiFailure && error.status !== null
    && [400, 401, 403, 404, 405, 409, 413, 415, 422, 501].includes(error.status);
}

export const useDocumentUploads = defineStore('documentUploads', () => {
  const batches = reactive<Record<string, UploadEntry[] | undefined>>({});
  const activeRequests = new Map<string, AbortController>();

  function selectFiles(courseId: string, files: File[]) {
    if (batches[courseId]?.length) return '请先处理或清除当前批次。';
    if (files.length > maxBatchSize) return '每批最多选择 5 份资料。';

    const identities = new Set<string>();
    for (const file of files) {
      if (!/\.(pdf|pptx?)$/i.test(file.name) && file.type !== 'application/pdf') return `「${file.name}」不是 PDF、PPT 或 PPTX 文件。`;
      if (file.size === 0 || file.size > maxFileBytes) return `「${file.name}」须大于 0 且不超过 20 MiB。`;
      const identity = JSON.stringify([file.name, file.size, file.lastModified]);
      if (identities.has(identity)) return `「${file.name}」在本批中重复选择。`;
      identities.add(identity);
    }
    if (files.length) {
      batches[courseId] = files.map(file => ({
        requestId: crypto.randomUUID(), name: file.name, file, state: 'selected', accepted: null, error: null,
        hadUnconfirmedOutcome: false,
      }));
    }
  }

  function submitBatch(courseId: string) {
    for (const entry of batches[courseId] ?? []) {
      if (entry.state === 'selected') entry.state = 'queued';
    }
    pump();
  }

  function resendUpload(courseId: string, requestId: string) {
    const entry = batches[courseId]?.find(item => item.requestId === requestId);
    if (!entry || entry.state !== 'unconfirmed' || !entry.file) return;
    entry.error = null;
    entry.state = 'queued';
    pump();
  }

  function stopWaiting(courseId: string, requestId: string) {
    const entry = batches[courseId]?.find(item => item.requestId === requestId);
    if (entry?.state === 'uploading') {
      activeRequests.get(requestId)?.abort(new Error('已停止等待上传响应，后端仍可能继续处理。'));
    }
  }

  function clearBatch(courseId: string, verified = false) {
    const batch = batches[courseId];
    if (!batch || batch.some(isPending)) return;
    if (!verified && batch.some(entry => entry.state === 'unconfirmed')) return;
    delete batches[courseId];
  }

  function pump() {
    for (const [courseId, batch] of Object.entries(batches)) {
      for (const entry of batch ?? []) {
        if (activeRequests.size >= maxConcurrentUploads) return;
        if (entry.state === 'queued' && entry.file) void send(courseId, entry, entry.file);
      }
    }
  }

  async function send(courseId: string, entry: UploadEntry, file: File) {
    const controller = new AbortController();
    activeRequests.set(entry.requestId, controller);
    entry.state = 'uploading';
    const timeout = setTimeout(() => {
      controller.abort(new Error('等待上传响应超过 5 分钟，后端仍可能继续处理。'));
    }, uploadTimeoutMs);
    try {
      const accepted = await uploadDocument(courseId, file, entry.requestId, controller.signal);
      controller.signal.throwIfAborted();
      if (!accepted?.document?.id || accepted.document.knowledge_base_id !== courseId
        || !accepted.job?.id || accepted.job.document_id !== accepted.document.id) {
        throw new Error('上传响应缺少有效的资料或任务信息。');
      }
      entry.accepted = accepted;
      entry.state = 'accepted';
      entry.file = null;
    } catch (error) {
      const failure = controller.signal.aborted ? controller.signal.reason : error;
      entry.error = failure instanceof Error ? failure : new Error('无法读取上传结果。');
      const rejected = !entry.hadUnconfirmedOutcome && !controller.signal.aborted && wasRejected(entry.error);
      entry.state = rejected ? 'rejected' : 'unconfirmed';
      entry.hadUnconfirmedOutcome = !rejected;
      if (rejected) entry.file = null;
    } finally {
      clearTimeout(timeout);
      activeRequests.delete(entry.requestId);
      pump();
    }
  }

  return { batches, selectFiles, submitBatch, resendUpload, stopWaiting, clearBatch };
});
