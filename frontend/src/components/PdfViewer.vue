<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { getDocumentPdf } from '../api/documents';
import RequestError from './RequestError.vue';

const props = defineProps<{ documentId: string }>();
const pageNumber = defineModel<number>('pageNumber', { default: 1 });
const canvasHost = ref<HTMLDivElement | null>(null);
const pdf = shallowRef<PDFDocumentProxy | null>(null);
const opening = ref(false);
const rendering = ref(false);
const openError = shallowRef<Error | null>(null);
const renderError = shallowRef<Error | null>(null);
const openAttempt = ref(0);
const renderAttempt = ref(0);
const displayedPage = computed(() => {
  const requested = Number.isInteger(pageNumber.value) ? pageNumber.value : 1;
  return Math.min(pdf.value?.numPages ?? 1, Math.max(1, requested));
});

watch([() => props.documentId, openAttempt], async ([id], _previous, onCleanup) => {
  const controller = new AbortController();
  let loadingTask: PDFDocumentLoadingTask | undefined;
  onCleanup(() => {
    controller.abort();
    if (loadingTask) void loadingTask.destroy().catch(() => {});
  });

  pdf.value = null;
  openError.value = null;
  opening.value = true;
  try {
    const [data, pdfjs] = await Promise.all([getDocumentPdf(id, controller.signal), import('pdfjs-dist')]);
    if (controller.signal.aborted) return;
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    loadingTask = pdfjs.getDocument({
      data,
      cMapUrl: `${import.meta.env.BASE_URL}assets/pdf-cmaps/`,
      cMapPacked: true,
      disableRange: true,
      disableStream: true,
    });
    const document = await loadingTask.promise;
    if (controller.signal.aborted) return;
    pdf.value = document;
  } catch (error) {
    if (!controller.signal.aborted) {
      openError.value = error instanceof Error ? error : new Error('无法打开原 PDF。');
      if (loadingTask) void loadingTask.destroy().catch(() => {});
      loadingTask = undefined;
    }
  } finally {
    if (!controller.signal.aborted) opening.value = false;
  }
}, { immediate: true });

watch([pdf, displayedPage, canvasHost, renderAttempt], async ([document, pageNo, host], _previous, onCleanup) => {
  let stale = false;
  let task: RenderTask | undefined;
  onCleanup(() => {
    stale = true;
    task?.cancel();
  });
  host?.replaceChildren();
  renderError.value = null;
  rendering.value = !!document && !!host;
  if (!document || !host) return;
  if (pageNumber.value !== pageNo) pageNumber.value = pageNo;

  try {
    const page = await document.getPage(pageNo);
    if (stale) return;
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(1100 / base.width, 1800 / base.height) });
    const canvas = host.ownerDocument.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `PDF 第 ${pageNo} 页`);
    try {
      task = page.render({ canvas, viewport });
      await task.promise;
      if (!stale) host.replaceChildren(canvas);
    } finally {
      page.cleanup();
    }
  } catch (error) {
    if (!stale) renderError.value = error instanceof Error ? error : new Error('无法渲染这一页。');
  } finally {
    if (!stale) rendering.value = false;
  }
}, { flush: 'post' });
</script>

<template>
  <div class="pdf-viewer">
    <p v-if="opening" class="document-status-note" role="status">正在读取完整 PDF…</p>
    <RequestError v-if="openError" :error="openError" unavailable-message="原 PDF 接口尚未实现（HTTP 501）。">
      <button type="button" class="button button--small" @click="openAttempt++">重新加载 PDF</button>
    </RequestError>
    <template v-if="pdf">
      <nav class="pdf-controls" aria-label="PDF 翻页">
        <button type="button" class="button button--small" :disabled="displayedPage <= 1"
          @click="pageNumber = displayedPage - 1">上一页</button>
        <span>第 {{ displayedPage }} / {{ pdf.numPages }} 页</span>
        <button type="button" class="button button--small" :disabled="displayedPage >= pdf.numPages"
          @click="pageNumber = displayedPage + 1">下一页</button>
      </nav>
      <p v-if="rendering" class="document-status-note" role="status">正在渲染第 {{ displayedPage }} 页…</p>
      <RequestError v-if="renderError" :error="renderError">
        <button type="button" class="button button--small" @click="renderAttempt++">重新渲染本页</button>
      </RequestError>
      <div ref="canvasHost" class="pdf-canvas"></div>
    </template>
  </div>
</template>
