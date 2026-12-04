<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { listAllDocuments } from '../api/documents';
import type { Conversation, ConversationCreate, ConversationList, Document, KnowledgeBase } from '../api/generated';
import { assertConversation, listConversations } from '../api/qa';
import { useDocumentRead } from '../composables/useDocumentRead';
import { useQaWrites } from '../stores/qaWrites';
import { useWorkspace } from '../stores/workspace';
import ConversationChat from './ConversationChat.vue';
import RequestError from './RequestError.vue';
import { useCourseOptions } from '../composables/useCourseOptions';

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

// 顶部课程栏 ⋯ 功能菜单：向右展开的固定定位菜单（新建会话 / 切换课程子列表）。
const { courses, pending: coursesPending, failed: coursesFailed, read: readCourses } = useCourseOptions();
const sideMenu = ref<{ x: number; y: number } | null>(null);
const sideCoursesOpen = ref(false);

function toggleSideMenu(event: MouseEvent) {
  if (sideMenu.value) {
    sideMenu.value = null;
    return;
  }
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  sideMenu.value = { x: rect.right + 8, y: rect.top };
  sideCoursesOpen.value = false;
}

function sideNew() {
  sideMenu.value = null;
  startNew();
}

function toggleSideCourses() {
  sideCoursesOpen.value = !sideCoursesOpen.value;
  if (sideCoursesOpen.value && !courses.value.length && !coursesPending.value && !coursesFailed.value) void readCourses();
}

function pickCourse(course: KnowledgeBase) {
  sideMenu.value = null;
  sideCoursesOpen.value = false;
  if (course.id !== workspace.knowledgeBaseId) workspace.selectCourse(course);
}

// 会话项右侧 ⋯ 菜单：重新命名 / 删除 / 重设参考资料（Teleport 到 body 的固定定位菜单）。
const itemMenu = ref<{ conversation: Conversation; x: number; y: number } | null>(null);

function toggleItemMenu(conversation: Conversation, event: MouseEvent) {
  if (itemMenu.value?.conversation.id === conversation.id) {
    itemMenu.value = null;
    return;
  }
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  itemMenu.value = { conversation, x: rect.right + 8, y: rect.top };
}

function itemMenuAction(action: 'rename' | 'delete' | 'reset') {
  const current = itemMenu.value;
  itemMenu.value = null;
  if (!current) return;
  if (action === 'rename') manage('rename', current.conversation);
  else if (action === 'delete') manage('delete', current.conversation);
  else startNew(current.conversation);
}

function onGlobalPointerDown(event: PointerEvent) {
  const target = event.target as HTMLElement;
  if (sideMenu.value && !target.closest('.chat-side-menu') && !target.closest('.chat-side-more')) sideMenu.value = null;
  if (itemMenu.value && !target.closest('.chat-item-menu') && !target.closest('.chat-item-more')) itemMenu.value = null;
}

onMounted(() => window.document.addEventListener('pointerdown', onGlobalPointerDown, true));
onScopeDispose(() => window.document.removeEventListener('pointerdown', onGlobalPointerDown));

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
      <!-- 侧栏占位（13rem 网格列）；内层 .chat-side 固定钉在视口上，不随页面垂直滚动。 -->
      <aside class="chat-side-slot" :aria-busy="conversations.pending.value">
        <div class="panel chat-side">
          <!-- 顶部：当前课程名 + 右侧 ⋯ 功能菜单（新建会话 / 切换课程）。 -->
          <h2 id="chat-conversations-heading" class="visually-hidden">会话</h2>
          <div class="chat-course-bar">
            <span class="chat-course-name" :title="workspace.course?.name">{{ workspace.course?.name }}</span>
            <button class="chat-side-more" type="button" aria-label="会话操作" title="会话操作"
              @click.stop="toggleSideMenu($event)">⋯</button>
          </div>
          <div class="chat-side-body">
            <p v-if="conversations.pending.value && !conversations.data.value" class="panel-message" role="status">正在加载会话…</p>
            <RequestError v-else-if="conversations.error.value" :error="conversations.error.value" unavailable-message="会话接口尚未实现（HTTP 501）。">
              <button class="button button--small" type="button" @click="readConversations()">重新加载</button>
            </RequestError>
            <template v-else-if="conversations.data.value">
              <p v-if="!conversations.data.value.items.length" class="panel-message">本课程暂无会话。</p>
              <!-- 全部会话的纯文本标题列表：点击即选中；条目右侧 ⋯ 悬停时出现。 -->
              <ul v-else class="chat-session-list">
                <li v-for="item in conversations.data.value.items" :key="item.id">
                  <div class="chat-session-row" :class="{ 'chat-session-row--active': workspace.conversationId === item.id }">
                    <button class="chat-session" type="button" :aria-pressed="workspace.conversationId === item.id"
                      :title="item.title"
                      @click="selectConversation(item)">
                      <span class="chat-session-title">{{ item.title }}</span>
                    </button>
                    <button class="chat-item-more" type="button" aria-label="会话操作" title="会话操作"
                      @click.stop="toggleItemMenu(item, $event)">⋯</button>
                  </div>
                </li>
              </ul>
            </template>
          </div>
          <nav v-if="pageCount > 1" class="pagination chat-side-pagination" aria-label="会话分页">
            <button class="button button--small" type="button" :disabled="page <= 1 || conversations.pending.value" @click="readConversations(page - 1)">上一页</button>
            <span>第 {{ page }} / {{ pageCount }} 页</span>
            <button class="button button--small" type="button" :disabled="page >= pageCount || conversations.pending.value" @click="readConversations(page + 1)">下一页</button>
          </nav>
        </div>
      </aside>

      <!-- 顶栏 ⋯ 功能菜单：固定定位挂在按钮右侧，向右展开。 -->
      <Teleport to="body">
        <div v-if="sideMenu" class="doc-tree-menu chat-side-menu" role="menu" aria-label="会话操作菜单"
          :style="{ left: `${sideMenu.x}px`, top: `${sideMenu.y}px` }">
          <button type="button" role="menuitem" :disabled="writeLocked" @click="sideNew">新建会话</button>
          <button type="button" role="menuitem" :aria-expanded="sideCoursesOpen" @click="toggleSideCourses">切换课程</button>
          <template v-if="sideCoursesOpen">
            <p v-if="coursesPending" class="chat-course-note" role="status">正在加载课程…</p>
            <p v-else-if="coursesFailed" class="chat-course-note">课程列表读取失败。
              <button class="button button--small" type="button" @click="readCourses">重试</button>
            </p>
            <button v-else-if="!courses.length" class="chat-course-note" type="button" @click="readCourses">暂无课程，点击重试</button>
            <button v-else v-for="item in courses" :key="item.id" class="chat-course-option" type="button" role="menuitem"
              :aria-pressed="item.id === workspace.knowledgeBaseId" :title="item.name" @click="pickCourse(item)">
              {{ item.name }}
            </button>
          </template>
        </div>
      </Teleport>

      <!-- 会话项 ⋯ 操作菜单：固定定位挂在触发按钮右侧。 -->
      <Teleport to="body">
        <div v-if="itemMenu" class="doc-tree-menu chat-item-menu" :style="{ left: `${itemMenu.x}px`, top: `${itemMenu.y}px` }">
          <button type="button" @click="itemMenuAction('rename')">重新命名</button>
          <button type="button" @click="itemMenuAction('delete')">删除</button>
          <button type="button" @click="itemMenuAction('reset')">重设参考资料</button>
        </div>
      </Teleport>

      <ConversationChat v-if="workspace.conversationId" :key="workspace.conversationId" :course-id="courseId"
        :conversation-id="workspace.conversationId" :document-names="documentNames" :write-locked="writeLocked"
        :deleting="deletingCurrent" :refresh-version="refreshVersion" @changed="readConversations()" @missing="clearMissing"
        @new-scope="startNew" />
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
            <p v-else-if="!eligible.length" class="document-status-note">本课程暂无已就绪且已启用的资料。请先在资料页完成导入并启用。</p>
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
        <p v-else>确认删除 {{ editing.conversation.title }} 及其问答历史与反馈？</p>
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
