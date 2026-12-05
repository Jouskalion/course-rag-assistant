<script setup lang="ts">
import { pageLabel } from '../api/sourceFormat';
import { computed, nextTick, ref } from 'vue';
import type { Citation, Feedback, Turn } from '../api/generated';
import { isActiveTurn } from '../api/qa';
import TurnFeedback from './TurnFeedback.vue';
import UiIcon from './UiIcon.vue';

const props = defineProps<{ turn: Turn; feedback: Feedback | null; canRetry: boolean; showModel?: boolean }>();
const emit = defineEmits<{ cite: [citation: Citation, openSource: boolean, trigger: HTMLElement]; retry: []; feedback: [feedback: Feedback] }>();
const citations = computed(() => new Map(props.turn.citations.map(citation => [citation.citation_id, citation])));
const active = computed(() => isActiveTurn(props.turn.status));
const copyState = ref<'idle' | 'copied' | 'manual'>('idle');
const copyField = ref<HTMLTextAreaElement | null>(null);
const answerText = computed(() => {
  const blocks = props.turn.answer_blocks.map(block => block.text + block.citation_ids.map(id => '[' + id + ']').join(''));
  const sources = props.turn.citations.map(source => `[${source.citation_id}] ${source.file_name}，${pageLabel(source.file_name, source.page_no)}`);
  return [...blocks, ...(sources.length ? ['引用来源\n' + sources.join('\n')] : [])].join('\n\n');
});

async function copyAnswer() {
  try {
    await navigator.clipboard.writeText(answerText.value);
    copyState.value = 'copied';
  } catch {
    copyState.value = 'manual';
    await nextTick();
    copyField.value?.focus();
    copyField.value?.select();
  }
}
const retryable = computed(() => (props.turn.status === 'failed' || props.turn.status === 'interrupted') && props.turn.error?.retryable);
const labels: Record<Turn['status'], string> = {
  queued: '已受理，等待处理', rewriting: '正在理解问题', retrieving: '正在检索课程资料',
  generating: '正在生成回答', validating: '正在核对回答与引用', answered: '已回答',
  insufficient_evidence: '资料依据不足', needs_clarification: '需要补充问题', failed: '问答失败', interrupted: '问答已中断',
};

function showCitation(id: number, event: MouseEvent, openSource = false) {
  const citation = citations.value.get(id);
  if (citation && event.currentTarget instanceof HTMLElement) emit('cite', citation, openSource, event.currentTarget);
}
</script>

<template>
  <article class="chat-turn">
    <div class="message-row from-user"><span class="avatar brand turn-avatar" aria-hidden="true">我</span>
      <div class="chat-question msg user">
        <p class="chat-message-label" :class="{ 'sr-only': !turn.retry_of_turn_id }">{{ turn.retry_of_turn_id ? '重试问题' : '问题' }}</p>
        <p class="chat-message-text">{{ turn.question }}</p>
      </div>
    </div>
    <div class="message-row from-ai"><span class="avatar ai turn-avatar" aria-hidden="true"><UiIcon name="sparkle" /></span>
      <div class="answer-content">
        <p class="answer-byline">知学伴 AI<span v-if="turn.status === 'answered'"> · 基于课件作答</span>
          <span v-if="showModel && turn.model_settings.actual_generation_model"> · {{ turn.model_settings.actual_generation_model }}</span></p>
        <div class="chat-answer msg ai">
          <template v-if="turn.status === 'answered'">
            <div v-for="(block, index) in turn.answer_blocks" :key="index" class="chat-answer-block">
              <p class="chat-message-text">{{ block.text }}</p>
              <div v-if="block.citation_ids.length" class="button-group" aria-label="本段引用">
                <template v-for="id in block.citation_ids" :key="id">
                  <span v-if="citations.has(id)" class="citation-chip">
                    <button class="chat-citation-link" type="button" :title="citations.get(id)?.file_name"
                      :aria-label="`查看引用 ${id} 的摘录，${citations.get(id)?.file_name}`"
                      @click="showCitation(id, $event)"><span>P{{ citations.get(id)!.page_no }}</span>
                      <span class="citation-filename sr-only">{{ citations.get(id)?.file_name }}</span></button>
                    <button v-if="citations.get(id)?.source_available" class="citation-page" type="button"
                      :aria-label="`打开 ${citations.get(id)?.file_name} 原文${pageLabel(citations.get(id)!.file_name, citations.get(id)!.page_no)}`"
                      @click="showCitation(id, $event, true)"><UiIcon name="chevron" /></button>
                  </span>
                </template>
              </div>
            </div>
            <div class="answer-tools">
              <button class="button button--small" type="button" @click="copyAnswer"><UiIcon name="copy" />复制回答</button>
              <span v-if="copyState === 'copied'" class="document-status-note" role="status">已复制回答和出处</span>
              <TurnFeedback :turn-id="turn.id" :conversation-id="turn.conversation_id" :feedback="feedback" @saved="emit('feedback', $event)" />
            </div>
            <div v-if="copyState === 'manual'" class="manual-copy">
              <label :for="`copy-${turn.id}`">请复制下方已选中的回答和出处</label>
              <textarea :id="`copy-${turn.id}`" ref="copyField" class="chat-input" :value="answerText" readonly rows="4" />
              <button type="button" class="text-action" @click="copyState = 'idle'">收起</button>
            </div>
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
      </div>
    </div>
  </article>
</template>
