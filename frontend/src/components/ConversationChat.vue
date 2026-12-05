<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowReactive, shallowRef, watch } from 'vue';
import type { Citation, Conversation, Feedback, Turn, TurnList } from '../api/generated';
import { ApiFailure } from '../api/http';
import { assertConversation, assertTurn, getConversation, getTurn, isActiveTurn, listTurns, qaTimeKey } from '../api/qa';
import { useDocumentRead } from '../composables/useDocumentRead';
import { useQaWrites } from '../stores/qaWrites';
import { useWorkspace } from '../stores/workspace';
import AnswerBlock from './AnswerBlock.vue';
import CitationCard from './CitationCard.vue';
import CitationRail from './CitationRail.vue';
import QuestionComposer from './QuestionComposer.vue';
import RequestError from './RequestError.vue';
import UiIcon from './UiIcon.vue';

const props = defineProps<{
  courseId: string; conversationId: string; documentNames: ReadonlyMap<string, string>;
  writeLocked: boolean; deleting: boolean; refreshVersion: number; embedded?: boolean;
}>();
const { courseId, conversationId } = props;
const emit = defineEmits<{
  scope: [ids: string[]]; changed: []; missing: [conversationId: string];
  manage: [kind: 'rename' | 'delete', conversation: Conversation]; newScope: [conversation: Conversation];
}>();
const settings = ref<HTMLDetailsElement | null>(null);
function closeSettings(restoreFocus = false) {
  if (!settings.value) return;
  settings.value.open = false;
  if (restoreFocus) settings.value.querySelector('summary')?.focus();
}
function leaveSettings(event: FocusEvent) {
  if (!settings.value?.contains(event.relatedTarget as Node | null)) closeSettings();
}
const workspace = useWorkspace();
const writes = useQaWrites();
const conversation = useDocumentRead<Conversation>();
const history = useDocumentRead<TurnList>();
const submissionReview = useDocumentRead<Conversation>();
const snapshots = shallowReactive(new Map<string, Turn>());
const feedbacks = shallowReactive(new Map<string, Feedback>());
const activeId = ref<string | null>(workspace.conversationId === conversationId ? workspace.activeTurnId : null);
const acceptedId = ref<string | null>(null);
const page = ref(1);
const followingLatest = ref(true);
const pageSize = 20;
const pageCount = computed(() => Math.max(1, Math.ceil((history.data.value?.total ?? 0) / pageSize)));
const write = computed(() => writes.turns.get(conversationId));
const submitting = computed(() => write.value?.phase === 'pending' || write.value?.phase === 'unknown' || write.value?.phase === 'review');
const canRelease = computed(() => write.value?.phase === 'review' && submissionReview.data.value?.active_turn_id === null
  && !activeId.value && !submissionReview.pending.value && !submissionReview.error.value);
const unavailable = computed(() => conversation.data.value?.unavailable_document_ids ?? []);
const question = computed({
  get: () => writes.drafts.get(conversationId) ?? '',
  set: value => { if (value) writes.drafts.set(conversationId, value); else writes.drafts.delete(conversationId); },
});
const questionLength = computed(() => Array.from(question.value.trim()).length);
const canAsk = computed(() => !!conversation.data.value && !conversation.error.value && !submitting.value
  && !props.deleting && !activeId.value && !unavailable.value.length);
const pollError = shallowRef<Error | null>(null);
const pollAttempt = ref(0);
const selectedCitation = shallowRef<{ turnId: string; citation: Citation; openSource: boolean; trigger: HTMLElement } | null>(null);
const readerRequest = ref(0);
const historyViewport = ref<HTMLElement | null>(null);

const citationTurnId = ref('');
watch(() => conversation.data.value?.document_ids, ids => { if (ids) emit('scope', [...ids]); }, { immediate:true });
function showCitation(turnId: string, citation: Citation, openSource: boolean, trigger: HTMLElement) {
  citationTurnId.value = turnId;
  readerRequest.value++;
  selectedCitation.value = { turnId, citation, openSource, trigger };
}

function closeCitation() {
  const trigger = selectedCitation.value?.trigger;
  selectedCitation.value = null;
  void nextTick(() => trigger?.focus({ preventScroll: true }));
}

const visibleTurns = computed(() => {
  const turns = (history.data.value?.items ?? []).map(turn => snapshots.get(turn.id) ?? turn);
  const tail = acceptedId.value ?? activeId.value;
  const pending = tail ? snapshots.get(tail) : undefined;
  const newest = turns.at(-1);
  if (followingLatest.value && pending && !turns.some(turn => turn.id === pending.id)
    && (!newest || qaTimeKey(pending.created_at) >= qaTimeKey(newest.created_at))) turns.push(pending);
  return turns;
});

const railTurn = computed(() => visibleTurns.value.find(t => t.id === citationTurnId.value) ??
  [...visibleTurns.value].reverse().find(t => t.citations.length) ?? visibleTurns.value.at(-1));
watch(() => visibleTurns.value.at(-1)?.id, id => {
  if (!id || !followingLatest.value) return;
  void nextTick(() => {
    const viewport = historyViewport.value;
    if (viewport && followingLatest.value) viewport.scrollTop = viewport.scrollHeight;
  });
});

function setActive(id: string | null) {
  activeId.value = id;
  if (workspace.knowledgeBaseId === courseId && workspace.conversationId === conversationId) workspace.activeTurnId = id;
}

function rememberFeedback(feedback: Feedback) {
  const previous = feedbacks.get(feedback.turn_id);
  if (!previous || qaTimeKey(feedback.updated_at) >= qaTimeKey(previous.updated_at)) feedbacks.set(feedback.turn_id, feedback);
}

function rememberTurn(turn: Turn) {
  if (turn.feedback?.turn_id === turn.id) rememberFeedback(turn.feedback);
  writes.recoverTurn(turn);
  const previous = snapshots.get(turn.id);
  if (previous && (qaTimeKey(previous.updated_at) > qaTimeKey(turn.updated_at)
    || (!isActiveTurn(previous.status) && isActiveTurn(turn.status)))) return previous;
  snapshots.set(turn.id, turn);
  if (isActiveTurn(turn.status)) {
    const active = activeId.value ? snapshots.get(activeId.value) : undefined;
    if (!activeId.value || activeId.value === turn.id
      || (active && qaTimeKey(turn.created_at) >= qaTimeKey(active.created_at))) setActive(turn.id);
  } else if (activeId.value === turn.id) {
    setActive(null);
    void readConversation();
    emit('changed');
  }
  return turn;
}

async function readConversationSnapshot(signal: AbortSignal) {
  const value = await getConversation(conversationId, signal);
  signal.throwIfAborted();
  assertConversation(value, courseId, conversationId);
  return value;
}

function observeConversationActivity(value: Conversation) {
  if (!value.active_turn_id || activeId.value) return;
  const known = snapshots.get(value.active_turn_id);
  if (!known || isActiveTurn(known.status)) setActive(value.active_turn_id);
}

async function readConversation() {
  const loaded = await conversation.load(async signal => {
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
    const value = await readConversationSnapshot(requestSignal);
    observeConversationActivity(value);
    return value;
  }, true);
  if (!loaded && conversation.error.value instanceof ApiFailure && conversation.error.value.status === 404) {
    emit('missing', conversationId);
  }
}

function readHistory(which: number | 'latest' = followingLatest.value ? 'latest' : page.value) {
  const follow = which === 'latest';
  const wanted = follow ? pageCount.value : which;
  followingLatest.value = follow;
  return history.load(async signal => {
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
    const load = async (number: number) => {
      const data = await listTurns(conversationId, number, pageSize, requestSignal);
      requestSignal.throwIfAborted();
      data.items.forEach(turn => assertTurn(turn, conversationId));
      return data;
    };
    let result = await load(wanted);
    const last = Math.max(1, Math.ceil(result.total / pageSize));
    if ((wanted > last || (follow && wanted !== last)) && !signal.aborted) result = await load(last);
    if (!signal.aborted) {
      page.value = result.page;
      result.items.forEach(rememberTurn);
      if (result.items.some(turn => turn.id === acceptedId.value)) acceptedId.value = null;
    }
    return result;
  }, wanted === page.value);
}

watch([activeId, pollAttempt], ([id], _previous, onCleanup) => {
  pollError.value = null;
  if (!id) return;
  const scope = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => { scope.abort(); clearTimeout(timer); });
  async function poll(turnId: string) {
    try {
      const signal = AbortSignal.any([scope.signal, AbortSignal.timeout(15_000)]);
      const turn = await getTurn(turnId, signal);
      signal.throwIfAborted();
      if (activeId.value !== turnId) return;
      assertTurn(turn, conversationId, turnId);
      const latest = rememberTurn(turn);
      if (isActiveTurn(latest.status)) timer = setTimeout(() => void poll(turnId), 1000);
      else void readHistory();
    } catch (error) {
      if (!scope.signal.aborted && activeId.value === turnId) {
        pollError.value = error instanceof Error ? error : new Error('无法读取问答进度。');
      }
    }
  }
  void poll(id);
}, { immediate: true });

watch(write, result => {
  submissionReview.reset();
  if (result?.phase === 'done') {
    const activeBefore = activeId.value;
    const turn = rememberTurn(result.value);
    acceptedId.value = turn.id;
    if (result.command.kind === 'ask' && result.command.question === question.value.trim()) question.value = '';
    writes.turns.delete(conversationId);
    if (activeBefore !== turn.id || activeId.value) {
      void readConversation();
      emit('changed');
    }
    void readHistory('latest');
  } else if (result?.phase === 'rejected' || result?.phase === 'unknown' || result?.phase === 'review') {
    if ((result.phase === 'unknown' || result.phase === 'review') && result.command.kind === 'ask' && !question.value) {
      question.value = result.command.question;
    }
    void readConversation();
    void readHistory(result.phase === 'rejected' ? undefined : 'latest');
  }
}, { immediate: true });

function reviewSubmission() {
  const current = write.value;
  if (current?.phase !== 'review' || submissionReview.pending.value) return;
  void submissionReview.load(async scope => {
    const signal = AbortSignal.any([scope, AbortSignal.timeout(25_000)]);
    const before = await readConversationSnapshot(signal);
    observeConversationActivity(before);
    const reviewPageSize = 100;
    let totalPages = 1;
    for (let number = 1; number <= totalPages; number++) {
      const result = await listTurns(conversationId, number, reviewPageSize, signal);
      signal.throwIfAborted();
      result.items.forEach(turn => assertTurn(turn, conversationId));
      if (number === 1) totalPages = Math.max(1, Math.ceil(result.total / reviewPageSize));
      const found = result.items.find(turn => turn.client_request_id === current.command.requestId
        && turn.retry_of_turn_id === (current.command.kind === 'retry' ? current.command.id : null));
      if (found) {
        rememberTurn(found);
        return before;
      }
      const active = result.items.find(turn => turn.id === activeId.value);
      if (active) rememberTurn(active);
    }
    const after = await readConversationSnapshot(signal);
    observeConversationActivity(after);
    if (before.updated_at !== after.updated_at || before.active_turn_id !== after.active_turn_id) {
      throw new Error('核对期间会话状态发生变化，请重新核对。');
    }
    return after;
  });
}

function confirmRelease() {
  const current = write.value;
  const reviewed = submissionReview.data.value;
  if (!canRelease.value || current?.phase !== 'review' || !reviewed) return;
  void submissionReview.load(async scope => {
    const signal = AbortSignal.any([scope, AbortSignal.timeout(15_000)]);
    const latest = await readConversationSnapshot(signal);
    observeConversationActivity(latest);
    if (latest.active_turn_id || activeId.value || reviewed.updated_at !== latest.updated_at) {
      throw new Error('会话有活动问答或记录已变化，请重新核对。');
    }
    writes.releaseTurn(conversationId, current);
    void readConversation();
    return latest;
  }, true);
}

function refresh() {
  void readConversation();
  void readHistory();
}

watch(() => props.refreshVersion, refresh);
onMounted(() => {
  if (!conversation.pending.value) void readConversation();
  if (!history.pending.value) void readHistory();
});

function ask() {
  if (!canAsk.value || !questionLength.value || questionLength.value > 2000) return;
  void writes.submitTurn(conversationId, { kind: 'ask', question: question.value.trim(), requestId: crypto.randomUUID() });
}

function retry(turn: Turn) {
  if (canAsk.value && turn.conversation_id === conversationId && (turn.status === 'failed' || turn.status === 'interrupted')
    && turn.error?.retryable) {
    void writes.submitTurn(conversationId, { kind: 'retry', id: turn.id, requestId: crypto.randomUUID() });
  }
}

function resend() {
  const current = write.value;
  if (current?.phase === 'unknown' && !props.deleting) void writes.submitTurn(conversationId, current.command);
}
</script>

<template>
  <section class="panel chat-conversation" :class="{ 'map-conversation': embedded }"
    :aria-labelledby="embedded ? undefined : 'chat-current-heading'" :aria-label="embedded ? '知识点问答记录' : undefined">
    <div v-if="!embedded" class="panel-heading conversation-bar">
      <h2 id="chat-current-heading" tabindex="-1">{{ conversation.data.value?.title ?? '会话详情' }}</h2>
      <div v-if="conversation.data.value && !conversation.error.value" class="conversation-actions">
        <button class="quiet-icon" type="button" title="刷新记录" aria-label="刷新记录" :disabled="history.pending.value" @click="refresh"><UiIcon name="refresh" /></button>
        <details ref="settings" class="conversation-menu" @focusout="leaveSettings" @keydown.esc.prevent="closeSettings(true)">
          <summary title="会话设置" aria-label="会话设置"><UiIcon name="more" /></summary>
          <div class="conversation-menu-items" @click="closeSettings()">
            <button type="button" :disabled="writeLocked" @click="emit('manage', 'rename', conversation.data.value)">改名</button>
            <button class="danger-link" type="button" :disabled="writeLocked || !!activeId || !!conversation.data.value.active_turn_id || submitting"
              @click="emit('manage', 'delete', conversation.data.value)">删除会话</button>
          </div>
        </details>
      </div>
    </div>
    <p v-if="!conversation.data.value && conversation.pending.value" class="panel-message" role="status">正在读取会话…</p>
    <RequestError v-else-if="conversation.error.value" :error="conversation.error.value" unavailable-message="会话详情接口尚未实现（HTTP 501）。">
      <button class="button button--small" type="button" @click="refresh">重新读取</button>
    </RequestError>
    <template v-else-if="conversation.data.value">
      <div class="chat-scope">
        <div class="chat-scope-heading">
          <details>
            <summary>本次提问资料 · {{ conversation.data.value.document_ids.length }} 份</summary>
            <ul>
              <li v-for="id in conversation.data.value.document_ids" :key="id">
                {{ documentNames.get(id) ?? id }}<span v-if="unavailable.includes(id)"> · 当前不可检索</span>
              </li>
            </ul>
          </details>
          <button v-if="!embedded" class="text-action" type="button" :disabled="writeLocked" @click="emit('newScope', conversation.data.value)">换资料开新会话</button>
        </div>
        <p v-if="unavailable.length" class="request-error" role="status">固定范围有 {{ unavailable.length }} 份资料不可检索。需要重新选择范围才能继续提问，历史回答仍可查看。</p>
      </div>

      <div class="chat-history" aria-label="问答记录" aria-live="polite" :aria-busy="history.pending.value">
        <p v-if="history.pending.value && !history.data.value" class="document-status-note" role="status">正在读取问答记录…</p>
        <RequestError v-else-if="history.error.value" :error="history.error.value" unavailable-message="问答历史接口尚未实现（HTTP 501）。">
          <button v-if="embedded" class="text-action" type="button" @click="refresh">重新读取</button>
        </RequestError>
        <p v-else-if="!visibleTurns.length && !history.pending.value" class="document-status-note">还没有问答记录，可在下方输入问题。</p>
        <div v-if="visibleTurns.length" ref="historyViewport" class="chat-history-body" tabindex="0" aria-label="问答消息">
          <ol class="chat-turns">
            <li v-for="turn in visibleTurns" :key="turn.id">
              <AnswerBlock :turn="turn" :feedback="feedbacks.get(turn.id) ?? null" :can-retry="canAsk" :show-model="embedded"
                @cite="(citation, openSource, trigger) => showCitation(turn.id, citation, openSource, trigger)"
                @retry="retry(turn)" @feedback="rememberFeedback" />
            </li>
          </ol>
        </div>
        <nav v-if="pageCount > 1" class="pagination" aria-label="问答记录分页">
          <button class="button button--small" type="button" :disabled="page <= 1 || history.pending.value" @click="readHistory(page - 1)">上一页</button>
          <span>第 {{ page }} / {{ pageCount }} 页</span>
          <button class="button button--small" type="button" :disabled="page >= pageCount || history.pending.value"
            @click="readHistory(page + 1 === pageCount ? 'latest' : page + 1)">下一页</button>
          <button v-if="page < pageCount" class="button button--small" type="button" :disabled="history.pending.value"
            @click="readHistory('latest')">最新记录</button>
        </nav>
      </div>

      <QuestionComposer v-model="question" :enabled="canAsk" :locked="submitting" :suggestions="!embedded && !visibleTurns.length && !history.pending.value && !history.error.value"
        :status="write?.phase === 'pending' ? '正在提交问答…' : activeId ? '正在处理当前问题…' : ''" @send="ask">
        <RequestError v-if="pollError" :error="pollError" unavailable-message="问答状态接口尚未实现（HTTP 501）。">
          <button class="button button--small" type="button" @click="pollAttempt++">恢复查询</button>
        </RequestError>
        <RequestError v-if="write?.phase === 'unknown'" :error="write.error">
          <p>提交结果未知。可以查阅最新记录，或使用同一请求编号重传原问题。</p>
          <button class="button button--small" type="button" :disabled="deleting" @click="resend">重传原请求</button>
        </RequestError>
        <RequestError v-else-if="write?.phase === 'review'" :error="write.error">
          <p>重传已被后端拒绝，原请求仍待核对。先查看会话和历史，再决定是否解除本地提交锁。</p>
          <p v-if="submissionReview.pending.value" role="status">正在核对会话和问答历史…</p>
          <p v-else-if="submissionReview.error.value" role="status">{{ submissionReview.error.value.message }}</p>
          <p v-else-if="submissionReview.data.value?.active_turn_id || (submissionReview.data.value && activeId)" role="status">
            当前有活动问答，请在任务结束后重新核对。
          </p>
          <p v-else-if="canRelease" role="status">本次核对未找到原请求记录，当前没有活动问答。</p>
          <div class="button-group">
            <button class="button button--small" type="button" :disabled="submissionReview.pending.value" @click="reviewSubmission">核对会话和历史</button>
            <button v-if="canRelease" class="button button--small" type="button" @click="confirmRelease">结束核对并解锁</button>
          </div>
        </RequestError>
        <RequestError v-else-if="write?.phase === 'rejected'" :error="write.error" unavailable-message="提交问答接口尚未实现（HTTP 501）。" />
        <p v-else-if="write?.phase === 'released'" class="document-status-note" role="status">本地提交锁已解除。再次提交相同操作会沿用原请求编号。</p>
      </QuestionComposer>
    </template>
  </section>
  <CitationRail v-if="!embedded" :turn="railTurn" @open="(citation,trigger) => railTurn && showCitation(railTurn.id,citation,citation.source_available,trigger)" />
  <CitationCard v-if="selectedCitation" :key="readerRequest" :from-map="embedded"
    :turn-id="selectedCitation.turnId" :conversation-id="conversationId" :citation="selectedCitation.citation" :open-source="selectedCitation.openSource"
    @close="closeCitation" />
</template>
