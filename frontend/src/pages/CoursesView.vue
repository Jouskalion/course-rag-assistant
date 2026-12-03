<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import type { KnowledgeBase, KnowledgeBaseList } from '../api/generated';
import { ApiFailure } from '../api/http';
import {
  createKnowledgeBase, deleteKnowledgeBase, getKnowledgeBase, listKnowledgeBases, updateKnowledgeBase,
} from '../api/knowledgeBases';
import RequestError from '../components/RequestError.vue';
import { useWorkspace } from '../stores/workspace';

// 手机端（≤640px）每页 4 门，桌面每页 7 门；跨断点时重新拉取当前页。
const mobileQuery = window.matchMedia('(max-width: 640px)');
const isMobile = ref(mobileQuery.matches);
const onMobileChange = (event: MediaQueryListEvent) => { isMobile.value = event.matches; };
mobileQuery.addEventListener('change', onMobileChange);
onUnmounted(() => mobileQuery.removeEventListener('change', onMobileChange));
const pageSize = computed(() => (isMobile.value ? 3 : 6));
const workspace = useWorkspace();

// 书架交互已改为：点菱形直接选择当前课程；详情仅通过「详情」图标展开。
const previewId = ref<string | null>(null);
const previewCourse = ref<KnowledgeBase | null>(null);

const page = ref(1);
const list = ref<KnowledgeBaseList | null>(null);
const listPending = ref(true);
const listError = ref<Error | null>(null);
const lastPage = computed(() => Math.max(1, Math.ceil((list.value?.total ?? 0) / pageSize.value)));

const detailPending = ref(false);
const detailError = ref<Error | null>(null);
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

// 展开/收起课程详情：切换预览的课程，重新拉取详情。
watch(previewId, id => {
  detailRequest?.abort();
  detailPending.value = false;
  detailError.value = null;
  previewCourse.value = null;
  if (id) void loadDetail(id);
}, { immediate: true });

watch(() => workspace.courseListRevision, () => void loadCourses());
watch(isMobile, () => void loadCourses());
onMounted(() => {
  document.addEventListener('pointerdown', closeDetailOnOutsideClick, true);
  void loadCourses();
  swingChime();
});
onUnmounted(() => {
  disposed = true;
  document.removeEventListener('pointerdown', closeDetailOnOutsideClick, true);
  listRequest?.abort();
  detailRequest?.abort();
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
  // 内容已在动画隐藏窗口中完成替换，等滑入动画结束后移除动画类并触发风铃摇晃。
  setTimeout(() => {
    slideAnim.value = 'none';
    previewId.value = null;
    swingChime();
  }, 280);
}

// 风铃摇晃：进入课程页 / 翻页后，菱形像被线吊着的风铃一样左右摆动回原位。
// 通过先移除再下一帧加回动画类来保证可重复触发。
const chimeOn = ref(false);
let chimeTimer: number | undefined;
function swingChime() {
  chimeOn.value = false;
  window.clearTimeout(chimeTimer);
  window.requestAnimationFrame(() => {
    chimeOn.value = true;
    chimeTimer = window.setTimeout(() => { chimeOn.value = false; }, 1300);
  });
}

// 详情侧板：锚定在「详情」图标右侧的顶层对话框，完全遮住其它菱形。
// 关闭方式：点 × 按钮，或点击侧板外任意区域（pointerdown 捕获阶段先于图标
// 的 click 处理，保证点其它详情图标时先关旧面板再开新面板）。
const sideTop = ref('0px');
const sideLeft = ref('0px');
const SIDE_PANEL_WIDTH = 320;
function closeDetailOnOutsideClick(event: PointerEvent) {
  const target = event.target as HTMLElement | null;
  if (!target || previewId.value === null) return;
  if (target.closest('.course-side')) return;
  if (target.closest('.node-action--detail')) return;
  previewId.value = null;
}
function openDetail(event: MouseEvent, item: KnowledgeBase) {
  if (previewId.value === item.id) {
    previewId.value = null;
    return;
  }
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const top = Math.max(8, Math.min(rect.top - 10, window.innerHeight - 240));
  let left = rect.right + 12;
  if (left + SIDE_PANEL_WIDTH > window.innerWidth - 8) left = window.innerWidth - SIDE_PANEL_WIDTH - 8;
  sideTop.value = `${Math.round(top)}px`;
  sideLeft.value = `${Math.round(left)}px`;
  previewId.value = item.id;
}

function selectCurrent(item: KnowledgeBase) {
  workspace.selectCourse(item);
  showNotice(`已选择课程 ${item.name}。`);
}

// 吊坠式排布：上下交替（一上一下不连续），幅度按课程 id 哈希随机，
// 每次渲染顺序一致不跳动。桌面 3~6rem，手机约 ±3.3rem 内。
function liftFor(id: string, index: number): string {
  const factor = isMobile.value ? 0.55 : 1;
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const magnitude = (3 + (hash % 4)) * factor;
  const sign = index % 2 === 0 ? -1 : 1;
  return `${(sign * magnitude).toFixed(2)}rem`;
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
    <div class="level-map">
      <div class="level-track"
        :class="{ 'level-track--anim-next': slideAnim === 'next', 'level-track--anim-prev': slideAnim === 'prev' }">
        <div v-for="(item, index) in list.items" :key="item.id" class="level-node"
          :class="{ 'level-node--selected': item.id === workspace.knowledgeBaseId }"
          :style="{ '--lift': liftFor(item.id, index) }">
          <span class="level-chime" :class="{ 'level-chime--swing': chimeOn }"
            :style="{ animationDelay: `${index * 70}ms` }">
            <button type="button" class="level-diamond"
              :class="{ 'level-diamond--selected': item.id === workspace.knowledgeBaseId }"
              :title="item.name"
              @click="selectCurrent(item)">
              <span class="level-name">{{ item.name }}</span>
            </button>
          </span>
          <!-- 按下菱形后在右侧旋转出场的圆形图标按钮 -->
          <button type="button" class="node-action node-action--detail" title="详情" aria-label="详情"
            @click="openDetail($event, item)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M12 11v5"/></svg>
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
          <span class="level-chime" :class="{ 'level-chime--swing': chimeOn }">
            <button type="button" class="level-diamond level-diamond--add" aria-label="新建课程" title="新建课程"
              :disabled="saving"
              @click="openDialog({ kind: 'create' })">
              <span class="level-plus" aria-hidden="true">＋</span>
            </button>
          </span>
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

  <!-- 课程详情侧板：锚定在详情图标右侧的顶层对话框，遮住其它菱形；
       带关闭按钮，点击侧板外区域时也会关闭。 -->
  <transition name="side-panel">
    <aside v-if="previewCourse" class="course-side" :style="{ top: sideTop, left: sideLeft }">
      <button type="button" class="side-close" aria-label="关闭课程信息" @click="previewId = null">×</button>
      <h3>{{ previewCourse.name }}</h3>
      <p v-if="previewCourse.description" class="course-description">{{ previewCourse.description }}</p>
      <p class="course-meta">资料 {{ previewCourse.document_count }} 份 · 可用于问答 {{ previewCourse.ready_document_count }} 份</p>
    </aside>
  </transition>

  <transition name="toast">
    <div v-if="notice" class="action-toast" role="status">
      <span class="action-toast-check" aria-hidden="true">✓</span>{{ notice }}
    </div>
  </transition>

  <dialog ref="dialog" class="course-dialog course-dialog--diamond" aria-labelledby="dialog-title" @cancel="preventCloseWhileSaving">
    <form v-if="action" @submit.prevent="submit" novalidate>
      <button type="button" class="dialog-close" aria-label="关闭" :disabled="saving"
        @click="dialog?.close()"><span aria-hidden="true">×</span></button>
      <div class="dialog-fields">
        <h2 id="dialog-title">{{ dialogTitle }}</h2>
      <template v-if="action.kind === 'delete'">
        <p>确定删除「{{ action.target.name }}」？</p>
        <p class="muted">只有没有资料、会话和活动任务的课程可以删除。</p>
      </template>
      <template v-else>
        <div class="field-row">
          <label for="course-name">名称</label>
          <div class="field-wrap">
            <input id="course-name" v-model="name" type="text" required autofocus :disabled="saving"
              :aria-invalid="submitted && nameInvalid" />
            <span class="field-count" aria-hidden="true">{{ nameLength }} / 80</span>
          </div>
        </div>
        <label for="course-description">课程说明 <span class="muted">（可选）</span></label>
        <div class="field-wrap">
          <textarea id="course-description" v-model="description" rows="3" :disabled="saving"
            :aria-invalid="submitted && descriptionInvalid" />
          <span class="field-count field-count--area" aria-hidden="true">{{ descriptionLength }} / 500</span>
        </div>
      </template>
      <RequestError v-if="actionError" :error="actionError" />
      <button type="submit" class="dialog-diamond-submit" :disabled="saving"
        :aria-label="action.kind === 'delete' ? '确认删除' : '保存'">
        <span aria-hidden="true">✔</span>
      </button>
      </div>
    </form>
  </dialog>
</template>
