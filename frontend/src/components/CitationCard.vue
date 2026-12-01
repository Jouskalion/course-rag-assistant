<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue';
import type { Citation } from '../api/generated';
import { assertTurn, getTurn } from '../api/qa';
import { useDocumentRead } from '../composables/useDocumentRead';
import PdfViewer from './PdfViewer.vue';
import RequestError from './RequestError.vue';

const props = defineProps<{ turnId: string; conversationId: string; citation: Citation; openSource: boolean }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement | null>(null);
const citation = shallowRef(props.citation);
const validation = useDocumentRead<Citation>();
const showPdf = ref(false);
const page = ref(citation.value.page_no);

onMounted(() => {
  dialog.value?.showModal();
  if (props.openSource) void openPdf();
});

function dismiss() {
  dialog.value?.close();
  emit('close');
}

async function openPdf() {
  if (!citation.value.source_available || validation.pending.value) return;
  const loaded = await validation.load(async scope => {
    const signal = AbortSignal.any([scope, AbortSignal.timeout(15_000)]);
    const turn = await getTurn(props.turnId, signal);
    signal.throwIfAborted();
    assertTurn(turn, props.conversationId, props.turnId);
    const current = turn.citations.find(item => item.citation_id === props.citation.citation_id
      && item.document_id === props.citation.document_id && item.page_no === props.citation.page_no);
    if (!current) throw new Error('当前回答已无法核对这条引用。');
    return current;
  });
  if (!loaded || !validation.data.value) return;
  citation.value = validation.data.value;
  page.value = citation.value.page_no;
  showPdf.value = citation.value.source_available;
}
</script>

<template>
  <dialog ref="dialog" class="course-dialog chat-citation-dialog" aria-labelledby="chat-citation-heading" @cancel.prevent="dismiss">
    <div class="chat-citation-content">
      <div class="chat-history-heading reader-heading">
        <h2 id="chat-citation-heading">引用 {{ citation.citation_id }}</h2>
        <button class="button button--small" type="button" autofocus @click="dismiss">关闭</button>
      </div>
      <p class="chat-citation-name">{{ citation.file_name }} · 第 {{ citation.page_no }} 页</p>
      <details v-if="showPdf" class="source-excerpt">
        <summary>查看引用摘录</summary>
        <blockquote class="chat-excerpt chat-message-text">{{ citation.excerpt }}</blockquote>
      </details>
      <blockquote v-else class="chat-excerpt chat-message-text">{{ citation.excerpt }}</blockquote>
      <p v-if="!citation.source_available" class="document-status-note">原文件当前不可打开，历史摘录仍可查看。</p>
      <RequestError v-if="validation.error.value" :error="validation.error.value" />
      <div v-if="citation.source_available" class="button-group">
        <button v-if="!showPdf" class="button button--small button--primary" type="button" :disabled="validation.pending.value" @click="openPdf">
          {{ validation.pending.value ? '正在核对原文件…' : '查看 PDF 原文' }}
        </button>
        <button v-else class="button button--small" type="button" @click="showPdf = false">收起原文</button>
      </div>
      <PdfViewer v-if="showPdf" v-model:page-number="page" :document-id="citation.document_id"
        :reference-page="citation.page_no" reference-label="回到引用页" />
    </div>
  </dialog>
</template>
