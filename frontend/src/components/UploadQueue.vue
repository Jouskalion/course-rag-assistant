<script setup lang="ts">
import { ref } from 'vue';
import { useDocumentUploads } from '../stores/documentUploads';

const props = defineProps<{ courseId: string }>();
// 校验失败时经 notify 交给父组件以右上角弹窗提示；ok=false 表示错误。
const emit = defineEmits<{ notify: [text: string, ok: boolean] }>();
const uploads = useDocumentUploads();
const fileInput = ref<HTMLInputElement | null>(null);

// 不再弹出“上传资料”批次面板：文件校验通过后直接自动提交上传。
// 上传进度与结果由资料列表本身（导入状态/导入进度条）展示。
function chooseFiles(event: Event) {
  const input = event.target as HTMLInputElement;
  const error = uploads.selectFiles(props.courseId, Array.from(input.files ?? []));
  input.value = '';
  if (error) {
    emit('notify', error, false);
    return;
  }
  uploads.submitBatch(props.courseId);
}

// 供父组件（资料列表底部的“上传课程资料”按钮）直接打开文件选择框。
function openFilePicker() {
  fileInput.value?.click();
}
defineExpose({ openFilePicker });
</script>

<template>
  <!-- 隐藏的文件输入框常驻；注意不能用 display:none/hidden——
       Chrome 会因此拒绝弹出文件选择框，须用视觉隐藏。 -->
  <input ref="fileInput" type="file" accept=".pdf,application/pdf" multiple class="visually-hidden-input" @change="chooseFiles" />
</template>
