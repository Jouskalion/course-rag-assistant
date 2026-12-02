<script setup lang="ts">
import {computed,onScopeDispose,ref} from 'vue';
import {useRouter} from 'vue-router';
import {useWorkspace} from '../stores/workspace';
import {useQaWrites} from '../stores/qaWrites';
import {putSheet} from '../api/studySheets';
import {pageLabel} from '../api/sourceFormat';
import type {RegionNote} from '../study/region';
const props=defineProps<{courseId:string; note:RegionNote; id:string; revision:number; canAsk:boolean}>();
const emit=defineEmits<{saved:[revision:number]}>();
const router=useRouter(),ws=useWorkspace(),writes=useQaWrites(),busy=ref(false),message=ref(''),error=ref('');
const controller=new AbortController();onScopeDispose(()=>controller.abort());
const question=computed(()=>['课件「'+props.note.source.file_name+'」'+pageLabel(props.note.source.file_name,props.note.source.page_no),
  '框选原文：'+props.note.text.trim(),props.note.context?'本页上下文：'+props.note.context:'','我的问题：'+props.note.question.trim()].filter(Boolean).join('\n'));
const writePending=computed(()=>['pending','unknown','checking'].includes(writes.conversations.get(props.courseId)?.phase??''));
async function act(ask:boolean){
  if(busy.value || (ask && (!props.canAsk || writePending.value || !props.note.question.trim() || !props.note.text.trim())))return;
  if(ask && Array.from(question.value).length>2000){error.value='选区、上下文和问题合计超过 2000 字，请缩短后发送。';return;}
  busy.value=true;error.value='';message.value='';
  try {
    const title=Array.from(props.note.source.file_name+' · '+pageLabel(props.note.source.file_name,props.note.source.page_no)+' '+props.note.text.trim()).slice(0,85).join('');
    const saved=await putSheet(props.courseId,props.id,{title,kind:'region',expected_revision:props.revision,content:JSON.stringify(props.note)},controller.signal);
    if(controller.signal.aborted)return;
    emit('saved',saved.revision);message.value='已保存，可从学习工作台的「框选摘录」再次打开。';
    if(ask && ws.knowledgeBaseId===props.courseId) {
      ws.beginQuestion([props.note.source.document_id]);ws.newQuestion.question=question.value;
      void writes.saveConversation(props.courseId,{kind:'create',draftId:ws.newQuestion.id,firstQuestion:question.value,
        body:{knowledge_base_id:props.courseId,scope:'selected',document_ids:[props.note.source.document_id],
          title:Array.from(props.note.question.trim()).slice(0,70).join('')}});
      await router.push('/chat');
    }
  }catch(e){if(!controller.signal.aborted)error.value=(e as Error).message;}
  finally{busy.value=false;}
}
</script>
<template><div class="region-detail"><figure><img :src="note.image" alt="从原页框选的公式或表格"><figcaption>{{ note.source.file_name }} · {{ pageLabel(note.source.file_name,note.source.page_no) }}</figcaption></figure>
  <fieldset :disabled="busy" class="region-fields"><label class="study-field">选区文字，可校正上下标或表格<textarea v-model="note.text" rows="3" maxlength="1600" placeholder="对照选区补充或修改文字"/></label>
    <details v-if="note.context"><summary>查看本页上下文</summary><textarea v-model="note.context" rows="3" aria-label="本页上下文" maxlength="900"/></details>
    <label class="study-field">想问什么？<textarea v-model="note.question" rows="2" maxlength="1000" placeholder="例如，这个公式为什么要乘以 2？"/></label>
    <div class="study-actions"><button class="button" @click="act(false)">保存摘录</button><button class="button button--primary" :disabled="!canAsk || !note.text.trim() || !note.question.trim() || writePending" @click="act(true)">保存并追问</button></div>
    <p v-if="!canAsk" class="field-hint">资料可用于课程问答后，就能从这份摘录继续提问。</p>
  </fieldset><p v-if="message" role="status">{{ message }}</p><p v-if="error" class="request-error" role="alert">{{ error }}</p></div></template>
