import type { ConversationList } from './generated';
import { request } from './http';

export function listConversations(knowledgeBaseId: string, page: number, pageSize: number, signal?: AbortSignal) {
  const query = new URLSearchParams({
    knowledge_base_id: knowledgeBaseId,
    page: String(page),
    page_size: String(pageSize),
  });
  return request<ConversationList>(`/conversations?${query}`, { signal });
}
