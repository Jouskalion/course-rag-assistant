import type { KnowledgeBase, KnowledgeBaseCreate, KnowledgeBaseList, KnowledgeBaseUpdate } from './generated';
import { request } from './http';

const endpoint = '/knowledge-bases';

function coursePath(id: string) {
  return `${endpoint}/${encodeURIComponent(id)}`;
}

export function listKnowledgeBases(page: number, pageSize: number, signal?: AbortSignal) {
  const query = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  return request<KnowledgeBaseList>(`${endpoint}?${query}`, { signal, cache: 'no-store' });
}

export function getKnowledgeBase(id: string, signal?: AbortSignal) {
  return request<KnowledgeBase>(coursePath(id), { signal, cache: 'no-store' });
}

export function createKnowledgeBase(json: KnowledgeBaseCreate) {
  return request<KnowledgeBase>(endpoint, { method: 'POST', json });
}

export function updateKnowledgeBase(id: string, json: KnowledgeBaseUpdate) {
  return request<KnowledgeBase>(coursePath(id), { method: 'PATCH', json });
}

export function deleteKnowledgeBase(id: string) {
  return request(coursePath(id), { method: 'DELETE' });
}
