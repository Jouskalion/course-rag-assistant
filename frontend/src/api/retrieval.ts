import type { SearchRequest, SearchResult } from './generated';
import { request } from './http';

export function searchDocuments(input: SearchRequest, signal: AbortSignal) {
  return request<SearchResult>('/retrieval/search', { method: 'POST', json: input, signal });
}
