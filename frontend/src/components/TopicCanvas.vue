<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from 'vue';
import type { MapSource } from '../api/generated';
import { connector, placeTopics } from '../mindmap/layout';
import type { ReviewTopic } from '../mindmap/topics';
import UiIcon from './UiIcon.vue';

const props = defineProps<{ root: ReviewTopic; title: string; review: boolean; excluded: ReadonlySet<number>; blocked: ReadonlySet<number> }>();
const emit = defineEmits<{ source: [value: MapSource]; toggle: [id: number] }>();
const palette = ['#126d75','#395cb4','#895285','#9c5a25','#4e7051'];
const expanded = ref(new Set<number>([props.root.key]));
const active = ref<ReviewTopic>(props.root);
const viewport = ref<HTMLElement | null>(null);
const size = ref(850);
const customScale = ref<number | null>(null);
const compact = computed(() => size.value < 585);
const layout = computed(() => placeTopics(props.root, expanded.value, compact.value));
const fit = computed(() => Math.min(1.22, (size.value - 8) / layout.value.width));
const scale = computed(() => customScale.value ?? Math.max(compact.value ? 1 : .82, fit.value));
const minScale = computed(() => Math.min(.5, fit.value));
const topicTitle = (node: ReviewTopic) => node.key === props.root.key && props.title.trim() ? props.title.trim() : node.title;
const stageWidth = computed(() => Math.max(size.value-4,layout.value.width*scale.value));
const padX = computed(() => (stageWidth.value - layout.value.width*scale.value)/2);
const sources = computed(() => [...active.value.sources, ...active.value.additions]);
const hasChange = computed(() => active.value.fresh || active.value.additions.length > 0 || active.value.extraNotes.length > 0);
let observer: ResizeObserver | undefined;
let pan: { id: number; x: number; y: number; left: number; top: number } | null = null;
function startPan(event: PointerEvent) {
  const view = viewport.value;
  if (!view || event.pointerType === 'touch' || event.button !== 0 || (event.target as Element).closest('button')) return;
  pan = { id: event.pointerId, x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop };
  view.setPointerCapture(event.pointerId);
}
function movePan(event: PointerEvent) {
  if (!pan || pan.id !== event.pointerId || !viewport.value) return;
  viewport.value.scrollTo(pan.left + pan.x - event.clientX, pan.top + pan.y - event.clientY);
}
onMounted(() => {
  observer = new ResizeObserver(([entry]) => { size.value = Math.max(240,entry.contentRect.width); });
  if (viewport.value) observer.observe(viewport.value);
});
onScopeDispose(() => observer?.disconnect());
watch(() => props.root, root => { active.value = root; expanded.value = new Set([root.key]); customScale.value = null; });
function toggle(n: ReviewTopic) {
  const set = new Set(expanded.value);
  if (set.has(n.key)) set.delete(n.key); else set.add(n.key);
  expanded.value = set;
  if (!layout.value.points.some(point => point.node.key === active.value.key)) active.value = n;
}
function select(n: ReviewTopic) { active.value = n; }
function fitMap() {
  customScale.value = fit.value;
  void nextTick(() => { if (viewport.value) { viewport.value.scrollLeft=0; viewport.value.scrollTop=0; } });
}
</script>

<template>
  <section class="atlas" aria-label="思维导图画布">
    <div class="atlas-tools">
      <span><UiIcon name="map" />主题视图</span>
      <div class="atlas-zoom" aria-label="画布缩放">
        <button type="button" aria-label="缩小导图" :disabled="scale <= minScale" @click="customScale = Math.max(minScale, scale - .25)">−</button>
        <button type="button" @click="fitMap" title="让整张导图适应画布宽度">适应宽度</button>
        <button type="button" aria-label="放大导图" :disabled="scale >= 2.5" @click="customScale = Math.min(2.5, scale + .25)">＋</button>
      </div>
    </div>
    <div ref="viewport" class="atlas-viewport" tabindex="0" aria-label="知识节点，可拖动或使用方向键平移"
      @pointerdown="startPan" @pointermove="movePan" @lostpointercapture="pan = null" @pointercancel="pan = null">
      <div class="atlas-space" :style="{ width:stageWidth+'px',height:layout.height*scale+'px' }">
        <div class="atlas-plane" :style="{ width:layout.width+'px',height:layout.height+'px',left:padX+'px',transform:'scale('+scale+')' }">
          <svg class="atlas-lines" :viewBox="`0 0 ${layout.width} ${layout.height}`" aria-hidden="true">
            <path v-for="p in layout.points.slice(1)" :key="p.node.key" :d="connector(p)" :stroke="palette[p.color]" />
          </svg>
          <div v-for="p in layout.points" :key="p.node.key" class="atlas-node"
            :class="{ center:!p.level, trunk:p.level === 1, chosen:active.key === p.node.key, omitted:excluded.has(p.node.key) }"
            :style="{ left:p.x-p.width/2+'px',top:p.y-p.height/2+'px',width:p.width+'px',height:p.height+'px','--branch':palette[p.color] }">
            <button type="button" class="atlas-label" :title="topicTitle(p.node)" :aria-pressed="active.key === p.node.key"
              @click="select(p.node)" @dblclick="p.node.children.length && toggle(p.node)">
              <span v-if="!p.level" class="atlas-root-mark"><UiIcon name="map" /></span>
              <span>{{ topicTitle(p.node) }}</span><i v-if="p.node.fresh" aria-label="新增">＋</i>
            </button>
            <button v-if="p.node.children.length" type="button" class="atlas-fold"
              :aria-label="(expanded.has(p.node.key) ? '收起' : '展开') + topicTitle(p.node)" :aria-expanded="expanded.has(p.node.key)" @click="toggle(p.node)">
              {{ expanded.has(p.node.key) ? '−' : '+' }}
            </button>
          </div>
        </div>
      </div>
    </div>
    <div class="atlas-inspect" aria-live="polite">
      <div class="atlas-detail-title"><div><small>{{ active.fresh ? '新增主题' : '选中主题' }}</small><h3>{{ topicTitle(active) }}</h3></div>
        <label v-if="review && hasChange" class="atlas-accept"><input type="checkbox" :checked="!excluded.has(active.key)" :disabled="blocked.has(active.key)" @change="emit('toggle',active.key)">
          {{ blocked.has(active.key) ? '上级分支未采纳' : active.fresh ? '采纳此分支' : '采纳补充内容' }}</label></div>
      <p v-if="active.notes" class="atlas-note">{{ active.notes }}</p>
      <p v-for="note in active.extraNotes" :key="note" class="atlas-note new-note">{{ note }}</p>
      <div v-if="sources.length" class="atlas-sources"><span>课件出处</span>
        <button v-for="src in sources" :key="src.document_id+'-'+src.page_no" type="button" @click="emit('source',src)">
          <UiIcon name="slides" />{{ src.file_name }} · 第 {{ src.page_no }} 张</button>
      </div>
      <p v-else class="document-status-note">{{ active.key === root.key ? '选择分支查看笔记和课件出处。' : '底稿中的主题，尚无课件出处。' }}</p>
    </div>
  </section>
</template>
