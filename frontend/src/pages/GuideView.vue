<script setup lang="ts">
// 教学页：纯展示页，教用户按“建课程 → 传资料 → 提问 → 跑策略对比”的顺序使用系统。
type GuideStep = { key: string; title: string; icon: string; points: string[] };
const icons = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  document: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  tips: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><circle cx="12" cy="16.5" r="1" fill="currentColor" stroke="none"/>',
};
const steps: GuideStep[] = [
  {
    key: 'courses', title: '第一步 · 建课程', icon: icons.folder,
    points: [
      '进入「课程」页，新建一门课程；系统按课程组织资料、会话与检索。',
      '切换课程后，资料、问答和策略页都会跟随当前课程。',
    ],
  },
  {
    key: 'documents', title: '第二步 · 传资料', icon: icons.document,
    points: [
      '进入「资料」页，为当前课程上传 PDF；等待解析完成，状态变为「就绪」。',
      '保持资料「已启用」，禁用状态的资料不会被检索到。',
    ],
  },
  {
    key: 'chat', title: '第三步 · 提问', icon: icons.chat,
    points: [
      '进入「问答」页，选择课程后按 + 开启新会话，并勾选本次使用的参考资料。',
      '输入问题得到回答；回答末尾的引用编号可展开查看出处片段。',
      '资料范围只在新建会话时确定，变更范围需要再建一个新会话。',
      '对回答满意或不满意，都可以用「评价」提交反馈。',
    ],
  },
  {
    key: 'retrieval', title: '第四步 · 跑策略对比', icon: icons.search,
    points: [
      '进入「策略」页，在搜索条输入检索问题（右端放大镜即运行）。',
      '「结果条数」控制每种策略返回的片段数（1–10，用上下箭头调整）。',
      '「资料范围」勾选参与检索的资料，可一键全选或取消全选。',
      '系统并行运行三种策略：BM25 关键词、Dense 向量、Hybrid 混合，点开片段查看原文与相关度。',
      '页面底部可「导出结果 JSON」保存本次对比数据。',
    ],
  },
  {
    key: 'tips', title: '小提示', icon: icons.tips,
    points: [
      '相关度分数只在同一张策略卡片内比较大小，跨策略比较没有意义。',
      'Dense 与 Hybrid 需要调用模型生成问题向量，会产生少量模型用量；BM25 纯本地关键词检索不调用模型。',
      '页面加载或接口异常时，按页面提示重试即可。',
    ],
  },
];
</script>

<template>
  <header class="tech-hero guide-hero" aria-labelledby="guide-title">
    <div class="tech-hero-skyline" aria-hidden="true">
      <svg viewBox="0 0 1200 160" preserveAspectRatio="none">
        <path fill="currentColor" opacity=".45" d="M0 160V110h40V80h25v30h20V60h14v50h36V95h22V45h18v50h30V85h20V35h14v120h40V90h26V60h16v30h32V75h22v85h34V55h18V30h14v125h42V85h24V65h18v20h32V45h20v95h36V90h16V60h20v100h30V75h22V30h14v130h40V100h20V70h16v90h30V85h22V50h18v110h36V95h16V65h20v95h42V80h24V45h14v115h30V90h20V60h16v100h32V110z"/>
      </svg>
    </div>
    <div class="tech-hero-copy">
      <h1 id="guide-title" class="guide-title">GUIDE</h1>
      <p>四步上手：建课程 → 传资料 → 提问 → 跑策略对比</p>
    </div>

    <ol class="guide-steps">
      <li v-for="(step, index) in steps" :key="step.key" class="guide-step">
        <span class="guide-step-no" aria-hidden="true">{{ index + 1 }}</span>
        <div class="guide-step-main">
          <h2 class="guide-step-title">
            <span class="guide-step-icon" aria-hidden="true"><svg viewBox="0 0 24 24" v-html="step.icon"></svg></span>
            {{ step.title }}
          </h2>
          <ul class="guide-step-points">
            <li v-for="point in step.points" :key="point">{{ point }}</li>
          </ul>
        </div>
      </li>
    </ol>
  </header>
</template>
