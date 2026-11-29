<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue';
import { listDocuments } from '../api/documents';
import type { Conversation, ConversationCreate, ConversationList, Document } from '../api/generated';
import { assertConversation, listConversations } from '../api/qa';
import { useDocumentRead } from '../composables/useDocumentRead';
import { useQaWrites } from '../stores/qaWrites';
import { useWorkspace } from '../stores/workspace';
import ConversationChat from './ConversationChat.vue';
import RequestError from './RequestError.vue';

const { courseId } = defineProps<{ courseId: string }>();
const workspace = useWorkspace();
const writes = useQaWrites();
const conversations = useDocumentRead<ConversationList>();
const documents = useDocumentRead<Document[]>();
const page = ref(1);
const pageSize = 20;
const documentPageSize = 100;
const maxSelectedDocuments = 100;
const localDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const pageCount = computed(() => Math.max(1, Math.ceil((conversations.data.value?.total ?? 0) / pageSize)));
const eligible = computed(() => (documents.data.value ?? []).filter(doc => doc.status === 'ready' && doc.enabled));
const selectedIds = computed(() => new Set(workspace.documentIds));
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
const editing = shallowRef<{ kind: 'create' } | { kind: 'rename' | 'delete'; conversation: Conversation } | null>(null);
const title = ref('');
const scope = ref<ConversationCreate['scope']>('all');
const titleLength = computed(() => Array.from(title.value.trim()).length);
const canCreate = computed(() => !!documents.data.value && !documents.pending.value && !documents.error.value
  && (scope.value === 'all' ? eligible.value.length > 0
    : selectedDocuments.value.length > 0 && selectedDocuments.value.length <= maxSelectedDocuments));
let submittedWithSelection: string | null | undefined;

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

async function readDocumentPages(signal: AbortSignal) {
  const items = new Map<string, Document>();
  let total = 0;
  let lastPage = 1;
  for (let number = 1; number <= lastPage; number++) {
    signal.throwIfAborted();
    const result = await listDocuments(courseId, number, documentPageSize, signal);
    signal.throwIfAborted();
    if (result.page !== number || result.page_size !== documentPageSize || !Number.isSafeInteger(result.total)
      || result.total < 0 || result.items.some(doc => !doc.id || doc.knowledge_base_id !== courseId)) {
      throw new Error('资料分页响应与当前课程或请求页不一致，请重新读取。');
    }
    if (number === 1) {
      total = result.total;
      lastPage = Math.max(1, Math.ceil(total / documentPageSize));
    }
    const expected = Math.min(documentPageSize, total - (number - 1) * documentPageSize);
    if (result.total !== total || result.items.length !== expected) return null;
    for (const doc of result.items) {
      if (items.has(doc.id)) return null;
      items.set(doc.id, doc);
    }
  }
  return [...items.values()];
}

function readDocuments() {
  return documents.load(async signal => {
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
    // Offset pages can shift during an upload or deletion. Retry from page one once.
    const items = await readDocumentPages(requestSignal) ?? await readDocumentPages(requestSignal);
    if (!items) throw new Error('读取期间资料列表发生变化，请重新读取。');
    return items;
  }, true);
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
  editing.value = { kind: 'create' };
  title.value = '';
  scope.value = previous ? 'selected' : 'all';
  if (previous) workspace.setDocumentIds(previous.document_ids);
  void readDocuments();
  showDialog();
}

function manage(kind: 'rename' | 'delete', conversation: Conversation) {
  if (writeLocked.value || conversation.knowledge_base_id !== courseId) return;
  if (kind === 'delete' && conversation.active_turn_id) return;
  editing.value = { kind, conversation };
  title.value = conversation.title;
  showDialog();
}

function toggleDocument(id: string, event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.checked && (selectedDocuments.value.length >= maxSelectedDocuments || !eligible.value.some(doc => doc.id === id))) {
    input.checked = selectedIds.value.has(id);
    return;
  }
  workspace.setDocumentIds(input.checked ? [...workspace.documentIds, id] : workspace.documentIds.filter(value => value !== id));
}

function submitDialog() {
  const current = editing.value;
  if (!current || writeLocked.value || titleLength.value > 80) return;
  submittedWithSelection = workspace.conversationId;
  if (current.kind === 'create') {
    if (!canCreate.value) return;
    const body: ConversationCreate = { knowledge_base_id: courseId, scope: scope.value };
    if (titleLength.value) body.title = title.value.trim();
    if (scope.value === 'selected') body.document_ids = selectedDocuments.value.map(doc => doc.id);
    void writes.saveConversation(courseId, { kind: 'create', body });
  } else if (current.kind === 'rename') {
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
    if (result.command.kind === 'create' && result.value
      && (!workspace.conversationId || workspace.conversationId === submittedWithSelection)) {
      selectConversation(result.value);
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
      <div class="button-group">
        <button class="button button--small" type="button" :disabled="conversations.pending.value" @click="reviewWrite">刷新会话以核对</button>
        <button v-if="reviewReady" class="button button--small" type="button" @click="acknowledgeReview">我已核对会话</button>
      </div>
    </RequestError>
    <RequestError v-if="conversationWrite?.phase === 'rejected' && !editing" :error="conversationWrite.error" />
    <div class="chat-layout">
      <section class="panel" aria-labelledby="chat-conversations-heading" :aria-busy="conversations.pending.value">
        <div class="panel-heading">
          <h2 id="chat-conversations-heading">会话</h2>
          <button class="button button--small button--primary" type="button" :disabled="writeLocked" @click="startNew()">新建会话</button>
        </div>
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
      </section>

      <ConversationChat v-if="workspace.conversationId" :key="workspace.conversationId" :course-id="courseId"
        :conversation-id="workspace.conversationId" :document-names="documentNames" :write-locked="writeLocked"
        :deleting="deletingCurrent" :refresh-version="refreshVersion" @changed="readConversations()" @missing="clearMissing"
        @manage="manage" @new-scope="startNew" />
      <section v-else class="panel">
        <div class="empty-state">
          <h2>选择会话</h2>
          <p>选择已有会话查看问答，或新建会话并选定用于回答的课程资料。</p>
        </div>
      </section>
    </div>

    <dialog ref="dialog" class="course-dialog chat-scope-dialog" aria-labelledby="chat-dialog-heading"
      @close="editing = null" @cancel="conversationWrite?.phase === 'pending' && $event.preventDefault()">
      <form v-if="editing" class="chat-form" @submit.prevent="submitDialog">
        <h2 id="chat-dialog-heading">{{ editing.kind === 'create' ? '新建会话' : editing.kind === 'rename' ? '修改会话标题' : '删除会话' }}</h2>
        <template v-if="editing.kind !== 'delete'">
          <div>
            <label for="chat-title">会话标题 <span v-if="editing.kind === 'create'" class="muted">（可选）</span></label>
            <input id="chat-title" v-model="title" :required="editing.kind === 'rename'" :disabled="writeLocked" autofocus
              placeholder="新会话" :aria-invalid="titleLength > 80">
            <p v-if="titleLength > 80" class="field-error">标题最多 80 个字符。</p>
          </div>
          <template v-if="editing.kind === 'create'">
            <fieldset class="chat-fieldset" :disabled="writeLocked">
              <legend>资料范围</legend>
              <label class="chat-choice"><input v-model="scope" type="radio" value="all">全部可用资料</label>
              <label class="chat-choice"><input v-model="scope" type="radio" value="selected">选择资料</label>
            </fieldset>
            <p v-if="documents.pending.value" class="document-status-note" role="status">正在读取可用资料…</p>
            <RequestError v-else-if="documents.error.value" :error="documents.error.value">
              <button class="button button--small" type="button" @click="readDocuments">重新读取资料</button>
            </RequestError>
            <p v-else-if="!eligible.length" class="document-status-note">本课程暂无已就绪且已启用的资料。请先在资料管理中完成导入并启用。</p>
            <fieldset v-else-if="scope === 'selected'" class="chat-fieldset chat-document-picks" :disabled="writeLocked">
              <legend>可用资料（已选 {{ selectedDocuments.length }} 份，最多 {{ maxSelectedDocuments }} 份）</legend>
              <label v-for="doc in eligible" :key="doc.id" class="chat-choice">
                <input type="checkbox" :checked="selectedIds.has(doc.id)"
                  :disabled="!selectedIds.has(doc.id) && selectedDocuments.length >= maxSelectedDocuments" @change="toggleDocument(doc.id, $event)">
                <span>{{ doc.file_name }}</span>
              </label>
            </fieldset>
            <p v-else class="document-status-note">当前可用 {{ eligible.length }} 份资料。</p>
            <p class="document-status-note">创建后资料范围固定，修改范围需要新建会话。</p>
          </template>
        </template>
        <p v-else>确认删除「{{ editing.conversation.title }}」及其问答历史与反馈？</p>
        <RequestError v-if="conversationWrite?.phase === 'rejected'" :error="conversationWrite.error" />
        <p v-if="conversationWrite?.phase === 'pending'" class="document-status-note" role="status">正在提交…</p>
        <div class="dialog-actions">
          <button class="button" type="button" :disabled="conversationWrite?.phase === 'pending'" @click="dialog?.close()">取消</button>
          <button class="button" :class="editing.kind === 'delete' ? 'button--danger' : 'button--primary'" type="submit"
            :disabled="writeLocked || (editing.kind === 'create' && !canCreate) || (editing.kind !== 'delete' && titleLength > 80)
              || (editing.kind === 'rename' && !titleLength)">{{ editing.kind === 'delete' ? '确认删除' : editing.kind === 'rename' ? '保存标题' : '创建会话' }}</button>
        </div>
      </form>
    </dialog>
  </div>
</template>
