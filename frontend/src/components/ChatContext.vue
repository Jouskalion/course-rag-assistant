<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Document } from '../api/generated';
import { questionFrom, readCoursePassages, type Passage } from '../design/passages';
import { useDocumentRead } from '../composables/useDocumentRead';
import { useWorkspace } from '../stores/workspace';
import UiIcon from './UiIcon.vue';
import RequestError from './RequestError.vue';

const props = defineProps<{ documents: Document[]; fixedIds?: string[]; locked: boolean }>();
const workspace = useWorkspace();
const query = ref(''), checked = ref<string[]>([]), notice = ref(''), limit = ref(20);
const data = useDocumentRead<Passage[]>();
const available = computed(() => props.documents.filter(d => !props.fixedIds || props.fixedIds.includes(d.id)));
const rows = computed(() => (data.data.value ?? []).filter(p => (p.title+p.text).toLowerCase().includes(query.value.trim().toLowerCase())));
function load() { return data.load(s => readCoursePassages(available.value,s)); }
watch(() => available.value.map(d => d.id+':'+d.chunk_count).join('/'), () => { checked.value=[]; notice.value=''; void load(); },{immediate:true});
watch(query, () => { limit.value = 20; });
function apply() {
  const items = (data.data.value ?? []).filter(p => checked.value.includes(p.id));
  if (!items.length || props.locked) return;
  const prompt = questionFrom(items);
  if (Array.from(prompt).length > 2000) { notice.value = '所选内容超出提问长度，请减少选项。'; return; }
  workspace.beginQuestion([...new Set(items.map(p => p.document.id))]);
  workspace.newQuestion.question = prompt; workspace.newQuestion.title = '';
  notice.value = '已填入新问题，可以继续编辑。';
}
</script>
<template>
  <section class="context-panel"><header class="block-heading"><h2>上下文知识点</h2><span class="tag tag-brand">{{ checked.length }} / {{ data.data.value?.length ?? 0 }}</span></header>
    <div class="context-tools"><label class="searchbox"><UiIcon name="search"/><input v-model="query" type="search" aria-label="筛选上下文知识点" placeholder="筛选" /></label>
      <div class="button-group"><button class="btn btn-soft btn-sm" :disabled="!rows.length" @click="checked=rows.map(p => p.id)">全部选用</button><button class="btn btn-outline btn-sm" :disabled="!checked.length" @click="checked=[]">清空</button></div></div>
    <div class="context-list"><p v-if="data.pending.value" role="status">正在加载知识点…</p><RequestError v-else-if="data.error.value" :error="data.error.value"><button class="text-action" @click="load">重试</button></RequestError>
      <label v-for="p in rows.slice(0,limit)" :key="p.id"><input v-model="checked" type="checkbox" :value="p.id"/><span>{{ p.title }}<small>P{{ p.page }} · {{ p.category }}</small></span></label>
      <button v-if="rows.length>limit" class="btn btn-outline btn-sm" @click="limit+=20">显示更多</button>
      <p v-if="!rows.length && !data.pending.value && !data.error.value">暂无匹配的知识点</p></div>
    <button v-if="checked.length" class="btn btn-soft btn-sm" :disabled="locked" @click="apply">{{ fixedIds ? '以所选知识点开新对话' : '加入本次提问' }}</button>
    <p v-if="notice" role="status" class="document-status-note">{{ notice }}</p>
  </section>
</template>
