<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Citation, Turn } from '../api/generated';
import UiIcon from './UiIcon.vue';
const props = defineProps<{ turn?: Turn }>();
const emit = defineEmits<{ open: [citation:Citation, trigger:HTMLElement] }>();
const show = ref(false);
const citations = computed(() => props.turn?.citations ?? []);
const pageCount = computed(() => new Set(citations.value.map(c => c.document_id+'/'+c.page_no)).size);
function open(c: Citation, event: MouseEvent) { if (event.currentTarget instanceof HTMLElement) emit('open',c,event.currentTarget); }
</script>
<template>
  <button class="rail-trigger btn btn-outline btn-sm" :aria-expanded="show" @click="show=!show"><UiIcon name="document"/>引用来源 {{ citations.length }}</button>
  <aside class="citation-rail" :class="{expanded:show}" aria-label="引用来源">
    <header class="block-heading"><h2>引用来源</h2><span class="tag tag-outline">{{ citations.length }} 条</span><button class="rail-close icon-btn" aria-label="关闭引用栏" @click="show=false"><UiIcon name="close"/></button></header>
    <p class="rail-hint">点击页码可查看课件原文</p>
    <div v-if="citations.length" class="rail-sources"><button v-for="c in citations" :key="c.citation_id" class="source-card" @click="open(c,$event)">
      <span class="tag tag-accent">P{{ c.page_no }}</span><strong>{{ c.file_name }}</strong><small>{{ c.excerpt }}</small></button></div>
    <p v-else class="rail-placeholder">回答引用的课件会显示在这里。</p>
    <section v-if="turn" class="rail-stats"><h3>本轮回答统计</h3><dl><dt>引用课件页</dt><dd>{{ pageCount }} 页</dd>
      <dt>响应耗时</dt><dd>{{ turn.timings.total_ms === null ? '—' : (turn.timings.total_ms/1000).toFixed(1)+' s' }}</dd>
      <dt>Token 用量</dt><dd>{{ turn.token_usage.total_tokens?.toLocaleString() ?? '—' }}</dd></dl></section>
  </aside>
</template>
