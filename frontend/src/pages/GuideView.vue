<script setup lang="ts">
// 教学页：纯展示页，按建课程 → 传资料 → 提问 → 跑策略对比的顺序教用户使用系统。
import { onMounted, onUnmounted, ref } from 'vue';

type GuideStep = { key: string; title: string; icon?: string; page?: { name: string; to: string }; points: string[] };
const icons = {
  course: '<path d="M12 2.5l2.4 7.1 7.1 2.4-7.1 2.4L12 21.5l-2.4-7.1L2.5 12l7.1-2.4z" fill="#ffd24a" stroke="none"/>',
  document: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  chat: '<path d="M21 11.5a8.38 8.38 0 0 1-8.5 8.5 8.38 8.38 0 0 1-3.7-.9L3 21l1.9-5.8a8.38 8.38 0 0 1-.9-3.7 8.5 8.5 0 0 1 8.5-8.5 8.38 8.38 0 0 1 8.5 8.5z" fill="#ffffff" stroke="#ffffff"/><circle cx="8.3" cy="11.5" r="1.4" fill="#1f2023" stroke="none"/><circle cx="12.5" cy="11.5" r="1.4" fill="#1f2023" stroke="none"/><circle cx="16.7" cy="11.5" r="1.4" fill="#1f2023" stroke="none"/>',
  search: '<rect x="4" y="9.5" width="6.5" height="10.5" rx="2" fill="currentColor" stroke="none"/><rect x="13.5" y="4" width="6.5" height="16" rx="2" fill="currentColor" stroke="none"/>',
};
const steps: GuideStep[] = [
  {
    key: 'courses', title: '建课程', icon: icons.course, page: { name: '课程', to: '/courses' },
    points: [
      '进入 课程 页，新建一门课程；系统按课程组织资料、会话与检索。',
      '切换课程后，资料、问答和策略页都会跟随当前课程。',
    ],
  },
  {
    key: 'documents', title: '传资料', icon: icons.document, page: { name: '资料', to: '/documents' },
    points: [
      '进入 资料 页，为当前课程上传 PDF；等待解析完成，状态变为 就绪。',
      '保持资料 已启用，禁用状态的资料不会被检索到。',
    ],
  },
  {
    key: 'chat', title: '提问', icon: icons.chat, page: { name: '问答', to: '/chat' },
    points: [
      '进入 问答 页，选择课程后按 + 开启新会话，并勾选本次使用的参考资料。',
      '输入问题得到回答；回答末尾的引用编号可展开查看出处片段。',
      '资料范围只在新建会话时确定，变更范围需要再建一个新会话。',
      '对回答满意或不满意，都可以用 评价 提交反馈。',
    ],
  },
  {
    key: 'retrieval', title: '跑策略对比', icon: icons.search, page: { name: '策略', to: '/retrieval' },
    points: [
      '进入 策略 页，在搜索条输入检索问题（右端放大镜即运行）。',
      '结果条数 控制每种策略返回的片段数（1–10，用上下箭头调整）。',
      '资料范围 勾选参与检索的资料，可一键全选或取消全选。',
      '系统并行运行三种策略：BM25 关键词、Dense 向量、Hybrid 混合，点开片段查看原文与相关度。',
      '页面底部可 导出结果 JSON 保存本次对比数据。',
    ],
  },
  {
    key: 'tips', title: '小提示', points: [
      '相关度分数只在同一张策略卡片内比较大小，跨策略比较没有意义。',
      'Dense 与 Hybrid 需要调用模型生成问题向量，会产生少量模型用量；BM25 纯本地关键词检索不调用模型。',
      '页面加载或接口异常时，按页面提示重试即可。',
    ],
  },
];

// 第一个要点里的页面名换成 图标+链接（点击跳转对应页面）。
type Segment = { text: string; link: boolean };
function splitPoint(point: string, name: string): Segment[] {
  const index = point.indexOf(name);
  if (index === -1) return [{ text: point, link: false }];
  return [
    { text: point.slice(0, index), link: false },
    { text: name, link: true },
    { text: point.slice(index + name.length), link: false },
  ];
}

// GUIDE 标题动画：入场弹跳两下 + 字母依次扫光，每 5 秒换 key 重放（与首页 WELCOME 同机制）。
const guideChars = 'GUIDE'.split('');
const heroKey = ref(0);
let heroTimer: ReturnType<typeof setInterval> | undefined;

onMounted(() => { heroTimer = setInterval(() => { heroKey.value++; }, 5000); });
onUnmounted(() => { if (heroTimer) clearInterval(heroTimer); });
</script>

<template>
  <header class="tech-hero guide-hero" aria-labelledby="guide-title">
    <div class="tech-hero-skyline" aria-hidden="true">
      <svg viewBox="0 0 1200 160" preserveAspectRatio="none">
        <path fill="currentColor" opacity=".45" d="M0 160V110h40V80h25v30h20V60h14v50h36V95h22V45h18v50h30V85h20V35h14v120h40V90h26V60h16v30h32V75h22v85h34V55h18V30h14v125h42V85h24V65h18v20h32V45h20v95h36V90h16V60h20v100h30V75h22V30h14v130h40V100h20V70h16v90h30V85h22V50h18v110h36V95h16V65h20v95h42V80h24V45h14v115h30V90h20V60h16v100h32V110z"/>
      </svg>
    </div>
    <div class="tech-hero-copy">
      <h1 id="guide-title" :key="heroKey" class="guide-title" aria-label="GUIDE">
        <span v-for="(char, index) in guideChars" :key="index" class="guide-char"
          :style="{ '--char-i': index }" aria-hidden="true">{{ char }}</span>
      </h1>
    </div>

    <ol class="guide-steps">
      <li v-for="(step, index) in steps" :key="step.key" class="guide-step">
        <span class="guide-step-no" aria-hidden="true">{{ index + 1 }}</span>
        <div class="guide-step-main">
          <h2 class="guide-step-title">{{ step.title }}</h2>
          <ul class="guide-step-points">
            <li v-for="(point, pi) in step.points" :key="point">
              <!-- 第一个要点：页面名渲染为 图标+跳转链接；其余要点纯文本。 -->
              <template v-if="pi === 0 && step.page">
                <template v-for="(seg, si) in splitPoint(point, step.page.name)" :key="si">
                  <RouterLink v-if="seg.link" class="guide-link" :to="step.page.to">
                    <span class="guide-link-icon" aria-hidden="true"><svg viewBox="0 0 24 24" v-html="step.icon"></svg></span>{{ seg.text }}
                  </RouterLink>
                  <template v-else>{{ seg.text }}</template>
                </template>
              </template>
              <template v-else>{{ point }}</template>
            </li>
          </ul>
        </div>
        <!-- 垂直步骤指示：向下箭头水平置中指向下一步，最后一步没有。 -->
        <div v-if="index < steps.length - 1" class="guide-step-arrow" aria-hidden="true">
          <svg viewBox="0 0 16 16"><path d="M8 2v10M3.5 8.5L8 13l4.5-4.5"/></svg>
        </div>
      </li>
    </ol>
  </header>
</template>
