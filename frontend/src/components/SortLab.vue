<script setup lang="ts">
import {computed} from 'vue';
import {sortPasses,transferCount,type SortProgress} from '../study/sort';
const props=defineProps<{state:SortProgress}>();
const runs=computed(()=>props.state.active?sortPasses(props.state.pages,props.state.buffers):[]);
const complete=computed(()=>props.state.step>runs.value.length);
function start(){
  try {sortPasses(props.state.pages,props.state.buffers);Object.assign(props.state,{active:true,step:0,answer:'',feedback:''});}
  catch(e){props.state.feedback=(e as Error).message;}
}
const expected=computed(()=>props.state.step<runs.value.length?runs.value[props.state.step]:transferCount(props.state.pages,runs.value,props.state.materialize));
function submit(){
  const s=props.state;
  if(!/^\d+$/.test(String(s.answer).trim())){s.feedback='请输入非负整数。';return;}
  if(Number(s.answer)!==expected.value){
    s.feedback=s.step===0?'先求每批最多能装多少页，再将文件页数除以这个数，余下的页另成一段。'
      :s.step<runs.value.length?'保留一个输出缓冲页，每次最多合并 '+(s.buffers-1)+' 段，剩余的段也需要算上。'
      :'逐趟相加读页和写页，注意最后一趟的写出约定。';return;
  }
  s.feedback='已核对，'+(s.step===runs.value.length?'页传输总数为 ':'这一趟输出的有序段数为 ')+expected.value+'。';
  s.step++;s.answer='';
}
function back(){props.state.step=Math.max(0,props.state.step-1);props.state.feedback='';props.state.answer='';}
</script>
<template><div><h2>外部归并排序</h2><p>初始有序段最多装满 M 页。每个输入段和输出各用一个缓冲页，每趟处理全部数据。</p>
  <form v-if="!state.active" @submit.prevent="start"><div class="sort-parameters">
    <label class="study-field">文件页数 B<input v-model.number="state.pages" type="number" min="1" max="1000000" required></label>
    <label class="study-field">缓冲页数 M<input v-model.number="state.buffers" type="number" min="3" max="10000" required></label>
    <label><input v-model="state.materialize" type="checkbox">最后结果写回磁盘</label></div>
    <button class="button button--primary">开始计算</button></form>
  <template v-else><p>文件 {{ state.pages }} 页，内存 {{ state.buffers }} 页，最后结果{{ state.materialize?'写回磁盘':'直接交给下一算子' }}。</p>
    <ol class="schedule-tape"><li v-for="(n,i) in runs.slice(0,state.step)" :key="i"><small>{{ i===0?'初始':'归并 '+i }}</small>{{ n }} 段</li></ol>
    <form v-if="!complete" @submit.prevent="submit"><label class="study-field">{{ state.step===0?'初始有序段有多少个？':state.step<runs.length?'第 '+state.step+' 趟归并后剩多少段？':'总共发生多少次页传输（读 + 写）？' }}
      <input v-model="state.answer" type="text" inputmode="numeric" autocomplete="off" aria-label="本步数值"></label>
      <button class="button button--primary">核对数值</button></form>
    <h3 v-else>推演完成 · {{ expected }} 次页传输</h3>
    <div class="study-actions"><button class="text-action" :disabled="state.step===0" @click="back">上一步</button>
      <button class="text-action" @click="state.active=false;state.feedback=''">修改参数</button></div></template>
  <p v-if="state.feedback" class="study-feedback" role="status">{{ state.feedback }}</p>
</div></template>
