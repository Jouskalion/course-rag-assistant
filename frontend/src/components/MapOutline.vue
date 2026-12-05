<script setup lang="ts">
import type { ReviewTopic } from '../mindmap/topics';
defineProps<{ node: ReviewTopic; active: number; depth?: number }>();
const emit=defineEmits<{ locate:[topic:ReviewTopic] }>();
</script>
<template>
  <li><details v-if="node.children.length" :open="(depth ?? 0)<2">
    <summary><button type="button" :aria-pressed="node.key===active" @click.prevent="emit('locate',node)">{{ node.title }}</button><small>{{ node.children.length }}</small></summary>
    <ul><MapOutline v-for="child in node.children" :key="child.key" :node="child" :active="active" :depth="(depth ?? 0)+1" @locate="emit('locate',$event)" /></ul>
  </details><button v-else class="outline-leaf" type="button" :aria-pressed="node.key===active" @click="emit('locate',node)">{{ node.title }}</button></li>
</template>
