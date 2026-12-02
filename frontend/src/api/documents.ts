import type { ChunkList, Document, DocumentList, DocumentPage, DocumentUpdate, ImportAccepted, ImportJob } from './generated';
import { request } from './http';

function courseDocumentsPath(courseId: string) {
  return `/knowledge-bases/${encodeURIComponent(courseId)}/documents`;
}

function documentPath(documentId: string) {
  return `/documents/${encodeURIComponent(documentId)}`;
}

function pagination(page: number, pageSize: number) {
  return new URLSearchParams({ page: String(page), page_size: String(pageSize) });
}

export function isCleaning(doc: Document) {
  return doc.status === 'deleting' || doc.status === 'deleted';
}

export function hasSlideOutline(doc: Document) {
  return (doc.source_format === 'ppt' || doc.source_format === 'pptx') && (doc.page_count ?? 0) > 0 && !isCleaning(doc);
}

export function assertDocumentIdentity(doc: Document, courseId: string, documentId: string) {
  if (doc?.id !== documentId || doc.knowledge_base_id !== courseId) {
    throw new Error('响应中的资料与当前操作不一致。');
  }
}

export function listDocuments(courseId: string, page: number, pageSize: number, signal: AbortSignal) {
  return request<DocumentList>(`${courseDocumentsPath(courseId)}?${pagination(page, pageSize)}`, {
    signal, cache: 'no-store',
  });
}

async function readDocumentPages(courseId: string, signal: AbortSignal) {
  const pageSize = 100;
  const items = new Map<string, Document>();
  let total = 0;
  let lastPage = 1;
  for (let number = 1; number <= lastPage; number++) {
    signal.throwIfAborted();
    const result = await listDocuments(courseId, number, pageSize, signal);
    signal.throwIfAborted();
    if (result.page !== number || result.page_size !== pageSize || !Number.isSafeInteger(result.total)
      || result.total < 0 || result.items.some(doc => !doc.id || doc.knowledge_base_id !== courseId)) {
      throw new Error('资料分页响应与当前课程或请求页不一致，请重新读取。');
    }
    if (number === 1) {
      total = result.total;
      lastPage = Math.max(1, Math.ceil(total / pageSize));
    }
    const expected = Math.min(pageSize, total - (number - 1) * pageSize);
    if (result.total !== total || result.items.length !== expected) return null;
    for (const doc of result.items) {
      if (items.has(doc.id)) return null;
      items.set(doc.id, doc);
    }
  }
  return [...items.values()];
}

export async function listAllDocuments(courseId: string, signal: AbortSignal) {
  // Offset pages can shift during an upload or deletion. Retry from page one once.
  const items = await readDocumentPages(courseId, signal) ?? await readDocumentPages(courseId, signal);
  if (!items) throw new Error('读取期间资料列表发生变化，请重新读取。');
  return items;
}

export function uploadDocument(courseId: string, file: File, requestId: string, signal: AbortSignal) {
  const body = new FormData();
  body.append('file', file);
  body.append('client_request_id', requestId);
  return request<ImportAccepted>(courseDocumentsPath(courseId), { method: 'POST', body, signal });
}

export function getDocument(documentId: string, signal: AbortSignal) {
  return request<Document>(documentPath(documentId), { signal, cache: 'no-store' });
}

export function updateDocument(documentId: string, update: DocumentUpdate, signal: AbortSignal) {
  return request<Document>(documentPath(documentId), { method: 'PATCH', json: update, signal });
}

export function deleteDocument(documentId: string, signal: AbortSignal) {
  return request<Document>(documentPath(documentId), { method: 'DELETE', signal });
}

export function retryDocument(documentId: string, signal: AbortSignal) {
  return request<Document>(`${documentPath(documentId)}/retry`, { method: 'POST', signal });
}

export function getDocumentPage(documentId: string, pageNo: number, signal: AbortSignal) {
  return request<DocumentPage>(`${documentPath(documentId)}/pages/${pageNo}`, { signal, cache: 'no-store' });
}

export function listDocumentChunks(documentId: string, page: number, pageSize: number, signal: AbortSignal) {
  return request<ChunkList>(`${documentPath(documentId)}/chunks?${pagination(page, pageSize)}`, {
    signal, cache: 'no-store',
  });
}

export function getDocumentPdf(documentId: string, signal: AbortSignal) {
  return request(`${documentPath(documentId)}/file`, { responseType: 'arrayBuffer', signal, cache: 'no-store' });
}

export function getImportJob(jobId: string, signal: AbortSignal) {
  return request<ImportJob>(`/import-jobs/${encodeURIComponent(jobId)}`, { signal, cache: 'no-store' });
}
