<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue';
import type { Feedback, FeedbackWrite } from '../api/generated';
import { qaTimeKey } from '../api/qa';
import { sameFeedback, useQaWrites } from '../stores/qaWrites';
import RequestError from './RequestError.vue';

const props = defineProps<{ turnId: string; conversationId: string; feedback: Feedback | null }>();
const emit = defineEmits<{ saved: [feedback: Feedback] }>();
const writes = useQaWrites();
const open = ref(false);
const dialog = ref<HTMLDialogElement | null>(null);
const rating = ref<FeedbackWrite['rating'] | ''>('');
const reason = ref<NonNullable<FeedbackWrite['reason']> | ''>('');
const comment = ref('');
const length = computed(() => Array.from(comment.value).length);
const write = computed(() => {
  const value = writes.feedbackWrites.get(props.turnId);
  return value?.command.conversationId === props.conversationId ? value : undefined;
});
const pending = computed(() => write.value?.phase === 'pending' || write.value?.phase === 'checking');
const uncertain = computed(() => write.value?.phase === 'unknown' || write.value?.phase === 'unconfirmed');
const locked = computed(() => pending.value || uncertain.value);
const actual = computed(() => {
  const result = write.value;
  const saved = result?.phase === 'done' ? result.value
    : result?.phase === 'unconfirmed' ? result.observed ?? result.command.before : result?.command.before;
  return saved && (!props.feedback || qaTimeKey(saved.updated_at) >= qaTimeKey(props.feedback.updated_at)) ? saved : props.feedback;
});
const draft = computed<FeedbackWrite | null>(() => rating.value
  ? { rating: rating.value, reason: reason.value || null, comment: comment.value } : null);
const canSave = computed(() => !locked.value && draft.value && length.value <= 1000 && !sameFeedback(actual.value, draft.value));
const REASON_LABELS: Record<NonNullable<FeedbackWrite['reason']>, string> = {
  helpful: '有帮助', incorrect: '内容有误', unsupported: '缺少依据', missing_information: '信息不完整', other: '其他',
};
const reasons = REASON_LABELS;
// “有帮助”与上面的单选项意思重复，已合并掉，只保留剩下的原因勾选项。
const reasonOptions = (['incorrect', 'unsupported', 'missing_information', 'other'] as const).map(value => ({
  value, label: REASON_LABELS[value],
}));

function toggleReason(value: NonNullable<FeedbackWrite['reason']>, event: Event) {
  const input = event.target as HTMLInputElement;
  // 接口的 reason 是单值：勾选一项即选中该项，再点取消勾选则清空。
  if (input.checked) reason.value = value;
  else if (reason.value === value) reason.value = '';
}
let disposed = false;
onScopeDispose(() => { disposed = true; });

function setDraft(value: FeedbackWrite | null) {
  rating.value = value?.rating ?? '';
  reason.value = value?.reason ?? '';
  comment.value = value?.comment ?? '';
  open.value = true;
  void nextTick(() => {
    if (open.value && !dialog.value?.open) dialog.value?.showModal();
  });
}

watch(write, result => {
  if (result?.phase === 'done') {
    emit('saved', result.value);
    dialog.value?.close();
    open.value = false;
  } else if (result?.phase === 'unconfirmed' && result.observed) {
    emit('saved', result.observed);
  }
}, { immediate: true });

function edit() {
  if (locked.value) return;
  if (write.value?.phase === 'rejected') writes.feedbackWrites.delete(props.turnId);
  setDraft(actual.value);
}

function save() {
  if (canSave.value && draft.value) void writes.saveFeedback(props.turnId, {
    conversationId: props.conversationId, before: actual.value, body: draft.value,
  });
}

async function continueEditing() {
  if (write.value?.phase !== 'unconfirmed' || write.value.observed === undefined) return;
  const value = actual.value;
  if (await writes.acknowledgeFeedback(props.turnId, props.conversationId) && !disposed) setDraft(value);
}
</script>

<template>
  <div class="chat-feedback">
    <div v-if="actual" class="chat-feedback-summary" role="status">
      <p>已读取的共享反馈 · {{ actual.rating === 'up' ? '有帮助' : '未解决问题' }}<template v-if="actual.reason"> · {{ reasons[actual.reason] }}</template></p>
      <p v-if="actual.comment" class="chat-message-text">{{ actual.comment }}</p>
    </div>
    <p v-if="pending && !open" class="document-status-note" role="status">{{ write?.phase === 'checking' ? '正在核对反馈写入结果…' : '正在保存反馈…' }}</p>
    <RequestError v-else-if="(write?.phase === 'unknown' || write?.phase === 'unconfirmed') && !open" :error="write.error">
      <p>{{ write.phase === 'unknown' ? '保存结果未知，请先核对共享反馈。' : '原请求仍可能生效。若继续编辑，请先确认当前读到的反馈。' }}</p>
      <div class="button-group">
        <button class="button button--small" type="button" @click="writes.checkFeedback(turnId, conversationId)">核对反馈</button>
        <button v-if="write.phase === 'unconfirmed' && write.observed !== undefined" class="button button--small" type="button"
          @click="continueEditing">确认当前值并继续编辑</button>
      </div>
    </RequestError>
    <button v-else-if="!open" class="button button--small" type="button" @click="edit">{{ actual ? '修改反馈' : '评价' }}</button>
    <!-- 评价弹窗：小圆角矩形（与新建会话弹窗同款），× 右上角、底部 ✔ 保存。 -->
    <dialog v-else ref="dialog" class="course-dialog course-dialog--rect" aria-labelledby="feedback-dialog-heading"
      @close="open = false" @cancel="locked && $event.preventDefault()">
      <form class="chat-feedback-form" @submit.prevent="save" novalidate>
        <button type="button" class="dialog-close" aria-label="关闭" :disabled="locked"
          @click="dialog?.close()"><span aria-hidden="true">×</span></button>
        <div class="dialog-fields">
          <h2 id="feedback-dialog-heading">反馈</h2>
          <div class="chat-scope-choices">
            <label class="chat-choice"><input v-model="rating" type="radio" value="up" :name="`rating-${turnId}`">有帮助</label>
            <label class="chat-choice"><input v-model="rating" type="radio" value="down" :name="`rating-${turnId}`">未解决问题</label>
          </div>
          <label>原因（可选）</label>
          <div class="chat-scope-choices">
            <label v-for="option in reasonOptions" :key="option.value" class="chat-choice">
              <input type="checkbox" :checked="reason === option.value" @change="toggleReason(option.value, $event)">{{ option.label }}
            </label>
          </div>
          <label :for="`comment-${turnId}`">补充说明</label>
          <textarea :id="`comment-${turnId}`" v-model="comment" class="chat-input" rows="3"
            :aria-invalid="length > 1000" />
          <RequestError v-if="write?.phase === 'rejected'" :error="write.error" unavailable-message="回答反馈接口尚未实现（HTTP 501）。" />
          <p v-if="pending" class="document-status-note" role="status">{{ write?.phase === 'checking' ? '正在核对反馈写入结果…' : '正在保存反馈…' }}</p>
        </div>
        <button type="submit" class="dialog-rect-submit" :disabled="!canSave" aria-label="保存反馈">
          <span aria-hidden="true">✔</span>
        </button>
        <!-- 补充说明超限：右上角弹出提示（弹窗是顶层元素，fixed 在其内部仍按视口定位）。 -->
        <p v-if="length > 1000" class="chat-limit-toast chat-limit-toast--right" role="alert">最多接收 1000 个字符输入</p>
      </form>
    </dialog>
  </div>
</template>
