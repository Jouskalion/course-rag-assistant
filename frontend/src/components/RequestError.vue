<script setup lang="ts">
import { computed } from 'vue';
import { ApiFailure } from '../api/http';

const props = defineProps<{ error: Error; unavailableMessage?: string }>();
const apiError = computed(() => props.error instanceof ApiFailure ? props.error : null);
const message = computed(() => {
  if (apiError.value?.status === 501) {
    return props.unavailableMessage ?? '此接口尚未实现。';
  }
  return props.error.message;
});
</script>

<template>
  <div class="request-error" role="alert">
    <p>{{ message }}</p>
    <ul v-if="apiError?.payload?.error.details.length">
      <li v-for="(detail, index) in apiError.payload.error.details" :key="index">
        {{ detail.field }} · {{ detail.message }}
      </li>
    </ul>
    <small v-if="apiError?.payload?.request_id">请求编号 {{ apiError.payload.request_id }}</small>
    <slot />
  </div>
</template>
