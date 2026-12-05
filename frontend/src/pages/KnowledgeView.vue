<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { categories, downloadFile, questionFrom, readCoursePassages, type Passage } from '../design/passages';
import { useDocumentRead } from '../composables/useDocumentRead';
import { useMaterials } from '../stores/materials';
import { usePreferences } from '../stores/preferences';
import { useWorkspace } from '../stores/workspace';
import WorkspacePage from '../components/WorkspacePage.vue';
import OriginalViewer from '../components/OriginalViewer.vue';
import RequestError from '../components/RequestError.vue';
import UiIcon from '../components/UiIcon.vue';

const materials = useMaterials(), workspace = useWorkspace(), prefs = usePreferences();
const router = useRouter(), route = useRoute();
const points = useDocumentRead<Passage[]>();
const all = computed(() => points.data.value ?? []);
const docId = ref(''), tag = ref(''), page = ref(1), term = ref('');
const mode = ref(prefs.saved.knowledgeView);
const sort = ref('page'), selected = ref<string[]>([]), notice = ref('');
const preview = ref<Passage | null>(null), originalPage = ref(1), reader = ref<HTMLDialogElement | null>(null);
watch(() => route.query.q, q => { term.value = typeof q === 'string' ? q : ''; }, { immediate: true });
function reload() { return points.load(signal => readCoursePassages(materials.published, signal)); }
watch(() => [materials.courseId, ...materials.published.map(doc => doc.id + ':' + doc.chunk_count)].join('/'), () => {
  selected.value = []; docId.value = ''; notice.value = ''; preview.value = null; reader.value?.close(); void reload();
}, { immediate: true });
const scoped = computed(() => {
  const query = term.value.toLocaleLowerCase().trim();
  return all.value.filter(p => (!docId.value || p.document.id === docId.value) &&
    (!query || (p.text+' '+p.document.file_name).toLocaleLowerCase().includes(query)));
});
const filtered = computed(() => {
  const items = scoped.value.filter(p => !tag.value || p.category === tag.value);
  return items.sort((a, b) => {
    const category = sort.value === 'type' ? a.category.localeCompare(b.category, 'zh-CN') : 0;
    return category || a.page - b.page || a.document.file_name.localeCompare(b.document.file_name, 'zh-CN')
      || a.document.id.localeCompare(b.document.id) || a.ordinal - b.ordinal;
  });
});
const last = computed(() => Math.max(1, Math.ceil(filtered.value.length / 6)));
const visible = computed(() => filtered.value.slice((page.value - 1) * 6, page.value * 6));
const picked = computed(() => all.value.filter(p => selected.value.includes(p.id)));
watch([term, docId, tag, sort], () => { page.value = 1; });
watch(last, n => { page.value = Math.min(page.value, n); });
function tone(name: string) { return 'tag-' + categories.find(c => c.name === name)?.tone; }
async function open(p: Passage) {
  preview.value = p; originalPage.value = p.page; await nextTick(); reader.value?.showModal();
}
function ask(items: Passage[]) {
  if (!items.length || !workspace.course) return;
  if (items.some(p => !p.document.enabled)) { notice.value = '请先在课程资料中启用选中的课件。'; return; }
  const prompt = questionFrom(items);
  if (Array.from(prompt).length > 2000) { notice.value = '所选条目超出单次提问长度，请减少选项。'; return; }
  workspace.beginQuestion([...new Set(items.map(p => p.document.id))]); workspace.newQuestion.question = prompt;
  workspace.newQuestion.title = ''; void router.push('/chat');
}
function exportPoints() {
  const data = filtered.value.map(p => '## '+p.title+'\n\n'+p.category+' · '+p.document.file_name+' · P'+p.page+'\n\n'+p.text);
  downloadFile(new Blob([data.join('\n\n')], { type: 'text/markdown;charset=utf-8' }), (workspace.course?.name ?? '课程')+'-知识点.md');
}
</script>
<template>
  <WorkspacePage title="知识点库" description="按课件原文整理知识点，查看出处或加入问答。" empty-hint="选择课程后，即可按类别和页码浏览知识点。" compact>
    <header class="spec-page-head"><div><h1 class="page-title">{{ workspace.course?.name }}</h1>
      <div class="meta-line"><span class="tag tag-success">知识点库</span><span>{{ materials.published.length }} 份课件</span><span>{{ all.length }} 个片段</span></div></div>
      <div class="button-group"><button class="btn btn-outline" :disabled="!filtered.length" @click="exportPoints"><UiIcon name="download" />导出知识点</button>
        <button class="btn btn-primary" :disabled="points.pending.value || materials.pending" @click="materials.refresh().then(reload)"><UiIcon name="refresh" />重新读取</button></div>
    </header>
    <div class="card knowledge-tools"><label class="searchbox"><UiIcon name="search" /><input v-model="term" type="search" placeholder="搜索知识点、公式或关键词…" aria-label="搜索知识点" /></label>
      <div class="chip-group"><button class="chip" :class="{ active: !tag }" @click="tag = ''">全部 {{ scoped.length }}</button>
        <button v-for="c in categories" :key="c.name" class="chip" :class="{ active: tag === c.name }" @click="tag = c.name">{{ c.name }} {{ scoped.filter(p => p.category === c.name).length }}</button></div>
      <div class="segmented"><button :class="{ active: mode === 'cards' }" @click="mode = 'cards'">卡片</button><button :class="{ active: mode === 'list' }" @click="mode = 'list'">列表</button></div>
      <select v-model="sort" class="select-compact" aria-label="知识点排序"><option value="page">按页码排序</option><option value="type">按类型排序</option></select>
    </div>
    <RequestError v-if="materials.error || points.error.value" :error="(materials.error ?? points.error.value)!"><button class="btn btn-outline btn-sm" @click="materials.refresh().then(reload)">重试</button></RequestError>
    <div class="knowledge-layout">
      <aside class="card outline-panel"><h2>课程大纲</h2><button class="outline-item" :class="{ active: !docId }" @click="docId = ''"><UiIcon name="book"/>全部课件 <small>{{ all.length }}</small></button>
        <button v-for="doc in materials.published" :key="doc.id" class="outline-item" :class="{ active: docId === doc.id }" @click="docId = doc.id"><UiIcon name="document"/><span>{{ doc.file_name }}</span><small>{{ doc.chunk_count }}</small></button>
        <div class="outline-footer"><span>已勾选 {{ picked.length }} 个</span><button class="btn btn-soft btn-sm" :disabled="!picked.length" @click="ask(picked)">作为问答上下文</button></div>
      </aside>
      <section><p v-if="notice" class="notice" role="status">{{ notice }}</p>
        <div v-if="materials.pending && !materials.documents.length || points.pending.value" class="kp-grid" role="status" aria-label="正在读取知识点"><div v-for="n in 6" :key="n" class="skeleton skeleton-card"></div></div>
        <div v-else-if="visible.length" class="kp-grid" :class="{ 'as-list': mode === 'list' }">
          <article v-for="p in visible" :key="p.id" class="kp-card" :class="{ selected: selected.includes(p.id) }">
            <div class="point-top"><span class="tag" :class="tone(p.category)">{{ p.category }}</span><button class="tag tag-outline" :aria-label="'查看原文 P'+p.page" @click="open(p)">P{{ p.page }}</button>
              <input v-model="selected" type="checkbox" :value="p.id" :aria-label="'选择 '+p.title" /></div>
            <h3 class="kp-title">{{ p.title }}</h3><p class="kp-sum">{{ p.text }}</p>
            <div class="kp-meta"><span :title="p.document.file_name">{{ p.document.file_name }}</span><div class="kp-actions">
              <button class="icon-btn" title="查看原页" aria-label="查看原页" @click="open(p)"><UiIcon name="document" /></button>
              <button class="icon-btn" title="提问" aria-label="就此知识点提问" @click="ask([p])"><UiIcon name="chat" /></button></div></div>
          </article>
        </div>
        <div v-else class="card spec-empty"><UiIcon name="layers"/><h2>{{ all.length ? '没有匹配的知识点' : '还没有知识点' }}</h2>
          <p>{{ all.length ? '调整搜索词、课件或分类后再试。' : '上传并解析一份课件后，知识点会出现在这里。' }}</p>
          <RouterLink v-if="!all.length" class="btn btn-primary" to="/documents">导入课件</RouterLink></div>
        <div v-if="filtered.length" class="pager-line"><span>显示 {{ (page-1)*6+1 }}–{{ Math.min(page*6,filtered.length) }} 条，共 {{ filtered.length }} 条</span>
          <div class="button-group"><button class="btn btn-outline btn-sm" :disabled="page===1" @click="page--">上一页</button><b>{{ page }} / {{ last }}</b><button class="btn btn-outline btn-sm" :disabled="page===last" @click="page++">下一页</button></div></div>
      </section>
    </div>
    <dialog ref="reader" class="course-dialog chat-citation-dialog" @close="preview=null"><template v-if="preview">
      <div class="reader-heading"><h2>{{ preview.document.file_name }} · P{{ preview.page }}</h2><button class="btn btn-outline" autofocus @click="reader?.close()">返回知识点库</button></div>
      <OriginalViewer v-model:page-number="originalPage" :document-id="preview.document.id" :known="preview.document" :reference-page="preview.page" reference-label="回到出处" /></template></dialog>
  </WorkspacePage>
</template>
