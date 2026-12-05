<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { getDocumentPage } from '../api/documents';
import type { DocumentPage } from '../api/generated';
import { readPassages, type Passage } from '../design/passages';
import { documentStatus, isImporting, jobStage, useImportProgress } from '../composables/useImportProgress';
import { useDocumentRead } from '../composables/useDocumentRead';
import { sizeLabel, useMaterials } from '../stores/materials';
import { useDocumentUploads } from '../stores/documentUploads';
import { useWorkspace } from '../stores/workspace';
import WorkspacePage from '../components/WorkspacePage.vue';
import UiIcon from '../components/UiIcon.vue';
import RequestError from '../components/RequestError.vue';

const route = useRoute(), materials = useMaterials(), workspace = useWorkspace(), uploads = useDocumentUploads();
const selected = ref(''), selectedPage = ref(1), pageGroup = ref(0);
const doc = computed(() => materials.documents.find(d => d.id === selected.value));
const accepted = computed(() => (uploads.batches[workspace.knowledgeBaseId ?? ''] ?? []).flatMap(e => e.accepted ? [e.accepted] : []));
const targets = computed(() => materials.documents.flatMap(d => d.active_job_id && isImporting(d) ? [{ documentId:d.id, jobId:d.active_job_id }] : []));
const progress = useImportProgress(targets, () => workspace.invalidateCourses());
const job = computed(() => {
  if (!doc.value) return null;
  const current = progress.jobs.get(doc.value.id) ?? accepted.value.find(e => e.document.id === doc.value?.id)?.job;
  return current && (!doc.value.active_job_id || current.id === doc.value.active_job_id) ? current : null;
});
watch([() => route.query.document, () => materials.documents], ([id, docs]) => {
  if (typeof id === 'string' && docs.some(d => d.id === id)) selected.value = id;
  else if (!docs.some(d => d.id === selected.value)) selected.value = docs.find(isImporting)?.id ?? docs[0]?.id ?? '';
}, { immediate: true });
const total = computed(() => doc.value?.page_count ?? job.value?.pages_total ?? 0);
const done = computed(() => doc.value?.status === 'ready' ? total.value : (job.value?.pages_processed ?? 0));
const completed = computed(() => doc.value?.status === 'ready');
const stages = ['上传完成','逐页解析','建立索引','发布资料','解析完成'];
const stageIndex = computed(() => completed.value ? 4 : ({ queued:0, parsing:1, indexing:2, publishing:3, finished:4 }[job.value?.stage ?? 'queued']));
const percent = computed(() => completed.value ? 100 : total.value ? Math.min(100,Math.round(done.value * 100 / total.value)) : null);
const items = useDocumentRead<Passage[]>(), extract = useDocumentRead<DocumentPage>();
watch(() => [doc.value?.id, doc.value?.status, doc.value?.chunk_count], () => {
  items.reset(); selectedPage.value = 1; pageGroup.value = 0;
  const d = doc.value;
  if (d?.status === 'ready') void items.load(signal => readPassages(d, signal));
}, { immediate: true });
const shownPages = computed(() => Array.from({length:Math.max(0,Math.min(32,total.value - pageGroup.value * 32))},(_,i) => i+1+32*pageGroup.value));
function loadPage() {
  extract.reset();
  const d = doc.value, n = selectedPage.value;
  if (d && n <= done.value && d.page_count && !isImporting(d)) void extract.load(s => getDocumentPage(d.id, n, s));
}
watch([() => doc.value?.id, selectedPage, done, () => doc.value?.status], loadPage, {immediate:true});
const excerpts = computed(() => (items.data.value ?? []).filter(p => p.page === selectedPage.value));
function labelTime(raw: string) { return new Date(raw).toLocaleTimeString('zh-CN', { hour12:false }); }
const events = computed(() => {
  const d = doc.value, j = job.value;
  if (!d) return [];
  const entries = [{stamp:d.created_at, label:'收到课件 · '+d.file_name}];
  if (j?.started_at) entries.push({stamp:j.started_at,label:'导入任务开始'});
  entries.push({stamp:j?.finished_at ?? d.updated_at,label:documentStatus[d.status]});
  return entries;
});
const statusTone = computed(() => completed.value ? 'tag-success' : doc.value?.error ? 'tag-danger' : 'tag-brand');
function reread() { progress.retry(); void materials.refresh(); }
</script>
<template>
  <WorkspacePage title="解析队列" description="查看当前课程的导入任务与逐页原文。" empty-hint="选择课程后可查看课件解析进度。" compact>
    <header class="spec-page-head">
      <div class="file-heading"><span class="file-symbol"><UiIcon name="document" /></span><div><h1>{{ doc?.file_name ?? '解析队列' }} <span v-if="doc" class="tag" :class="statusTone">{{ documentStatus[doc.status] }}</span></h1>
        <p class="page-desc">{{ workspace.course?.name }}<template v-if="doc"> · {{ total || '—' }} 页 · {{ sizeLabel(doc.file_size_bytes) }}</template></p></div></div>
      <div class="button-group"><select v-if="materials.documents.length" v-model="selected" class="select-compact" aria-label="选择解析任务"><option v-for="d in materials.documents" :key="d.id" :value="d.id">{{ d.file_name }}</option></select>
        <button class="btn btn-outline" @click="reread">刷新进度</button><RouterLink class="btn btn-soft" to="/documents">管理课件</RouterLink></div>
    </header>
    <RequestError v-if="materials.error || progress.error.value" :error="(materials.error ?? progress.error.value)!"><button class="btn btn-outline" @click="reread">重试</button></RequestError>
    <div v-if="!doc && materials.pending" class="skeleton skeleton-card" role="status" aria-label="正在读取解析任务"></div>
    <div v-else-if="!doc" class="card spec-empty"><UiIcon name="upload"/><h2>还没有解析任务</h2><p>上传 PDF 或 PowerPoint 后，可在这里查看处理进度。</p><RouterLink class="btn btn-primary" to="/documents">上传课件</RouterLink></div>
    <template v-else>
      <section class="card parse-summary"><header class="section-head"><h2>总体进度</h2><span>{{ percent === null ? '等待页数' : percent + '% 页已处理' }} · {{ done }} / {{ total || '—' }} 页</span></header>
        <div class="progress" role="progressbar" aria-label="已处理页数" :aria-valuenow="percent ?? undefined"><i :style="{width:(percent ?? 0)+'%'}"></i></div>
        <div class="steps"><div v-for="(step,i) in stages" :key="step" class="step" :class="{done:completed || i < stageIndex, active:!completed && i === stageIndex}">
          <span class="step-badge">{{ completed || i < stageIndex ? '✓' : i+1 }}</span><div class="step-text"><b class="step-title">{{ step }}</b><small class="step-sub">{{ completed || i < stageIndex ? '已完成' : i === stageIndex ? documentStatus[doc.status] : '等待中' }}</small></div><i v-if="i < stages.length-1" class="step-line"></i></div></div>
      </section>
      <div class="parse-columns"><section class="card"><h2 class="block-heading">页面状态</h2>
        <div class="page-status-list"><button v-for="n in shownPages" :key="n" class="page-status" :class="{active:n===selectedPage}" @click="selectedPage=n">
          <b>{{ n }}</b><span>第 {{ n }} 页</span><UiIcon :name="n <= done ? 'check' : 'clock'" /></button><p v-if="!total" class="muted">等待读取页数</p></div>
        <div v-if="total>32" class="button-group"><button class="btn btn-sm" :disabled="!pageGroup" @click="pageGroup--;selectedPage=pageGroup*32+1">上一组</button><button class="btn btn-sm" :disabled="(pageGroup+1)*32>=total" @click="pageGroup++;selectedPage=pageGroup*32+1">下一组</button></div></section>
        <section class="card"><header class="block-heading"><h2>知识点抽取</h2><span class="tag tag-success">{{ doc.chunk_count }} 个片段</span></header>
          <div class="extract-stream"><p v-if="items.pending.value || extract.pending.value" role="status">正在读取课件片段…</p><RequestError v-if="items.error.value || extract.error.value" :error="(items.error.value ?? extract.error.value)!"/>
            <article v-for="p in excerpts" :key="p.id"><span class="tag tag-brand">{{ p.category }}</span><small> P{{ p.page }}</small><h3>{{ p.title }}</h3><p>{{ p.text }}</p></article>
            <article v-if="!excerpts.length && extract.data.value?.text"><small>原页文本 · P{{ selectedPage }}</small><p>{{ extract.data.value.text }}</p></article>
            <p v-else-if="!excerpts.length && !items.pending.value && !extract.pending.value">{{ completed ? '本页没有可索引的文本片段。' : '资料发布后，这里会显示对应页的原文片段。' }}</p></div></section>
        <section class="card"><h2 class="block-heading">解析日志</h2><ul class="parse-log"><li v-for="(event,i) in events" :key="i"><time>{{ labelTime(event.stamp) }}</time> {{ event.label }}</li>
          <li v-if="job">[任务] {{ jobStage[job.stage] }}</li><li v-for="(w,i) in doc.warnings" :key="'w'+i">[提示] {{ w.message }}</li><li v-if="doc.error">[错误] {{ doc.error.message }}</li></ul></section>
      </div>
    </template>
  </WorkspacePage>
</template>
