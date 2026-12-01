<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { getDocumentPage } from '../api/documents';
import type { DocumentPage } from '../api/generated';
import { useDocumentRead } from '../composables/useDocumentRead';
import RequestError from './RequestError.vue';

const props = defineProps<{ documentId: string; pageNo: number; excerpt: string; start?: number; end?: number }>();
const page = useDocumentRead<DocumentPage>();
const body = ref<HTMLElement | null>(null);
const mark = ref<HTMLElement | null>(null);

function read() {
  const { documentId, pageNo } = props;
  return page.load(async scope => {
    const result = await getDocumentPage(documentId, pageNo, AbortSignal.any([scope, AbortSignal.timeout(15_000)]));
    if (result.document_id !== documentId || result.page_no !== pageNo) throw new Error('返回的文字与当前资料页不一致。');
    return result;
  });
}
watch(() => [props.documentId, props.pageNo], read, { immediate: true });

const passage = computed(() => {
  const text = page.data.value?.text;
  const { excerpt, start, end } = props;
  if (!text || !excerpt) return null;
  if (start !== undefined && end !== undefined && start >= 0 && end > start) {
    // Retrieval offsets count Unicode code points. JS string offsets count UTF-16 code units.
    const points = Array.from(text);
    if (end <= points.length && points.slice(start, end).join('') === excerpt) {
      return { before: points.slice(0, start).join(''), quote: excerpt, after: points.slice(end).join('') };
    }
  }
  const index = text.indexOf(excerpt);
  if (index < 0 || text.indexOf(excerpt, index + 1) >= 0) return null;
  return { before: text.slice(0, index), quote: excerpt, after: text.slice(index + excerpt.length) };
});

watch(passage, async () => {
  await nextTick();
  if (body.value && mark.value) {
    body.value.scrollTop += mark.value.getBoundingClientRect().top - body.value.getBoundingClientRect().top - 40;
  }
});
</script>

<template>
  <section class="passage-context" :aria-label="`第 ${pageNo} 页文字`">
    <p v-if="page.pending.value" class="document-status-note" role="status">正在定位本页文字…</p>
    <RequestError v-else-if="page.error.value" :error="page.error.value">
      <button type="button" class="button button--small" @click="read">重新读取本页</button>
    </RequestError>
    <template v-else-if="page.data.value">
      <p class="passage-caption">{{ passage ? '已标出引用段落' : page.data.value.text ? '本页无法唯一定位这段摘录，可对照整页文字。' : '本页没有可显示的文字。' }}</p>
      <div v-if="page.data.value.text" ref="body" class="passage-text" tabindex="0" aria-label="该页提取文字">
        <p v-if="passage">{{ passage.before }}<mark ref="mark">{{ passage.quote }}</mark>{{ passage.after }}</p>
        <p v-else>{{ page.data.value.text }}</p>
      </div>
    </template>
  </section>
</template>
