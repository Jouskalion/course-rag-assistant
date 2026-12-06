<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Feedback, Turn } from '../api/generated';
import { isActiveTurn } from '../api/qa';
import TurnFeedback from './TurnFeedback.vue';

const props = defineProps<{ turn: Turn; feedback: Feedback | null; canRetry: boolean }>();
const emit = defineEmits<{ retry: []; feedback: [feedback: Feedback] }>();
const citations = computed(() => new Map(props.turn.citations.map(citation => [citation.citation_id, citation])));
const active = computed(() => isActiveTurn(props.turn.status));
const retryable = computed(() => (props.turn.status === 'failed' || props.turn.status === 'interrupted') && props.turn.error?.retryable);
const labels: Record<Turn['status'], string> = {
  queued: '已受理，等待处理', rewriting: '正在理解问题', retrieving: '正在检索课程资料',
  generating: '正在生成回答', validating: '正在核对回答与引用', answered: '已回答',
  insufficient_evidence: '资料依据不足', needs_clarification: '需要补充问题', failed: '问答失败', interrupted: '问答已中断',
};

// 点击引用编号：在当前气泡内展开/收起对应引用片段，不再弹窗。
const expandedCitation = ref<number | null>(null);
const activeCitation = computed(() =>
  expandedCitation.value != null && citations.value.has(expandedCitation.value)
    ? citations.value.get(expandedCitation.value) ?? null : null);

function toggleCitation(id: number) {
  expandedCitation.value = expandedCitation.value === id ? null : id;
}

// 全部引用编号按出现顺序去重收集，统一放在回答末尾（不穿插在正文之间）。
const allCitationIds = computed(() => {
  const ids: number[] = [];
  for (const block of props.turn.answer_blocks ?? []) {
    for (const id of block.citation_ids ?? []) {
      if (citations.value.has(id) && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
});
</script>

<template>
  <article class="chat-turn">
    <!-- 聊天式气泡：问题靠右，回答靠左，不显示标签。 -->
    <div class="chat-bubble chat-bubble--question">
      <p class="chat-message-text">{{ turn.question }}</p>
    </div>
    <div class="chat-bubble chat-bubble--answer">
      <template v-if="turn.status === 'answered'">
        <div v-for="(block, index) in turn.answer_blocks" :key="index" class="chat-answer-block">
          <p class="chat-message-text">{{ block.text }}</p>
        </div>
        <!-- 引用编号统一放在回答末尾；点击在末尾的固定区域展开对应片段（带动画）。
             外面包一层稳定容器，避免 v-for 与 v-if 两个 fragment 相邻导致的补丁竞态。 -->
        <div class="chat-answer-citations">
          <div v-if="allCitationIds.length" class="chat-citation-row" aria-label="引用">
            <button v-for="id in allCitationIds" :key="id" class="chat-citation-link" type="button"
              :aria-expanded="expandedCitation === id"
              :aria-label="`引用 ${id}，${citations.get(id)?.file_name}，第 ${citations.get(id)?.page_no} 页`"
              @click="toggleCitation(id)">引用 {{ id }}</button>
          </div>
          <div class="chat-citation-collapse" :class="{ 'chat-citation-collapse--open': activeCitation != null }">
            <div class="chat-citation-inline" :aria-hidden="activeCitation == null">
              <p class="chat-citation-meta">{{ activeCitation?.file_name }} · P{{ activeCitation?.page_no }}</p>
              <p class="chat-citation-excerpt">{{ activeCitation?.excerpt }}</p>
            </div>
          </div>
        </div>
        <TurnFeedback :turn-id="turn.id" :conversation-id="turn.conversation_id" :feedback="feedback" @saved="emit('feedback', $event)" />
      </template>
      <p v-else-if="active" class="document-status-note" role="status">{{ labels[turn.status] }}…</p>
      <div v-else-if="turn.status === 'failed' || turn.status === 'interrupted'" class="request-error" role="status">
        <p><strong>{{ turn.error?.code === 'MODEL_NOT_CONFIGURED' ? '模型服务未配置' : labels[turn.status] }}</strong></p>
        <p v-if="turn.error?.message || turn.message">{{ turn.error?.message ?? turn.message }}</p>
        <button v-if="retryable" class="button button--small" type="button" :disabled="!canRetry" @click="emit('retry')">重试问答</button>
      </div>
      <div v-else class="chat-answer-note" role="status">
        <p><strong>{{ labels[turn.status] }}</strong></p>
        <p v-if="turn.message" class="chat-message-text">{{ turn.message }}</p>
      </div>
    </div>
  </article>
</template>
