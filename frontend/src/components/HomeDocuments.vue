<script setup lang="ts">
import { onMounted } from 'vue';
import { isCleaning, listDocuments } from '../api/documents';
import type { Document } from '../api/generated';
import { useDocumentRead } from '../composables/useDocumentRead';

const props = defineProps<{ courseId: string }>();
const shelf = useDocumentRead<Document[]>();
function load() {
  return shelf.load(async signal => {
    const result = await listDocuments(props.courseId, 1, 3, signal);
    if (result.items.some(doc => doc.knowledge_base_id !== props.courseId)) throw new Error('资料与当前课程不符。');
    return result.items.filter(doc => !isCleaning(doc));
  });
}
onMounted(load);
</script>

<template>
  <section class="shelf-panel" aria-labelledby="shelf-title">
    <header class="section-line"><h2 id="shelf-title">课程资料</h2><RouterLink to="/documents">管理资料</RouterLink></header>
    <p v-if="shelf.pending.value" class="home-hint" role="status">正在读取资料…</p>
    <p v-else-if="shelf.error.value" class="home-hint" role="alert">暂时无法读取资料。<button class="text-action" @click="load">重试</button></p>
    <ul v-else-if="shelf.data.value?.length" class="desk-files">
      <li v-for="doc in shelf.data.value" :key="doc.id">
        <RouterLink :to="{ path: '/documents', query: { course: courseId, document: doc.id } }">
          <span class="file-format" :class="{ pdf: doc.source_format === 'pdf' }" aria-hidden="true">{{ doc.source_format === 'pdf' ? 'PDF' : 'PPT' }}</span>
          <span class="file-copy"><strong>{{ doc.file_name }}</strong>
            <small>{{ doc.page_count ? doc.page_count + (doc.source_format === 'pdf' ? ' 页' : ' 张幻灯片') : '已上传' }}</small></span>
        </RouterLink>
      </li>
    </ul>
    <p v-else class="home-hint">这里会显示最近上传的资料。</p>
  </section>
</template>
