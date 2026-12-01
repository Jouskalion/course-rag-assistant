<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Document } from '../api/generated';
import UiIcon from './UiIcon.vue';

const props = defineProps<{ documents: Document[]; disabled: boolean; limit: number }>();
// null follows the ready documents at creation time. An empty explicit selection must stay empty.
const sourceIds = defineModel<string[] | null>({ required: true });
const search = ref('');
const selected = computed(() => new Set(sourceIds.value));
const included = computed(() => props.documents.filter(doc => selected.value.has(doc.id)));
const filtered = computed(() => {
  const term = search.value.trim().toLocaleLowerCase();
  return props.documents.filter(doc => doc.file_name.toLocaleLowerCase().includes(term));
});
const summary = computed(() => {
  if (sourceIds.value === null) return '全部可用资料 · ' + props.documents.length + ' 份';
  if (included.value.length === 1) return included.value[0].file_name;
  return '已选 ' + included.value.length + ' 份资料';
});

function toggle(id: string) {
  if (props.disabled || sourceIds.value === null) return;
  if (selected.value.has(id)) sourceIds.value = sourceIds.value.filter(item => item !== id);
  else if (included.value.length < props.limit) sourceIds.value = [...included.value.map(doc => doc.id), id];
}
</script>

<template>
  <details class="source-picker">
    <summary><UiIcon name="files" /><span>提问资料</span><strong>{{ summary }}</strong><UiIcon name="down" /></summary>
    <fieldset class="source-options" :disabled="disabled">
      <legend class="sr-only">本次新会话使用的资料</legend>
      <div class="source-modes">
        <label><input type="radio" name="new-chat-scope" :checked="sourceIds === null" @change="sourceIds = null">全部可用资料</label>
        <label><input type="radio" name="new-chat-scope" :checked="sourceIds !== null" @change="sourceIds = []">自选资料</label>
      </div>
      <template v-if="sourceIds !== null">
        <input v-model="search" type="search" class="chat-input" aria-label="搜索资料名称" placeholder="搜索文件名" />
        <ul v-if="filtered.length" class="source-options-list">
          <li v-for="doc in filtered" :key="doc.id"><label class="chat-choice">
            <input type="checkbox" :checked="selected.has(doc.id)" :disabled="!selected.has(doc.id) && included.length >= limit"
              @change="toggle(doc.id)"><span>{{ doc.file_name }}</span>
          </label></li>
        </ul>
        <p v-else class="document-status-note">没有匹配的资料。</p>
        <p class="document-status-note">已选 {{ included.length }} 份，最多 {{ limit }} 份。</p>
      </template>
      <ul v-else class="source-options-list source-name-list">
        <li v-for="doc in documents" :key="doc.id"><UiIcon name="document" />{{ doc.file_name }}</li>
      </ul>
      <p class="document-status-note">会话建立后使用这组资料。想换资料时，可以另开会话。</p>
    </fieldset>
  </details>
</template>
