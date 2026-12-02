import type {
  Conversation, ConversationCreate, ConversationList, Feedback, FeedbackWrite, Turn, TurnCreate, TurnList, TurnRetry,
} from './generated';
import { ApiFailure, request } from './http';

const conversationPath = (id: string) => `/conversations/${encodeURIComponent(id)}`;
const turnPath = (id: string) => `/turns/${encodeURIComponent(id)}`;

export function listConversations(courseId: string, page: number, pageSize: number, signal?: AbortSignal) {
  const query = new URLSearchParams({ knowledge_base_id: courseId, page: String(page), page_size: String(pageSize) });
  return request<ConversationList>(`/conversations?${query}`, { signal, cache: 'no-store' });
}

export function createConversation(body: ConversationCreate, signal: AbortSignal) {
  return request<Conversation>('/conversations', { method: 'POST', json: body, signal });
}

export function getConversation(id: string, signal: AbortSignal) {
  return request<Conversation>(conversationPath(id), { signal, cache: 'no-store' });
}

export function renameConversation(id: string, title: string, signal: AbortSignal) {
  return request<Conversation>(conversationPath(id), { method: 'PATCH', json: { title }, signal });
}

export function deleteConversation(id: string, signal: AbortSignal) {
  return request<void>(conversationPath(id), { method: 'DELETE', signal });
}

export function listTurns(conversationId: string, page: number, pageSize: number, signal: AbortSignal) {
  const query = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  return request<TurnList>(`${conversationPath(conversationId)}/turns?${query}`, { signal, cache: 'no-store' });
}

export function createTurn(conversationId: string, body: TurnCreate, signal: AbortSignal) {
  return request<Turn>(`${conversationPath(conversationId)}/turns`, { method: 'POST', json: body, signal });
}

export function getTurn(id: string, signal: AbortSignal) {
  return request<Turn>(turnPath(id), { signal, cache: 'no-store' });
}

export function retryTurn(id: string, body: TurnRetry, signal: AbortSignal) {
  return request<Turn>(`${turnPath(id)}/retry`, { method: 'POST', json: body, signal });
}

export function putFeedback(id: string, body: FeedbackWrite, signal: AbortSignal) {
  return request<Feedback>(`${turnPath(id)}/feedback`, { method: 'PUT', json: body, signal });
}

export function assertConversation(value: Conversation, courseId: string, id = value?.id) {
  if (!id || value?.id !== id || value.knowledge_base_id !== courseId) throw new Error('响应中的会话与当前课程不一致。');
}

export function usesSelectedDocuments(chat: Conversation, ids: readonly string[]) {
  const remaining = new Set(ids);
  return chat.scope === 'selected' && chat.document_ids.length === remaining.size
    && chat.document_ids.every(id => remaining.delete(id));
}

export function assertTurn(value: Turn, conversationId: string, id = value?.id) {
  if (!id || value?.id !== id || value.conversation_id !== conversationId) throw new Error('响应中的问答与当前会话不一致。');
}

export function wasWriteRejected(error: unknown) {
  return error instanceof ApiFailure && error.status !== null
    && [400, 401, 403, 404, 405, 409, 415, 422, 501].includes(error.status);
}

export function isActiveTurn(status: Turn['status']) {
  return status === 'queued' || status === 'rewriting' || status === 'retrieving'
    || status === 'generating' || status === 'validating';
}

// Backend timestamps are UTC, with variable fractional precision.
export function qaTimeKey(value: string) {
  return value.replace(/(?:\.(\d+))?Z$/, (_match, fraction: string | undefined) => `.${(fraction ?? '').padEnd(9, '0')}Z`);
}
