<script setup lang="ts">
import {computed,onScopeDispose,ref} from 'vue';
import type {Document,StudySheet,StudySheetList} from '../api/generated';
import {listSheets,getSheet,removeSheet} from '../api/studySheets';
import {useDocumentRead} from '../composables/useDocumentRead';
import {pageLabel} from '../api/sourceFormat';
import type {RegionNote} from '../study/region';
import RegionDetail from './RegionDetail.vue';
import StudySource from './StudySource.vue';
const props=defineProps<{courseId:string;documents:Document[]}>();
const records=useDocumentRead<StudySheetList>(), selected=useDocumentRead<StudySheet>(),note=ref<RegionNote>(),rev=ref(0),error=ref('');
const viewer=ref<InstanceType<typeof StudySource>>(),confirmDelete=ref<HTMLDialogElement>();
const busy=ref(false), current=computed(()=>selected.data.value);
const doc=computed(()=>props.documents.find(d=>d.id===note.value?.source.document_id));
const ctl=new AbortController();onScopeDispose(()=>ctl.abort());
function list(){void records.load(s=>listSheets(props.courseId,s),true);}
list();
async function open(id:string){note.value=undefined;error.value='';if(await selected.load(s=>getSheet(props.courseId,id,s)) && current.value){
  try{if(current.value.knowledge_base_id!==props.courseId || current.value.kind!=='region')throw Error();
    const value=JSON.parse(current.value.content) as RegionNote;
    if(value.version!==1 || !value.source || !value.image.startsWith('data:image/jpeg;base64,'))throw Error();
    note.value=value;rev.value=current.value.revision;
  }catch{error.value='这份摘录的格式无法读取。';}}}
async function remove(){if(!current.value || busy.value)return;busy.value=true;confirmDelete.value?.close();
  try{await removeSheet(props.courseId,current.value.id,rev.value,ctl.signal);selected.reset();note.value=undefined;list();}
  catch(e){error.value=(e as Error).message;}finally{busy.value=false;}}
</script>
<template><section class="study-panel"><div class="study-section-heading"><div><h2>框选摘录</h2><p>在 PDF 或幻灯片原页上圈出公式、表格，核对文字后即可追问。</p></div>
  <RouterLink to="/documents" class="button button--primary">去课件中框选</RouterLink></div>
  <p v-if="records.pending.value" role="status">正在读取摘录…</p>
  <p v-if="records.error.value" class="request-error" role="alert">{{ records.error.value.message }} <button class="text-action" @click="list">重试</button></p>
  <div class="region-list"><button v-for="r in records.data.value?.items.filter(r=>r.kind==='region')" :key="r.id" class="text-action" @click="open(r.id)">{{ r.title }}</button></div>
  <p v-if="records.data.value && !records.data.value.items.some(r=>r.kind==='region')" class="field-hint">本课程尚未保存框选摘录。</p>
  <p v-if="selected.pending.value" role="status">正在打开摘录…</p><p v-if="selected.error.value || error" class="request-error" role="alert">{{ selected.error.value?.message || error }}</p>
  <template v-if="note && current"><div class="study-actions"><button class="text-action" @click="viewer?.open(note.source)">查看{{ pageLabel(note.source.file_name,note.source.page_no) }}原文</button>
    <button class="text-action" :disabled="busy" @click="confirmDelete?.showModal()">删除摘录</button></div>
    <RegionDetail :key="current.id" :course-id="courseId" :note="note" :id="current.id" :revision="rev" :can-ask="!!doc?.enabled && doc.status==='ready'" @saved="rev=$event;list()"/></template>
  <dialog ref="confirmDelete" class="course-dialog"><h2>删除这份摘录？</h2><div class="dialog-actions"><button autofocus class="button" @click="confirmDelete?.close()">取消</button><button class="button button--danger" @click="remove">删除</button></div></dialog>
  <StudySource ref="viewer" :course-id="courseId" :documents="documents"/>
</section></template>
