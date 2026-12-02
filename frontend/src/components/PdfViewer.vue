<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { getDocumentPdf } from '../api/documents';
import RequestError from './RequestError.vue';
import UiIcon from './UiIcon.vue';
import { pdfRuns, type PageSurface } from '../study/region';

const props = defineProps<{ documentId: string; referencePage?: number; referenceLabel?: string }>();
const pageNumber = defineModel<number>('pageNumber', { default: 1 });
const canvasHost = ref<HTMLDivElement | null>(null);
const pdf = shallowRef<PDFDocumentProxy | null>(null);
const opening = ref(false);
const rendering = ref(false);
const openError = shallowRef<Error | null>(null);
const renderError = shallowRef<Error | null>(null);
const openAttempt = ref(0);
const renderAttempt = ref(0);
const zoomed = ref(false);
const pageDraft = ref<number | string>(1);
const displayedPage = computed(() => {
  const requested = Number.isInteger(pageNumber.value) ? pageNumber.value : 1;
  return Math.min(pdf.value?.numPages ?? 1, Math.max(1, requested));
});

watch(displayedPage, page => { pageDraft.value = page; }, { immediate: true });

function jumpToPage() {
  const target = Number(pageDraft.value);
  if (pdf.value && Number.isInteger(target) && target >= 1 && target <= pdf.value.numPages) pageNumber.value = target;
}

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

watch([pdf, displayedPage, canvasHost, zoomed, renderAttempt], async ([document, pageNo, host, enlarged], _previous, onCleanup) => {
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
    const scale = Math.min(1100 / base.width, 1800 / base.height) * (enlarged ? 1.5 : 1);
    const viewport = page.getViewport({ scale });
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
async function capture(): Promise<PageSurface | null> {
  const document = pdf.value, pageNo = displayedPage.value;
  const image = canvasHost.value?.querySelector('canvas');
  if (!document || !image || rendering.value || image.getAttribute('aria-label') !== 'PDF 第 ' + pageNo + ' 页') return null;
  const source = await document.getPage(pageNo);
  const runs = await pdfRuns(source).catch(() => []);
  return displayedPage.value === pageNo && document === pdf.value ? { image, page: pageNo, runs } : null;
}
defineExpose({capture});
</script>

<template>
  <div class="pdf-viewer">
    <p v-if="opening" class="document-status-note" role="status">正在读取完整 PDF…</p>
    <RequestError v-if="openError" :error="openError" unavailable-message="原 PDF 接口尚未实现（HTTP 501）。">
      <button type="button" class="button button--small" @click="openAttempt++">重新加载 PDF</button>
    </RequestError>
    <template v-if="pdf">
      <div class="reader-toolbar">
        <nav class="pdf-controls" aria-label="PDF 翻页">
          <button type="button" class="button button--small page-arrow" aria-label="上一页" title="上一页"
            :disabled="displayedPage <= 1" @click="pageNumber = displayedPage - 1"><UiIcon class="flip" name="chevron" /></button>
          <span class="page-position" aria-live="polite">第 {{ displayedPage }} / {{ pdf.numPages }} 页</span>
          <button type="button" class="button button--small page-arrow" aria-label="下一页" title="下一页"
            :disabled="displayedPage >= pdf.numPages" @click="pageNumber = displayedPage + 1"><UiIcon name="chevron" /></button>
        </nav>
        <form v-if="pdf.numPages > 1" class="pdf-page-jump" @submit.prevent="jumpToPage">
          <input v-model="pageDraft" type="number" min="1" :max="pdf.numPages" step="1" required inputmode="numeric" aria-label="跳转页码" />
          <button type="submit" class="button button--small">跳转</button>
        </form>
        <button class="button button--small" type="button" :aria-pressed="zoomed" @click="zoomed = !zoomed">放大阅读</button>
        <button v-if="referencePage && referencePage <= pdf.numPages" class="text-action" type="button" :disabled="displayedPage === referencePage"
          @click="pageNumber = referencePage">{{ referenceLabel }}（{{ referencePage }}）</button>
      </div>
      <RequestError v-if="renderError" :error="renderError">
        <button type="button" class="button button--small" @click="renderAttempt++">重新渲染本页</button>
      </RequestError>
      <div v-show="!renderError" class="reader-sheet">
        <p v-if="rendering" class="reader-loading" role="status">正在渲染第 {{ displayedPage }} 页…</p>
        <div ref="canvasHost" class="pdf-canvas" :class="{ 'is-zoomed': zoomed }" role="region" tabindex="0"
          aria-label="PDF 页面，可滚动阅读" :aria-busy="rendering"></div>
      </div>
    </template>
  </div>
</template>
