<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue';
import MindElixir, { type NodeObj, type Theme, type Topic } from 'mind-elixir';
import 'mind-elixir/style.css';
import type { Document, MapSource, MapTopic } from '../api/generated';
import type { BranchSupplement, ReviewTopic } from '../mindmap/topics';
import { indexTopics, type RecallMask } from '../mindmap/study';
import MapRecallPanel from './MapRecallPanel.vue';
import TopicStudyPanel from './TopicStudyPanel.vue';
import UiIcon from './UiIcon.vue';

const props = defineProps<{ root: ReviewTopic; title: string; courseId: string; documents: Document[];
  version?: string; savedFocus: number[] | null; saving: boolean; review: boolean; excluded: ReadonlySet<number>; blocked: ReadonlySet<number> }>();
const emit = defineEmits<{ source: [value: MapSource]; toggle: [id: number]; supplement: [branch: BranchSupplement, focus: number[]] }>();
const host = ref<HTMLDivElement | null>(null);
const frame = ref<HTMLElement | null>(null);
function startingTopic(root: ReviewTopic) {
  if (props.savedFocus === null) return root.children[0] ?? root;
  return props.savedFocus.reduce((node, index) => node.children[index] ?? node, root);
}
const active = shallowRef(startingTopic(props.root));
const entries = computed(() => indexTopics(props.root));
const entry = computed(() => entries.value.get(active.value.key)!);
const quiz = shallowRef<ReviewTopic | null>(null);
const mask = shallowRef<RecallMask | null>(null);
const quizButton = ref<HTMLButtonElement | null>(null);
const quizScope = computed(() => [active.value, ...[...entry.value.parents].reverse()]
  .find(item => !props.excluded.has(item.key) && item.children.some(child => !props.excluded.has(child.key))));
const storageKey = computed(() => props.version ? 'courseqa.recall.v1/' + props.courseId + '/' + props.version : undefined);
const instanceId = useId();
const draftRevision = ref(0);
const mapKey = computed(() => props.version ?? 'draft/' + instanceId + '/' + draftRevision.value);
const query = ref('');
const searchBox = ref<HTMLInputElement | null>(null);
const searchOpen = ref(false);
const searchLimit = ref(12);
const searchResults = computed(() => {
  const needle = query.value.normalize('NFKC').trim().toLowerCase();
  return needle ? [...entries.value.values()].filter(({node}) => node.title.normalize('NFKC').toLowerCase().includes(needle)) : [];
});
const displayLevel = ref('auto');
let quizOpened: ReviewTopic[] = [];
let quizOrigin: ReviewTopic | null = null;
const scale = ref(1);
const count = ref(0);
const full = ref(false);
const status = ref('');
const minimum = .2;
const maximum = 2.8;
const palette = ['#5476a2','#568578','#b78c4d','#7288a7','#917590','#648595'];
const theme: Theme = {
  name: 'Reading desk', type: 'light', palette,
  cssVar: {
    '--root-bgcolor': '#273e59', '--root-color': '#fffaf2', '--root-border-color': '#273e59', '--root-radius': '5px',
    '--main-color': '#263d54', '--main-bgcolor': '#f0f4f3', '--main-border': '1px solid #b6c6c4',
    '--main-radius': '4px', '--color': '#283742', '--bgcolor': '#f8faf8', '--selected': '#8c692e',
    '--node-gap-x': '18px', '--node-gap-y': '4px', '--main-gap-x': '28px', '--main-gap-y': '12px',
    '--topic-padding': '4px 7px', '--map-padding': '22px 30px',
  },
};
let engine: MindElixir | undefined;
let ready = false;

function diagram(root: ReviewTopic) {
  let openBranches = 0;
  function bind(item: ReviewTopic, depth: number, order: number): NodeObj {
    const id = String(item.key);
    const node: NodeObj = { id, topic: depth ? item.title : (props.title.trim() || root.title) };
    if (depth === 1) {
      node.direction = order % 2 === 0 ? MindElixir.RIGHT : MindElixir.LEFT;
      node.branchColor = palette[order % palette.length];
    }
    if (item.children.length) {
      node.expanded = displayLevel.value === 'auto'
        ? depth === 0 || (depth === 1 && root.children.length <= 8 && item.children.length <= 3 && openBranches < 2)
        : depth < Number(displayLevel.value);
      if (depth === 1 && node.expanded) openBranches++;
      node.children = item.children.map((child, index) => bind(child, depth + 1, index));
    }
    return node;
  }
  return { nodeData: bind(root, 0, 0) };
}

// The engine owns these DOM nodes. Add accessible names and expose selection to the source inspector.
function syncControls() {
  if (!host.value) return;
  const visible = host.value.querySelectorAll<Topic>('.me-tpc');
  count.value = visible.length;
  for (const topic of visible) {
    const node = topic.nodeObj;
    const key = Number(node.id);
    const covered = !!mask.value?.covered.has(key);
    const isQuestion = mask.value?.current === key;
    const label = covered ? (isQuestion ? '当前回忆的知识点' : '待回忆的知识点') : node.topic;
    topic.tabIndex = quiz.value ? -1 : 0;
    topic.title = label;
    topic.setAttribute('role', 'button');
    topic.setAttribute('aria-label', label);
    topic.setAttribute('aria-pressed', String(quiz.value ? isQuestion : active.value.key === key));
    topic.classList.toggle('omitted', props.excluded.has(key));
    topic.classList.toggle('recall-covered', covered);
    topic.classList.toggle('recall-current', isQuestion);
    const fold = topic.nextElementSibling;
    if (!(fold instanceof HTMLElement) || !fold.classList.contains('me-epd')) continue;
    const open = node.expanded !== false;
    fold.tabIndex = quiz.value ? -1 : 0;
    fold.title = (open ? '收起' : '展开') + label;
    fold.setAttribute('role', 'button');
    fold.setAttribute('aria-label', fold.title);
    fold.setAttribute('aria-expanded', String(open));
  }
}

function choose(topic: Topic) {
  const item = entries.value.get(Number(topic.nodeObj.id));
  if (item && !quiz.value) active.value = item.node;
}
function element(item: ReviewTopic) {
  return host.value?.querySelector<Topic>('[data-nodeid="me' + item.key + '"]');
}
function unfold(item: ReviewTopic, remember = false) {
  const el = element(item);
  if (el && el.nodeObj.expanded === false && item.children.length) {
    if (remember) quizOpened.push(item);
    engine?.expandNode(el, true);
  }
}
function locate(item: ReviewTopic, open = false) {
  const found = entries.value.get(item.key);
  if (!found || !ready) return;
  for (const parent of found.parents) unfold(parent, !!quiz.value);
  if (open) unfold(item, !!quiz.value);
  const el = element(item);
  if (el) engine?.scrollIntoView(el);
  active.value = item;
  syncControls();
}
function jump(item: ReviewTopic) {
  query.value = '';
  searchOpen.value = false;
  locate(item);
  element(item)?.focus({preventScroll: true});
}
function levels() {
  if (!ready || !engine) return;
  engine.refresh(diagram(props.root));
  const visible = [active.value, ...[...entry.value.parents].reverse()].find(item => element(item));
  active.value = visible ?? props.root;
  syncControls();
  fit();
}
function startRecall() {
  if (!quizScope.value) return;
  query.value = '';
  quizOpened = [];
  quizOrigin = active.value;
  quiz.value = quizScope.value;
  locate(quiz.value, true);
}
function showMask(next: RecallMask) {
  mask.value = next;
  syncControls();
  const node = next.current && entries.value.get(next.current)?.node;
  const el = node ? element(node) : null;
  if (el) engine?.scrollIntoView(el);
}
function endRecall() {
  quiz.value = null;
  mask.value = null;
  for (const item of quizOpened.reverse()) {
    const el = element(item);
    if (el && el.nodeObj.expanded !== false) engine?.expandNode(el, false);
  }
  quizOpened = [];
  if (quizOrigin) locate(quizOrigin);
  quizOrigin = null;
  syncControls();
  void nextTick(() => quizButton.value?.focus({preventScroll: true}));
}
function supplement(key: number, children: MapTopic[]) {
  const target = entries.value.get(key);
  if (!target || props.excluded.has(key) || props.saving) return;
  const trail = [...target.parents, target.node];
  const positions = target.parents.map((parent, i) => parent.children
    .filter(child => !child.fresh || !props.excluded.has(child.key)).findIndex(child => child.key === trail[i + 1].key));
  emit('supplement', { key, children }, positions);
}
function inspect(event: MouseEvent) {
  const topic = event.target instanceof Element && event.target.closest<Topic>('.me-tpc');
  if (topic) choose(topic);
}
function useKeyboard(event: KeyboardEvent) {
  if (!engine || quiz.value || !(event.target instanceof HTMLElement)) return;
  if (['Enter', ' '].includes(event.key)) {
    const el = event.target;
    if (el.classList.contains('me-epd')) engine.expandNode(el.previousElementSibling as Topic);
    else if (el.classList.contains('me-tpc')) choose(el as Topic);
    else return;
  } else {
    const step = 52;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step,0], ArrowRight: [-step,0], ArrowUp: [0,step], ArrowDown: [0,-step] };
    const delta = moves[event.key];
    if (!delta) return;
    engine.move(...delta);
  }
  event.preventDefault();
}
function fit() { if (ready) engine?.scaleFit(); }
function zoom(delta: number) { engine?.scale(Math.max(minimum, Math.min(maximum, Math.round((scale.value + delta) * 100) / 100))); }
function onFullscreen() { full.value = document.fullscreenElement === frame.value; fit(); }
async function toggleFullscreen() {
  try {
    if (full.value) await document.exitFullscreen();
    else await frame.value?.requestFullscreen();
  } catch { status.value = '当前浏览器无法打开全屏，可使用画布缩放。'; }
}

onMounted(async () => {
  if (!host.value) return;
  const map = new MindElixir({ el: host.value, direction: MindElixir.SIDE, editable: false, contextMenu: false,
    toolBar: false, keypress: false, allowUndo: false, theme, scaleMin: minimum, scaleMax: maximum });
  engine = map;
  map.bus.addListener('scale', value => { scale.value = value; });
  map.bus.addListener('operation', op => {
    if (op.name === 'collapseNode' && !host.value?.querySelector('[data-nodeid="me' + active.value.key + '"]')) {
      active.value = entries.value.get(Number(op.target.id))?.node ?? props.root;
    }
    syncControls();
  });
  document.addEventListener('fullscreenchange', onFullscreen);
  try {
    const original = props.root;
    const result = await map.init(diagram(original));
    if (engine !== map) return;
    if (result) throw result;
    ready = true;
    if (props.root !== original) map.refresh(diagram(props.root));
    syncControls();
    fit();
    if (props.savedFocus !== null) locate(startingTopic(props.root), true);
  } catch { if (engine === map) status.value = '导图暂时无法显示，请返回列表后重新打开。'; }
});
watch([() => props.root, () => props.savedFocus], ([value], [previousRoot]) => {
  const selected = startingTopic(value);
  active.value = selected;
  if (value !== previousRoot) {
    draftRevision.value++;
    quiz.value = null; mask.value = null; query.value = ''; displayLevel.value = 'auto';
    if (ready && engine) { engine.refresh(diagram(value)); fit(); }
  }
  if (ready) locate(selected, props.savedFocus !== null);
});
watch(() => props.title, title => {
  if (ready && engine) void engine.reshapeNode(engine.findEle(String(props.root.key)), { topic: title.trim() || props.root.title }).then(syncControls);
});
watch([active, () => props.excluded], syncControls);
watch(query, () => { searchLimit.value = 12; });
onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', onFullscreen);
  ready = false;
  engine?.destroy();
  engine = undefined;
});
</script>

<template>
  <section ref="frame" class="atlas" :class="{ 'is-recalling': quiz }" aria-label="思维导图画布"
    @keydown.ctrl.f="!quiz && ($event.preventDefault(), searchBox?.focus())">
    <header class="atlas-tools">
      <div class="atlas-overview"><UiIcon name="map" /><strong>知识结构</strong><span>{{ count }} 个可见主题</span></div>
      <div v-if="!quiz" class="atlas-study-tools">
        <div class="atlas-search" @focusin="searchOpen = true" @focusout="($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node) || (searchOpen = false)">
          <UiIcon name="search" /><input ref="searchBox" v-model="query" type="search" aria-label="查找知识点" placeholder="查找知识点"
            @keydown.escape="query = ''" @keydown.enter.prevent="searchResults[0] && jump(searchResults[0].node)" />
          <div v-if="searchOpen && query.trim()" class="atlas-matches">
            <p role="status">{{ searchResults.length ? searchResults.length + ' 个匹配' : '没有匹配的知识点' }}</p>
            <button v-for="result in searchResults.slice(0, searchLimit)" :key="result.node.key" type="button" @click="jump(result.node)">
              <strong>{{ result.node.title }}</strong><small>{{ result.parents.at(-1)?.title || '根主题' }}</small></button>
            <button v-if="searchResults.length > searchLimit" type="button" @click="searchLimit += 12">显示更多匹配</button>
          </div>
        </div>
        <select v-model="displayLevel" class="atlas-level" aria-label="显示层级" @change="levels">
          <option value="auto">默认层级</option><option value="1">只看一级</option><option value="2">显示两级</option><option value="99">全部层级</option>
        </select>
      </div>
      <button v-if="!quiz" ref="quizButton" type="button" class="button button--small atlas-quiz" :disabled="!quizScope" @click="startRecall">
        <UiIcon name="book" />开始自测</button>
      <span v-else class="atlas-recall-mode"><UiIcon name="book" />回忆模式</span>
      <div class="atlas-zoom" role="group" aria-label="画布工具">
        <button type="button" aria-label="缩小导图" :disabled="scale <= minimum" @click="zoom(-.2)">−</button>
        <span aria-label="当前缩放比例">{{ Math.round(scale * 100) }}%</span>
        <button type="button" aria-label="放大导图" :disabled="scale >= maximum" @click="zoom(.2)">＋</button>
        <button class="atlas-fit" type="button" @click="fit">适应画布</button>
        <button v-if="frame?.requestFullscreen" class="atlas-full" type="button" @click="toggleFullscreen">{{ full ? '退出全屏' : '全屏' }}</button>
      </div>
    </header>
    <p v-if="status" class="notice" role="status">{{ status }}</p>
    <div class="atlas-desk">
      <div ref="host" class="atlas-viewport" role="region" tabindex="0" aria-label="知识节点，可拖动空白处或使用方向键平移"
        @click="inspect" @keydown="useKeyboard"></div>
      <MapRecallPanel v-if="quiz" :scope="quiz" :excluded="excluded" :storage-key="storageKey"
        @mask="showMask" @exit="endRecall" @source="emit('source', $event)" />
      <TopicStudyPanel v-else :entry="entry" :heading="active.key === root.key ? (title.trim() || root.title) : active.title"
        :map-key="mapKey" :course-id="courseId" :documents="documents" :omitted="excluded"
        :review="review" :blocked="blocked.has(active.key)" :saving="saving" @source="emit('source', $event)"
        @toggle="emit('toggle', $event)" @add="supplement" />
    </div>
  </section>
</template>
