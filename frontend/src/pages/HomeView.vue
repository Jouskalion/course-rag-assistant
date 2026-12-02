<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { KnowledgeBaseList } from '../api/generated';
import { listKnowledgeBases } from '../api/knowledgeBases';
import { useWorkspace } from '../stores/workspace';

const workspace = useWorkspace();

// 首页仅做展示与跳转，课程的新建/选择在课程管理页完成。
type HomeCard = { key: string; label: string; caption: string; icon: string; from: string; to: string; route: string };
const icons = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  document: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  book: '<path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4z"/><path d="M20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/>',
};
const cards = computed<HomeCard[]>(() => [
  { key: 'courses', label: '课程管理', caption: `${courseTotal.value} 门课程`, icon: icons.folder,
    from: '#19b8a6', to: '#2fd48a', route: '/courses' },
  { key: 'create', label: '新建课程', caption: '创建课程工作区', icon: icons.plus,
    from: '#22c37a', to: '#7ad65a', route: '/courses' },
  { key: 'documents', label: '资料管理', caption: '上传与解析 PDF', icon: icons.document,
    from: '#1f5fe0', to: '#2f8bff', route: '/documents' },
  { key: 'chat', label: '课程问答', caption: '检索并生成回答', icon: icons.chat,
    from: '#1a8ff0', to: '#35c3f5', route: '/chat' },
  { key: 'retrieval', label: '检索调试', caption: '对比三种策略', icon: icons.search,
    from: '#6f36e8', to: '#a24df0', route: '/retrieval' },
  { key: 'current', label: '当前课程', caption: workspace.course?.name ?? '尚未选择课程', icon: icons.book,
    from: '#e8483a', to: '#f78a3c', route: workspace.course ? '/documents' : '/courses' },
]);

// 课程总数只用于首页计数条，取一页最小请求即可；列表变更时跟随 revision 刷新。
const courseTotal = ref(0);
let totalRequest: AbortController | undefined;
async function loadTotal() {
  totalRequest?.abort();
  const controller = new AbortController();
  totalRequest = controller;
  try {
    const result = await listKnowledgeBases(1, 1, controller.signal);
    if (!controller.signal.aborted) courseTotal.value = result.total;
  } catch {
    if (!controller.signal.aborted) courseTotal.value = 0;
  }
}
watch(() => workspace.courseListRevision, () => void loadTotal());

const now = ref(new Date());
const pad2 = (value: number) => String(value).padStart(2, '0');
const clockText = computed(() => {
  const time = now.value;
  return `${pad2(time.getHours())}:${pad2(time.getMinutes())}:${pad2(time.getSeconds())}`;
});
const clockChars = computed(() => clockText.value.split(''));
const courseTotalChars = computed(() => String(courseTotal.value).split(''));
const currentDocumentChars = computed(() => String(workspace.course?.document_count ?? 0).split(''));
let clockTimer: ReturnType<typeof setInterval> | undefined;

onMounted(() => {
  void loadTotal();
  clockTimer = setInterval(() => { now.value = new Date(); }, 1000);
});
onUnmounted(() => {
  if (clockTimer) clearInterval(clockTimer);
  totalRequest?.abort();
});
</script>

<template>
  <header class="tech-hero" aria-labelledby="course-hero-title">
    <div class="tech-hero-skyline" aria-hidden="true">
      <svg viewBox="0 0 1200 160" preserveAspectRatio="none">
        <path fill="currentColor" opacity=".45" d="M0 160V110h40V80h25v30h20V60h14v50h36V95h22V45h18v50h30V85h20V35h14v120h40V90h26V60h16v30h32V75h22v85h34V55h18V30h14v125h42V85h24V65h18v20h32V45h20v95h36V90h16V60h20v100h30V75h22V30h14v130h40V100h20V70h16v90h30V85h22V50h18v110h36V95h16V65h20v95h42V80h24V45h14v115h30V90h20V60h16v100h32V110z"/>
      </svg>
    </div>

    <div class="tech-hero-copy">
      <h1 id="course-hero-title">WELCOME! <span>欢迎来到课程资料智能问答系统</span></h1>
    </div>

    <ul class="tech-cards" aria-label="快捷入口">
      <li v-for="card in cards" :key="card.key">
        <RouterLink class="tech-card" :to="card.route"
          :style="{ '--card-from': card.from, '--card-to': card.to }">
          <span class="tech-card-inner">
            <span class="tech-card-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" v-html="card.icon"></svg>
            </span>
            <span class="tech-card-label">{{ card.label }}</span>
            <span class="tech-card-caption">{{ card.caption }}</span>
          </span>
        </RouterLink>
      </li>
    </ul>

    <div class="tech-counter" aria-label="实时数据">
      <div class="tech-counter-group">
        <span class="tech-counter-label">当前时间</span>
        <span class="tech-digits" role="timer" :aria-label="`当前时间 ${clockText}`">
          <span v-for="(char, index) in clockChars" :key="index" class="tech-digit"
            :class="{ 'tech-digit--sep': char === ':' }" aria-hidden="true">{{ char }}</span>
        </span>
      </div>
      <div class="tech-counter-group">
        <span class="tech-counter-label">课程总数</span>
        <span class="tech-digits" role="group" :aria-label="`课程总数 ${courseTotal}`">
          <span v-for="(char, index) in courseTotalChars" :key="index" class="tech-digit" aria-hidden="true">{{ char }}</span>
        </span>
      </div>
      <div class="tech-counter-group">
        <span class="tech-counter-label">当前课程资料</span>
        <span class="tech-digits" role="group" :aria-label="`当前课程资料 ${workspace.course?.document_count ?? 0}`">
          <span v-for="(char, index) in currentDocumentChars" :key="index" class="tech-digit" aria-hidden="true">{{ char }}</span>
        </span>
      </div>
    </div>
  </header>
</template>
