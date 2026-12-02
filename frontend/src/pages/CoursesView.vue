<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { Conversation, KnowledgeBase, KnowledgeBaseList } from '../api/generated';
import { ApiFailure } from '../api/http';
import {
  createKnowledgeBase, deleteKnowledgeBase, getKnowledgeBase, listKnowledgeBases, updateKnowledgeBase,
} from '../api/knowledgeBases';
import { listConversations } from '../api/qa';
import RequestError from '../components/RequestError.vue';
import { useWorkspace } from '../stores/workspace';

const pageSize = 20;
const localDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const workspace = useWorkspace();
const course = computed(() => workspace.course);

// 首页科技风首屏：六个快捷入口与实时数据条，只读取已有状态，不新增接口调用。
type HeroCard = {
  key: string; label: string; caption: string; icon: string; from: string; to: string;
  route?: string; action?: 'create' | 'list';
};
const heroIcons = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  document: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  book: '<path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4z"/><path d="M20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/>',
};
const createDisabled = computed(() =>
  !!listError.value || !list.value || saving.value || !!workspace.unconfirmedCourseName);
const heroCards = computed<HeroCard[]>(() => [
  { key: 'courses', label: '课程管理', caption: `${list.value?.total ?? 0} 门课程`, icon: heroIcons.folder,
    from: '#19b8a6', to: '#2fd48a', action: 'list' },
  { key: 'create', label: '新建课程', caption: '创建课程工作区', icon: heroIcons.plus,
    from: '#22c37a', to: '#7ad65a', action: 'create' },
  { key: 'documents', label: '资料管理', caption: '上传与解析 PDF', icon: heroIcons.document,
    from: '#1f5fe0', to: '#2f8bff', route: '/documents' },
  { key: 'chat', label: '课程问答', caption: '检索并生成回答', icon: heroIcons.chat,
    from: '#1a8ff0', to: '#35c3f5', route: '/chat' },
  { key: 'retrieval', label: '检索调试', caption: '对比三种策略', icon: heroIcons.search,
    from: '#6f36e8', to: '#a24df0', route: '/retrieval' },
  { key: 'current', label: '当前课程', caption: course.value?.name ?? '尚未选择课程', icon: heroIcons.book,
    from: '#e8483a', to: '#f78a3c', route: course.value ? '/documents' : undefined, action: course.value ? undefined : 'list' },
]);
const courseListSection = ref<HTMLElement | null>(null);
const heroCardDisabled = (card: HeroCard) => card.action === 'create' && createDisabled.value;
async function activateHeroCard(card: HeroCard) {
  if (card.action === 'create') {
    if (!createDisabled.value) await openDialog({ kind: 'create' });
    return;
  }
  courseListSection.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

const now = ref(new Date());
const pad2 = (value: number) => String(value).padStart(2, '0');
const clockText = computed(() => {
  const time = now.value;
  return `${pad2(time.getHours())}:${pad2(time.getMinutes())}:${pad2(time.getSeconds())}`;
});
const clockChars = computed(() => clockText.value.split(''));
const courseTotalChars = computed(() => String(list.value?.total ?? 0).split(''));
const currentDocumentChars = computed(() => String(course.value?.document_count ?? 0).split(''));
let clockTimer: ReturnType<typeof setInterval> | undefined;

const page = ref(1);
const list = ref<KnowledgeBaseList | null>(null);
const listPending = ref(true);
const listError = ref<Error | null>(null);
const lastPage = computed(() => Math.max(1, Math.ceil((list.value?.total ?? 0) / pageSize)));
const confirmedRefreshRevision = ref<number | null>(null);
const canConfirmCreation = computed(() => confirmedRefreshRevision.value === workspace.courseListRevision
  && !listPending.value && !listError.value);

const detailPending = ref(false);
const detailError = ref<Error | null>(null);
const recent = ref<Conversation | null>(null);
const recentPending = ref(false);
const recentError = ref<Error | null>(null);
const notice = ref('');

let listRequest: AbortController | undefined;
let detailRequest: AbortController | undefined;
let recentRequest: AbortController | undefined;
let disposed = false;

async function loadCourses(targetPage = page.value): Promise<boolean> {
  listRequest?.abort();
  const controller = new AbortController();
  const revision = workspace.courseListRevision;
  listRequest = controller;
  page.value = targetPage;
  listPending.value = true;
  listError.value = null;
  try {
    const result = await listKnowledgeBases(targetPage, pageSize, controller.signal);
    if (controller.signal.aborted || revision !== workspace.courseListRevision) return false;
    const finalPage = Math.max(1, Math.ceil(result.total / pageSize));
    if (targetPage > finalPage) {
      return await loadCourses(finalPage);
    }
    list.value = result;
    return true;
  } catch (error) {
    if (!controller.signal.aborted && revision === workspace.courseListRevision) listError.value = asError(error);
    return false;
  } finally {
    if (!controller.signal.aborted && revision === workspace.courseListRevision) listPending.value = false;
  }
}

async function refreshUnconfirmedCreation() {
  const revision = workspace.courseListRevision;
  confirmedRefreshRevision.value = null;
  if (await loadCourses(1) && revision === workspace.courseListRevision) {
    confirmedRefreshRevision.value = revision;
  }
}

function confirmCreationReviewed() {
  if (!canConfirmCreation.value) return;
  workspace.unconfirmedCourseName = null;
  confirmedRefreshRevision.value = null;
}

async function loadDetail(id: string) {
  detailRequest?.abort();
  const controller = new AbortController();
  const revision = workspace.courseListRevision;
  const isCurrent = () => !controller.signal.aborted && workspace.knowledgeBaseId === id
    && workspace.courseListRevision === revision;
  detailRequest = controller;
  detailPending.value = true;
  detailError.value = null;
  try {
    const result = await getKnowledgeBase(id, controller.signal);
    if (isCurrent()) workspace.selectCourse(result);
  } catch (error) {
    if (!isCurrent()) return;
    if (error instanceof ApiFailure && error.status === 404) {
      workspace.selectCourse(null);
      notice.value = '该课程已不存在，已清除当前选择。';
      void loadCourses();
    } else {
      detailError.value = asError(error);
    }
  } finally {
    if (isCurrent()) detailPending.value = false;
  }
}

async function loadRecent(id: string) {
  recentRequest?.abort();
  const controller = new AbortController();
  recentRequest = controller;
  recentPending.value = true;
  recentError.value = null;
  try {
    const result = await listConversations(id, 1, 1, controller.signal);
    if (!controller.signal.aborted && workspace.knowledgeBaseId === id) recent.value = result.items[0] ?? null;
  } catch (error) {
    if (!controller.signal.aborted && workspace.knowledgeBaseId === id) recentError.value = asError(error);
  } finally {
    if (!controller.signal.aborted) recentPending.value = false;
  }
}

watch([() => workspace.knowledgeBaseId, () => workspace.courseListRevision], ([id]) => {
  detailRequest?.abort();
  detailPending.value = false;
  detailError.value = null;
  if (id) void loadDetail(id);
}, { immediate: true });

watch(() => workspace.knowledgeBaseId, id => {
  recentRequest?.abort();
  recentPending.value = false;
  recentError.value = null;
  recent.value = null;
  if (id) void loadRecent(id);
}, { immediate: true });

watch(() => workspace.courseListRevision, () => void loadCourses());
onMounted(() => {
  void loadCourses();
  clockTimer = setInterval(() => { now.value = new Date(); }, 1000);
});
onUnmounted(() => {
  disposed = true;
  if (clockTimer) clearInterval(clockTimer);
  listRequest?.abort();
  detailRequest?.abort();
  recentRequest?.abort();
});

function selectCourse(item: KnowledgeBase) {
  if (item.id === workspace.knowledgeBaseId) return;
  notice.value = '';
  workspace.selectCourse(item);
}

type DialogAction = { kind: 'create' } | { kind: 'edit' | 'delete'; target: KnowledgeBase };
const dialog = ref<HTMLDialogElement | null>(null);
const action = ref<DialogAction | null>(null);
const name = ref('');
const description = ref('');
const submitted = ref(false);
const saving = computed(() => workspace.courseWritePending);
const actionError = ref<Error | null>(null);
const dialogTitle = computed(() => {
  if (action.value?.kind === 'edit') return '编辑课程';
  if (action.value?.kind === 'delete') return '删除课程';
  return '新建课程';
});
// Match the course controller's String.strip() before counting Unicode code points.
const nameWhitespace = '[\t-\r\u001c- \u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000]';
const nameEdges = new RegExp('^' + nameWhitespace + '+|' + nameWhitespace + '+$', 'g');
const normalizedName = computed(() => name.value.replace(nameEdges, ''));
const nameLength = computed(() => Array.from(normalizedName.value).length);
const descriptionLength = computed(() => Array.from(description.value).length);
const nameInvalid = computed(() => nameLength.value < 1 || nameLength.value > 80);
const descriptionInvalid = computed(() => descriptionLength.value > 500);

async function openDialog(nextAction: DialogAction) {
  action.value = nextAction;
  name.value = nextAction.kind === 'edit' ? nextAction.target.name : '';
  description.value = nextAction.kind === 'edit' ? nextAction.target.description : '';
  submitted.value = false;
  actionError.value = null;
  notice.value = '';
  await nextTick();
  dialog.value?.showModal();
}

function preventCloseWhileSaving(event: Event) {
  if (saving.value) event.preventDefault();
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error('请求失败，请重试。');
}

function wasCreationRejected(error: unknown): boolean {
  // These responses reject the request before the course is saved.
  return error instanceof ApiFailure && error.status !== null
    && [400, 401, 403, 404, 405, 413, 415, 422, 501].includes(error.status);
}

async function submit() {
  const current = action.value;
  if (!current || saving.value || (current.kind === 'create' && workspace.unconfirmedCourseName)) return;
  submitted.value = true;
  actionError.value = null;
  if (current.kind !== 'delete' && (nameInvalid.value || descriptionInvalid.value)) {
    const field = nameInvalid.value ? '#course-name' : '#course-description';
    dialog.value?.querySelector<HTMLElement>(field)?.focus();
    return;
  }

  const updatedName = normalizedName.value;
  workspace.courseWritePending = true;
  try {
    if (current.kind === 'delete') {
      await deleteKnowledgeBase(current.target.id);
      if (workspace.knowledgeBaseId === current.target.id) workspace.selectCourse(null);
      notice.value = '课程已删除。';
    } else {
      if (current.kind === 'edit') {
        const updated = await updateKnowledgeBase(current.target.id, {
          name: updatedName, description: description.value,
        });
        if (workspace.knowledgeBaseId === updated.id) workspace.selectCourse(updated);
        notice.value = '课程已更新。';
      } else {
        const created = await createKnowledgeBase(
          description.value ? { name: updatedName, description: description.value } : { name: updatedName },
        );
        if (typeof created?.id !== 'string' || !created.id) throw new Error('后端未返回新建课程编号。');
        if (!disposed) workspace.selectCourse(created);
        notice.value = '课程已创建。';
      }
    }

    if (!disposed) {
      dialog.value?.close();
      if (current.kind === 'create') page.value = 1;
    }
    workspace.invalidateCourses();
  } catch (error) {
    if (current.kind === 'create' && !wasCreationRejected(error)) {
      workspace.unconfirmedCourseName = updatedName;
      if (!disposed) dialog.value?.close();
      return;
    }
    if (!disposed) actionError.value = asError(error);
    if (current.kind !== 'create' && error instanceof ApiFailure && error.status === 404) {
      if (workspace.knowledgeBaseId === current.target.id) workspace.selectCourse(null);
      workspace.invalidateCourses();
    }
  } finally {
    workspace.courseWritePending = false;
  }
}
</script>

<template>
  <header class="tech-hero" aria-labelledby="course-hero-title">
    <div class="tech-hero-skyline" aria-hidden="true">
      <svg viewBox="0 0 1200 160" preserveAspectRatio="none">
        <path fill="currentColor" opacity=".45" d="M0 160V110h40V80h25v30h20V60h14v50h36V95h22V45h18v50h30V85h20V35h14v120h40V90h26V60h16v30h32V75h22v85h34V55h18V30h14v125h42V85h24V65h18v20h32V45h20v95h36V90h16V60h20v100h30V75h22V30h14v130h40V100h20V70h16v90h30V85h22V50h18v110h36V95h16V65h20v95h42V80h24V45h14v115h30V90h20V60h16v100h32V110z"/>
      </svg>
    </div>

    <div class="tech-hero-copy">
      <h1 id="course-hero-title">WELCOME! <span>欢迎来到课程资料智能问答系统</span></h1>
      <p>上传课程 PDF，系统自动解析、切分并向量化；资料就绪后即可在课程范围内检索与提问。</p>
    </div>

    <ul class="tech-cards" aria-label="快捷入口">
      <li v-for="card in heroCards" :key="card.key">
        <component
          :is="card.route ? RouterLink : 'button'"
          class="tech-card"
          :style="{ '--card-from': card.from, '--card-to': card.to }"
          v-bind="card.route ? { to: card.route } : { type: 'button', disabled: heroCardDisabled(card) }"
          @click="card.route ? undefined : activateHeroCard(card)">
          <span class="tech-card-inner">
            <span class="tech-card-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" v-html="card.icon"></svg>
            </span>
            <span class="tech-card-label">{{ card.label }}</span>
            <span class="tech-card-caption">{{ card.caption }}</span>
          </span>
        </component>
      </li>
    </ul>

    <div class="tech-counter" aria-label="实时数据">
      <div class="tech-counter-group">
        <span class="tech-counter-label">当前时间</span>
        <span class="tech-digits" role="timer" :aria-label="`当前时间 ${clockText}`">
          <span v-for="(char, index) in clockChars" :key="index" class="tech-digit"
            :class="{ 'tech-digit--sep': char === ':' }" aria-hidden="true">{{ char }}</span>
        </span>
      </div>
      <div class="tech-counter-group">
        <span class="tech-counter-label">课程总数</span>
        <span class="tech-digits" role="group" :aria-label="`课程总数 ${list?.total ?? 0}`">
          <span v-for="(char, index) in courseTotalChars" :key="index" class="tech-digit" aria-hidden="true">{{ char }}</span>
        </span>
      </div>
      <div class="tech-counter-group">
        <span class="tech-counter-label">当前课程资料</span>
        <span class="tech-digits" role="group" :aria-label="`当前课程资料 ${course?.document_count ?? 0}`">
          <span v-for="(char, index) in currentDocumentChars" :key="index" class="tech-digit" aria-hidden="true">{{ char }}</span>
        </span>
      </div>
    </div>
  </header>

  <div v-if="workspace.unconfirmedCourseName" class="request-error notice">
    <p role="alert">
      无法确认「{{ workspace.unconfirmedCourseName }}」是否已创建。请刷新并核对课程列表，再决定是否重新提交。
    </p>
    <div class="button-group">
      <button type="button" class="button button--small" :disabled="listPending"
        @click="refreshUnconfirmedCreation">刷新课程列表</button>
      <button v-if="canConfirmCreation" type="button" class="button button--small"
        @click="confirmCreationReviewed">已核对课程列表</button>
    </div>
  </div>
  <p v-if="saving" class="notice" role="status">正在提交课程变更…</p>
  <p v-if="notice" class="notice" role="status">{{ notice }}</p>
  <div class="course-grid">
    <section ref="courseListSection" class="panel" aria-labelledby="course-list-heading" :aria-busy="listPending">
      <div class="panel-heading">
        <h2 id="course-list-heading">课程列表</h2>
        <span v-if="list && !listError" class="muted">共 {{ list.total }} 门</span>
      </div>
      <p v-if="listPending" class="panel-message" role="status">正在加载课程…</p>
      <RequestError v-else-if="listError" :error="listError" unavailable-message="当前后端尚未实现课程列表接口。">
        <button type="button" class="button button--small" @click="loadCourses()">重试</button>
      </RequestError>
      <template v-else-if="list">
        <div v-if="!list.items.length" class="empty-state">
          <h3>还没有课程</h3>
          <p>新建课程后即可在此管理。</p>
        </div>
        <ul v-else class="course-list">
          <li v-for="item in list.items" :key="item.id">
            <button type="button" class="course-row" :aria-pressed="item.id === workspace.knowledgeBaseId"
              @click="selectCourse(item)">
              <span class="course-row-name">{{ item.name }}</span>
              <span class="course-row-meta">{{ item.document_count }} 份资料</span>
            </button>
          </li>
        </ul>
        <nav v-if="lastPage > 1" class="pagination" aria-label="课程列表分页">
          <button type="button" class="button button--small" :disabled="page <= 1"
            @click="loadCourses(page - 1)">上一页</button>
          <span>第 {{ page }} / {{ lastPage }} 页</span>
          <button type="button" class="button button--small" :disabled="page >= lastPage"
            @click="loadCourses(page + 1)">下一页</button>
        </nav>
      </template>
    </section>

    <section class="panel" aria-labelledby="course-detail-heading">
      <div class="panel-heading">
        <h2 id="course-detail-heading">课程详情</h2>
        <div v-if="course" class="button-group">
          <button type="button" class="button button--small" :disabled="saving || detailPending || !!detailError"
            @click="openDialog({ kind: 'edit', target: course })">编辑</button>
          <button type="button" class="button button--small button--danger-text"
            :disabled="saving || detailPending || !!detailError || course.document_count > 0"
            @click="openDialog({ kind: 'delete', target: course })">删除</button>
        </div>
      </div>
      <div v-if="!course" class="empty-state">
        <h3>未选择课程</h3>
        <p>从课程列表选择一门课程查看详情。</p>
      </div>
      <template v-else>
        <p v-if="detailPending" class="panel-message" role="status">正在加载课程详情…</p>
        <RequestError v-else-if="detailError" :error="detailError">
          <button type="button" class="button button--small" @click="loadDetail(course.id)">重试</button>
        </RequestError>
        <div v-else class="course-detail">
          <h3>{{ course.name }}</h3>
          <p class="course-description">{{ course.description || '暂无课程说明。' }}</p>
          <dl class="course-stats">
            <div><dt>资料总数</dt><dd>{{ course.document_count }}</dd></div>
            <div><dt>可用于问答的资料</dt><dd>{{ course.ready_document_count }}</dd></div>
          </dl>
          <p v-if="course.document_count > 0" class="muted">课程仍有资料，暂时无法删除。</p>

          <section class="recent-section" aria-labelledby="recent-heading">
            <h4 id="recent-heading">最近会话</h4>
            <p v-if="recentPending" class="muted" role="status">正在加载会话…</p>
            <RequestError v-else-if="recentError" :error="recentError">
              <button type="button" class="button button--small" @click="loadRecent(course.id)">重试</button>
            </RequestError>
            <template v-else-if="recent">
              <p class="recent-title">{{ recent.title }}</p>
              <time class="muted" :datetime="recent.updated_at">{{ localDate.format(new Date(recent.updated_at)) }}</time>
            </template>
            <p v-else class="muted">这门课程还没有会话。</p>
          </section>
        </div>
      </template>
    </section>
  </div>

  <dialog ref="dialog" class="course-dialog" aria-labelledby="dialog-title" @cancel="preventCloseWhileSaving">
    <form v-if="action" @submit.prevent="submit" novalidate>
      <h2 id="dialog-title">{{ dialogTitle }}</h2>
      <template v-if="action.kind === 'delete'">
        <p>确定删除「{{ action.target.name }}」？</p>
        <p class="muted">只有没有资料、会话和活动任务的课程可以删除。</p>
      </template>
      <template v-else>
        <label for="course-name">课程名称</label>
        <input id="course-name" v-model="name" type="text" required autofocus :disabled="saving"
          :aria-invalid="submitted && nameInvalid" aria-describedby="course-name-hint" />
        <p id="course-name-hint" class="field-hint" :class="{ 'field-error': submitted && nameInvalid }">
          {{ submitted && nameInvalid ? '去掉首尾空白后，名称须为 1 至 80 个字符。' : `${nameLength} / 80` }}
        </p>
        <label for="course-description">课程说明 <span class="muted">（可选）</span></label>
        <textarea id="course-description" v-model="description" rows="4" :disabled="saving"
          :aria-invalid="submitted && descriptionInvalid" aria-describedby="course-description-hint" />
        <p id="course-description-hint" class="field-hint"
          :class="{ 'field-error': submitted && descriptionInvalid }">
          {{ submitted && descriptionInvalid ? '说明不能超过 500 个字符。' : `${descriptionLength} / 500` }}
        </p>
      </template>
      <RequestError v-if="actionError" :error="actionError" />
      <div class="dialog-actions">
        <button type="button" class="button" :autofocus="action.kind === 'delete'" :disabled="saving"
          @click="dialog?.close()">取消</button>
        <button type="submit" class="button"
          :class="action.kind === 'delete' ? 'button--danger' : 'button--primary'" :disabled="saving">
          {{ saving ? '正在提交…' : action.kind === 'delete' ? '确认删除' : '保存课程' }}
        </button>
      </div>
    </form>
  </dialog>
</template>
