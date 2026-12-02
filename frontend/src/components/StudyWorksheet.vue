<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { courseActivities, relatedTo, type Related } from '../study/related';
import { useDocumentRead } from '../composables/useDocumentRead';
import type { Document } from '../api/generated';
import { pageLabel } from '../api/sourceFormat';
import { emptyWorksheet, lookup, splitColumns, splitItems, type EvidenceTool } from '../study/evidence';
import { readStudyFile } from '../study/importText';
import { useNotebook } from '../study/notebook';
import StudyShelf from './StudyShelf.vue';
import StudySource from './StudySource.vue';
const props = defineProps<{courseId:string; tool:EvidenceTool; documents:Document[]}>();
const copy = {
  assignment: {title:'作业定位', label:'题目', placeholder:'粘贴作业内容，每道题单独一行', action:'逐题查找课件', empty:'新作业'},
  comparison: {title:'知识对照表', label:'比较主题', placeholder:'每行输入一个需要比较的概念或算法',action:'生成对照表',empty:'新对照表'},
  syllabus: {title:'大纲覆盖', label:'教学目标', placeholder:'粘贴课程大纲，每章或每个学习目标单独一行',action:'检查资料覆盖',empty:'新教学大纲'},
}[props.tool];
const book=useNotebook(props.courseId,props.tool,copy.empty,emptyWorksheet), data=book.data;
const editing=ref(!data.value.rows.length), error=ref(''), message=ref(''), busy=ref(false), importing=ref(false);
const fileInput=ref<HTMLInputElement>(), viewer=ref<InstanceType<typeof StudySource>>();
const eligible=computed(()=>props.documents.filter(d=>d.enabled && d.status==='ready'));
const selected=computed(()=>data.value.sourceIds===null ? eligible.value.map(d=>d.id) : data.value.sourceIds.filter(id=>eligible.value.some(d=>d.id===id)));
const rows=computed(()=>splitItems(data.value.input,props.tool));
const columns=computed(()=>props.tool==='comparison' ? splitColumns(data.value.columns) : ['']);
const editingForm=computed(()=>editing.value || !data.value.rows.length);
const total=computed(()=>data.value.rows.reduce((n,r)=>n+r.cells.length,0)), done=ref(0);
const activities=useDocumentRead<Related[]>();
const relatedRow=ref(-1), route=useRoute();
async function showRelated(i:number) {
  relatedRow.value=relatedRow.value===i?-1:i;
  if(relatedRow.value>=0 && !activities.data.value)await activities.load(signal=>courseActivities(props.courseId,signal));
}
watch(data,()=>{editing.value=!data.value.rows.length;error.value='';message.value='';relatedRow.value=-1;});
onMounted(async()=>{
  const id=route.query.record;
  if(typeof id!=='string' || props.tool!=='assignment')return;
  if(id!==book.meta.id && book.meta.dirty && !window.confirm('打开关联作业会替换当前草稿，继续吗？'))return;
  if(id!==book.meta.id)await book.open(id);
  editing.value=false;
  await nextTick(); document.getElementById('study-row-'+String(route.query.row))?.focus();
});
const covered=computed(()=>data.value.rows.filter(row=>row.cells.some(c=>c.evidence.length)).length);
const reviewed=computed(()=>data.value.rows.filter(row=>row.studied).length);
let task:AbortController | undefined, importTask:AbortController | undefined;
onScopeDispose(()=>{task?.abort();importTask?.abort();});
function adjustSource(id:string) {
  const ids=new Set(selected.value); if(ids.has(id)) ids.delete(id); else ids.add(id); data.value.sourceIds=[...ids];
}
async function importFile(event:Event) {
  const el=event.target as HTMLInputElement, file=el.files?.[0]; el.value=''; if(!file)return;
  importTask?.abort(); const current=new AbortController(); importTask=current; importing.value=true; error.value='';
  try {
    let text=await readStudyFile(file,current.signal);
    if (props.tool!=='comparison') text=splitItems(text,props.tool).join('\n');
    data.value.input=text; book.meta.title=file.name.replace(/\.[^.]+$/,'').slice(0,100);
    message.value='已导入，请核对分行，可以直接修改文字。'; editing.value=true;
  } catch(e) { if(!current.signal.aborted)error.value=(e as Error).message; }
  finally {if(!current.signal.aborted)importing.value=false;}
}
function validation() {
  if (!rows.value.length) return '请先输入'+copy.label+'。';
  if (rows.value.length>60 || rows.value.some(x=>Array.from(x).length>2000)) return '每份记录最多 60 行，每行最多 2000 字，请分开整理。';
  if (!columns.value.length || columns.value.length>6 || columns.value.some(x=>x.length>100)) return '请输入 1 至 6 个比较维度，每项最多 100 字。';
  if (!selected.value.length || selected.value.length>100) return '请选择 1 至 100 份可检索的资料。';
  return '';
}
async function generate() {
  error.value=validation(); if(error.value || busy.value)return;
  const ids=[...selected.value], headings=[...columns.value];
  const current=new AbortController(); task=current; busy.value=true; done.value=0; message.value='';
  data.value.headings=headings;
  data.value.resultSourceIds=ids;
  data.value.rows=rows.value.map(label=>({label,studied:false,cells:headings.map(()=>({evidence:[],checked:false,error:'等待检索'}))}));
  editing.value=false;
  const entries=data.value.rows.flatMap(row=>row.cells.map((cell,i)=>({cell,row,heading:headings[i]})));
  let index=0;
  async function worker() {
    while(index<entries.length && !current.signal.aborted) {
      const {cell,row,heading}=entries[index++];
      try {
        const matches=await lookup(props.courseId,ids,row.label,heading,current.signal);
        if(current.signal.aborted)return; cell.evidence=matches;cell.error='';
      } catch(e){if(current.signal.aborted)return;cell.error=(e as Error).message;}
      done.value++;
    }
  }
  try {await Promise.all([worker(),worker(),worker()]);}
  finally {
    if(current.signal.aborted) for(const {cell} of entries) if(cell.error==='等待检索')cell.error='本项已停止，可重试。';
    busy.value=false; message.value=current.signal.aborted?'已停止，完成的结果已保留。':'已完成检索，点击出处核对原文。';
  }
}
async function retry(row:number,col:number) {
  if(busy.value)return;
  const entry=data.value.rows[row],cell=entry.cells[col];
  const ids=data.value.resultSourceIds;
  if(!ids?.length || ids.some(id=>!eligible.value.some(doc=>doc.id===id))) {
    cell.error='请点「编辑并重新检索」确认资料范围，再更新这份结果。';
    return;
  }
  const current=new AbortController();task=current;busy.value=true;
  try {cell.evidence=await lookup(props.courseId,ids,entry.label,data.value.headings[col],current.signal);cell.error='';cell.checked=false;}
  catch(e){if(!current.signal.aborted)cell.error=(e as Error).message;}
  finally{busy.value=false;}
}
</script>
<template>
  <section class="study-panel">
    <StudyShelf :book="book" :locked="busy || importing"/>
    <div v-if="editingForm" class="study-edit">
      <div class="study-section-heading"><h2>{{ copy.label }}</h2>
        <button v-if="tool!=='comparison'" class="button button--small" :disabled="importing" @click="fileInput?.click()">{{ importing?'读取中…':'导入文件' }}</button>
        <input ref="fileInput" hidden type="file" accept=".pdf,.docx,.md,.txt" @change="importFile">
      </div>
      <p v-if="tool!=='comparison'" class="field-hint">可导入 PDF、Word（.docx）、TXT 或 Markdown，也可直接粘贴。导入的题目和大纲只用于查找资料。</p>
      <label class="sr-study" for="study-lines">{{ copy.label }}</label>
      <textarea id="study-lines" v-model="data.input" rows="6" maxlength="32000" :disabled="importing" :placeholder="copy.placeholder"/>
      <label v-if="tool==='comparison'" class="study-field">比较维度<input v-model="data.columns" placeholder="用逗号分开，例如定义、适用条件"></label>
      <details class="study-sources"><summary>资料范围 · 已选 {{ selected.length }} 份</summary>
        <div><button class="text-action" @click="data.sourceIds=null">使用全部可用资料</button>
        <label v-for="doc in eligible" :key="doc.id"><input type="checkbox" :checked="selected.includes(doc.id)" @change="adjustSource(doc.id)">{{ doc.file_name }}</label></div>
      </details>
      <p v-if="!eligible.length" class="document-status-note">本课程还没有可检索的资料。<RouterLink to="/documents">导入课程资料</RouterLink></p>
      <div class="study-actions"><button class="button button--primary" :disabled="importing || !eligible.length" @click="generate">{{ copy.action }}</button>
        <small>{{ rows.length }} {{ tool==='comparison'?'个主题':tool==='syllabus'?'项目标':'道题' }}</small>
        <button v-if="data.rows.length" class="text-action" @click="editing=false">查看上次结果</button></div>
    </div>
    <div v-else class="study-results">
      <div class="study-section-heading"><div><h2>{{ copy.title }}结果</h2>
        <p><span v-if="data.resultSourceIds">本次检索 {{ data.resultSourceIds.length }} 份资料，</span>{{ data.rows.length }} 项中有 {{ covered }} 项找到了相关原文<span v-if="tool==='syllabus'">，已学 {{ reviewed }} 项</span>。</p></div>
        <button v-if="busy" class="button button--small" @click="task?.abort()">停止检索</button>
        <button v-else class="button button--small" @click="editing=true">编辑并重新检索</button></div>
      <progress v-if="busy" :max="total || 1" :value="done" aria-label="检索进度"></progress>
      <div class="study-table-wrap" tabindex="0" aria-label="学习结果">
        <table class="study-table"><thead><tr><th scope="col">{{ copy.label }}</th><th v-for="h in data.headings" :key="h" scope="col">{{ h || '课程依据' }}</th></tr></thead>
        <tbody><tr v-for="(row,ri) in data.rows" :key="ri" :id="'study-row-'+ri" tabindex="-1"><th scope="row">{{ row.label }}
          <template v-if="tool==='syllabus'"><label class="study-check"><input type="checkbox" v-model="row.studied">已学习</label>
            <button class="text-action" :aria-expanded="relatedRow===ri" @click="showRelated(ri)">关联练习与导图</button>
            <div v-if="relatedRow===ri" class="study-related"><small v-if="activities.pending.value">正在查找…</small>
              <small v-else-if="activities.error.value">{{ activities.error.value.message }}<button class="text-action" @click="activities.load(s=>courseActivities(courseId,s))">重试</button></small>
              <template v-else-if="activities.data.value"><small v-if="!relatedTo(row.label,activities.data.value).length">暂无相关的已存练习或导图。</small>
                <RouterLink v-for="link in relatedTo(row.label,activities.data.value)" :key="link.id+'-'+link.path.join('.')"
                  :to="link.kind==='map'?{path:'/documents/maps',query:{map:link.id,focus:link.path.join('.')}}:{path:'/study/assignment',query:{record:link.id,row:link.path[0]}}">{{ link.title }} · {{ link.label }}</RouterLink>
              </template></div></template></th>
          <td v-for="(cell,ci) in row.cells" :key="ci"><p v-if="cell.error" class="field-hint">{{ cell.error }}
            <button v-if="!busy" class="text-action" @click="retry(ri,ci)">重试此项</button></p>
            <p v-else-if="!cell.evidence.length" class="study-gap">未找到足够依据</p>
            <template v-else><div v-for="e in cell.evidence" :key="e.document_id+'/'+e.page_no" class="study-evidence"><small v-if="tool!=='comparison'">{{ e.role }}</small><p>{{ e.quote }}</p>
              <button class="text-action" @click="viewer?.open(e)">{{ e.file_name }} · {{ pageLabel(e.file_name,e.page_no) }}</button></div>
              <label class="study-check"><input type="checkbox" v-model="cell.checked">{{ cell.checked?'已核对出处':'标记已核对' }}</label></template>
          </td></tr></tbody></table>
      </div>
    </div>
    <p v-if="error" class="request-error" role="alert">{{ error }}</p><p v-if="message" class="field-hint" role="status">{{ message }}</p>
    <StudySource ref="viewer" :course-id="courseId" :documents="documents"/>
  </section>
</template>
