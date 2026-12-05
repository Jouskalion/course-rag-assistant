<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, watch, watchEffect } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import RequestError from './components/RequestError.vue';
import UiIcon, { type IconName } from './components/UiIcon.vue';
import { useWorkspaceRestore } from './composables/useWorkspaceRestore';
import { useWorkspace } from './stores/workspace';
import { useDocumentUploads } from './stores/documentUploads';
import { useMaterials, sizeLabel } from './stores/materials';
import { usePreferences } from './stores/preferences';
import { useQaWrites } from './stores/qaWrites';

const route = useRoute(), router = useRouter();
const recovery = useWorkspaceRestore(), workspace = useWorkspace(), materials = useMaterials();
const uploads = useDocumentUploads(), prefs = usePreferences(), writes = useQaWrites();
const main = ref<HTMLElement | null>(null);
const searchDialog = ref<HTMLDialogElement | null>(null);
const searchInput = ref<HTMLInputElement | null>(null);
const term = ref('');
type Link = { path: string; label: string; icon: IconName };
const groups: {name: string; links: Link[]}[] = [
  { name: '学习空间', links: [
    { path: '/', label: '课程概览', icon: 'home' }, { path: '/knowledge', label: '知识点库', icon: 'layers' },
    { path: '/chat', label: 'AI 问答', icon: 'chat' }, { path: '/documents/maps', label: '思维导图', icon: 'map' }] },
  { name: '工具', links: [
    { path: '/parsing', label: '解析队列', icon: 'processing' }, { path: '/design', label: '设计系统', icon: 'palette' }] },
  { name: '系统', links: [{ path: '/settings', label: '设置', icon: 'settings' }] },
];
const extra: Link[] = [{ path: '/documents', label: '课程资料', icon: 'documents' },
  { path: '/study/assignment', label: '学习工作台', icon: 'book' }, { path: '/retrieval', label: '检索调试', icon: 'retrieval' }];
const links = [...groups.flatMap(g => g.links), ...extra];
const visibleLinks = computed(() => links.filter(item => item.label.toLowerCase().includes(term.value.trim().toLowerCase())));
const label = computed(() => route.path.startsWith('/study/') ? '学习工作台' : links.find(item => item.path === route.path)?.label ?? '课程概览');
const chatLocked = computed(() => ['pending','unknown'].includes(writes.conversations.get(workspace.knowledgeBaseId ?? '')?.phase ?? ''));
const media = window.matchMedia('(prefers-color-scheme: dark)');
const systemDark = ref(media.matches);
function changeTheme() { systemDark.value = media.matches; }
watchEffect(() => {
  const { appearance, fontSize, reduceMotion } = prefs.saved;
  document.documentElement.dataset.theme = (appearance === 'system' ? systemDark.value : appearance === 'dark') ? 'dark' : 'light';
  document.documentElement.dataset.font = fontSize;
  document.documentElement.dataset.motion = reduceMotion ? 'reduced' : 'system';
});
async function openSearch() {
  if (searchDialog.value?.open) return;
  term.value = '';
  searchDialog.value?.showModal();
  await nextTick();
  searchInput.value?.focus();
}
function navigate(path: string, search = '') {
  searchDialog.value?.close();
  void router.push({ path, query: search ? { q: search } : {} });
}
function startChat(question = '') {
  if (chatLocked.value) return;
  workspace.beginQuestion(null);
  workspace.newQuestion.question = question;
  workspace.newQuestion.title = '';
  navigate('/chat');
}
function shortcut(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !event.isComposing) {
    event.preventDefault(); void openSearch();
  }
}
function count(path: string) {
  if (path === '/knowledge') return workspace.course?.ready_chunk_count || undefined;
  if (path === '/parsing') return materials.importing.length || undefined;
}
watch([() => workspace.knowledgeBaseId, () => workspace.courseListRevision, () => route.path,
  () => (uploads.batches[workspace.knowledgeBaseId ?? ''] ?? []).map(e => e.accepted?.document.id ?? '').join(',')],
  ([id]) => void materials.refresh(typeof id === 'string' ? id : null), { immediate: true });
watch(() => route.path, async () => {
  await nextTick();
  if (main.value) { main.value.scrollTop = 0; main.value.focus({ preventScroll: true }); }
});
onMounted(() => { window.addEventListener('keydown', shortcut); media.addEventListener('change', changeTheme); });
onScopeDispose(() => { window.removeEventListener('keydown', shortcut); media.removeEventListener('change', changeTheme); });
</script>

<template>
  <a class="skip-link" href="#main-content" @click.prevent="main?.focus()">跳到主要内容</a>
  <div class="app">
    <aside class="sidebar">
      <RouterLink class="brand" to="/" aria-label="知学伴课程概览"><span class="brand-mark"><UiIcon name="book" /></span>
        <span class="brand-copy"><span class="brand-name">知学伴</span><span class="brand-sub">AI 学习助手</span></span></RouterLink>
      <nav class="nav" aria-label="主导航">
        <template v-for="group in groups" :key="group.name"><div class="nav-label">{{ group.name }}</div>
          <RouterLink v-for="item in group.links" :key="item.path" :to="item.path" :title="item.label" :aria-label="item.label"
            class="nav-item" :class="{ active: route.path === item.path }">
            <UiIcon :name="item.icon" /><span>{{ item.label }}</span><span v-if="count(item.path)" class="nav-badge">{{ count(item.path) }}</span>
          </RouterLink>
        </template>
      </nav>
      <div class="sidebar-foot">
        <RouterLink class="storage-card" to="/documents"><span class="storage-row"><span>课件存储</span><b>{{ materials.error ? '读取失败' : sizeLabel(materials.bytes) }}</b></span>
          <span class="storage-detail">{{ materials.documents.length }} 份资料 · {{ materials.published.length }} 份已解析</span></RouterLink>
        <button class="user-card" type="button" title="切换课程或打开学习工具" @click="openSearch"><span class="avatar user-avatar">知</span>
          <span class="profile-copy"><b class="user-name">{{ workspace.course?.name ?? '我的学习空间' }}</b><small class="user-meta">课程工作区</small></span>
        </button>
      </div>
    </aside>
    <div class="main">
      <header class="topbar"><div class="crumbs"><span>学习空间</span><span class="crumb-sep">/</span><b>{{ label }}</b></div>
        <span class="topbar-spacer"></span>
        <button class="searchbox global-search" type="button" @click="openSearch"><UiIcon name="search" /><span>搜索知识点 / 提问</span><kbd class="kbd">Ctrl K</kbd></button>
        <button class="btn btn-primary btn-sm" type="button" :disabled="chatLocked" @click="startChat()"><UiIcon name="sparkle" />新建对话</button>
        <RouterLink class="icon-btn" to="/parsing" title="查看解析任务" aria-label="查看解析任务"><UiIcon name="bell" /><i v-if="materials.importing.length" class="dot"></i></RouterLink>
        <RouterLink class="avatar user-avatar" to="/settings" title="工作区设置" aria-label="工作区设置">知</RouterLink>
      </header>
      <main id="main-content" ref="main" tabindex="-1" class="view-scroll scroll">
        <p v-if="recovery.pending.value" class="panel panel-message" role="status">正在打开上次的课程…</p>
        <RequestError v-else-if="recovery.error.value" :error="recovery.error.value">
          <button class="btn btn-outline" @click="recovery.restore">重试打开课程</button>
          <button class="btn btn-soft" @click="recovery.forget(); router.push('/')">重新选择课程</button>
        </RequestError>
        <RouterView v-else v-slot="{ Component }"><div :key="route.path" class="route-page anim-in"
          :class="{ 'edge-page': route.path === '/chat' || route.path === '/documents/maps' }"><component :is="Component" /></div></RouterView>
      </main>
    </div>
    <dialog ref="searchDialog" class="course-dialog command-dialog" aria-labelledby="command-title">
      <form @submit.prevent="term.trim() ? navigate('/knowledge', term.trim()) : visibleLinks[0] && navigate(visibleLinks[0].path)">
        <div class="section-head"><h2 id="command-title">搜索工作区</h2><button class="icon-btn" type="button" aria-label="关闭搜索" @click="searchDialog?.close()"><UiIcon name="close" /></button></div>
        <label class="searchbox"><UiIcon name="search" /><input ref="searchInput" v-model="term" placeholder="搜索知识点、提问或前往页面" aria-label="搜索工作区" /></label>
        <div class="command-results">
          <button v-if="term.trim()" class="nav-item" type="submit"><UiIcon name="search" />在知识点库搜索「{{ term.trim() }}」</button>
          <button v-if="term.trim()" class="nav-item" type="button" :disabled="chatLocked" @click="startChat(term.trim())"><UiIcon name="chat" />向课程提问「{{ term.trim() }}」</button>
          <button v-for="item in visibleLinks" :key="item.path" class="nav-item" type="button" @click="navigate(item.path)"><UiIcon :name="item.icon" />{{ item.label }}</button>
        </div>
      </form>
    </dialog>
  </div>
</template>
