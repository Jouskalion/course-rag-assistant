<script setup lang="ts">
import { computed, onMounted, ref, watch, watchEffect } from 'vue';
import type { MapSource } from '../api/generated';
import type { ReviewTopic } from '../mindmap/topics';
import type { RecallMask } from '../mindmap/study';
import MapSourceLink from './MapSourceLink.vue';
import UiIcon from './UiIcon.vue';

const props = defineProps<{ scope: ReviewTopic; excluded: ReadonlySet<number>; storageKey?: string }>();
const emit = defineEmits<{ mask: [value: RecallMask]; exit: []; source: [value: MapSource] }>();
type Rating = 'known' | 'again';

function previousRatings(): Record<number, Rating> {
  if (!props.storageKey) return {};
  try {
    const data: unknown = JSON.parse(localStorage.getItem(props.storageKey) || '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter(([id, value]) =>
      /^\d+$/.test(id) && (value === 'known' || value === 'again')));
  } catch { return {}; }
}
const items = props.scope.children.filter(child => !props.excluded.has(child.key));
const ratings = ref(previousRatings());
const queue = ref(items.map(node => node.key));
const position = ref(0);
const revealed = ref(false);
const current = computed(() => items.find(node => node.key === queue.value[position.value]));
const pending = computed(() => items.filter(node => ratings.value[node.key] === 'again'));
const roundKnown = computed(() => queue.value.filter(id => ratings.value[id] === 'known').length);
const notes = computed(() => current.value ? [current.value.notes, ...current.value.extraNotes].filter(Boolean).join('\n') : '');
const refs = computed(() => current.value ? [...current.value.sources, ...current.value.additions] : []);
const storageNotice = ref('');
const nextControl = ref<HTMLElement | null>(null);
function focusCard() { nextControl.value?.focus({ preventScroll: true }); }
onMounted(focusCard);
watch([position, revealed, queue], focusCard, { flush: 'post' });

function begin(nodes: ReviewTopic[]) {
  queue.value = nodes.map(node => node.key);
  position.value = 0;
  revealed.value = false;
}
function rate(value: Rating) {
  if (!revealed.value || !current.value) return;
  ratings.value[current.value.key] = value;
  if (props.storageKey) {
    try { localStorage.setItem(props.storageKey, JSON.stringify(ratings.value)); }
    catch { storageNotice.value = '此浏览器仅在本次自测中保留标记。'; }
  }
  revealed.value = false;
  position.value++;
}
watchEffect(() => {
  const covered = new Set<number>();
  function hide(node: ReviewTopic) {
    covered.add(node.key);
    node.children.forEach(hide);
  }
  const start = position.value + (revealed.value ? 1 : 0);
  const remaining = new Set(queue.value.slice(start));
  items.filter(item => remaining.has(item.key)).forEach(hide);
  emit('mask', { covered, current: current.value?.key ?? null });
});
</script>

<template>
  <aside class="study-panel recall-panel" aria-label="章节自测">
    <div class="study-panel-caption"><span><UiIcon name="book" />章节自测</span>
      <button type="button" class="study-link" @click="emit('exit')">退出自测</button></div>
    <h3>{{ scope.title }}</h3>
    <div class="recall-progress"><progress :max="queue.length || 1" :value="position" aria-label="已完成题数"></progress>
      <span>{{ position }} / {{ queue.length }}</span></div>
    <div v-if="current" class="recall-card" aria-live="polite">
      <small>知识点 {{ position + 1 }} / {{ queue.length }}</small>
      <template v-if="!revealed">
        <h4>被遮住的知识点是什么？</h4><p>先回忆图中标记的分支，再揭晓并核对。</p>
        <button ref="nextControl" class="button button--primary" type="button" @click="revealed = true">揭晓答案</button>
      </template>
      <template v-else>
        <h4 ref="nextControl" tabindex="-1">{{ current.title }}</h4>
        <p v-if="notes" class="study-prose">{{ notes }}</p>
        <div v-if="refs.length" class="study-citations"><MapSourceLink v-for="s in refs" :key="s.document_id + '/' + s.page_no" :source="s" @open="emit('source', $event)" /></div>
        <div class="recall-ratings"><button class="button" type="button" @click="rate('again')">再练一次</button>
          <button class="button button--primary" type="button" @click="rate('known')"><UiIcon name="check" />记住了</button></div>
      </template>
    </div>
    <div v-else class="recall-card recall-summary" aria-live="polite">
      <small>本轮结果</small><h4 ref="nextControl" tabindex="-1">本轮自测完成</h4><p>共 {{ queue.length }} 个知识点，已记住 {{ roundKnown }} 个。</p>
      <button v-if="pending.length" class="button button--primary" type="button" @click="begin(pending)">只练待巩固（{{ pending.length }}）</button>
      <button v-else class="button button--primary" type="button" @click="emit('exit')">返回导图</button>
      <button class="study-link" type="button" @click="begin(items)">重练整章</button>
    </div>
    <button v-if="current && position === 0 && !revealed && pending.length && pending.length < queue.length" class="study-link" type="button" @click="begin(pending)">只练待巩固（{{ pending.length }}）</button>
    <p v-if="storageNotice" class="study-muted" role="status">{{ storageNotice }}</p>
  </aside>
</template>
