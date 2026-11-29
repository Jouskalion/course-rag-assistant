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
