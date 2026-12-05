<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { request } from '../api/http';
import type { Health } from '../api/generated';
import { useDocumentRead } from '../composables/useDocumentRead';
import { defaults, usePreferences } from '../stores/preferences';
import { useWorkspace } from '../stores/workspace';
import UiIcon from '../components/UiIcon.vue';

const prefs = usePreferences(), workspace = useWorkspace();
const form = reactive({ ...prefs.saved }), health = useDocumentRead<Health>();
const dirty = computed(() => JSON.stringify(form) !== JSON.stringify(prefs.saved));
const status = ref(''), active = ref('model');
const sections = [{id:'model', name:'模型与 API', mark:'模'}, {id:'knowledge',name:'知识点设置',mark:'抽'},
  {id:'appearance',name:'外观',mark:'观'},{id:'data',name:'数据与隐私',mark:'数'},{id:'workspace',name:'工作区',mark:'课'}];
function go(id: string) {
  active.value = id; document.getElementById('setting-'+id)?.scrollIntoView({block:'start'});
}
function connect() { return health.load(s => request<Health>('/health', {signal:AbortSignal.any([s,AbortSignal.timeout(10000)]),cache:'no-store'})); }
function save() {
  try { prefs.save({...form}); status.value = '已保存到当前浏览器。'; }
  catch { status.value = '浏览器存储不可用，请允许站点保存偏好后重试。'; }
}
onMounted(connect);
</script>
<template>
  <header class="spec-page-head"><div><h1 class="page-title">设置</h1><p class="page-desc">查看模型连接，配置知识点浏览与界面偏好。个人偏好保存在当前浏览器。</p></div></header>
  <div class="settings-layout">
    <nav class="card settings-nav" aria-label="设置分类"><button v-for="item in sections" :key="item.id" class="nav-item" :class="{active:active===item.id}" @click="go(item.id)"><span>{{ item.mark }}</span>{{ item.name }}</button></nav>
    <form class="settings-form" @submit.prevent="save">
      <section id="setting-model" class="card setting-card"><header class="section-head"><div><h2>模型与 API</h2><p>课程问答使用后端配置的模型服务</p></div>
        <span class="tag" :class="health.data.value?.model_configured ? 'tag-success' : 'tag-warn'"><i class="dotc"></i>{{ health.pending.value ? '正在检查' : health.error.value ? '服务不可达' : health.data.value?.model_configured ? '服务端已配置' : '待配置' }}</span></header>
        <div class="settings-fields"><label>模型服务<input class="input" readonly value="由课程服务统一管理" /></label><label>当前课程的向量模型<input class="input" readonly :value="workspace.course?.embedding_model || '选课后可查看'" /></label>
          <div class="wide"><label>API Key</label><div class="key-line"><input class="input" aria-label="服务端凭据状态" readonly value="凭据由服务端保管" /><button type="button" class="btn btn-outline" :disabled="health.pending.value" @click="connect">检查服务连接</button></div>
          <small>{{ health.error.value?.message ?? (health.data.value?.database_ready ? '课程服务已连接，数据库已就绪。' : '连接状态来自课程服务。') }}</small></div>
          <label>问答检索策略<select v-model="form.strategy" class="input"><option value="hybrid">混合检索</option><option value="bm25">关键词检索 · BM25</option><option value="dense">向量检索</option></select><small>用于后续新提交的问题</small></label>
          <label>每轮检索片段数 <b class="tag tag-brand">{{ form.topK }}</b><input v-model.number="form.topK" type="range" min="1" max="10" aria-label="每轮检索片段数" /><small>从匹配的课件中选择 1–10 个片段</small></label>
          <div class="wide"><label>回答依据</label><p class="static-field">回答使用所选课程资料，并提供可回到原页的引用。资料依据不足时，问答页会显示对应状态。</p></div>
        </div>
      </section>
      <section id="setting-knowledge" class="card setting-card"><header class="section-head"><div><h2>知识点设置</h2><p>决定首次打开知识点库时的呈现方式</p></div></header>
        <label>默认视图<select v-model="form.knowledgeView" class="input"><option value="cards">卡片</option><option value="list">列表</option></select></label>
        <div class="setting-note"><b>课件分类</b><div class="chip-group"><span v-for="(c,i) in ['概念','公式','定理','案例','易错点']" :key="c" class="tag" :class="['tag-brand','tag-accent','tag-teal','tag-rose','tag-warn'][i]">{{ c }}</span></div><small>按课件片段中的文字线索分类，保留原文和页码。</small></div>
      </section>
      <section id="setting-appearance" class="card setting-card"><header class="section-head"><div><h2>外观与动效</h2><p>调整阅读环境</p></div></header>
        <div class="settings-fields"><label>界面主题<select v-model="form.appearance" class="input"><option value="light">浅色</option><option value="dark">深色</option><option value="system">跟随系统</option></select></label>
          <label>阅读字号<select v-model="form.fontSize" class="input"><option value="small">小</option><option value="standard">标准</option><option value="large">大</option></select></label></div>
        <div class="switch-row"><div><div class="t">减少动效</div><div class="d">关闭过渡和入场动画，同时尊重系统的减少动态效果偏好。</div></div>
          <button type="button" role="switch" aria-label="减少动效" :aria-checked="form.reduceMotion" class="switch" :class="{on:form.reduceMotion}" @click="form.reduceMotion=!form.reduceMotion"></button></div>
      </section>
      <section id="setting-data" class="card setting-card"><h2>数据与隐私</h2><p>课程、导图和问答记录由课程服务保存。此处保存的内容仅包含检索和显示偏好。</p><RouterLink class="btn btn-outline btn-sm" to="/documents">管理课程资料</RouterLink></section>
      <section id="setting-workspace" class="card setting-card"><h2>工作区</h2><p>{{ workspace.course?.name ?? '尚未选择课程' }}</p><div class="button-group"><RouterLink class="btn btn-outline btn-sm" to="/">切换课程</RouterLink><RouterLink class="btn btn-soft btn-sm" to="/study/assignment">学习工作台</RouterLink><RouterLink class="btn btn-outline btn-sm" to="/retrieval">检索调试</RouterLink></div></section>
      <footer class="settings-save"><span role="status">{{ dirty ? '有尚未保存的更改' : status }}</span><button type="button" class="btn btn-outline" @click="Object.assign(form,defaults); status = ''">恢复默认设置</button><button class="btn btn-primary" :disabled="!dirty">保存设置</button></footer>
    </form>
  </div>
</template>
