<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue';
import type { Document } from '../api/generated';
import { parseSchedule, opText, stepEdges, graphEdges, serialOrder, type Operation } from '../study/schedule';
import { lookup, type Evidence } from '../study/evidence';
import { useNotebook } from '../study/notebook';
import { pageLabel } from '../api/sourceFormat';
import StudyShelf from './StudyShelf.vue';
import StudySource from './StudySource.vue';
import SortLab from './SortLab.vue';
import {newSort,type SortProgress} from '../study/sort';
const props=defineProps<{courseId:string; documents:Document[]}>();
interface Lab {version:1; input:string; schedule:string; step:number; choice:string[]; verdict:string; feedback:string; solved:boolean; mode?:'sort'|'schedule'; sort?:SortProgress}
const book=useNotebook<Lab>(props.courseId,'lab','事务调度练习',()=>({version:1,input:'',schedule:'',step:0,choice:[],verdict:'',feedback:'',solved:false}));
const data=book.data;
function chooseMode(mode:'sort'|'schedule'){
  if(!book.meta.revision && ['事务调度练习','归并排序练习'].includes(book.meta.title)) book.meta.title=mode==='sort'?'归并排序练习':'事务调度练习';
  data.value.mode=mode;
  if(mode==='sort' && !data.value.sort)data.value.sort=newSort();
  refs.value=[];lookupNote.value='';search?.abort();
}
const operations=computed<Operation[]>(()=>data.value.schedule?parseSchedule(data.value.schedule):[]);
const txs=computed(()=>[...new Set(operations.value.map(o=>o.tx))]);
const current=computed(()=>operations.value[data.value.step]);
const edges=computed(()=>graphEdges(operations.value,data.value.step));
const expected=computed(()=>current.value?stepEdges(operations.value,data.value.step):[]);
const options=computed(()=>[...new Set(operations.value.slice(0,data.value.step).map(o=>o.tx))].filter(t=>t!==current.value?.tx));
const points=computed(()=>Object.fromEntries(txs.value.map((tx,i)=>{
  const a=-Math.PI/2+i*2*Math.PI/txs.value.length;
  return [tx,{x:160+Math.cos(a)*106,y:100+Math.sin(a)*66}];
})));
function arrow(from:string,to:string) {
  const a=points.value[from], b=points.value[to], dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
  const x=dx/len,y=dy/len;
  return 'M '+(a.x+18*x-4*y)+' '+(a.y+18*y+4*x)+' L '+(b.x-21*x-4*y)+' '+(b.y-21*y+4*x);
}
function start() {
  try {parseSchedule(data.value.input);Object.assign(data.value,{schedule:data.value.input,step:0,choice:[],verdict:'',solved:false,feedback:''});}
  catch(e){data.value.feedback=(e as Error).message;}
}
function checkStep(){
  const want=expected.value.map(e=>e.from), chosen=data.value.choice;
  if(chosen.length!==want.length || chosen.some(tx=>!want.includes(tx))) {
    const extra=chosen.find(tx=>!want.includes(tx));
    const missed=expected.value.find(e=>!chosen.includes(e.from));
    data.value.feedback=extra?'再检查 '+extra+'：只有不同事务访问同一数据项，而且至少一次写入，才会冲突。':
      missed?'再看第 '+(missed.first+1)+' 步 '+opText(operations.value[missed.first])+' 和当前操作，两者都访问 '+missed.item+'。':'本步没有冲突。';
    return;
  }
  const step=data.value.step+1;
  data.value.feedback=want.length?'第 '+step+' 步已核对：'+want.map(t=>t+' → '+current.value.tx).join('、')+'。':'第 '+step+' 步已核对，没有冲突。';
  data.value.step++;data.value.choice=[];
}
function judge(value:string) {
  data.value.verdict=value;
  const order=serialOrder(operations.value);
  data.value.solved=(value==='yes')===!!order;
  data.value.feedback=data.value.solved ? (order?'判断正确。一个等价串行顺序为 '+order.join(' → ')+'。':'判断正确。优先图存在有向环。')
    : '再沿着图的箭头走一遍：存在有向环时不能冲突串行化。';
}
function back() {if(data.value.step>0)data.value.step--;data.value.choice=[];data.value.verdict='';data.value.solved=false;data.value.feedback='';}
const viewer=ref<InstanceType<typeof StudySource>>(), refs=ref<Evidence[]>([]), lookupNote=ref('');let search:AbortController|undefined;
onScopeDispose(()=>search?.abort());
watch(()=>book.meta.id,()=>{search?.abort();refs.value=[];lookupNote.value='';});
async function findRules() {
  const ids=props.documents.filter(d=>d.enabled && d.status==='ready').map(d=>d.id);
  if (!ids.length) {lookupNote.value='本课程还没有可以查阅的资料。';return;}
  search?.abort();const attempt=new AbortController();search=attempt;lookupNote.value='查找中…';refs.value=[];
  const topic=data.value.mode==='sort'?'外部归并排序 有序段 external merge sort':'冲突可串行化 优先图 precedence graph';
  try {const hits=await lookup(props.courseId,ids,topic,'',attempt.signal);
    if(!attempt.signal.aborted){refs.value=hits;lookupNote.value=hits.length?'':'未找到相关的课程依据。';}}
  catch(e){if(!attempt.signal.aborted)lookupNote.value=(e as Error).message;}
}
</script>
<template><section class="study-panel"><StudyShelf :book="book"/>
  <div class="lab-modes" role="group" aria-label="推演题型">
    <button class="button button--small" :aria-pressed="data.mode!=='sort'" @click="chooseMode('schedule')">事务调度</button>
    <button class="button button--small" :aria-pressed="data.mode==='sort'" @click="chooseMode('sort')">外部归并排序</button>
  </div>
  <SortLab v-if="data.mode==='sort' && data.sort" :state="data.sort"/>
  <template v-else>
  <div class="study-section-heading"><div><h2>事务调度与优先图</h2><p>沿调度顺序检查读写冲突，构造优先图，再判断能否冲突串行化。</p></div></div>
  <template v-if="!operations.length"><label class="study-field">事务调度<textarea v-model="data.input" rows="2" placeholder="以空格分隔，例如 R1(A) W2(A) R2(B) W1(B)"/></label>
    <div class="study-actions"><button class="button button--primary" @click="start">开始推演</button>
      <button class="text-action" @click="data.input='R1(A) W2(A) R2(B) W1(B)';start()">试做一道题</button></div></template>
  <template v-else><ol class="schedule-tape"><li v-for="(op,i) in operations" :key="i" :class="{active:i===data.step,done:i<data.step}" :aria-current="i===data.step?'step':undefined"><small>{{ i+1 }}</small>{{ opText(op) }}</li></ol>
    <div class="study-lab-grid"><div class="study-lab-step"><template v-if="current"><h3>第 {{ data.step+1 }} 步 · {{ opText(current) }}</h3>
      <p>哪些较早的事务与当前操作冲突？勾选所有符合的事务；没有时可直接核对。</p>
      <div class="study-options"><label v-for="tx in options" :key="tx"><input type="checkbox" v-model="data.choice" :value="tx">{{ tx }}</label></div>
      <button class="button button--primary" @click="checkStep">核对这一步</button></template>
      <template v-else><h3>这个调度能否冲突串行化？</h3><div class="study-actions">
        <button class="button" :disabled="data.solved" @click="judge('yes')">可以串行化</button><button class="button" :disabled="data.solved" @click="judge('no')">不能串行化</button></div></template>
      <p role="status" class="study-feedback" v-if="data.feedback">{{ data.feedback }}</p>
      <div class="study-actions"><button class="text-action" :disabled="!data.step" @click="back">上一步</button>
      <button class="text-action" @click="data.schedule='';data.feedback=''">编辑调度</button></div>
    </div><figure class="study-graph"><figcaption>优先图 · {{ edges.length }} 条边</figcaption>
      <svg v-if="txs.length<=10" viewBox="0 0 320 205" aria-label="事务优先图" role="img">
        <defs><marker id="study-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L8 4 L0 8z" fill="currentColor"/></marker></defs>
        <path v-for="e in edges" :key="e.from+e.to" :d="arrow(e.from,e.to)" stroke="currentColor" stroke-width="2" marker-end="url(#study-arrow)"/>
        <g v-for="tx in txs" :key="tx" :transform="'translate('+points[tx].x+','+points[tx].y+')'"><circle r="17"/><text text-anchor="middle" dy="5">{{ tx }}</text></g>
      </svg>
      <ul v-if="edges.length"><li v-for="e in edges" :key="e.from+e.to">{{ e.from }} → {{ e.to }} · 第 {{ e.first+1 }}、{{ e.second+1 }} 步访问 {{ e.item }}</li></ul></figure></div>
  </template>
  <p role="alert" v-if="!operations.length && data.feedback" class="request-error">{{ data.feedback }}</p>
  </template>
  <button class="text-action" @click="findRules">在课件中查找判定规则</button><span role="status">{{ lookupNote }}</span>
  <button v-for="e in refs" :key="e.document_id+e.page_no" class="text-action" @click="viewer?.open(e)">{{ e.file_name }} · {{ pageLabel(e.file_name,e.page_no) }}</button>
  <StudySource ref="viewer" :course-id="courseId" :documents="documents"/>
</section></template>
