<script setup lang="ts">
import { computed, defineAsyncComponent, watch } from 'vue';
import { useRoute } from 'vue-router';
import { listAllDocuments } from '../api/documents';
import type { Document } from '../api/generated';
import { useDocumentRead } from '../composables/useDocumentRead';
import { useWorkspace } from '../stores/workspace';
import WorkspacePage from '../components/WorkspacePage.vue';
import RequestError from '../components/RequestError.vue';
import StudyWorksheet from '../components/StudyWorksheet.vue';
import ScheduleLab from '../components/ScheduleLab.vue';
const RegionNotebook=defineAsyncComponent(()=>import('../components/RegionNotebook.vue'));
const tabs=[['assignment','作业定位'],['comparison','知识对照表'],['syllabus','大纲覆盖'],['lab','计算题推演'],['region','框选摘录']] as const;
const route=useRoute(), ws=useWorkspace();
const tool=computed(()=>tabs.find(t=>t[0]===route.params.tool)?.[0]??'assignment');
const docs=useDocumentRead<Document[]>();
function read(){const id=ws.knowledgeBaseId;if(id)void docs.load(signal=>listAllDocuments(id,signal));else docs.reset();}
watch(()=>ws.knowledgeBaseId,read,{immediate:true});
</script>
<template><WorkspacePage title="学习工作台" description="围绕作业、教学大纲和课件原文，整理这门课的学习记录。" empty-hint="选择一门课程后即可开始学习。" v-slot="{courseId}">
  <nav class="study-tabs" aria-label="学习工具"><RouterLink v-for="[key,label] in tabs" :key="key" :to="'/study/'+key" :aria-current="tool===key?'page':undefined">{{ label }}</RouterLink></nav>
  <p v-if="docs.pending.value" role="status">正在读取课程资料…</p>
  <RequestError v-else-if="docs.error.value" :error="docs.error.value"><button class="button" @click="read">重新读取资料</button></RequestError>
  <template v-else-if="docs.data.value"><ScheduleLab v-if="tool==='lab'" :key="'lab-'+courseId" :course-id="courseId" :documents="docs.data.value"/>
    <RegionNotebook v-else-if="tool==='region'" :key="'region-'+courseId" :course-id="courseId" :documents="docs.data.value"/>
    <StudyWorksheet v-else :key="courseId+tool" :course-id="courseId" :tool="tool" :documents="docs.data.value"/></template>
</WorkspacePage></template>
