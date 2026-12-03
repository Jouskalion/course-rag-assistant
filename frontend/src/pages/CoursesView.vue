<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import type { Conversation, KnowledgeBase, KnowledgeBaseList } from '../api/generated';
import { ApiFailure } from '../api/http';
import {
  createKnowledgeBase, deleteKnowledgeBase, getKnowledgeBase, listKnowledgeBases, updateKnowledgeBase,
} from '../api/knowledgeBases';
import { listConversations } from '../api/qa';
import RequestError from '../components/RequestError.vue';
import { useWorkspace } from '../stores/workspace';

// 手机端（≤640px）每页 4 门，桌面每页 7 门；跨断点时重新拉取当前页。
const mobileQuery = window.matchMedia('(max-width: 640px)');
const isMobile = ref(mobileQuery.matches);
const onMobileChange = (event: MediaQueryListEvent) => { isMobile.value = event.matches; };
mobileQuery.addEventListener('change', onMobileChange);
onUnmounted(() => mobileQuery.removeEventListener('change', onMobileChange));
const pageSize = computed(() => (isMobile.value ? 4 : 7));
const localDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const workspace = useWorkspace();

// 书架交互：点书只是"翻开预览"（右侧详情），点「进入课程」才设为当前操作课程。
const previewId = ref<string | null>(workspace.course?.id ?? null);
const previewCourse = ref<KnowledgeBase | null>(null);

const page = ref(1);
const list = ref<KnowledgeBaseList | null>(null);
const listPending = ref(true);
const listError = ref<Error | null>(null);
const lastPage = computed(() => Math.max(1, Math.ceil((list.value?.total ?? 0) / pageSize.value)));

const detailPending = ref(false);
const detailError = ref<Error | null>(null);
const recent = ref<Conversation | null>(null);
const recentPending = ref(false);
const recentError = ref<Error | null>(null);
const notice = ref('');
let noticeTimer: number | undefined;
// 右上角弹窗提示：5 秒后自动消失。
function showNotice(message: string) {
  notice.value = message;
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => { notice.value = ''; }, 5000);
}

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
    const result = await listKnowledgeBases(targetPage, pageSize.value, controller.signal);
    if (controller.signal.aborted || revision !== workspace.courseListRevision) return false;
    const finalPage = Math.max(1, Math.ceil(result.total / pageSize.value));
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

async function loadDetail(id: string) {
  detailRequest?.abort();
  const controller = new AbortController();
  const revision = workspace.courseListRevision;
  const isCurrent = () => !controller.signal.aborted && previewId.value === id
    && workspace.courseListRevision === revision;
  detailRequest = controller;
  detailPending.value = true;
  detailError.value = null;
  try {
    const result = await getKnowledgeBase(id, controller.signal);
    if (isCurrent()) previewCourse.value = result;
  } catch (error) {
    if (!isCurrent()) return;
    if (error instanceof ApiFailure && error.status === 404) {
      previewId.value = null;
      previewCourse.value = null;
      if (workspace.knowledgeBaseId === id) workspace.selectCourse(null);
      showNotice('该课程已不存在，已清除当前选择。');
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
    if (!controller.signal.aborted && previewId.value === id) recent.value = result.items[0] ?? null;
  } catch (error) {
    if (!controller.signal.aborted && previewId.value === id) recentError.value = asError(error);
  } finally {
    if (!controller.signal.aborted) recentPending.value = false;
  }
}

// 翻开/合上书本：切换预览的课程，重新拉取详情与最近会话。
watch(previewId, id => {
  detailRequest?.abort();
  detailPending.value = false;
  detailError.value = null;
  recentRequest?.abort();
  recentPending.value = false;
  recentError.value = null;
  recent.value = null;
  previewCourse.value = null;
  if (id) {
    void loadDetail(id);
    void loadRecent(id);
  }
}, { immediate: true });

watch(() => workspace.courseListRevision, () => void loadCourses());
watch(isMobile, () => void loadCourses());
onMounted(() => void loadCourses());
onUnmounted(() => {
  disposed = true;
  listRequest?.abort();
  detailRequest?.abort();
  recentRequest?.abort();
});

// 轮播滑动：翻页时整排菱形先滑出，换数据后再从另一侧滑入。
const slideAnim = ref<'none' | 'next' | 'prev'>('none');
async function animateToPage(target: number, dir: 1 | -1) {
  if (listPending.value || target === page.value || target < 1 || target > lastPage.value) return;
  slideAnim.value = dir === 1 ? 'next' : 'prev';
  // 滑出约需 240ms；数据请求与其并行，等滑动到隐藏窗口中点再换内容。
  const [ok] = await Promise.all([
    loadCourses(target),
    new Promise((resolve) => setTimeout(resolve, 240)),
  ]);
  if (!ok) {
    slideAnim.value = 'none';
    return;
  }
  // 内容已在动画隐藏窗口中完成替换，等滑入动画结束后移除动画类。
  setTimeout(() => { slideAnim.value = 'none'; }, 280);
}

function toggleDetail(item: KnowledgeBase) {
  notice.value = '';
  previewId.value = previewId.value === item.id ? null : item.id;
}

function selectCurrent(item: KnowledgeBase) {
  workspace.selectCourse(item);
  showNotice(`已选择课程「${item.name}」。`);
}

// 吊坠式排布：按课程 id 哈希出固定的竖直偏移，让菱形在中线附近"随机"起伏，
// 且每次渲染顺序一致不跳动。桌面 ±4rem，手机 ±2rem。
function liftFor(id: string): string {
  const factor = isMobile.value ? 0.5 : 1;
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const step = hash % 9;
  return `${((step - 4) * factor).toFixed(2)}rem`;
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

async function submit() {
  const current = action.value;
  if (!current || saving.value) return;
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
      if (previewId.value === current.target.id) previewId.value = null;
      showNotice('课程已删除。');
    } else {
      if (current.kind === 'edit') {
        const updated = await updateKnowledgeBase(current.target.id, {
          name: updatedName, description: description.value,
        });
        if (previewId.value === updated.id) previewCourse.value = updated;
        if (workspace.knowledgeBaseId === updated.id) workspace.selectCourse(updated);
        showNotice('课程已更新。');
      } else {
        const created = await createKnowledgeBase(
          description.value ? { name: updatedName, description: description.value } : { name: updatedName },
        );
        if (typeof created?.id !== 'string' || !created.id) throw new Error('后端未返回新建课程编号。');
        if (!disposed) {
          workspace.selectCourse(created);
          previewId.value = created.id;
        }
        showNotice('课程已创建。');
      }
    }

    if (!disposed) {
      dialog.value?.close();
      if (current.kind === 'create') page.value = 1;
    }
    workspace.invalidateCourses();
  } catch (error) {
    if (!disposed) actionError.value = asError(error);
    if (current.kind !== 'create' && error instanceof ApiFailure && error.status === 404) {
      if (workspace.knowledgeBaseId === current.target.id) workspace.selectCourse(null);
      if (previewId.value === current.target.id) previewId.value = null;
      workspace.invalidateCourses();
    }
  } finally {
    workspace.courseWritePending = false;
  }
}
</script>

<template>
  <p v-if="saving" class="notice" role="status">正在提交课程变更…</p>

  <template v-if="listPending">
    <p class="panel-message" role="status">正在加载…</p>
  </template>
  <RequestError v-else-if="listError" :error="listError" unavailable-message="当前后端尚未实现课程列表接口。">
    <button type="button" class="button button--small" @click="loadCourses()">重试</button>
  </RequestError>
  <template v-else-if="list">
    <div class="level-map" :class="{ 'level-map--open': !!previewId }">
      <div class="level-track"
        :class="{ 'level-track--anim-next': slideAnim === 'next', 'level-track--anim-prev': slideAnim === 'prev' }">
        <div v-for="item in list.items" :key="item.id" class="level-node" :style="{ '--lift': liftFor(item.id) }">
          <button type="button" class="level-diamond"
            :aria-pressed="item.id === previewId" :title="item.name"
            @click="toggleDetail(item)">
            <span class="level-name">{{ item.name }}</span>
          </button>
          <!-- 悬停时从菱形四角滑出的圆形图标按钮 -->
          <button type="button" class="node-action node-action--detail" title="详情" aria-label="详情"
            @click="toggleDetail(item)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M12 11v5"/></svg>
          </button>
          <button type="button" class="node-action node-action--select" title="选择" aria-label="选择"
            @click="selectCurrent(item)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>
          </button>
          <button type="button" class="node-action node-action--edit" title="编辑" aria-label="编辑"
            @click="openDialog({ kind: 'edit', target: item })">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l4.5-1L19 8.5 15.5 5 5 15.5z"/></svg>
          </button>
          <button type="button" class="node-action node-action--delete" title="删除" aria-label="删除"
            @click="openDialog({ kind: 'delete', target: item })">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>
          </button>
        </div>
        <div class="level-node">
          <button type="button" class="level-diamond level-diamond--add" aria-label="新建课程" title="新建课程"
            :disabled="saving"
            @click="openDialog({ kind: 'create' })">
            <span class="level-plus" aria-hidden="true">＋</span>
          </button>
        </div>
      </div>
    </div>
    <nav v-if="lastPage > 1" class="level-pager" aria-label="课程分页">
      <button type="button" class="pager-arrow" :disabled="page <= 1" aria-label="上一页"
        @click="animateToPage(page - 1, -1)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 4L6 12l10 8z"/></svg>
      </button>
      <div class="pager-dots">
        <button v-for="i in lastPage" :key="i" type="button" class="pager-dot"
          :class="{ 'pager-dot--on': i === page }" :aria-label="`第 ${i} 页`"
          @click="animateToPage(i, i > page ? 1 : -1)"></button>
      </div>
      <button type="button" class="pager-arrow" :disabled="page >= lastPage" aria-label="下一页"
        @click="animateToPage(page + 1, 1)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4l10 8-10 8z"/></svg>
      </button>
    </nav>
  </template>

  <section v-if="previewId" class="panel course-detail-panel" aria-label="课程信息">
    <button type="button" class="detail-close" aria-label="关闭课程信息" @click="previewId = null">×</button>
    <template v-if="previewCourse">
      <p v-if="detailPending" class="panel-message" role="status">…</p>
      <RequestError v-else-if="detailError" :error="detailError">
        <button type="button" class="button button--small" @click="loadDetail(previewCourse.id)">重试</button>
      </RequestError>
      <div v-else class="course-detail">
        <h3>{{ previewCourse.name }}</h3>
        <p class="course-description">{{ previewCourse.description || '' }}</p>
        <dl class="course-stats">
          <div><dt>资料总数</dt><dd>{{ previewCourse.document_count }}</dd></div>
          <div><dt>可用于问答的资料</dt><dd>{{ previewCourse.ready_document_count }}</dd></div>
        </dl>

        <section class="recent-section" aria-labelledby="recent-heading">
          <h4 id="recent-heading">最近会话</h4>
          <p v-if="recentPending" class="muted" role="status">正在加载会话…</p>
          <RequestError v-else-if="recentError" :error="recentError">
            <button type="button" class="button button--small" @click="loadRecent(previewCourse.id)">重试</button>
          </RequestError>
          <template v-else-if="recent">
            <p class="recent-title">{{ recent.title }}</p>
            <time class="muted" :datetime="recent.updated_at">{{ localDate.format(new Date(recent.updated_at)) }}</time>
          </template>
        </section>
      </div>
    </template>
  </section>

  <transition name="toast">
    <div v-if="notice" class="action-toast" role="status">{{ notice }}</div>
  </transition>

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
