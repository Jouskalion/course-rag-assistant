<script setup lang="ts">
import { ref } from 'vue';
import type { StudySheetSummary } from '../api/generated';
const props = defineProps<{book:{
  meta:{id:string;title:string;revision:number;busy:boolean;message:string;error:string;dirty:boolean;conflict:boolean;history:StudySheetSummary[]};
  open:(id:string)=>Promise<void>; save:(copy?:boolean)=>Promise<void>; remove:()=>Promise<void>; reset:()=>void; refresh:()=>Promise<void>;
}; locked?:boolean}>();
const prompt = ref<HTMLDialogElement>(); const operation = ref<()=>void>(); const warning=ref('');
function confirmAction(message:string, action:()=>void) {
  warning.value=message; operation.value=action; prompt.value?.showModal();
}
function switchTo(action:()=>void) {
  if (props.book.meta.dirty) confirmAction('当前有尚未保存到课程的修改，继续切换会替换这份草稿。',action);
  else action();
}
</script>
<template>
  <fieldset class="study-shelf" :disabled="locked || book.meta.busy">
    <label class="study-title">记录名称<input v-model="book.meta.title" maxlength="100" aria-label="记录名称"></label>
    <button class="button button--small" @click="book.save()">保存到课程</button>
    <button class="text-action" @click="switchTo(book.reset)">新建</button>
    <details class="study-history"><summary>已保存（{{ book.meta.history.length }}）</summary>
      <div class="study-history-list"><p v-if="!book.meta.history.length">本课程还没有此类记录。</p>
        <button v-for="item in book.meta.history" :key="item.id" class="text-action" @click="switchTo(()=>book.open(item.id))">{{ item.title }}</button>
        <button class="text-action" @click="book.refresh">刷新列表</button>
        <button v-if="book.meta.revision" class="text-action" @click="confirmAction('删除当前保存的记录？',book.remove)">删除当前记录</button>
      </div>
    </details>
    <small role="status">{{ book.meta.busy ? '处理中…' : book.meta.dirty ? '草稿已修改' : book.meta.message }}</small>
  </fieldset>
  <div v-if="book.meta.error" class="request-error" role="alert">{{ book.meta.error }}
    <button v-if="book.meta.conflict" class="text-action" @click="book.save(true)">另存为副本</button>
  </div>
  <dialog ref="prompt" class="course-dialog"><p>{{ warning }}</p><div class="dialog-actions">
    <button class="button" autofocus @click="prompt?.close()">取消</button>
    <button class="button button--primary" @click="prompt?.close();operation?.()">继续</button>
  </div></dialog>
</template>
