<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue';
import { listAllDocuments } from '../api/documents';
import type { Conversation, ConversationCreate, ConversationList, Document } from '../api/generated';
import { assertConversation, listConversations } from '../api/qa';
import { useDocumentRead } from '../composables/useDocumentRead';
import { useQaWrites } from '../stores/qaWrites';
import { useWorkspace } from '../stores/workspace';
import ConversationChat from './ConversationChat.vue';
import ChatSourcePicker from './ChatSourcePicker.vue';
import ChatContext from './ChatContext.vue';
import CitationRail from './CitationRail.vue';
import QuestionComposer from './QuestionComposer.vue';
import RequestError from './RequestError.vue';
import UiIcon from './UiIcon.vue';

const { courseId } = defineProps<{ courseId: string }>();
const workspace = useWorkspace();
const writes = useQaWrites();
const conversations = useDocumentRead<ConversationList>();
const documents = useDocumentRead<Document[]>();
const page = ref(1);
const pageSize = 20;
const maxSelectedDocuments = 100;
const localDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const pageCount = computed(() => Math.max(1, Math.ceil((conversations.data.value?.total ?? 0) / pageSize)));
const eligible = computed(() => (documents.data.value ?? []).filter(doc => doc.status === 'ready' && doc.enabled));
const activeScope = ref<string[]>();
watch(() => workspace.conversationId, () => { activeScope.value = undefined; }, { flush:'sync' });
const contextOpen = ref(false);
const draft = computed(() => workspace.newQuestion);
const selectedIds = computed(() => new Set(draft.value.sourceIds));
const selectedDocuments = computed(() => eligible.value.filter(doc => selectedIds.value.has(doc.id)));
const documentNames = computed(() => new Map(documents.data.value?.map(doc => [doc.id, doc.file_name])));
const conversationWrite = computed(() => writes.conversations.get(courseId));
const writeLocked = computed(() => conversationWrite.value?.phase === 'pending' || conversationWrite.value?.phase === 'unknown');
const deletingCurrent = computed(() => writeLocked.value && conversationWrite.value?.command.kind === 'delete'
  && conversationWrite.value.command.id === workspace.conversationId);
const reviewed = shallowRef<ConversationList | null>(null);
const reviewReady = computed(() => reviewed.value !== null && reviewed.value === conversations.data.value
  && !conversations.pending.value && !conversations.error.value);
const refreshVersion = ref(0);
const dialog = ref<HTMLDialogElement | null>(null);
const editing = shallowRef<{ kind: 'rename' | 'delete'; conversation: Conversation } | null>(null);
const title = ref('');
const titleLength = computed(() => Array.from(title.value.trim()).length);
const missingSelected = computed(() => (draft.value.sourceIds?.length ?? 0) - selectedDocuments.value.length);
const canCreate = computed(() => !writeLocked.value && !!documents.data.value && !documents.pending.value && !documents.error.value
  && Array.from(draft.value.title.trim()).length <= 80
  && (draft.value.sourceIds === null ? eligible.value.length > 0
    : !missingSelected.value && selectedDocuments.value.length > 0 && selectedDocuments.value.length <= maxSelectedDocuments));
const composer = ref<InstanceType<typeof QuestionComposer> | null>(null);

async function readConversations(nextPage = page.value) {
  const keepData = nextPage === page.value;
  page.value = nextPage;
  return conversations.load(async signal => {
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
    const load = async (number: number) => {
      const result = await listConversations(courseId, number, pageSize, requestSignal);
      requestSignal.throwIfAborted();
      result.items.forEach(item => assertConversation(item, courseId));
      return result;
    };
    let result = await load(nextPage);
    const last = Math.max(1, Math.ceil(result.total / pageSize));
    if (nextPage > last && !signal.aborted) result = await load(last);
    if (!signal.aborted) page.value = result.page;
    return result;
  }, keepData);
}

function readDocuments() {
  return documents.load(signal => listAllDocuments(courseId, AbortSignal.any([signal, AbortSignal.timeout(15_000)])), true);
}

function selectConversation(conversation: Conversation) {
  workspace.selectConversation(conversation);
}

function clearMissing(id: string) {
  if (workspace.conversationId !== id || workspace.knowledgeBaseId !== courseId) return;
  workspace.selectConversation(null);
  if (!conversations.pending.value) void readConversations();
}

function showDialog() {
  void nextTick(() => {
    if (editing.value && !dialog.value?.open) dialog.value?.showModal();
  });
}

function startNew(previous?: Conversation) {
  if (writeLocked.value) return;
  workspace.beginQuestion(previous ? [...previous.document_ids] : draft.value.sourceIds);
  void readDocuments();
  void nextTick(() => composer.value?.focus());
}

function manage(kind: 'rename' | 'delete', conversation: Conversation) {
  if (writeLocked.value || conversation.knowledge_base_id !== courseId) return;
  if (kind === 'delete' && conversation.active_turn_id) return;
  editing.value = { kind, conversation };
  title.value = conversation.title;
  showDialog();
}

function createChat(withQuestion: boolean) {
  if (!canCreate.value) return;
  const firstQuestion = withQuestion ? draft.value.question.trim() : '';
  if (withQuestion && (!firstQuestion || Array.from(firstQuestion).length > 2000)) return;
  const body: ConversationCreate = { knowledge_base_id: courseId, scope: draft.value.sourceIds === null ? 'all' : 'selected' };
  if (body.scope === 'selected') body.document_ids = selectedDocuments.value.map(doc => doc.id);
  const displayTitle = draft.value.title.trim() || Array.from(firstQuestion).slice(0, 36).join('');
  if (displayTitle) body.title = displayTitle;
  void writes.saveConversation(courseId, { kind: 'create', body, firstQuestion, draftId: draft.value.id });
}

function submitDialog() {
  const current = editing.value;
  if (!current || writeLocked.value || titleLength.value > 80) return;
  if (current.kind === 'rename') {
    if (!titleLength.value) return;
    void writes.saveConversation(courseId, { kind: 'rename', id: current.conversation.id, title: title.value.trim() });
  } else {
    void writes.saveConversation(courseId, { kind: 'delete', id: current.conversation.id });
  }
}

async function reviewWrite() {
  const prior = conversationWrite.value;
  reviewed.value = null;
  refreshVersion.value++;
  if (await readConversations(1) && conversationWrite.value === prior) reviewed.value = conversations.data.value;
}

function acknowledgeReview() {
  if (reviewReady.value && conversationWrite.value?.phase === 'unknown') writes.conversations.delete(courseId);
}

watch(conversationWrite, result => {
  if (result?.phase === 'done') {
    if (result.command.kind === 'create' && result.command.draftId === draft.value.id) {
      if (draft.value.question.trim() === result.command.firstQuestion) draft.value.question = '';
      draft.value.title = '';
      draft.value.sourceIds = null;
      if (result.value && !workspace.conversationId) selectConversation(result.value);
    } else if (result.command.kind === 'delete' && workspace.conversationId === result.command.id) {
      workspace.selectConversation(null);
    }
    dialog.value?.close();
    refreshVersion.value++;
    void readConversations(result.command.kind === 'delete' ? page.value : 1);
    writes.conversations.delete(courseId);
  } else if (result?.phase === 'unknown') {
    dialog.value?.close();
    reviewed.value = null;
  } else if (result?.phase === 'rejected') {
    if (result.command.kind === 'create') void readDocuments();
    refreshVersion.value++;
    void readConversations();
  }
}, { immediate: true });

onMounted(() => {
  if (!conversations.pending.value) void readConversations();
  void readDocuments();
});
</script>

<template>
  <div class="chat-workspace">
    <RequestError v-if="conversationWrite?.phase === 'unknown'" :error="conversationWrite.error">
      <p>会话操作结果未知。请刷新并核对会话列表及当前会话，再决定是否重做。</p>
      <template v-if="conversationWrite.command.kind === 'create' && conversationWrite.command.firstQuestion">
        <p>以下问题尚未发送。</p>
        <blockquote class="chat-excerpt">{{ conversationWrite.command.firstQuestion }}</blockquote>
      </template>
      <div class="button-group">
        <button class="button button--small" type="button" :disabled="conversations.pending.value" @click="reviewWrite">刷新会话以核对</button>
        <button v-if="reviewReady" class="button button--small" type="button" @click="acknowledgeReview">我已核对会话</button>
      </div>
    </RequestError>
    <RequestError v-if="conversationWrite?.phase === 'rejected' && !editing" :error="conversationWrite.error" />
    <button class="context-trigger btn btn-outline btn-sm" :aria-expanded="contextOpen" @click="contextOpen=!contextOpen"><UiIcon name="layers"/>上下文与历史会话</button>
    <div class="chat-layout" :class="{ 'show-context': contextOpen }">
      <section class="panel session-panel" aria-labelledby="chat-conversations-heading" :aria-busy="conversations.pending.value">
        <ChatContext :documents="eligible" :fixed-ids="workspace.conversationId ? (activeScope ?? []) : undefined" :locked="writeLocked" />
        <template v-if="!workspace.conversationId && eligible.length">          <div class="chat-start-sources">
            <ChatSourcePicker v-model="draft.sourceIds" :documents="eligible" :disabled="writeLocked" :limit="maxSelectedDocuments" />
            <p v-if="missingSelected" class="document-status-note" role="status">所选资料中有 {{ missingSelected }} 份已不可用。
              <button type="button" class="text-action" :disabled="writeLocked" @click="draft.sourceIds = selectedDocuments.map(doc => doc.id)">移除不可用资料</button></p>
          </div>
        </template>
        <div class="panel-heading">
          <h2 id="chat-conversations-heading"><UiIcon name="chat" />历史会话</h2>
          <button class="button button--small button--primary" type="button" :disabled="writeLocked" @click="startNew()"><UiIcon name="add" />新建会话</button>
        </div>
        <div id="session-list">
        <p v-if="conversations.pending.value && !conversations.data.value" class="panel-message" role="status">正在加载会话…</p>
        <RequestError v-else-if="conversations.error.value" :error="conversations.error.value" unavailable-message="会话接口尚未实现（HTTP 501）。">
          <button class="button button--small" type="button" @click="readConversations()">重新加载</button>
        </RequestError>
        <template v-else-if="conversations.data.value">
          <p v-if="!conversations.data.value.items.length" class="panel-message">本课程暂无会话。</p>
          <ul v-else class="course-list">
            <li v-for="item in conversations.data.value.items" :key="item.id">
              <button class="button chat-session" type="button" :aria-pressed="workspace.conversationId === item.id"
                @click="selectConversation(item)">
                <span class="course-row-name">{{ item.title }}</span>
                <span class="course-row-meta">{{ item.document_ids.length }} 份资料<template v-if="item.active_turn_id"> · 回答处理中</template></span>
                <time class="course-row-meta" :datetime="item.updated_at">{{ localDate.format(new Date(item.updated_at)) }}</time>
              </button>
            </li>
          </ul>
          <nav v-if="pageCount > 1" class="pagination" aria-label="会话分页">
            <button class="button button--small" type="button" :disabled="page <= 1 || conversations.pending.value" @click="readConversations(page - 1)">上一页</button>
            <span>第 {{ page }} / {{ pageCount }} 页</span>
            <button class="button button--small" type="button" :disabled="page >= pageCount || conversations.pending.value" @click="readConversations(page + 1)">下一页</button>
          </nav>
        </template>
        </div>
      </section>

      <ConversationChat v-if="workspace.conversationId" :key="workspace.conversationId" :course-id="courseId"
        :conversation-id="workspace.conversationId" :document-names="documentNames" :write-locked="writeLocked"
        :deleting="deletingCurrent" :refresh-version="refreshVersion" @changed="readConversations()" @missing="clearMissing"
        @manage="manage" @new-scope="startNew" @scope="activeScope = $event" />
      <section v-else class="panel chat-start" aria-labelledby="new-question-heading">
        <div class="chat-start-heading">
          <span class="page-symbol"><UiIcon name="book" /></span>
          <div><h2 id="new-question-heading">向课程资料提问</h2>
            <p>{{ workspace.course?.name }}</p></div>
        </div>
        <RequestError v-if="documents.error.value" :error="documents.error.value">
          <button class="button button--small" type="button" @click="readDocuments">重新读取资料</button>
        </RequestError>
        <p v-else-if="!documents.data.value" class="panel-message" role="status">正在读取可用资料…</p>
        <div v-else-if="!eligible.length" class="empty-state">
          <h3>先添加一份可用资料</h3>
          <p>课程资料导入完成并启用后，就可以在这里提问。</p>
          <RouterLink to="/documents" class="button button--primary"><UiIcon name="upload" />前往资料管理</RouterLink>
        </div>
        <template v-else>
          <QuestionComposer ref="composer" v-model="draft.question" :enabled="canCreate" :locked="writeLocked" suggestions
            :status="conversationWrite?.phase === 'pending' ? '正在建立会话…' : ''" @send="createChat(true)" />
          <details class="new-chat-options">
            <summary>会话设置</summary>
            <label for="draft-chat-title">会话标题（可选）</label>
            <input id="draft-chat-title" v-model="draft.title" class="chat-input" :disabled="writeLocked" placeholder="默认使用第一个问题" />
            <p v-if="Array.from(draft.title.trim()).length > 80" class="field-error">标题最多 80 个字符。</p>
            <button class="button button--small" type="button" :disabled="!canCreate" @click="createChat(false)">仅创建会话</button>
          </details>
        </template>
      </section>
      <CitationRail v-if="!workspace.conversationId" />
    </div>

    <dialog ref="dialog" class="course-dialog chat-scope-dialog" aria-labelledby="chat-dialog-heading"
      @close="editing = null" @cancel="conversationWrite?.phase === 'pending' && $event.preventDefault()">
      <form v-if="editing" class="chat-form" @submit.prevent="submitDialog">
        <h2 id="chat-dialog-heading">{{ editing.kind === 'rename' ? '修改会话标题' : '删除会话' }}</h2>
        <template v-if="editing.kind === 'rename'">
          <div>
            <label for="chat-title">会话标题</label>
            <input id="chat-title" v-model="title" required :disabled="writeLocked" autofocus
              placeholder="新会话" :aria-invalid="titleLength > 80">
            <p v-if="titleLength > 80" class="field-error">标题最多 80 个字符。</p>
          </div>
        </template>
        <p v-else>确认删除「{{ editing.conversation.title }}」及其问答历史与反馈？</p>
        <RequestError v-if="conversationWrite?.phase === 'rejected'" :error="conversationWrite.error" />
        <p v-if="conversationWrite?.phase === 'pending'" class="document-status-note" role="status">正在提交…</p>
        <div class="dialog-actions">
          <button class="button" type="button" :disabled="conversationWrite?.phase === 'pending'" @click="dialog?.close()">取消</button>
          <button class="button" :class="editing.kind === 'delete' ? 'button--danger' : 'button--primary'" type="submit"
            :disabled="writeLocked || (editing.kind === 'rename' && (!titleLength || titleLength > 80))">{{ editing.kind === 'delete' ? '确认删除' : '保存标题' }}</button>
        </div>
      </form>
    </dialog>
  </div>
</template>
