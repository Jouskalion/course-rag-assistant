<script setup lang="ts">
import { onMounted, onScopeDispose, ref, shallowRef } from 'vue';
import type { Citation } from '../api/generated';
import { assertTurn, getTurn } from '../api/qa';
import { useDocumentRead } from '../composables/useDocumentRead';
import OriginalViewer from './OriginalViewer.vue';
import { pageLabel, sourceLabel } from '../api/sourceFormat';
import RequestError from './RequestError.vue';
import SourcePassage from './SourcePassage.vue';
import UiIcon from './UiIcon.vue';

const props = defineProps<{ turnId: string; conversationId: string; citation: Citation; openSource: boolean }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement | null>(null);
const citation = shallowRef(props.citation);
const validation = useDocumentRead<Citation>();
const mode = ref<'excerpt' | 'text' | 'original'>('excerpt');
const page = ref(citation.value.page_no);
const breakpoint = window.matchMedia('(min-width: 72rem)');
const docked = ref(breakpoint.matches);

function positionReader() {
  const reader = dialog.value;
  if (!reader) return;
  docked.value = breakpoint.matches;
  if (reader.open && reader.matches(':modal') === !docked.value) return;
  if (reader.open) reader.close();
  if (docked.value) reader.show();
  else reader.showModal();
}

function handleEscape(event: KeyboardEvent) {
  if (event.key === 'Escape' && !event.defaultPrevented && docked.value && !document.querySelector('dialog:modal')) {
    event.preventDefault();
    dismiss();
  }
}

onMounted(() => {
  positionReader();
  breakpoint.addEventListener('change', positionReader);
  window.addEventListener('keydown', handleEscape);
  if (props.openSource) void openSource('original');
});
onScopeDispose(() => {
  breakpoint.removeEventListener('change', positionReader);
  window.removeEventListener('keydown', handleEscape);
});

function dismiss() {
  dialog.value?.close();
  emit('close');
}

async function openSource(next: 'original' | 'text') {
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
  mode.value = citation.value.source_available ? next : 'excerpt';
}
</script>

<template>
  <dialog ref="dialog" class="course-dialog chat-citation-dialog citation-reader" :class="{ 'is-docked': docked }"
    :aria-modal="!docked" aria-labelledby="chat-citation-heading" @cancel.prevent="dismiss">
    <div class="chat-citation-content">
      <div class="chat-history-heading reader-heading">
        <h2 id="chat-citation-heading"><UiIcon name="book" />引用 {{ citation.citation_id }}</h2>
        <button class="button button--small" type="button" autofocus @click="dismiss">返回问答</button>
      </div>
      <p class="chat-citation-name">{{ citation.file_name }} · {{ pageLabel(citation.file_name, citation.page_no) }}</p>
      <details v-if="mode !== 'excerpt'" class="source-excerpt">
        <summary>查看引用摘录</summary>
        <blockquote class="chat-excerpt chat-message-text">{{ citation.excerpt }}</blockquote>
      </details>
      <blockquote v-else class="chat-excerpt chat-message-text">{{ citation.excerpt }}</blockquote>
      <p v-if="!citation.source_available" class="document-status-note">原文件当前不可打开，历史摘录仍可查看。</p>
      <RequestError v-if="validation.error.value" :error="validation.error.value" />
      <div v-if="citation.source_available" class="reader-modes" role="group" aria-label="阅读方式">
        <button type="button" :aria-pressed="mode === 'excerpt'" :disabled="validation.pending.value" @click="mode = 'excerpt'">引用摘录</button>
        <button type="button" :aria-pressed="mode === 'text'" :disabled="validation.pending.value" @click="openSource('text')">页内定位</button>
        <button type="button" :aria-pressed="mode === 'original'" :disabled="validation.pending.value" @click="openSource('original')">{{ sourceLabel(citation.file_name) }}</button>
      </div>
      <p v-if="validation.pending.value" class="document-status-note" role="status">正在核对原文件…</p>
      <SourcePassage v-if="mode === 'text'" :document-id="citation.document_id" :page-no="citation.page_no" :excerpt="citation.excerpt" />
      <OriginalViewer v-if="mode === 'original'" v-model:page-number="page" :document-id="citation.document_id"
        :reference-page="citation.page_no" reference-label="回到引用页" />
    </div>
  </dialog>
</template>
