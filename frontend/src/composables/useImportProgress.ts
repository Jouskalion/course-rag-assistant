import { computed, onScopeDispose, shallowReactive, shallowRef, watch, type ComputedRef } from 'vue';
import { getImportJob } from '../api/documents';
import type { Document, ImportJob } from '../api/generated';
import { ApiFailure } from '../api/http';

const pollIntervalMs = 2000;

export const documentStatus: Record<Document['status'], string> = {
  queued: '等待导入',
  parsing: '正在解析',
  indexing: '正在建立索引',
  ready: '导入成功',
  failed: '导入失败',
  interrupted: '导入中断',
  deleting: '正在清理',
  deleted: '已删除',
};

export const jobStatus: Record<ImportJob['status'], string> = {
  queued: '等待导入',
  running: '导入处理中',
  completed: '导入任务已完成',
  failed: '导入失败',
  interrupted: '导入中断',
  cancelled: '导入已取消',
};

export const jobStage: Record<ImportJob['stage'], string> = {
  queued: '排队',
  parsing: '逐页解析',
  indexing: '建立索引',
  publishing: '发布资料',
  finished: '结束',
};

export function isImporting(document: Document) {
  return document.status === 'queued' || document.status === 'parsing' || document.status === 'indexing';
}

export function isActiveJob(job: ImportJob) {
  return job.status === 'queued' || job.status === 'running';
}

export interface ImportTarget {
  documentId: string;
  jobId: string;
}

interface PollRequest {
  controller: AbortController;
  timer?: ReturnType<typeof setTimeout>;
  verifyTerminal?: boolean;
}

export function useImportProgress(targets: ComputedRef<ImportTarget[]>, onStageChanged: (documentId: string) => void) {
  const jobs = shallowReactive(new Map<string, ImportJob>());
  const failures = shallowReactive(new Map<string, Error>());
  const unavailable = shallowRef<Error | null>(null);
  const requests = new Map<string, PollRequest>();
  const signature = computed(() => targets.value.map(target => target.jobId).sort().join(','));
  const error = computed(() => targets.value.length > 0
    ? unavailable.value ?? targets.value.map(target => failures.get(target.jobId)).find(Boolean) ?? null
    : null);

  function stop(jobId: string) {
    const request = requests.get(jobId);
    if (!request) return;
    request.controller.abort();
    clearTimeout(request.timer);
    requests.delete(jobId);
  }

  function stopAll() {
    for (const jobId of requests.keys()) stop(jobId);
  }

  async function poll(target: ImportTarget, request: PollRequest) {
    const { controller } = request;
    try {
      const job = await getImportJob(target.jobId, controller.signal);
      if (controller.signal.aborted) return;
      const wanted = targets.value.some(item => item.jobId === target.jobId);
      if (!wanted && !request.verifyTerminal) {
        stop(target.jobId);
        return;
      }
      if (job?.id !== target.jobId || job.document_id !== target.documentId) {
        throw new Error('导入进度响应与请求的资料不一致。');
      }
      const previous = jobs.get(target.documentId);
      jobs.set(target.documentId, job);
      if (wanted && isActiveJob(job)) {
        request.verifyTerminal = false;
        request.timer = setTimeout(() => void poll(target, request), pollIntervalMs);
      } else {
        stop(target.jobId);
      }
      if (wanted && (!isActiveJob(job) || (previous?.stage ?? 'queued') !== job.stage)) onStageChanged(target.documentId);
    } catch (error) {
      if (controller.signal.aborted) return;
      const failure = error instanceof Error ? error : new Error('无法读取导入进度。');
      if (failure instanceof ApiFailure && failure.status === 501) {
        unavailable.value = failure;
        stopAll();
      } else {
        failures.set(target.jobId, failure);
        stop(target.jobId);
      }
    }
  }

  function start(target: ImportTarget, verifyTerminal = false) {
    const request: PollRequest = { controller: new AbortController(), verifyTerminal };
    requests.set(target.jobId, request);
    void poll(target, request);
  }

  function reconcile() {
    if (unavailable.value) return;
    const wanted = new Set(targets.value.map(target => target.jobId));
    for (const [jobId, request] of requests) {
      if (!wanted.has(jobId) && !request.verifyTerminal) stop(jobId);
    }
    for (const target of targets.value) {
      const job = jobs.get(target.documentId);
      if (requests.has(target.jobId) || failures.has(target.jobId) || (job?.id === target.jobId && !isActiveJob(job))) continue;
      start(target);
    }
  }

  function retry() {
    unavailable.value = null;
    failures.clear();
    reconcile();
  }

  function restart(target: ImportTarget, verifyTerminal = false) {
    stop(target.jobId);
    jobs.delete(target.documentId);
    failures.delete(target.jobId);
    if (verifyTerminal && !unavailable.value) {
      start(target, true);
    } else {
      reconcile();
    }
  }

  watch(signature, reconcile, { immediate: true });
  onScopeDispose(stopAll);

  return { jobs, error, retry, restart };
}
