<script setup lang="ts">
import { defineAsyncComponent, ref, watch } from 'vue';
import type { Document } from '../api/generated';
import { getDocument } from '../api/documents';
import { useDocumentRead } from '../composables/useDocumentRead';
import PdfViewer from './PdfViewer.vue';
import SlideViewer from './SlideViewer.vue';
import RequestError from './RequestError.vue';
import type {PageSurface} from '../study/region';
const RegionCapture = defineAsyncComponent(() => import('./RegionCapture.vue'));
const reader = ref<{capture: () => Promise<PageSurface | null>}>();
const capture = async () => await reader.value?.capture() ?? null;

const props = defineProps<{ documentId: string; known?: Document; referencePage?: number; referenceLabel?: string }>();
const page = defineModel<number>('pageNumber', { default: 1 });
const meta = useDocumentRead<Document>();
const retry = ref(0);
watch(() => [props.documentId, props.known, retry.value], () => {
  meta.reset();
  if (props.known?.id === props.documentId) { meta.data.value = props.known; return; }
  void meta.load(async signal => {
    const doc = await getDocument(props.documentId, signal);
    if (doc.id !== props.documentId) throw new Error('原文件与所选资料不一致。');
    return doc;
  });
}, { immediate: true });
</script>

<template>
  <p v-if="meta.pending.value" role="status">正在读取资料…</p>
  <RequestError v-else-if="meta.error.value" :error="meta.error.value">
    <button class="button button--small" @click="retry++">重新读取</button>
  </RequestError>
  <p v-else-if="meta.data.value && ['deleted', 'deleting'].includes(meta.data.value.status)" class="document-status-note" role="status">这份资料已被移除，无法打开原文件。</p>
  <template v-else-if="meta.data.value">
    <RegionCapture :key="documentId + '-region'" :doc="meta.data.value" :capture="capture"/>
    <PdfViewer ref="reader" v-if="meta.data.value.source_format === 'pdf' || !meta.data.value.source_format" :document-id="documentId"
      v-model:page-number="page" :reference-page="referencePage" :reference-label="referenceLabel" />
    <SlideViewer ref="reader" v-else :document="meta.data.value" v-model:page-number="page"
      :reference-page="referencePage" :reference-label="referenceLabel" />
  </template>
</template>
