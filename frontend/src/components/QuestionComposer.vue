<script setup lang="ts">
import { computed, ref } from 'vue';
import UiIcon from './UiIcon.vue';

const props = defineProps<{ enabled: boolean; locked: boolean; suggestions?: boolean; status?: string }>();
const question = defineModel<string>({ required: true });
const emit = defineEmits<{ send: [] }>();
const input = ref<HTMLTextAreaElement | null>(null);
const length = computed(() => Array.from(question.value.trim()).length);
const canSend = computed(() => props.enabled && !props.locked && length.value > 0 && length.value <= 2000);
const starters = [
  { label: '梳理知识点', text: '请梳理所选资料中的核心知识点，并给出每个知识点的出处。' },
  { label: '举例解释', text: '请从所选资料中挑一个重要概念，用一个具体例子解释，并标出依据。' },
  { label: '出复习题', text: '请根据所选资料出三道复习题，把参考答案和依据页码放在题目后面。' },
];

function suggest(text: string) {
  question.value = text;
  input.value?.focus();
}

function send() {
  if (canSend.value) emit('send');
}

function handleKey(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.isComposing || event.keyCode === 229 || event.repeat) return;
  event.preventDefault();
  send();
}

defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <form class="chat-composer" @submit.prevent="send">
    <slot />
    <div v-if="suggestions && !question && !locked" class="question-starters" aria-label="问题建议">
      <button v-for="starter in starters" :key="starter.label" class="starter-button" type="button"
        @click="suggest(starter.text)">{{ starter.label }}</button>
    </div>
    <div class="composer-input">
      <label for="chat-question">你的问题</label>
      <textarea id="chat-question" ref="input" v-model="question" rows="3" placeholder="想了解这份资料里的什么内容？"
        :readonly="locked" :aria-invalid="length > 2000" aria-describedby="chat-question-length chat-shortcut"
        @keydown="handleKey" />
      <div class="chat-composer-actions">
        <span id="chat-question-length" class="document-status-note" :class="{ 'field-error': length > 2000 }">{{ length }} / 2000</span>
        <span id="chat-shortcut" class="keyboard-hint">Enter 发送 / Shift + Enter 换行</span>
        <button class="button button--primary" type="submit" :disabled="!canSend"><UiIcon name="send" />发送问题</button>
      </div>
    </div>
    <p v-if="status" class="document-status-note" role="status">{{ status }}</p>
  </form>
</template>
