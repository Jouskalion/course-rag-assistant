<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { Health } from '../api/generated';
import { request } from '../api/http';

const health = ref<Health | null>(null);
const pending = ref(true);
const errorMessage = ref('');
const visible = ref(false);
const kind = computed(() => (errorMessage.value || !health.value ? 'error' : 'ok'));
const message = computed(() => {
  if (errorMessage.value) return errorMessage.value;
  if (!health.value) return '后端状态无法读取。';
  return `后端已连接：${health.value.database_ready ? '数据库就绪' : '数据库未就绪'}，${health.value.model_configured ? '模型配置已填写' : '模型配置未填写'}`;
});
let requestAbort: AbortController | undefined;
let hideTimer: ReturnType<typeof setTimeout> | undefined;

function show(duration: number) {
  visible.value = true;
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = setTimeout(() => { visible.value = false; }, duration);
}

async function refresh() {
  requestAbort?.abort();
  const controller = new AbortController();
  requestAbort = controller;
  pending.value = true;
  errorMessage.value = '';
  try {
    const result = await request<Health>('/health', { signal: controller.signal });
    if (!controller.signal.aborted) {
      health.value = result;
      show(5000);
    }
  } catch (error) {
    if (!controller.signal.aborted) {
      health.value = null;
      errorMessage.value = error instanceof Error ? error.message : '无法读取后端状态。';
      show(12000);
    }
  } finally {
    if (!controller.signal.aborted) pending.value = false;
  }
}

onMounted(() => void refresh());
onUnmounted(() => {
  requestAbort?.abort();
  if (hideTimer) clearTimeout(hideTimer);
});
</script>

<template>
  <Transition name="health-toast">
    <div v-if="visible" class="health-toast" :data-kind="kind" role="status">
      <span class="health-toast-dot" aria-hidden="true"></span>
      <span class="health-toast-text">{{ message }}</span>
      <button class="health-toast-close" type="button" aria-label="关闭状态提示" @click="visible = false">×</button>
    </div>
  </Transition>
</template>
