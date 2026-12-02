<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Document, MapSource, MapTopic } from '../api/generated';
import { hasSlideOutline } from '../api/documents';
import { readSlideOutlines } from '../api/mindMaps';
import { useDocumentRead } from '../composables/useDocumentRead';
import type { TopicEntry } from '../mindmap/study';
import { suggestChildren, type ReviewTopic } from '../mindmap/topics';
import MapSourceLink from './MapSourceLink.vue';
import MapLiveChat from './MapLiveChat.vue';
import UiIcon from './UiIcon.vue';

const props = defineProps<{
  courseId: string; mapKey: string; entry: TopicEntry; heading: string; documents: Document[]; omitted: ReadonlySet<number>;
  review: boolean; blocked: boolean; saving: boolean;
}>();
const emit = defineEmits<{ source: [value: MapSource]; toggle: [id: number]; add: [key: number, children: MapTopic[]] }>();
const node = computed(() => props.entry.node);
const sources = computed(() => [...node.value.sources, ...node.value.additions]);
const hasChange = computed(() => node.value.fresh || node.value.extraNotes.length || node.value.additions.length);
const related = computed(() => {
  const ids = new Set<string>();
  function addSources(item: ReviewTopic) {
    for (const source of [...item.sources, ...item.additions]) ids.add(source.document_id);
  }
  function visit(item: ReviewTopic) {
    if (props.omitted.has(item.key)) return;
    addSources(item);
    item.children.forEach(visit);
  }
  visit(node.value);
  for (const parent of [...props.entry.parents].reverse()) {
    if (ids.size) break;
    addSources(parent);
  }
  return ids;
});
const courseDocs = computed(() => props.documents.filter(doc => doc.knowledge_base_id === props.courseId));
const slides = computed(() => courseDocs.value.filter(hasSlideOutline));
const askIds = computed(() => courseDocs.value.filter(doc =>
  doc.status === 'ready' && doc.enabled && related.value.has(doc.id)).map(doc => doc.id));
const tab = ref<'source' | 'ask' | 'extend'>('source');
const decks = ref<string[]>([]);
const accepted = ref<number[]>([]);
const { data: candidates, pending: waiting, error, load, reset } = useDocumentRead<MapTopic[]>();

watch(() => props.entry, () => {
  tab.value = 'source';
  decks.value = slides.value.map(doc => doc.id);
}, { immediate: true });
watch(decks, () => { reset(); accepted.value = []; });
watch(slides, (available, before) => {
  const ids = available.map(doc => doc.id);
  decks.value = before.length ? decks.value.filter(id => ids.includes(id)) : ids;
});

function select(next: typeof tab.value) {
  if (next !== tab.value && (waiting.value || error.value)) reset();
  tab.value = next;
}
function suggest() {
  const ids = [...decks.value];
  if (!ids.length || waiting.value) return;
  void load(async signal => {
    const outlines = await readSlideOutlines(ids, signal);
    signal.throwIfAborted();
    return suggestChildren(outlines, node.value, !props.entry.parents.length, props.omitted);
  });
}
function apply() {
  if (!candidates.value || !accepted.value.length || props.saving) return;
  emit('add', node.value.key, candidates.value.filter((_, index) => accepted.value.includes(index)));
}
</script>

<template>
  <aside class="study-panel atlas-inspect" aria-label="知识点详情">
    <div class="study-panel-caption"><span><UiIcon name="map" />{{ node.fresh ? '新增知识点' : '当前知识点' }}</span>
      <small v-if="entry.parents.length">{{ entry.parents.length }} 级主题</small></div>
    <h3>{{ heading }}</h3>
    <div class="study-tabs" role="group" aria-label="知识点工具">
      <button type="button" :aria-pressed="tab === 'source'" @click="select('source')">出处</button>
      <button type="button" :aria-pressed="tab === 'ask'" @click="select('ask')">追问</button>
      <button type="button" :aria-pressed="tab === 'extend'" @click="select('extend')">补充分支</button>
    </div>
    <div :key="entry.node.key + '/' + tab" class="study-panel-body">
    <template v-if="tab === 'source'">
      <label v-if="review && hasChange" class="atlas-accept"><input type="checkbox" :checked="!omitted.has(node.key)" :disabled="blocked || saving" @change="emit('toggle', node.key)">
        {{ blocked ? '上级分支未采纳' : node.fresh ? '采纳此分支' : '采纳补充内容' }}</label>
      <p v-if="node.notes" class="study-prose atlas-note">{{ node.notes }}</p>
      <p v-for="note in node.extraNotes" :key="note" class="study-prose atlas-note new-note">{{ note }}</p>
      <div v-if="sources.length" class="study-citations atlas-sources"><h4>课件出处</h4>
        <MapSourceLink v-for="s in sources" :key="s.document_id + '/' + s.page_no" :source="s" @open="emit('source', $event)" />
      </div>
      <p v-else class="study-muted">{{ entry.parents.length ? '此知识点尚无直接引用。' : '选择分支可查看原文和页码。' }}</p>
      <div v-if="node.children.length" class="study-count">{{ node.children.length }} 个直接子主题</div>
    </template>
    <MapLiveChat v-else-if="tab === 'ask'" :key="node.key" :course-id="courseId" :map-key="mapKey"
      :entry="entry" :documents="documents" :source-ids="askIds" />
    <template v-else>
      <template v-if="slides.length && !omitted.has(node.key)">
        <details class="study-scope"><summary>课件范围 <strong>已选 {{ decks.length }} 份</strong></summary>
          <label v-for="doc in slides" :key="doc.id"><input v-model="decks" type="checkbox" :value="doc.id" :disabled="saving">{{ doc.file_name }}</label>
        </details>
        <button v-if="candidates === null" class="button button--primary study-find" type="button" :disabled="!decks.length || waiting" @click="suggest">查找补充建议</button>
        <template v-else-if="candidates.length">
          <h4>可加入的子主题 <small>{{ candidates.length }}</small></h4>
          <div v-for="(item, index) in candidates" :key="item.title" class="study-candidate">
            <label><input v-model="accepted" type="checkbox" :value="index" :disabled="saving"><strong>{{ item.title }}</strong></label>
            <p v-if="item.notes" class="study-prose">{{ item.notes }}</p>
            <MapSourceLink v-for="s in item.sources" :key="s.document_id + '/' + s.page_no" :source="s" @open="emit('source', $event)" />
          </div>
          <button class="button button--primary study-save" type="button" :disabled="!accepted.length || saving" @click="apply">
            {{ saving ? '正在保存…' : '另存为新版本（' + accepted.length + '）' }}</button>
        </template>
        <p v-else class="study-muted" role="status">未找到可补充内容。可更换课件范围或选择其他分支。</p>
      </template>
      <p v-else class="study-muted">{{ slides.length ? '请先采纳这个分支，再为它补充内容。' : '当前课程没有可用的 PowerPoint 课件。' }}</p>
    </template>
    <p v-if="waiting" class="study-muted" role="status">正在读取课件…</p>
    <p v-if="error" class="request-error" role="alert">{{ error.message }}</p>
    </div>
  </aside>
</template>
