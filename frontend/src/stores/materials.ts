import { computed, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { listAllDocuments } from '../api/documents';
import type { Document } from '../api/generated';
import { isImporting } from '../composables/useImportProgress';

export const useMaterials = defineStore('course-materials', () => {
  const courseId = ref<string | null>(null);
  const documents = shallowRef<Document[]>([]);
  const pending = ref(false);
  const error = shallowRef<Error | null>(null);
  const importing = computed(() => documents.value.filter(isImporting));
  const published = computed(() => documents.value.filter(doc => doc.status === 'ready'));
  const bytes = computed(() => documents.value.reduce((sum, doc) => sum + doc.file_size_bytes, 0));
  let request: AbortController | undefined;

  async function refresh(id = courseId.value) {
    request?.abort();
    if (id !== courseId.value) documents.value = [];
    courseId.value = id;
    error.value = null;
    pending.value = !!id;
    if (!id) return;
    const controller = new AbortController();
    request = controller;
    try {
      const result = await listAllDocuments(id, AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]));
      if (!controller.signal.aborted) documents.value = result.filter(doc => doc.status !== 'deleted');
    } catch (cause) {
      if (!controller.signal.aborted) error.value = cause instanceof Error ? cause : new Error('无法读取课程资料。');
    } finally {
      if (!controller.signal.aborted) pending.value = false;
    }
  }
  return { courseId, documents, published, importing, bytes, pending, error, refresh };
});

export function sizeLabel(bytes: number) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KiB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MiB';
}
