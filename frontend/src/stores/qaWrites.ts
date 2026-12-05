import { defineStore } from 'pinia';
import { usePreferences, type Preferences } from './preferences';
import { shallowReactive } from 'vue';
import type { Conversation, ConversationCreate, Feedback, FeedbackWrite, Turn } from '../api/generated';
import { ApiFailure } from '../api/http';
import {
  assertConversation, assertTurn, createConversation, createTurn, deleteConversation, getTurn, putFeedback, qaTimeKey,
  renameConversation, retryTurn, usesSelectedDocuments, wasWriteRejected,
} from '../api/qa';

type ConversationCommand = { kind: 'create'; body: ConversationCreate; firstQuestion: string; draftId?: number }
  | { kind: 'rename'; id: string; title: string } | { kind: 'delete'; id: string };
type TurnCommand = { kind: 'ask'; question: string; requestId: string; retrieval?: Pick<Preferences,'strategy' | 'topK'> } | { kind: 'retry'; id: string; requestId: string };
type WriteState<Command, Value> = { command: Command } & (
  { phase: 'pending' } | { phase: 'done'; value: Value } | { phase: 'unknown' | 'rejected'; error: Error }
);
type TurnWrite = WriteState<TurnCommand, Turn> | { phase: 'review' | 'released'; command: TurnCommand; error: Error };
type FeedbackCommand = { conversationId: string; body: FeedbackWrite; before: Feedback | null };
type FeedbackState = WriteState<FeedbackCommand, Feedback>
  | { phase: 'checking'; command: FeedbackCommand }
  | { phase: 'unconfirmed'; command: FeedbackCommand; error: Error; observed?: Feedback | null };

function writeError(error: unknown) {
  return error instanceof Error ? error : new Error('无法确认操作结果。');
}

function sameTurnCommand(a: TurnCommand, b: TurnCommand) {
  return a.kind === 'ask' && b.kind === 'ask' ? a.question === b.question
    : a.kind === 'retry' && b.kind === 'retry' && a.id === b.id;
}

export function sameFeedback(value: Feedback | null, body: FeedbackWrite) {
  return value?.rating === body.rating && value.reason === body.reason && value.comment === body.comment;
}

async function readFeedback(turnId: string, conversationId: string, signal: AbortSignal) {
  const turn = await getTurn(turnId, signal);
  signal.throwIfAborted();
  assertTurn(turn, conversationId, turnId);
  if (turn.feedback && turn.feedback.turn_id !== turnId) throw new Error('反馈响应与当前回答不一致。');
  return turn.feedback;
}

function observedFeedbackWrite(feedback: Feedback, command: FeedbackCommand) {
  return sameFeedback(feedback, command.body)
    && (!command.before || qaTimeKey(feedback.updated_at) > qaTimeKey(command.before.updated_at));
}

export const useQaWrites = defineStore('qaWrites', () => {
  const preferences = usePreferences();
  const conversations = shallowReactive(new Map<string, WriteState<ConversationCommand, Conversation | null>>());
  const turns = shallowReactive(new Map<string, TurnWrite>());
  const drafts = shallowReactive(new Map<string, string>());
  const feedbackWrites = shallowReactive(new Map<string, FeedbackState>());

  async function saveConversation(courseId: string, command: ConversationCommand, owner = courseId) {
    const previous = conversations.get(owner);
    if (previous?.phase === 'pending' || previous?.phase === 'unknown') return;
    if (command.kind === 'create' && command.body.knowledge_base_id !== courseId) return;
    conversations.set(owner, { phase: 'pending', command });
    const signal = AbortSignal.timeout(30_000);
    try {
      let value: Conversation | null = null;
      if (command.kind === 'create') value = await createConversation(command.body, signal);
      else if (command.kind === 'rename') value = await renameConversation(command.id, command.title, signal);
      else await deleteConversation(command.id, signal);
      signal.throwIfAborted();
      if (command.kind !== 'delete') {
        if (!value) throw new Error('会话操作响应缺少会话。');
        assertConversation(value, courseId, command.kind === 'rename' ? command.id : value.id);
      }
      if (command.kind === 'create' && command.body.scope === 'selected' && value && !usesSelectedDocuments(value, command.body.document_ids ?? [])) {
        throw new Error('新会话返回的资料范围与所选资料不一致。');
      }
      conversations.set(owner, { phase: 'done', command, value });
      if (command.kind === 'create' && command.firstQuestion && value) {
        // Bind the first question to the confirmed creation even if the user has since navigated away.
        drafts.set(value.id, command.firstQuestion);
        void submitTurn(value.id, { kind: 'ask', question: command.firstQuestion, requestId: crypto.randomUUID() });
      }
      if (command.kind === 'delete') drafts.delete(command.id);
    } catch (error) {
      const reason = signal.aborted ? new Error('等待会话操作响应超时。') : writeError(error);
      conversations.set(owner, { phase: wasWriteRejected(error) ? 'rejected' : 'unknown', command, error: reason });
    }
  }

  async function submitTurn(conversationId: string, input: TurnCommand) {
    const previous = turns.get(conversationId);
    if (previous?.phase === 'pending' || previous?.phase === 'review'
      || (previous?.phase === 'unknown' && previous.command !== input)) return;
    const reuse = previous?.phase === 'released' && sameTurnCommand(previous.command, input);
    const command: TurnCommand = reuse ? previous.command : input.kind === 'ask' && !input.retrieval
      ? { ...input, retrieval: { strategy: preferences.saved.strategy, topK: preferences.saved.topK } } : input;
    turns.set(conversationId, { phase: 'pending', command });
    const signal = AbortSignal.timeout(30_000);
    try {
      const value = command.kind === 'ask'
        ? await createTurn(conversationId, { question: command.question, client_request_id: command.requestId, strategy: command.retrieval?.strategy, top_k: command.retrieval?.topK }, signal)
        : await retryTurn(command.id, { client_request_id: command.requestId }, signal);
      signal.throwIfAborted();
      assertTurn(value, conversationId);
      if (value.client_request_id !== command.requestId || value.retry_of_turn_id !== (command.kind === 'retry' ? command.id : null)) {
        throw new Error('响应中的请求编号或重试来源不一致。');
      }
      turns.set(conversationId, { phase: 'done', command, value });
      if (command.kind === 'ask' && drafts.get(conversationId)?.trim() === command.question) drafts.delete(conversationId);
    } catch (error) {
      const reason = signal.aborted ? new Error('等待问答提交响应超时。') : writeError(error);
      const earlierUnconfirmed = previous?.phase === 'unknown' || reuse;
      const phase = wasWriteRejected(error)
        ? earlierUnconfirmed ? (error instanceof ApiFailure && error.payload ? 'review' : 'unknown') : 'rejected'
        : 'unknown';
      turns.set(conversationId, { phase, command, error: reason });
    }
  }

  function recoverTurn(turn: Turn) {
    const result = turns.get(turn.conversation_id);
    if ((result?.phase === 'unknown' || result?.phase === 'review' || result?.phase === 'released')
      && result.command.requestId === turn.client_request_id
      && turn.retry_of_turn_id === (result.command.kind === 'retry' ? result.command.id : null)) {
      turns.set(turn.conversation_id, { phase: 'done', command: result.command, value: turn });
    }
  }

  function releaseTurn(conversationId: string, reviewed: TurnWrite) {
    if (reviewed.phase === 'review' && turns.get(conversationId) === reviewed) {
      turns.set(conversationId, { ...reviewed, phase: 'released' });
    }
  }

  async function saveFeedback(turnId: string, command: FeedbackCommand) {
    const prior = feedbackWrites.get(turnId);
    if (prior && prior.phase !== 'done' && prior.phase !== 'rejected') return;
    if (sameFeedback(command.before, command.body)) return;
    feedbackWrites.set(turnId, { phase: 'pending', command });
    const signal = AbortSignal.timeout(20_000);
    try {
      const value = await putFeedback(turnId, command.body, signal);
      signal.throwIfAborted();
      if (value?.turn_id !== turnId) throw new Error('反馈响应与当前回答不一致。');
      feedbackWrites.set(turnId, { phase: 'done', command, value });
    } catch (failure) {
      const error = signal.aborted ? new Error('等待反馈保存响应超时。') : writeError(failure);
      feedbackWrites.set(turnId, { phase: wasWriteRejected(failure) ? 'rejected' : 'unknown', command, error });
    }
  }

  async function checkFeedback(turnId: string, conversationId: string) {
    const prior = feedbackWrites.get(turnId);
    if ((prior?.phase !== 'unknown' && prior?.phase !== 'unconfirmed') || prior.command.conversationId !== conversationId) return;
    const { command } = prior;
    feedbackWrites.set(turnId, { phase: 'checking', command });
    const deadline = Date.now() + 20_000;
    let observed: Feedback | null | undefined;
    while (Date.now() < deadline) {
      const signal = AbortSignal.timeout(Math.min(5_000, Math.max(1, deadline - Date.now())));
      try {
        const feedback = await readFeedback(turnId, conversationId, signal);
        if (!observed || (feedback && qaTimeKey(feedback.updated_at) >= qaTimeKey(observed.updated_at))) observed = feedback;
        if (feedback && observedFeedbackWrite(feedback, command)) {
          feedbackWrites.set(turnId, { phase: 'done', command, value: feedback });
          return;
        }
      } catch {
        // Read-only verification may recover from a transient connection failure before the deadline.
      }
      const remaining = deadline - Date.now();
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, Math.min(2_000, remaining)));
    }
    feedbackWrites.set(turnId, { phase: 'unconfirmed', command, observed, error: new Error('核对时限内未能确认反馈写入结果。') });
  }

  async function acknowledgeFeedback(turnId: string, conversationId: string) {
    const prior = feedbackWrites.get(turnId);
    if (prior?.phase !== 'unconfirmed' || prior.command.conversationId !== conversationId || prior.observed === undefined) return false;
    feedbackWrites.set(turnId, { phase: 'checking', command: prior.command });
    try {
      const feedback = await readFeedback(turnId, conversationId, AbortSignal.timeout(15_000));
      if (feedback && observedFeedbackWrite(feedback, prior.command)) {
        feedbackWrites.set(turnId, { phase: 'done', command: prior.command, value: feedback });
      } else if (prior.observed && (!feedback || qaTimeKey(feedback.updated_at) < qaTimeKey(prior.observed.updated_at))) {
        feedbackWrites.set(turnId, { ...prior, error: new Error('未读到最新的共享反馈，请重新核对。') });
      } else if (feedback?.updated_at !== prior.observed?.updated_at || (feedback && !sameFeedback(prior.observed, feedback))) {
        feedbackWrites.set(turnId, { ...prior, observed: feedback, error: new Error('共享反馈已变化，请重新核对。') });
      } else {
        feedbackWrites.delete(turnId);
        return true;
      }
    } catch (failure) {
      feedbackWrites.set(turnId, { ...prior, error: writeError(failure) });
    }
    return false;
  }

  return { conversations, turns, drafts, feedbackWrites, saveConversation, submitTurn, recoverTurn, releaseTurn,
    saveFeedback, checkFeedback, acknowledgeFeedback };
});
