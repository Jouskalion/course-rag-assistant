<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, shallowRef, watch } from 'vue';
import type { Conversation, Feedback, Turn, TurnList } from '../api/generated';
import { ApiFailure } from '../api/http';
import { assertConversation, assertTurn, getConversation, getTurn, isActiveTurn, listTurns, qaTimeKey } from '../api/qa';
import { useDocumentRead } from '../composables/useDocumentRead';
import { useQaWrites } from '../stores/qaWrites';
import { useWorkspace } from '../stores/workspace';
import AnswerBlock from './AnswerBlock.vue';
import RequestError from './RequestError.vue';

const props = defineProps<{
  courseId: string; conversationId: string;
  writeLocked: boolean; deleting: boolean; refreshVersion: number;
}>();
const { courseId, conversationId } = props;
const emit = defineEmits<{
  changed: []; missing: [conversationId: string];
  newScope: [conversation: Conversation];
}>();
const workspace = useWorkspace();
const writes = useQaWrites();
const conversation = useDocumentRead<Conversation>();
const history = useDocumentRead<TurnList>();
const submissionReview = useDocumentRead<Conversation>();
const snapshots = shallowReactive(new Map<string, Turn>());
const feedbacks = shallowReactive(new Map<string, Feedback>());
const activeId = ref<string | null>(workspace.activeTurnId);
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
const question = ref('');
const questionLength = computed(() => Array.from(question.value.trim()).length);
const canAsk = computed(() => !!conversation.data.value && !conversation.error.value && !submitting.value
  && !props.deleting && !activeId.value && !unavailable.value.length);
const pollError = shallowRef<Error | null>(null);
const pollAttempt = ref(0);
const historyViewport = ref<HTMLElement | null>(null);

const visibleTurns = computed(() => {
  const turns = (history.data.value?.items ?? []).map(turn => snapshots.get(turn.id) ?? turn);
  const tail = acceptedId.value ?? activeId.value;
  const pending = tail ? snapshots.get(tail) : undefined;
  const newest = turns.at(-1);
  if (followingLatest.value && pending && !turns.some(turn => turn.id === pending.id)
    && (!newest || qaTimeKey(pending.created_at) >= qaTimeKey(newest.created_at))) turns.push(pending);
  return turns;
});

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

// 机器人眼睛巡逻：每轮随机任意角度移出再移回来，间隔和节奏都比较快。
const eyesEl = ref<SVGGElement | null>(null);
let eyesTimer: ReturnType<typeof setTimeout> | undefined;
const EYE_STEP = 14; /* 眼睛单次移动距离（px），任意角度 */

async function eyesRound() {
  const el = eyesEl.value;
  if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const angle = Math.random() * Math.PI * 2; // 任意角度，不限上下左右
  const dx = Math.round(Math.cos(angle) * EYE_STEP * 10) / 10;
  const dy = Math.round(Math.sin(angle) * EYE_STEP * 10) / 10;
  el.style.transition = 'transform 420ms ease-in-out';
  el.style.transform = `translate(${dx}px, ${dy}px)`;
  await new Promise(resolve => setTimeout(resolve, 620));
  el.style.transform = 'translate(0px, 0px)';
}

function eyesLoop() {
  eyesTimer = setTimeout(() => {
    void eyesRound().then(eyesLoop);
  }, 700 + Math.random() * 900);
}

onMounted(() => {
  if (!conversation.pending.value) void readConversation();
  if (!history.pending.value) void readHistory();
  eyesLoop();
});
onBeforeUnmount(() => clearTimeout(eyesTimer));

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

// Enter 直接发送，Shift+Enter 换行；中文输入法组词中的回车不触发发送。
function onEditorEnter(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return;
  ask();
}

// 标题栏原地重命名：铅笔点开后会话名变成输入框，Enter（或失焦）确认、Esc 取消。
const renaming = ref(false);
const renameValue = ref('');
const renameInput = ref<HTMLInputElement | null>(null);

function startRename() {
  if (!conversation.data.value || props.writeLocked) return;
  renameValue.value = conversation.data.value.title;
  renaming.value = true;
  void nextTick(() => renameInput.value?.select());
}

function confirmRename() {
  const current = conversation.data.value;
  const value = renameValue.value.trim();
  if (!renaming.value || !current) return;
  renaming.value = false;
  if (!value || value === current.title) return;
  void writes.saveConversation(courseId, { kind: 'rename', id: current.id, title: value });
}

function cancelRename() {
  renaming.value = false;
}

function onRenameEnter(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return;
  confirmRename();
}
</script>

<template>
  <section class="panel chat-conversation" aria-labelledby="chat-current-heading">
    <!-- 标题栏：会话名固定顶部、水平置中；名称右侧铅笔=重新命名，最右侧齿轮=变更资料范围并新建。 -->
    <div class="chat-titlebar">
      <div class="chat-titlebar-title">
        <!-- 原地重命名：点铅笔后输入框替换会话名，Enter 确认、Esc 取消、失焦也确认。 -->
        <input v-if="renaming" ref="renameInput" v-model="renameValue" class="chat-titlebar-rename" type="text"
          maxlength="80" aria-label="会话名称" :disabled="writeLocked"
          @keydown.enter.exact.prevent="onRenameEnter" @keydown.esc.prevent="cancelRename" @blur="confirmRename">
        <h2 v-else id="chat-current-heading">{{ conversation.data.value?.title ?? '会话详情' }}</h2>
        <button class="chat-titlebar-icon" type="button" aria-label="重新命名会话" title="重新命名"
          :disabled="!conversation.data.value || writeLocked"
          @click="startRename">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19l-4 1z" /><path d="M14.5 6.5l3 3" /></svg>
        </button>
      </div>
      <button class="chat-titlebar-icon chat-titlebar-gear" type="button" aria-label="变更资料范围并新建会话" title="变更资料范围并新建"
        :disabled="!conversation.data.value || writeLocked"
        @click="conversation.data.value && emit('newScope', conversation.data.value)">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3.2" />
          <path d="M19.4 13.6a7.6 7.6 0 000-3.2l2-1.5-2-3.4-2.3.9a7.6 7.6 0 00-2.8-1.6L13.7 2h-3.4l-.6 2.8a7.6 7.6 0 00-2.8 1.6l-2.3-.9-2 3.4 2 1.5a7.6 7.6 0 000 3.2l-2 1.5 2 3.4 2.3-.9a7.6 7.6 0 002.8 1.6l.6 2.8h3.4l.6-2.8a7.6 7.6 0 002.8-1.6l2.3.9 2-3.4-2-1.5z" />
        </svg>
      </button>
    </div>
    <p v-if="!conversation.data.value && conversation.pending.value" class="panel-message" role="status">正在读取会话…</p>
    <RequestError v-else-if="conversation.error.value" :error="conversation.error.value" unavailable-message="会话接口尚未实现（HTTP 501）。">
      <button class="button button--small" type="button" @click="refresh">重新读取</button>
    </RequestError>
    <template v-else-if="conversation.data.value">
      <!-- 对话区：聊天软件式消息流，随内容垂直滚动。 -->
      <div ref="historyViewport" class="chat-thread" :aria-busy="history.pending.value" tabindex="0" aria-label="问答消息">
        <p v-if="unavailable.length" class="request-error" role="status">固定范围有 {{ unavailable.length }} 份资料不可检索。需要变更资料范围才能继续提问，历史回答仍可查看。</p>
        <p v-if="history.pending.value && !history.data.value" class="document-status-note" role="status">正在读取问答记录…</p>
        <RequestError v-else-if="history.error.value" :error="history.error.value" unavailable-message="问答历史接口尚未实现（HTTP 501）。" />
        <!-- 空会话欢迎态：垂直水平居中，黑色背景上的笑脸 + 欢迎语。 -->
        <div v-else-if="!visibleTurns.length && !history.pending.value" class="chat-empty">
          <span class="chat-empty-face" aria-hidden="true">
            <!-- 简单小机器人：圆角方脸 + 两根天线 + 眼睛（左右来回巡逻）+ 横条嘴。 -->
            <svg class="chat-empty-bot" viewBox="0 0 64 64">
              <g class="chat-empty-antennas">
                <line x1="24" y1="13" x2="17" y2="6" />
                <line x1="40" y1="13" x2="47" y2="6" />
                <circle cx="16" cy="5.5" r="3" />
                <circle cx="48" cy="5.5" r="3" />
              </g>
              <rect class="chat-empty-head" x="10" y="13" width="44" height="42" rx="11" />
              <g ref="eyesEl" class="chat-empty-eyes">
                <circle cx="23.5" cy="30" r="3.6" />
                <circle cx="40.5" cy="30" r="3.6" />
              </g>
              <rect class="chat-empty-mouth" x="26" y="38.5" width="12" height="4.8" rx="2.4" />
            </svg>
          </span>
          <p class="chat-empty-line">你好，欢迎向我提问</p>
        </div>
        <ol v-if="visibleTurns.length" class="chat-turns">
          <li v-for="turn in visibleTurns" :key="turn.id">
            <AnswerBlock :turn="turn" :feedback="feedbacks.get(turn.id) ?? null" :can-retry="canAsk"
              @retry="retry(turn)" @feedback="rememberFeedback" />
          </li>
        </ol>
        <nav v-if="pageCount > 1" class="pagination" aria-label="问答记录分页">
          <button class="button button--small" type="button" :disabled="page <= 1 || history.pending.value" @click="readHistory(page - 1)">上一页</button>
          <span>第 {{ page }} / {{ pageCount }} 页</span>
          <button class="button button--small" type="button" :disabled="page >= pageCount || history.pending.value"
            @click="readHistory(page + 1 === pageCount ? 'latest' : page + 1)">下一页</button>
          <button v-if="page < pageCount" class="button button--small" type="button" :disabled="history.pending.value"
            @click="readHistory('latest')">最新记录</button>
        </nav>
      </div>

      <!-- 输入区：聊天软件式输入框 + 右侧发送图标。 -->
      <form class="chat-composer" @submit.prevent="ask">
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
        <div class="chat-composer-box">
          <textarea id="chat-question" v-model="question" class="chat-editor" rows="1" placeholder="输入问题，Enter 发送"
            :readonly="submitting" :aria-invalid="questionLength > 2000"
            @keydown.enter.exact.prevent="onEditorEnter" />
          <button class="chat-send" type="submit" aria-label="发送问题"
            :disabled="!canAsk || !questionLength || questionLength > 2000">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4z" /></svg>
          </button>
        </div>
        <div class="chat-composer-meta">
          <p v-if="write?.phase === 'pending'" class="document-status-note" role="status">正在提交问答…</p>
          <p v-else-if="activeId" class="document-status-note" role="status">当前会话有一条问答正在处理。</p>
        </div>
      </form>
    </template>
    <!-- 字数超限时左上角弹出的错误提示。 -->
    <p v-if="questionLength > 2000" class="chat-limit-toast" role="alert">最多接收 2000 个字符输入</p>
  </section>
</template>
