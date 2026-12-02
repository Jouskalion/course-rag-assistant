<script setup lang="ts">
import { nextTick, ref } from 'vue';
import type { Document, MapSource } from '../api/generated';
import { pageLabel } from '../api/sourceFormat';
import OriginalViewer from './OriginalViewer.vue';
const props = defineProps<{courseId:string;documents:Document[]}>();
const dialog=ref<HTMLDialogElement>(), selected=ref<MapSource>(), page=ref(1);
const doc=ref<Document>(); const trigger=ref<HTMLElement>();
async function open(source:MapSource) {
  trigger.value=document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  doc.value=props.documents.find(d=>d.id===source.document_id && d.knowledge_base_id===props.courseId);
  selected.value=source; page.value=source.page_no; await nextTick(); dialog.value?.showModal();
}
function close() { dialog.value?.close(); }
defineExpose({open});
</script>
<template>
  <dialog ref="dialog" class="course-dialog chat-citation-dialog" @close="selected=undefined;trigger?.focus()">
    <template v-if="selected"><div class="reader-heading"><div><small>{{ pageLabel(selected.file_name,selected.page_no) }}</small><h2>{{ selected.file_name }}</h2></div>
      <button class="button button--small" autofocus @click="close">返回学习记录</button></div>
      <OriginalViewer v-if="doc" :key="doc.id" :document-id="doc.id" :known="doc" v-model:page-number="page" :reference-page="selected.page_no" reference-label="回到出处"/>
      <p v-else class="document-status-note">这份原件已不在当前课程中。记录中仍保留了当时的原文摘录。</p>
    </template>
  </dialog>
</template>
