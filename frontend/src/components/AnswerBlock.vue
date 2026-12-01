<script setup lang="ts">
import { computed } from 'vue';
import type { Citation, Feedback, Turn } from '../api/generated';
import { isActiveTurn } from '../api/qa';
import TurnFeedback from './TurnFeedback.vue';
import UiIcon from './UiIcon.vue';

const props = defineProps<{ turn: Turn; feedback: Feedback | null; canRetry: boolean }>();
const emit = defineEmits<{ cite: [citation: Citation, openSource: boolean]; retry: []; feedback: [feedback: Feedback] }>();
const citations = computed(() => new Map(props.turn.citations.map(citation => [citation.citation_id, citation])));
const active = computed(() => isActiveTurn(props.turn.status));
const retryable = computed(() => (props.turn.status === 'failed' || props.turn.status === 'interrupted') && props.turn.error?.retryable);
const labels: Record<Turn['status'], string> = {
  queued: '已受理，等待处理', rewriting: '正在理解问题', retrieving: '正在检索课程资料',
  generating: '正在生成回答', validating: '正在核对回答与引用', answered: '已回答',
  insufficient_evidence: '资料依据不足', needs_clarification: '需要补充问题', failed: '问答失败', interrupted: '问答已中断',
};

function showCitation(id: number, openSource = false) {
  const citation = citations.value.get(id);
  if (citation) emit('cite', citation, openSource);
}
</script>

<template>
  <article class="chat-turn">
    <div class="chat-question">
      <p class="chat-message-label">{{ turn.retry_of_turn_id ? '重试问题' : '问题' }}</p>
      <p class="chat-message-text">{{ turn.question }}</p>
    </div>
    <div class="chat-answer">
      <template v-if="turn.status === 'answered'">
        <p class="chat-message-label"><UiIcon name="book" />回答</p>
        <div v-for="(block, index) in turn.answer_blocks" :key="index" class="chat-answer-block">
          <p class="chat-message-text">{{ block.text }}</p>
          <div v-if="block.citation_ids.length" class="button-group" aria-label="本段引用">
            <template v-for="id in block.citation_ids" :key="id">
              <span v-if="citations.has(id)" class="citation-chip">
                <button class="chat-citation-link" type="button" :title="citations.get(id)?.file_name"
                  :aria-label="`查看引用 ${id} 的摘录，${citations.get(id)?.file_name}`"
                  @click="showCitation(id)"><UiIcon name="document" />引用 {{ id }}</button>
                <button v-if="citations.get(id)?.source_available" class="citation-page" type="button"
                  :aria-label="`打开 ${citations.get(id)?.file_name} 原文第 ${citations.get(id)?.page_no} 页`"
                  @click="showCitation(id, true)">第 {{ citations.get(id)?.page_no }} 页<UiIcon name="chevron" /></button>
              </span>
            </template>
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
