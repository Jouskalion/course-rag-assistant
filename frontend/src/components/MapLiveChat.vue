<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { assertConversation, listConversations, usesSelectedDocuments } from '../api/qa';
import type { Conversation, Document } from '../api/generated';
import { useDocumentRead } from '../composables/useDocumentRead';
import type { TopicEntry } from '../mindmap/study';
import { useQaWrites } from '../stores/qaWrites';
import ConversationChat from './ConversationChat.vue';
import RequestError from './RequestError.vue';

const props = defineProps<{ courseId: string; mapKey: string; entry: TopicEntry;
  documents: Document[]; sourceIds: string[] }>();
const writes = useQaWrites();
const owner = computed(() => JSON.stringify(['map', props.courseId, props.mapKey, props.entry.node.key, [...props.sourceIds].sort()]));
const write = computed(() => writes.conversations.get(owner.value));
const conversation = computed(() => write.value?.phase === 'done' ? write.value.value : null);
const names = computed(() => new Map(props.documents.map(doc => [doc.id, doc.file_name])));
const topic = computed(() => props.entry.node.title || '课程知识点');
const prefix = computed(() => '课程知识点「' + [...props.entry.parents.slice(-1), props.entry.node]
  .map(node => Array.from(node.title).slice(0, 100).join('')).join(' › ') + '」\n');
const question = ref('');
const length = computed(() => Array.from(prefix.value + question.value.trim()).length);
const recent = useDocumentRead<Conversation[]>();
const message = ref('');
watch(owner, () => { question.value = ''; message.value = ''; recent.reset(); });

function ask() {
  const text = question.value.trim();
  if (!text || length.value > 2000 || conversation.value || !props.sourceIds.length || props.sourceIds.length > 100 ||
    write.value?.phase === 'pending' || write.value?.phase === 'unknown') return;
  message.value = '';
  recent.reset();
  void writes.saveConversation(props.courseId, {
    kind: 'create', body: { knowledge_base_id: props.courseId, scope: 'selected', document_ids: [...props.sourceIds],
      title: Array.from('导图追问 · ' + topic.value).slice(0, 80).join('') },
    firstQuestion: prefix.value + text,
  }, owner.value);
}
function sameScope(chat: Conversation) {
  return chat.knowledge_base_id === props.courseId && usesSelectedDocuments(chat, props.sourceIds);
}
function review() {
  if (write.value?.phase !== 'unknown' || write.value.command.kind !== 'create') return;
  const title = write.value.command.body.title;
  void recent.load(async signal => {
    const result = await listConversations(props.courseId, 1, 100, signal);
    signal.throwIfAborted();
    result.items.forEach(chat => assertConversation(chat, props.courseId));
    return result.items.filter(chat => sameScope(chat) && chat.title === title);
  });
}
function useExisting(chat: Conversation) {
  const state = write.value;
  if (state?.phase !== 'unknown' || !sameScope(chat)) return;
  writes.conversations.set(owner.value, { phase: 'done', command: state.command, value: chat });
  if (state.command.kind === 'create' && !chat.active_turn_id) writes.drafts.set(chat.id, state.command.firstQuestion);
}
function missing(id: string) {
  if (conversation.value?.id !== id) return;
  writes.conversations.delete(owner.value);
  message.value = '这次会话已删除，可以重新提问。';
}
</script>

<template>
  <div class="map-live-chat">
    <ConversationChat v-if="conversation" :key="conversation.id" :course-id="courseId" :conversation-id="conversation.id"
      :document-names="names" :write-locked="false" :deleting="false" :refresh-version="0" embedded @missing="missing" />
    <template v-else>
      <p v-if="message" class="study-muted" role="status">{{ message }}</p>
      <p v-if="!sourceIds.length" class="study-muted">这个分支还没有可用于提问的课程资料。</p>
      <p v-else-if="sourceIds.length > 100" class="study-muted">这个主题关联超过 100 份资料，请选择范围更小的子主题。</p>
      <form v-else class="study-ask" @submit.prevent="ask">
        <label for="map-live-question">关于这个知识点，你想问什么？</label>
        <textarea id="map-live-question" v-model="question" rows="3" class="chat-input" placeholder="输入问题，由课程模型回答…"
          :readonly="write?.phase === 'pending' || write?.phase === 'unknown'" :aria-invalid="length > 2000"
          @keydown.ctrl.enter.prevent="!$event.isComposing && ask()" @keydown.meta.enter.prevent="!$event.isComposing && ask()" />
        <div class="study-ask-send"><small>关联 {{ sourceIds.length }} 份课程资料</small>
          <button class="button button--primary button--small" type="submit" :disabled="!question.trim() || length > 2000 || write?.phase === 'pending' || write?.phase === 'unknown'">
            {{ write?.phase === 'pending' ? '正在提交…' : '提问' }}</button></div>
        <p v-if="length > 2000" class="request-error">问题与知识点合计超过 2000 字，请缩短问题。</p>
      </form>
      <RequestError v-if="write?.phase === 'rejected' || write?.phase === 'unknown'" :error="write.error" />
      <template v-if="write?.phase === 'unknown'">
        <p class="study-muted">创建会话的结果待确认。可以先核对本课程最近的同名会话。</p>
        <button class="study-link" type="button" :disabled="recent.pending.value" @click="review">核对会话</button>
        <RequestError v-if="recent.error.value" :error="recent.error.value" />
        <template v-if="recent.data.value">
          <button v-for="chat in recent.data.value" :key="chat.id" class="study-link" type="button" @click="useExisting(chat)">
            继续 {{ chat.title }} · {{ new Date(chat.created_at).toLocaleString('zh-CN') }}</button>
          <button class="study-link" type="button" @click="writes.conversations.delete(owner); recent.reset()">已核对，重新提问</button>
        </template>
      </template>
    </template>
  </div>
</template>
