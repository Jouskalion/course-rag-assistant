<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, shallowRef, watch, watchEffect } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { Document, MapSource, MapTopic, MindMapSummary } from '../api/generated';
import { hasSlideOutline, listAllDocuments } from '../api/documents';
import { deleteMap, importOutline, listMaps, readMap, readSlideOutlines, saveMap } from '../api/mindMaps';
import { useDocumentRead } from '../composables/useDocumentRead';
import { useDocumentSelection } from '../composables/useDocumentSelection';
import { fromSlides, prepareReview, snapshot, type BranchSupplement, type ReviewTopic } from '../mindmap/topics';
import { useWorkspace } from '../stores/workspace';
import TopicCanvas from './TopicCanvas.vue';
import OriginalViewer from './OriginalViewer.vue';
import RequestError from './RequestError.vue';
import UiIcon from './UiIcon.vue';

const { courseId } = defineProps<{courseId:string}>();
const route = useRoute();
const router = useRouter();
const workspace = useWorkspace();
const docs = useDocumentRead<Document[]>();
const shelf = useDocumentRead<MindMapSummary[]>();
const stage = ref<'library'|'setup'|'preview'|'saved'>('library');
const mode = ref<'new'|'supplement'>('new');
const { ids, choose } = useDocumentSelection();
const search = ref('');
const available = computed(() => (docs.data.value ?? []).filter(hasSlideOutline));
const filtered = computed(() => available.value.filter(d => d.file_name.toLowerCase().includes(search.value.trim().toLowerCase())));
const parsingSlides = computed(() => (docs.data.value ?? []).some(doc =>
  ['ppt', 'pptx'].includes(doc.source_format) && ['queued', 'parsing'].includes(doc.status)));
const sourceFile = shallowRef<File | null>(null);
const baseId = ref('');
const fileInput = ref<HTMLInputElement | null>(null);
const root = shallowRef<ReviewTopic | null>(null);
const excluded = ref(new Set<number>());
const title = ref('');
const busy = ref('');
const error = ref('');
const notice = ref('');
const openedId = ref('');
const savedFocus = ref<number[] | null>(null);
const deleteDialog = ref<HTMLDialogElement | null>(null);
const sourceDialog = ref<HTMLDialogElement | null>(null);
const source = ref<MapSource | null>(null);
const slide = ref(1);
const date = new Intl.DateTimeFormat('zh-CN',{ dateStyle:'medium',timeStyle:'short' });
let request: AbortController | null = null;
let saveAttempt: { id:string; body:string } | null = null;
let disposed = false;
onScopeDispose(() => { disposed = true; request?.abort(); });
const changes = computed(() => {
  const items: {n:ReviewTopic; depth:number; blocked:boolean}[] = [];
  function visit(n:ReviewTopic, depth:number, blocked:boolean) {
    if (n.fresh || n.additions.length || n.extraNotes.length) items.push({n,depth,blocked});
    n.children.forEach(c => visit(c,depth+1,blocked || (n.fresh && excluded.value.has(n.key))));
  }
  if (root.value) visit(root.value,0,false);
  return items;
});
const blocked = computed(() => new Set(changes.value.filter(change => change.blocked).map(change => change.n.key)));
const omitted = computed(() => new Set(changes.value.filter(c => c.blocked || excluded.value.has(c.n.key)).map(c => c.n.key)));
const canBuild = computed(() => ids.value.length > 0 && !busy.value && (mode.value === 'new' || !!sourceFile.value || !!baseId.value));
function listShelf() {
  return shelf.load(async signal => (await listMaps(courseId, signal)).items, true);
}
function listDocs() {
  return docs.load(signal => listAllDocuments(courseId, signal), true);
}
watchEffect(cleanup => {
  if (stage.value !== 'setup' || !parsingSlides.value || docs.pending.value || docs.error.value) return;
  const timer = window.setTimeout(() => { void listDocs(); }, 3000);
  cleanup(() => window.clearTimeout(timer));
});

async function run(label: string, operation: (signal: AbortSignal) => Promise<void>) {
  if (busy.value) return;
  const controller = new AbortController();
  request = controller;
  busy.value = label;
  error.value = '';
  notice.value = '';
  try {
    await operation(AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)]));
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : '操作未完成，请重试。';
  } finally {
    if (request === controller) {
      busy.value = '';
      request = null;
    }
  }
}

function changeUrl(id?: string) {
  if (route.query.map === id && !route.query.source) return;
  void router.replace({ path: '/documents/maps', query: id ? { map: id } : {} });
}
function setup(next: 'new' | 'supplement', base = '') {
  mode.value = next;
  stage.value = 'setup';
  baseId.value = base;
  sourceFile.value = null;
  error.value = '';
  notice.value = '';
  search.value = '';
  changeUrl();
}
function library() {
  stage.value = 'library';
  error.value = '';
  notice.value = '';
  changeUrl();
  void listShelf();
}
function useStoredBase() {
  sourceFile.value = null;
  if (fileInput.value) fileInput.value.value = '';
}
function uploadBase(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  baseId.value = '';
  if (!/\.(xmind|md|markdown)$/i.test(file.name) || file.size > 8 * 1024 * 1024 || !file.size) {
    useStoredBase();
    error.value = '请选择 8 MiB 以内的 XMind 或 Markdown 大纲。';
    return;
  }
  sourceFile.value = file;
  error.value = '';
}

async function assemble() {
  if (!canBuild.value) return;
  await run('正在整理课件…', async signal => {
    const chosen = [...ids.value];
    if (chosen.some(id => !available.value.some(doc => doc.id === id))) throw new Error('所选课件有变化，请刷新资料后重新选择。');
    let base: MapTopic | undefined;
    if (mode.value === 'supplement') {
      base = sourceFile.value
        ? await importOutline(courseId, sourceFile.value, signal)
        : (await readMap(courseId, baseId.value, signal)).root;
    }
    const decks = await readSlideOutlines(chosen, signal);
    signal.throwIfAborted();
    const name = base?.title ?? (decks.length === 1
      ? decks[0].file_name.replace(/\.pptx?$/i, '')
      : workspace.course!.name + ' · 知识导图');
    root.value = prepareReview(fromSlides(decks, name), base);
    excluded.value = new Set();
    title.value = name;
    savedFocus.value = null;
    saveAttempt = null;
    stage.value = 'preview';
  });
}

function focusPath(focus: unknown): number[] | null {
  if (focus === '') return [];
  return typeof focus === 'string' && /^\d+(?:\.\d+)*$/.test(focus) ? focus.split('.').map(Number) : null;
}
async function openSaved(id: string) {
  await run('正在读取导图…', async signal => {
    const map = await readMap(courseId, id, signal);
    signal.throwIfAborted();
    if (map.knowledge_base_id !== courseId || map.id !== id) throw new Error('导图与当前课程不符。');
    root.value = prepareReview(map.root);
    savedFocus.value = focusPath(route.query.focus);
    title.value = map.root.title;
    openedId.value = id;
    excluded.value = new Set();
    stage.value = 'saved';
    changeUrl(id);
  });
}
function toggle(key: number) {
  const next = new Set(excluded.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  excluded.value = next;
}
function editTopic(path: number[], add: boolean, label: string) {
  if (!root.value || busy.value || !label.trim()) return;
  const current = snapshot(root.value,excluded.value);
  let node = current;
  for (const index of path) { if (!node.children[index]) return; node = node.children[index]; }
  if (add) node.children.push({ title:label, notes:'', sources:[], children:[] });
  else node.title = label;
  if (!path.length && !add) title.value = label;
  try {
    root.value = prepareReview(current);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '无法更新主题。'; return;
  }
  excluded.value = new Set();
  savedFocus.value = add ? [...path,node.children.length-1] : path;
  mode.value = 'new'; stage.value = 'preview';
  notice.value = '修改已加入预览，可另存为新版本。';
  changeUrl();
}
async function save(branch?: BranchSupplement, focus: number[] | null = null) {
  if (!root.value || !title.value.trim()) return;
  const body = snapshot(root.value, excluded.value, branch);
  body.title = title.value.trim();
  const serialized = JSON.stringify(body);
  if (saveAttempt?.body !== serialized) saveAttempt = { id: crypto.randomUUID(), body: serialized };
  const id = saveAttempt.id;
  await run('正在保存…', async signal => {
    const saved = await saveMap(courseId, id, body, signal);
    signal.throwIfAborted();
    if (saved.knowledge_base_id !== courseId || saved.id !== id) throw new Error('保存响应与当前导图不符。');
    savedFocus.value = focus;
    root.value = prepareReview(saved.root);
    openedId.value = saved.id;
    excluded.value = new Set();
    stage.value = 'saved';
    notice.value = branch ? '已将选中的子主题保存为新版本。' : '此版本已保存到课程。';
    changeUrl(id);
    await listShelf();
  });
}
async function remove() {
  deleteDialog.value?.close();
  await run('正在删除…', async signal => {
    await deleteMap(courseId, openedId.value, signal);
    signal.throwIfAborted();
    library();
    notice.value = '已删除此版导图。';
  });
}
async function openSource(src: MapSource) {
  source.value = src;
  slide.value = src.page_no;
  await nextTick();
  if (!sourceDialog.value?.open) sourceDialog.value?.showModal();
}
function closeSource() {
  sourceDialog.value?.close();
  source.value = null;
}

watch([() => route.query.map, () => route.query.focus], ([id, focus], [previousId]) => {
  if (id === previousId && stage.value === 'saved' && openedId.value === id) savedFocus.value = focusPath(focus);
});
watch(() => route.query.map, async id => {
  if (typeof id === 'string') {
    if (id === openedId.value && stage.value === 'saved') return;
    request?.abort();
    request = null;
    busy.value = '';
    await openSaved(id);
  } else if (stage.value === 'saved') library();
});
onMounted(async () => {
  await Promise.all([listDocs(), listShelf()]);
  if (disposed) return;
  const requested = route.query.source;
  const id = route.query.map;
  if (typeof id === 'string') {
    await openSaved(id);
  } else if (requested || shelf.data.value?.length === 0) {
    const requestedIds = Array.isArray(requested) ? requested : [requested];
    ids.value = available.value.filter(doc => requestedIds.includes(doc.id)).map(doc => doc.id);
    stage.value = 'setup';
  } else if (shelf.data.value?.[0]) {
    await openSaved(shelf.data.value[0].id);
  }
});
</script>

<template>
  <section class="map-workspace">
    <header class="map-heading"><div>
      <h2>{{ stage==='preview' ? '预览导图' : stage==='saved' ? title : stage==='setup' ? '选择课件与底稿' : '已存导图' }}</h2></div>
      <div class="map-actions">
        <button v-if="stage!=='library'" class="button button--small" :disabled="!!busy" @click="library">导图列表</button>
        <button v-if="stage==='library'" class="button button--primary" :disabled="!!busy" @click="setup('new')"><UiIcon name="add" />新建导图</button>
        <button v-if="stage==='saved'" class="button button--primary" :disabled="!!busy" @click="setup('supplement',openedId)">用课件补充此图</button>
        <button v-if="stage==='preview'" class="button button--primary" :disabled="!!busy || !title.trim()" @click="save()">保存为新版本</button>
      </div>
    </header>
    <p v-if="busy || notice" class="notice" role="status">{{ busy || notice }}</p>
    <p v-if="error" class="request-error" role="alert">{{ error }}</p>
    <RequestError v-if="shelf.error.value" :error="shelf.error.value"><button class="text-action" @click="listShelf">重新读取导图列表</button></RequestError>
    <RequestError v-if="docs.error.value && (stage === 'saved' || stage === 'preview')" :error="docs.error.value">
      <button class="text-action" @click="listDocs">重新读取关联资料</button>
    </RequestError>
    <template v-if="stage==='library'">
      <p v-if="shelf.pending.value" class="panel-message" role="status">正在读取导图…</p>
      <ul v-else-if="shelf.data.value?.length" class="map-library">
        <li v-for="m in shelf.data.value" :key="m.id"><button :disabled="!!busy" @click="openSaved(m.id)">
          <UiIcon name="map" /><strong>{{ m.title }}</strong><time :datetime="m.created_at">{{ date.format(new Date(m.created_at)) }}</time><UiIcon name="chevron" /></button></li>
      </ul>
      <div v-else-if="!shelf.error.value" class="empty-state"><UiIcon name="map" /><h3>还没有保存的导图</h3><p>选择一份或多份课件，整理知识点和出处。</p></div>
    </template>
    <template v-else-if="stage==='setup'">
      <div class="map-setup-tabs" role="group" aria-label="生成方式">
        <button :aria-pressed="mode==='new'" :disabled="!!busy" @click="mode='new'">生成新导图</button>
        <button :aria-pressed="mode==='supplement'" :disabled="!!busy" @click="mode='supplement'">补充已有导图</button>
      </div>
      <fieldset class="map-setup" :disabled="!!busy">
        <legend class="sr-only">选择课件和底稿</legend>
        <div class="map-pick"><div class="map-pick-heading"><h3>选择课件</h3>
          <button class="text-action" :disabled="docs.pending.value" @click="listDocs"><UiIcon name="refresh" />刷新课件</button></div>
          <p v-if="parsingSlides" class="document-status-note" role="status">课件正在解析，完成后会出现在列表中。</p>
          <RequestError v-if="docs.error.value" :error="docs.error.value" />
          <p v-else-if="docs.pending.value && !docs.data.value" role="status">正在读取课件…</p>
          <template v-else-if="available.length"><input v-model="search" class="chat-input" type="search" aria-label="搜索课件" placeholder="搜索课件名称" />
            <ul class="deck-options"><li v-for="d in filtered" :key="d.id"><label><input :checked="ids.includes(d.id)" :value="d.id"
              type="checkbox" @change="choose(d.id, $event)" />
              <UiIcon name="slides" /><span>{{ d.file_name }}</span><small>{{ d.page_count }} 张</small></label></li></ul>
            <p v-if="!filtered.length" class="document-status-note">没有匹配的课件。</p>
          </template>
          <p v-else-if="!parsingSlides">还没有解析完成的 PowerPoint。<RouterLink to="/documents">上传课件</RouterLink></p>
        </div>
        <div class="map-build"><template v-if="mode==='supplement'"><h3>选择底稿</h3>
          <input ref="fileInput" type="file" accept=".xmind,.md,.markdown" aria-label="导入导图底稿" @change="uploadBase" />
          <p class="document-status-note">支持 XMind 和 Markdown 大纲，最大 8 MiB。</p>
          <label v-if="shelf.data.value?.length">或使用课程中的已存版本
            <select v-model="baseId" class="chat-input" @change="useStoredBase">
              <option value="">选择已保存的导图</option><option v-for="m in shelf.data.value" :key="m.id" :value="m.id">{{ m.title }} · {{ date.format(new Date(m.created_at)) }}</option>
            </select></label>
          <p v-if="sourceFile" class="document-status-note">已选底稿 · {{ sourceFile.name }}</p>
        </template><template v-else><h3>生成范围</h3><p>按幻灯片标题与要点整理分支，同一主题保留多份课件的出处。</p></template>
          <p>已选 <strong>{{ ids.length }}</strong> 份课件</p>
          <button class="button button--primary" :disabled="!canBuild" @click="assemble"><UiIcon name="map" />{{ mode==='new' ? '生成思维导图' : '预览补充内容' }}</button>
        </div>
      </fieldset>
    </template>
    <template v-else-if="root">
      <div v-if="stage==='preview'" class="map-title-edit"><label for="map-title">导图名称</label>
        <input id="map-title" v-model="title" maxlength="500" :disabled="!!busy" class="chat-input" />
        <button class="text-action" :disabled="!!busy" @click="stage='setup'">重新选课件</button></div>
      <TopicCanvas :root="root" :title="title" :course-id="courseId" :documents="docs.data.value ?? []"
        :version="stage === 'saved' ? openedId : undefined" :saved-focus="savedFocus" :saving="!!busy || !title.trim()"
        :blocked="blocked" :excluded="omitted" :review="stage==='preview' && mode==='supplement' && !busy"
        @edit="editTopic" @toggle="toggle" @source="openSource" @supplement="(branch, focus) => save(branch, focus)" />
      <details v-if="stage==='preview' && mode==='supplement'" class="map-review"><summary>逐项核对补充内容（{{ changes.length }}）</summary>
        <p v-if="!changes.length">所选课件没有带来新的主题或出处。</p>
        <label v-for="{n,depth,blocked} in changes" :key="n.key" :style="{paddingInlineStart:Math.min(depth,4)*.75+'rem'}">
          <input type="checkbox" :checked="!omitted.has(n.key)" :disabled="!!busy || blocked" @change="toggle(n.key)" />
          {{ n.title }} <small>{{ n.fresh ? '新增分支' : '补充笔记或出处' }}</small></label>
      </details>
      <button v-if="stage==='saved'" class="text-action map-delete" @click="deleteDialog?.showModal()">删除此版本</button>
    </template>
    <dialog ref="deleteDialog" class="course-dialog"><h2>删除此版本</h2><p>确定删除「{{ title }}」这版导图吗？</p>
      <div class="dialog-actions"><button class="button" autofocus @click="deleteDialog?.close()">取消</button><button class="button button--danger" @click="remove">确认删除导图</button></div></dialog>
    <dialog ref="sourceDialog" class="course-dialog chat-citation-dialog" aria-labelledby="map-slide-title" @cancel.prevent="closeSource">
      <div v-if="source"><div class="reader-heading chat-history-heading"><h2 id="map-slide-title">{{ source.file_name }}</h2><button class="button button--small" autofocus @click="closeSource">返回导图</button></div>
        <OriginalViewer :document-id="source.document_id" v-model:page-number="slide" :reference-page="source.page_no" reference-label="回到出处" /></div>
    </dialog>
  </section>
</template>
