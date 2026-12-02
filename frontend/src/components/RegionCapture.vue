<script setup lang="ts">
import {nextTick,onScopeDispose,ref,shallowRef} from 'vue';
import type {Document} from '../api/generated';
import {getDocumentPage} from '../api/documents';
import {recognizeRegion} from '../api/studySheets';
import {crop,selectedText,pageContext,type Box,type PageSurface,type RegionNote} from '../study/region';
import RegionDetail from './RegionDetail.vue';
const props=defineProps<{doc:Document; capture:()=>Promise<PageSurface|null>}>();
const dialog=ref<HTMLDialogElement>(),paper=ref<HTMLElement>(),preview=ref(''),surface=shallowRef<PageSurface|null>(null);
const full:Box={x:0,y:0,w:1,h:1};const box=ref({...full});const note=ref<RegionNote>(),id=ref(''),revision=ref(0);
const busy=ref(false),message=ref(''),error=ref(''),dragging=ref(false);let startPoint:{x:number;y:number}|null=null, request:AbortController|undefined;
onScopeDispose(()=>request?.abort());
async function open(){
  if(busy.value)return;busy.value=true;error.value='';message.value='';request?.abort();const ctl=new AbortController();request=ctl;
  try{
    const s=await props.capture();if(ctl.signal.aborted)return;
    if(!s)throw Error('请等当前页显示完成后再框选。');
    surface.value=s;box.value={...full};note.value=undefined;revision.value=0;id.value=crypto.randomUUID();
    preview.value=crop(s.image,full,1350).toDataURL('image/jpeg',0.9);await nextTick();dialog.value?.showModal();
  }catch(e){if(!ctl.signal.aborted)error.value=(e as Error).message;}finally{if(!ctl.signal.aborted)busy.value=false;}
}
function point(e:PointerEvent){const r=paper.value!.getBoundingClientRect();return{x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))};}
function down(e:PointerEvent){if(e.button!==0 || !paper.value)return;startPoint=point(e);paper.value.setPointerCapture(e.pointerId);dragging.value=true;box.value={...startPoint,w:0,h:0};}
function move(e:PointerEvent){if(!startPoint)return;const end=point(e);box.value={x:Math.min(startPoint.x,end.x),y:Math.min(startPoint.y,end.y),w:Math.abs(startPoint.x-end.x),h:Math.abs(startPoint.y-end.y)};}
function up(e:PointerEvent){move(e);startPoint=null;dragging.value=false;}
function setPercent(key:keyof Box,event:Event){const b={...box.value,[key]:Math.max(0,Math.min(100,Number((event.target as HTMLInputElement).value)))/100};
  b.w=Math.min(b.w,1-b.x);b.h=Math.min(b.h,1-b.y);box.value=b;}
const coordinates=[['x','左边距'],['y','上边距'],['w','宽度'],['h','高度']] as const;
function close(){request?.abort();busy.value=false;startPoint=null;dragging.value=false;surface.value=null;preview.value='';}
function reselect(){note.value=undefined;id.value=crypto.randomUUID();revision.value=0;message.value='';}
async function apply(){
  const s=surface.value;if(!s || busy.value || box.value.w<0.005 || box.value.h<0.005)return;
  const ctl=new AbortController();request?.abort();request=ctl;busy.value=true;message.value='';error.value='';
  try{
    const canvas=crop(s.image,box.value,1400);
    let text=selectedText(s.runs,box.value),hint='';
    if(!text){
      try {const png=await new Promise<Blob|null>(r=>canvas.toBlob(r,'image/png'));
        if(png){const resp=await recognizeRegion(props.doc.id,s.page,png,ctl.signal);text=resp.text;}
      }catch{ /* The crop can still be transcribed and saved. */ }
      hint=text?'已识别选区，请核对公式符号和表格列。':'这块区域没有识别出文字，可以对照图片手动补充。';
    }
    let context='';
    try{const p=await getDocumentPage(props.doc.id,s.page,ctl.signal);if(p.document_id===props.doc.id && p.page_no===s.page)context=pageContext(p.text,text);}catch{/* The selected region remains available. */}
    if(ctl.signal.aborted)return;
    note.value={version:1,source:{document_id:props.doc.id,file_name:props.doc.file_name,page_no:s.page},box:{...box.value},
      image:canvas.toDataURL('image/jpeg',0.85),text:text.slice(0,1600),context,question:''};message.value=hint;
  }catch(e){if(!ctl.signal.aborted)error.value=(e as Error).message;}
  finally{if(!ctl.signal.aborted)busy.value=false;}
}
</script>
<template><div class="region-entry"><button class="button button--small" :disabled="busy" @click="open">框选公式或表格</button>
  <span v-if="error && !dialog?.open" class="field-hint" role="alert">{{ error }}</span>
  <dialog ref="dialog" class="course-dialog region-dialog" aria-label="框选公式或表格" @close="close">
    <div class="reader-heading"><h2>{{ note?'核对选区并追问':'框选公式或表格' }}</h2><button class="button button--small" autofocus @click="dialog?.close()">返回原文</button></div>
    <template v-if="!note"><p>在原页拖出矩形，或用下方的百分比调整范围。</p>
      <div class="region-scroll"><div ref="paper" class="region-paper" @pointerdown.prevent="down" @pointermove="move" @pointerup="up" @pointercancel="startPoint=null;dragging=false">
        <img v-if="preview" :src="preview" alt="待框选的原始页面" draggable="false">
        <i :style="{left:box.x*100+'%',top:box.y*100+'%',width:box.w*100+'%',height:box.h*100+'%'}"></i>
      </div></div>
      <details><summary>键盘调整选区</summary><div class="region-coordinates"><label v-for="[key,label] in coordinates" :key="key">{{ label }} %<input type="number" min="0" max="100" :value="Math.round(box[key]*100)" @input="setPercent(key,$event)"></label></div></details>
      <div class="study-actions"><button class="button button--primary" :disabled="busy || dragging || box.w<0.005 || box.h<0.005" @click="apply">{{ busy?'正在读取选区…':'确认选区' }}</button>
        <button class="text-action" :disabled="busy" @click="box={...full}">选择整页</button></div>
    </template>
    <template v-else><button class="text-action" @click="reselect">重新框选</button>
      <p v-if="message" role="status">{{ message }}</p><RegionDetail :note="note" :course-id="doc.knowledge_base_id" :id="id" :revision="revision" :can-ask="doc.status==='ready' && doc.enabled" @saved="revision=$event"/>
    </template><p v-if="error" role="alert" class="request-error">{{ error }}</p>
  </dialog></div></template>
