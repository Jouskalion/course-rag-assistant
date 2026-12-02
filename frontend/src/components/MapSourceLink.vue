<script setup lang="ts">
import type { MapSource } from '../api/generated';
import { isSlideName, pageLabel } from '../api/sourceFormat';
import UiIcon from './UiIcon.vue';

defineProps<{ source: MapSource }>();
defineEmits<{ open: [source: MapSource] }>();
</script>

<template>
  <button type="button" class="map-source-link" @click="$emit('open', source)">
    <UiIcon :name="isSlideName(source.file_name) ? 'slides' : 'document'" />
    <span>{{ source.file_name }}</span><strong>{{ pageLabel(source.file_name, source.page_no) }}</strong>
  </button>
</template>
