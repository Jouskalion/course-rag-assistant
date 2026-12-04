<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { listAllDocuments } from '../api/documents';
import type { Conversation, ConversationCreate, ConversationList, Document, KnowledgeBase } from '../api/generated';
import { ApiFailure } from '../api/http';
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
const conversationWrite = computed(() => writes.conversations.get(courseId));
const writeLocked = computed(() => conversationWrite.value?.phase === 'pending' || conversationWrite.value?.phase === 'unknown');
const deletingCurrent = computed(() => writeLocked.value && conversationWrite.value?.command.kind === 'delete'
  && conversationWrite.value.command.id === workspace.conversationId);
const reviewed = shallowRef<ConversationList | null>(null);
const reviewReady = computed(() => reviewed.value !== null && reviewed.value === conversations.data.value
  && !conversations.pending.value && !conversations.error.value);
const refreshVersion = ref(0);
const dialog = ref<HTMLDialogElement | null>(null);
const editing = shallowRef<{ kind: 'create'; previous?: Conversation } | { kind: 'rename' | 'delete'; conversation: Conversation } | null>(null);
const title = ref('');
const scope = ref<ConversationCreate['scope']>('all');
const titleLength = computed(() => Array.from(title.value.trim()).length);
const canCreate = computed(() => !!documents.data.value && !documents.pending.value && !documents.error.value
  && (scope.value === 'all' ? eligible.value.length > 0
    : selectedDocuments.value.length > 0 && selectedDocuments.value.length <= maxSelectedDocuments));
let submittedWithSelection: string | null | undefined;
// 侧栏收起状态；进入页面/切换课程时给会话列表加一次扫光（key 变化重新挂载触发动画）。
const sideCollapsed = ref(false);
const sweepKey = ref(0);

// 顶部课程栏两个图标：+ 直接新建会话（不弹表单），⇄ 弹出课程切换菜单。
const { courses, pending: coursesPending, failed: coursesFailed, read: readCourses } = useCourseOptions();
const courseMenu = ref<{ x: number; y: number } | null>(null);

function toggleCourseMenu(event: MouseEvent) {
  if (courseMenu.value) {
    courseMenu.value = null;
    return;
  }
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  courseMenu.value = { x: rect.right + 8, y: rect.top };
  if (!courses.value.length && !coursesPending.value && !coursesFailed.value) void readCourses();
}

function pickCourse(course: KnowledgeBase) {
  courseMenu.value = null;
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
  else openScopeForm(current.conversation);
}

function onGlobalPointerDown(event: PointerEvent) {
  const target = event.target as HTMLElement;
  if (courseMenu.value && !target.closest('.chat-side-menu') && !target.closest('.chat-side-switch')) courseMenu.value = null;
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

// 直接新建会话：不弹表单，默认喂全部资料，标题自动取“我的新会话N”（N 为现有同名单独最大编号 + 1）。
function nextConversationNumber() {
  const pattern = /^我的新会话(\d+)$/;
  let max = 0;
  for (const item of conversations.data.value?.items ?? []) {
    const match = pattern.exec(item.title);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max + 1;
}

function startNew() {
  if (writeLocked.value) return;
  const body: ConversationCreate = {
    knowledge_base_id: courseId,
    scope: 'all',
    title: `我的新会话${nextConversationNumber()}`,
  };
  submittedWithSelection = workspace.conversationId;
  void writes.saveConversation(courseId, { kind: 'create', body });
}

// 表单式新建（标题栏齿轮 / 会话菜单“重设参考资料”）：先调整资料范围和会话名称，再创建。
function openScopeForm(previous?: Conversation) {
  if (writeLocked.value) return;
  editing.value = { kind: 'create', previous };
  title.value = `我的新会话${nextConversationNumber()}`;
  scope.value = previous && previous.document_ids.length ? 'selected' : 'all';
  if (previous && previous.document_ids.length) workspace.setDocumentIds(previous.document_ids);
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

function readDocuments() {
  return documents.load(signal => listAllDocuments(courseId, AbortSignal.any([signal, AbortSignal.timeout(15_000)])), true);
}

function toggleDocument(id: string, event: Event) {
  const input = event.target as HTMLInputElement;
  if (input.checked && (selectedDocuments.value.length >= maxSelectedDocuments || !eligible.value.some(doc => doc.id === id))) {
    input.checked = selectedIds.value.has(id);
    return;
  }
  const next = input.checked ? [...workspace.documentIds, id] : workspace.documentIds.filter(value => value !== id);
  workspace.setDocumentIds(next);
  // 勾选任何资料自动切到“选择资料”；全部取消则回到“全部可用资料”。
  if (input.checked) scope.value = 'selected';
  else if (!next.length && scope.value === 'selected') scope.value = 'all';
}

function submitDialog() {
  const current = editing.value;
  if (!current || writeLocked.value || titleLength.value > 80) return;
  if (current.kind === 'create') {
    if (!canCreate.value) return;
    const body: ConversationCreate = { knowledge_base_id: courseId, scope: scope.value };
    body.title = titleLength.value ? title.value.trim() : `我的新会话${nextConversationNumber()}`;
    if (scope.value === 'selected') body.document_ids = selectedDocuments.value.map(doc => doc.id);
    submittedWithSelection = workspace.conversationId;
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

// 每次进入对话页或切换课程时重放一次会话列表动画（逐项抖动）。
watch(() => courseId, () => { sweepKey.value++; });
// 展开会话列表时也重放一次（收起时列表不可见，无需播放）。
watch(sideCollapsed, collapsed => { if (!collapsed) sweepKey.value++; });

// 会话操作失败（如课程暂无可用资料）时改为右上角弹窗提示，5 秒自动消失。
const writeErrorToast = ref<{ message: string; requestId: string | null } | null>(null);
let writeErrorTimer: ReturnType<typeof setTimeout> | undefined;
watch(conversationWrite, result => {
  if (result?.phase === 'rejected') {
    const failure = result.error instanceof ApiFailure ? result.error : null;
    writeErrorToast.value = {
      message: result.error.message,
      requestId: failure?.payload?.request_id ?? null,
    };
    clearTimeout(writeErrorTimer);
    writeErrorTimer = setTimeout(() => { writeErrorToast.value = null; }, 5000);
  } else if (result?.phase === 'pending') {
    writeErrorToast.value = null;
  }
});
onScopeDispose(() => clearTimeout(writeErrorTimer));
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
    <!-- 会话操作失败（如课程暂无可用资料）：右上角弹窗，5 秒自动消失；弹窗打开时错误改在弹窗内显示。 -->
    <transition name="toast">
      <div v-if="writeErrorToast && conversationWrite?.phase === 'rejected' && !editing" class="action-toast"
        data-variant="error" role="alert">
        <div class="action-toast-body">
          <p>{{ writeErrorToast.message }}</p>
          <small v-if="writeErrorToast.requestId">请求编号 {{ writeErrorToast.requestId }}</small>
        </div>
      </div>
    </transition>
    <div class="chat-layout" :class="{ 'chat-layout--collapsed': sideCollapsed }">
      <!-- 侧栏占位（13rem 网格列）；内层 .chat-side 固定钉在视口上，不随页面垂直滚动；
           收起时列宽动画到 0、面板滑出，右侧内容区自动变宽占满。 -->
      <aside class="chat-side-slot" :aria-busy="conversations.pending.value">
        <div class="panel chat-side">
          <!-- 顶部：当前课程名 + 右侧两个图标（+ 直接新建会话，⇄ 弹出课程切换菜单）。 -->
          <h2 id="chat-conversations-heading" class="visually-hidden">会话</h2>
          <div class="chat-course-bar">
            <span class="chat-course-name" :title="workspace.course?.name">{{ workspace.course?.name }}</span>
            <button class="chat-side-add" type="button" aria-label="新建会话" title="新建会话"
              :disabled="writeLocked" @click="startNew()">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            </button>
            <button class="chat-side-switch" type="button" aria-label="切换课程" title="切换课程"
              :aria-expanded="!!courseMenu" @click.stop="toggleCourseMenu($event)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h13l-3-3M20 17H7l3 3" /></svg>
            </button>
          </div>
          <div class="chat-side-body">
            <p v-if="conversations.pending.value && !conversations.data.value" class="panel-message" role="status">正在加载会话…</p>
            <RequestError v-else-if="conversations.error.value" :error="conversations.error.value" unavailable-message="会话接口尚未实现（HTTP 501）。">
              <button class="button button--small" type="button" @click="readConversations()">重新加载</button>
            </RequestError>
            <template v-else-if="conversations.data.value">
              <p v-if="!conversations.data.value.items.length" class="panel-message">本课程暂无会话。</p>
              <!-- 全部会话的纯文本标题列表：点击即选中；条目右侧 ⋯ 悬停时出现。
                   sweepKey 变化（进入页面/切换课程）时重新挂载以重放扫光动画。 -->
              <ul v-else :key="sweepKey" class="chat-session-list">
                <li v-for="(item, index) in conversations.data.value.items" :key="item.id"
                  :style="{ animationDelay: `${index * 55}ms` }">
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
        <!-- 会话列表右缘中间的展开/收起小箭头。 -->
        <button class="chat-side-toggle" :class="{ 'chat-side-toggle--collapsed': sideCollapsed }" type="button"
          :aria-label="sideCollapsed ? '展开会话列表' : '收起会话列表'" :title="sideCollapsed ? '展开会话列表' : '收起会话列表'"
          @click="sideCollapsed = !sideCollapsed">
          <!-- 三角 + 一杠（收起方向指示）：展开时 ◀|，收起时整体旋转 180° 变 |▶。 -->
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 L7 12 L15 19 Z" /><rect x="18.5" y="4.5" width="2.5" height="15" rx="1.25" /></svg>
        </button>
      </aside>

      <!-- 课程切换菜单：固定定位挂在 ⇄ 按钮右侧，向右展开直接列出课程。 -->
      <Teleport to="body">
        <div v-if="courseMenu" class="doc-tree-menu chat-side-menu" role="menu" aria-label="切换课程"
          :style="{ left: `${courseMenu.x}px`, top: `${courseMenu.y}px` }">
          <p v-if="coursesPending" class="chat-course-note" role="status">正在加载课程…</p>
          <p v-else-if="coursesFailed" class="chat-course-note">课程列表读取失败。
            <button class="button button--small" type="button" @click="readCourses">重试</button>
          </p>
          <button v-else-if="!courses.length" class="chat-course-note" type="button" @click="readCourses">暂无课程，点击重试</button>
          <button v-else v-for="item in courses" :key="item.id" class="chat-course-option" type="button" role="menuitem"
            :aria-pressed="item.id === workspace.knowledgeBaseId" :title="item.name" @click="pickCourse(item)">
            {{ item.name }}
          </button>
        </div>
      </Teleport>

      <!-- 会话项 ⋯ 操作菜单：固定定位挂在触发按钮右侧，各项带图标，删除标红。 -->
      <Teleport to="body">
        <div v-if="itemMenu" class="doc-tree-menu chat-item-menu" :style="{ left: `${itemMenu.x}px`, top: `${itemMenu.y}px` }">
          <button type="button" @click="itemMenuAction('rename')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19l-4 1z" /><path d="M14.5 6.5l3 3" /></svg>
            重新命名
          </button>
          <button type="button" class="doc-tree-menu-danger" @click="itemMenuAction('delete')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /><path d="M10 11v6M14 11v6" /></svg>
            删除
          </button>
          <button type="button" @click="itemMenuAction('reset')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h13l-3-3M20 17H7l3 3" /></svg>
            重设参考资料
          </button>
        </div>
      </Teleport>

      <ConversationChat v-if="workspace.conversationId" :key="workspace.conversationId" :course-id="courseId"
        :conversation-id="workspace.conversationId" :write-locked="writeLocked"
        :deleting="deletingCurrent" :refresh-version="refreshVersion" @changed="readConversations()" @missing="clearMissing"
        @new-scope="openScopeForm" />
      <!-- 未选择会话时的占位区：与详情区一致的黑底占满视口，仅一行居中提示。 -->
      <section v-else class="panel chat-conversation chat-conversation--blank">
        <p class="chat-blank-hint" role="status">进入已有的会话，或按 + 直接开启新会话。</p>
      </section>
    </div>

    <!-- 会话弹窗统一用小圆角矩形：新建/重设范围、重命名、删除确认。 -->
    <dialog ref="dialog" class="course-dialog course-dialog--rect" aria-labelledby="chat-dialog-heading"
      @close="editing = null" @cancel="conversationWrite?.phase === 'pending' && $event.preventDefault()">
      <form v-if="editing" @submit.prevent="submitDialog" novalidate>
        <button type="button" class="dialog-close" aria-label="关闭" :disabled="conversationWrite?.phase === 'pending'"
          @click="dialog?.close()"><span aria-hidden="true">×</span></button>
        <div class="dialog-fields">
          <h2 id="chat-dialog-heading">{{ editing.kind === 'create' ? '新建会话' : editing.kind === 'rename' ? '修改会话标题' : '删除会话' }}</h2>
          <template v-if="editing.kind !== 'delete'">
            <div class="field-row">
              <label for="chat-title">标题</label>
              <div class="field-wrap">
                <input id="chat-title" v-model="title" :required="editing.kind === 'rename'" :disabled="writeLocked" autofocus
                  placeholder="会话标题" :aria-invalid="titleLength > 80">
              </div>
            </div>
            <p v-if="titleLength > 80" class="field-error">标题最多 80 个字符。</p>
            <template v-if="editing.kind === 'create'">
              <!-- 资料范围：无外框无标题，就两个单选项；勾选资料时自动切到“选择资料”。 -->
              <div class="chat-scope-choices">
                <label class="chat-choice"><input v-model="scope" type="radio" value="all">全部可用资料</label>
                <label class="chat-choice"><input v-model="scope" type="radio" value="selected">选择资料</label>
              </div>
              <p v-if="documents.pending.value" class="document-status-note" role="status">正在读取可用资料…</p>
              <RequestError v-else-if="documents.error.value" :error="documents.error.value">
                <button class="button button--small" type="button" @click="readDocuments">重新读取资料</button>
              </RequestError>
              <p v-else-if="!eligible.length" class="document-status-note">本课程暂无已就绪且已启用的资料。请先在资料页完成导入并启用。</p>
              <template v-else>
                <p class="chat-picks-label">选择参考资料</p>
                <fieldset class="chat-fieldset chat-document-picks" :disabled="writeLocked" aria-label="参考资料清单">
                  <label v-for="doc in eligible" :key="doc.id" class="chat-choice">
                    <input type="checkbox" :checked="selectedIds.has(doc.id)"
                      :disabled="!selectedIds.has(doc.id) && selectedDocuments.length >= maxSelectedDocuments" @change="toggleDocument(doc.id, $event)">
                    <span>{{ doc.file_name }}</span>
                  </label>
                </fieldset>
              </template>
              <p class="document-status-note">参考资料变动需要建立新会话。</p>
            </template>
          </template>
          <p v-else>确认删除 {{ editing.conversation.title }} 及其问答历史与反馈？</p>
          <RequestError v-if="conversationWrite?.phase === 'rejected'" :error="conversationWrite.error" />
          <p v-if="conversationWrite?.phase === 'pending'" class="document-status-note" role="status">正在提交…</p>
        </div>
        <!-- 提交按钮放在 .dialog-fields 之外，作为 form（flex 列）的直接子项水平居中；纯 ✔ 图标按钮。 -->
        <button type="submit" class="dialog-rect-submit"
          :disabled="writeLocked || (editing.kind === 'create' && !canCreate) || (editing.kind !== 'delete' && titleLength > 80)
            || (editing.kind === 'rename' && !titleLength)"
          :aria-label="editing.kind === 'delete' ? '确认删除' : editing.kind === 'create' ? '创建会话' : '保存标题'">
          <span aria-hidden="true">✔</span>
        </button>
      </form>
    </dialog>
  </div>
</template>
