<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { Health } from '../api/generated';
import { request } from '../api/http';
import UiIcon from './UiIcon.vue';

const health = ref<Health | null>(null);
const pending = ref(true);
const errorMessage = ref('');
const label = computed(() => {
  if (pending.value) return '正在检查后端';
  return health.value ? '后端已连接' : '后端状态无法确认';
});
let healthRequest: AbortController | undefined;

async function refresh() {
  healthRequest?.abort();
  const controller = new AbortController();
  healthRequest = controller;
  pending.value = true;
  errorMessage.value = '';
  try {
    const result = await request<Health>('/health', { signal: controller.signal });
    if (!controller.signal.aborted) health.value = result;
  } catch (error) {
    if (!controller.signal.aborted) {
      health.value = null;
      errorMessage.value = error instanceof Error ? error.message : '无法读取后端状态。';
    }
  } finally {
    if (!controller.signal.aborted) pending.value = false;
  }
}

onMounted(() => void refresh());
onUnmounted(() => healthRequest?.abort());
</script>

<template>
  <details class="health-panel">
    <summary>
      <span class="health-indicator" :data-state="pending ? 'pending' : health?.database_ready ? 'ready' : 'attention'"
        aria-hidden="true"></span>
      <span aria-live="polite">{{ label }}</span>
      <UiIcon name="down" />
    </summary>
    <div class="health-details" aria-live="polite">
      <template v-if="health && !pending">
        <p>{{ health.database_ready ? '数据库已就绪' : '数据库尚未就绪' }}</p>
        <p>{{ health.model_configured ? '问答和向量模型配置已填写' : '请检查问答和向量模型配置' }}</p>
      </template>
      <p v-if="errorMessage">{{ errorMessage }}</p>
      <button class="health-refresh" type="button" :disabled="pending" @click="refresh">
        <UiIcon name="refresh" />刷新状态
      </button>
    </div>
  </details>
</template>
