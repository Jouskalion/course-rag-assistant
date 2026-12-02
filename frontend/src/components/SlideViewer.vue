<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Document } from '../api/generated';
import UiIcon from './UiIcon.vue';
import type { PageSurface } from '../study/region';

const props = defineProps<{ document: Document; referencePage?: number; referenceLabel?: string }>();
const page = defineModel<number>('pageNumber', { default: 1 });
const pages = computed(() => props.document.page_count ?? 0);
const draft = ref<number | string>(page.value);
const zoom = ref(false);
const picture = ref<HTMLImageElement>();
const attempt = ref(0);
const phase = ref<'loading' | 'done' | 'error'>('loading');
const docUrl = computed(() => '/api/v1/documents/' + encodeURIComponent(props.document.id));
const src = computed(() => docUrl.value + '/slides/' + page.value + '/image?attempt=' + attempt.value);
watch(src, () => { phase.value = 'loading'; draft.value = page.value; }, { immediate: true });
function jump() {
  const target = Number(draft.value);
  if (Number.isInteger(target) && target >= 1 && target <= pages.value) page.value = target;
}
async function capture(): Promise<PageSurface | null> {
  if (phase.value !== 'done' || !picture.value?.naturalWidth) return null;
  return {image: picture.value, page: page.value, runs: []};
}
defineExpose({capture});
</script>

<template>
  <div class="slide-viewer">
    <div class="reader-toolbar">
      <nav class="pdf-controls" aria-label="幻灯片翻页">
        <button class="button button--small page-arrow" aria-label="上一张" :disabled="page <= 1" @click="page--"><UiIcon name="chevron" class="flip" /></button>
        <span class="page-position" aria-live="polite">第 {{ page }} / {{ pages }} 张</span>
        <button class="button button--small page-arrow" aria-label="下一张" :disabled="page >= pages" @click="page++"><UiIcon name="chevron" /></button>
      </nav>
      <form v-if="pages > 1" class="pdf-page-jump" @submit.prevent="jump">
        <input v-model="draft" aria-label="幻灯片编号" type="number" min="1" :max="pages" required />
        <button class="button button--small">跳转</button>
      </form>
      <button class="text-action" :aria-pressed="zoom" @click="zoom = !zoom">{{ zoom ? '适合宽度' : '放大' }}</button>
      <button v-if="referencePage && page !== referencePage" class="text-action" @click="page = referencePage">{{ referenceLabel || '回到引用页' }}</button>
      <a class="text-action" :href="docUrl + '/file'" :download="document.file_name">下载原课件</a>
    </div>
    <p v-if="!pages">幻灯片尚未完成解析。</p>
    <template v-else>
      <p v-if="phase === 'loading'" role="status" class="document-status-note">正在读取幻灯片…</p>
      <div v-if="phase === 'error'" role="alert" class="request-error">暂时无法显示这张幻灯片。
        <button class="text-action" @click="attempt++">重新加载</button>
      </div>
      <div class="slide-sheet" :class="{ enlarged: zoom }" tabindex="0" aria-label="幻灯片预览">
        <img ref="picture" :key="src" :src="src" :alt="`${document.file_name} · 第 ${page} 张幻灯片`"
          @load="phase = 'done'" @error="phase = 'error'" />
      </div>
    </template>
  </div>
</template>
