<script setup lang="ts">
function jump(id: string) { document.getElementById(id)?.scrollIntoView({ block: 'start' }); }
</script>

<template>
<div class="ds-wrap">

  <div class="ds-hero">
    <div style="font-size:12px;font-weight:600;color:var(--brand-600);letter-spacing:.1em;">DESIGN SYSTEM v1.0</div>
    <h1 style="margin-top:10px;">知学伴 · 学习助手前端设计规范</h1>
    <p>靛蓝科技风：白底画布 + 靛蓝主色 + 冷灰层级。字号层级 7 级、圆角 6 档、阴影 5 档、动效 4 档，所有页面组件均由此令牌驱动，保证开发实现与设计稿一致。</p>
    <div class="ds-nav">
      <a href="#color" @click.prevent="jump('color')">色彩</a><a href="#type" @click.prevent="jump('type')">字体</a><a href="#space" @click.prevent="jump('space')">间距与圆角</a>
      <a href="#comp" @click.prevent="jump('comp')">组件</a><a href="#motion" @click.prevent="jump('motion')">动效</a><a href="#layout" @click.prevent="jump('layout')">页面骨架</a>
    </div>
  </div>

  <!-- 色彩 -->
  <section class="ds-sec" id="color">
    <h2>色彩</h2>
    <div class="ds-lead">主色仅用于“行动点”（按钮、激活态、进度），页面中靛蓝实色面积不超过 10%，其余由中性灰承担层级。</div>

    <div class="demo-label">品牌色 · BRAND（#4F46E5）</div>
    <div style="display:grid;grid-template-columns:repeat(10,1fr);gap:10px;margin-bottom:22px;">
      <div class="swatch"><div class="chipc" style="background:#EEF2FF"></div><div class="meta"><div class="nm">50</div><div class="hx">#EEF2FF</div></div></div>
      <div class="swatch"><div class="chipc" style="background:#E0E7FF"></div><div class="meta"><div class="nm">100</div><div class="hx">#E0E7FF</div></div></div>
      <div class="swatch"><div class="chipc" style="background:#C7D2FE"></div><div class="meta"><div class="nm">200</div><div class="hx">#C7D2FE</div></div></div>
      <div class="swatch"><div class="chipc" style="background:#A5B4FC"></div><div class="meta"><div class="nm">300</div><div class="hx">#A5B4FC</div></div></div>
      <div class="swatch"><div class="chipc" style="background:#818CF8"></div><div class="meta"><div class="nm">400</div><div class="hx">#818CF8</div></div></div>
      <div class="swatch"><div class="chipc" style="background:#6366F1"></div><div class="meta"><div class="nm">500</div><div class="hx">#6366F1</div></div></div>
      <div class="swatch"><div class="chipc" style="background:#4F46E5"></div><div class="meta"><div class="nm">600 主色</div><div class="hx">#4F46E5</div></div></div>
      <div class="swatch"><div class="chipc" style="background:#4338CA"></div><div class="meta"><div class="nm">700</div><div class="hx">#4338CA</div></div></div>
      <div class="swatch"><div class="chipc" style="background:#3730A3"></div><div class="meta"><div class="nm">800</div><div class="hx">#3730A3</div></div></div>
      <div class="swatch"><div class="chipc" style="background:#312E81"></div><div class="meta"><div class="nm">900</div><div class="hx">#312E81</div></div></div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;">
      <div>
        <div class="demo-label">中性色 · INK</div>
        <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px;">
          <div class="swatch"><div class="chipc" style="background:#0F172A"></div><div class="meta"><div class="nm">900</div><div class="hx">#0F172A</div></div></div>
          <div class="swatch"><div class="chipc" style="background:#334155"></div><div class="meta"><div class="nm">700</div><div class="hx">#334155</div></div></div>
          <div class="swatch"><div class="chipc" style="background:#64748B"></div><div class="meta"><div class="nm">500</div><div class="hx">#64748B</div></div></div>
          <div class="swatch"><div class="chipc" style="background:#CBD5E1"></div><div class="meta"><div class="nm">300</div><div class="hx">#CBD5E1</div></div></div>
          <div class="swatch"><div class="chipc" style="background:#F1F5F9"></div><div class="meta"><div class="nm">100</div><div class="hx">#F1F5F9</div></div></div>
        </div>
        <div class="demo-label mt-4">语义色 · SEMANTIC</div>
        <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px;">
          <div class="swatch"><div class="chipc" style="background:#10B981"></div><div class="meta"><div class="nm">成功</div><div class="hx">#10B981</div></div></div>
          <div class="swatch"><div class="chipc" style="background:#F59E0B"></div><div class="meta"><div class="nm">警告</div><div class="hx">#F59E0B</div></div></div>
          <div class="swatch"><div class="chipc" style="background:#EF4444"></div><div class="meta"><div class="nm">危险</div><div class="hx">#EF4444</div></div></div>
          <div class="swatch"><div class="chipc" style="background:#0EA5E9"></div><div class="meta"><div class="nm">辅助</div><div class="hx">#0EA5E9</div></div></div>
          <div class="swatch"><div class="chipc" style="background:#8B5CF6"></div><div class="meta"><div class="nm">紫</div><div class="hx">#8B5CF6</div></div></div>
        </div>
      </div>
      <div>
        <div class="demo-label">用法示例</div>
        <div class="demo-box">
          <div class="flex gap-3" style="flex-wrap:wrap;">
            <span class="tag tag-brand">品牌标签</span>
            <span class="tag tag-accent">引用</span>
            <span class="tag tag-success">已完成</span>
            <span class="tag tag-warn">待校对</span>
            <span class="tag tag-danger">错误</span>
            <span class="tag tag-teal">定理</span>
            <span class="tag tag-rose">案例</span>
            <span class="tag tag-violet">辅助</span>
            <span class="tag tag-outline">默认</span>
          </div>
          <div class="flex gap-3 mt-4">
            <button class="btn btn-primary">主要按钮</button>
            <button class="btn btn-outline">次要按钮</button>
            <button class="btn btn-soft">轻量按钮</button>
            <button class="btn btn-ghost">文字按钮</button>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- 字体 -->
  <section class="ds-sec" id="type">
    <h2>字体</h2>
    <div class="ds-lead">字体族 Inter + Noto Sans SC / PingFang SC；正文 14px，标题靠字重与字距拉开层级，正文行高 22px。</div>
    <table class="spec-table">
      <thead><tr><th style="width:150px;">令牌</th><th style="width:170px;">字号 / 行高</th><th style="width:90px;">字重</th><th style="width:130px;">字距</th><th>示例</th></tr></thead>
      <tbody>
        <tr><td>display</td><td>28px / 36px</td><td>700</td><td>-0.02em</td><td><span style="font-size:28px;font-weight:700;letter-spacing:-.02em;color:var(--ink-900)">AI 学习助手 Aa 123</span></td></tr>
        <tr><td>h1 页面标题</td><td>24px / 32px</td><td>700</td><td>-0.02em</td><td><span style="font-size:24px;font-weight:700;letter-spacing:-.02em;color:var(--ink-900)">课程概览</span></td></tr>
        <tr><td>h2 区块标题</td><td>20px / 28px</td><td>600</td><td>-0.01em</td><td><span style="font-size:20px;font-weight:600;color:var(--ink-900)">最近课程</span></td></tr>
        <tr><td>h3 卡片标题</td><td>16px / 24px</td><td>650</td><td>-0.01em</td><td><span style="font-size:16px;font-weight:650;color:var(--ink-900)">过拟合（Overfitting）</span></td></tr>
        <tr><td>body-lg</td><td>16px / 26px</td><td>400</td><td>0</td><td><span style="font-size:16px;color:var(--ink-700)">上传课件后，AI 自动提取知识点并建立索引。</span></td></tr>
        <tr><td>body 正文</td><td>14px / 22px</td><td>400</td><td>0</td><td><span style="font-size:14px;color:var(--ink-700)">模型在训练集上表现优异，但在测试集上显著下降。</span></td></tr>
        <tr><td>sm 辅助说明</td><td>13px / 20px</td><td>400</td><td>0</td><td><span style="font-size:13px;color:var(--ink-500)">共 24 个知识点 · 平均置信度 94%</span></td></tr>
        <tr><td>xs 标签</td><td>12px / 18px</td><td>500</td><td>0</td><td><span style="font-size:12px;color:var(--ink-500)">来源 P12 · 第 3 章</span></td></tr>
        <tr><td>2xs 微标签</td><td>11px / 16px</td><td>600</td><td>0.06em</td><td><span style="font-size:11px;font-weight:600;letter-spacing:.06em;color:var(--ink-400)">解析完成</span></td></tr>
      </tbody>
    </table>
  </section>

  <!-- 间距 -->
  <section class="ds-sec" id="space">
    <h2>间距 · 圆角 · 阴影</h2>
    <div class="ds-lead">间距以 4px 为基准步进；圆角 14px 用于卡片、10px 用于控件、999px 用于胶囊；阴影随层级递进，仅 3 档常用。</div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:18px;">
      <div class="demo-box">
        <div class="demo-label">间距 SCALE</div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;align-items:center;gap:10px;"><span style="width:4px;height:14px;background:var(--brand-400);"></span><span style="font-size:12.5px;color:var(--ink-600)">gap-1 · 4px</span></div>
          <div style="display:flex;align-items:center;gap:10px;"><span style="width:8px;height:14px;background:var(--brand-400);"></span><span style="font-size:12.5px;color:var(--ink-600)">gap-2 · 8px</span></div>
          <div style="display:flex;align-items:center;gap:10px;"><span style="width:12px;height:14px;background:var(--brand-400);"></span><span style="font-size:12.5px;color:var(--ink-600)">gap-3 · 12px</span></div>
          <div style="display:flex;align-items:center;gap:10px;"><span style="width:16px;height:14px;background:var(--brand-400);"></span><span style="font-size:12.5px;color:var(--ink-600)">gap-4 · 16px</span></div>
          <div style="display:flex;align-items:center;gap:10px;"><span style="width:20px;height:14px;background:var(--brand-400);"></span><span style="font-size:12.5px;color:var(--ink-600)">gap-5 · 20px</span></div>
          <div style="display:flex;align-items:center;gap:10px;"><span style="width:24px;height:14px;background:var(--brand-400);"></span><span style="font-size:12.5px;color:var(--ink-600)">gap-6 · 24px</span></div>
          <div style="display:flex;align-items:center;gap:10px;"><span style="width:32px;height:14px;background:var(--brand-400);"></span><span style="font-size:12.5px;color:var(--ink-600)">gap-7 · 32px</span></div>
        </div>
      </div>
      <div class="demo-box">
        <div class="demo-label">圆角 RADIUS</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <div style="width:58px;height:58px;background:var(--brand-50);border:1px solid var(--brand-200);border-radius:6px;display:grid;place-items:center;font-size:11px;color:var(--brand-700)">6</div>
          <div style="width:58px;height:58px;background:var(--brand-50);border:1px solid var(--brand-200);border-radius:8px;display:grid;place-items:center;font-size:11px;color:var(--brand-700)">8</div>
          <div style="width:58px;height:58px;background:var(--brand-50);border:1px solid var(--brand-200);border-radius:10px;display:grid;place-items:center;font-size:11px;color:var(--brand-700)">10</div>
          <div style="width:58px;height:58px;background:var(--brand-50);border:1px solid var(--brand-200);border-radius:14px;display:grid;place-items:center;font-size:11px;color:var(--brand-700)">14</div>
          <div style="width:58px;height:58px;background:var(--brand-50);border:1px solid var(--brand-200);border-radius:20px;display:grid;place-items:center;font-size:11px;color:var(--brand-700)">20</div>
          <div style="width:58px;height:58px;background:var(--brand-50);border:1px solid var(--brand-200);border-radius:999px;display:grid;place-items:center;font-size:11px;color:var(--brand-700)">999</div>
        </div>
      </div>
      <div class="demo-box">
        <div class="demo-label">阴影 ELEVATION</div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;">
          <div style="width:66px;height:56px;border-radius:10px;background:#fff;box-shadow:var(--sh-xs);display:grid;place-items:center;font-size:11px;color:var(--ink-500)">xs</div>
          <div style="width:66px;height:56px;border-radius:10px;background:#fff;box-shadow:var(--sh-sm);display:grid;place-items:center;font-size:11px;color:var(--ink-500)">sm</div>
          <div style="width:66px;height:56px;border-radius:10px;background:#fff;box-shadow:var(--sh-md);display:grid;place-items:center;font-size:11px;color:var(--ink-500)">md</div>
          <div style="width:66px;height:56px;border-radius:10px;background:#fff;box-shadow:var(--sh-lg);display:grid;place-items:center;font-size:11px;color:var(--ink-500)">lg</div>
          <div style="width:66px;height:56px;border-radius:10px;background:#fff;box-shadow:var(--sh-brand);display:grid;place-items:center;font-size:11px;color:var(--ink-500)">brand</div>
        </div>
      </div>
    </div>
  </section>

  <!-- 组件 -->
  <section class="ds-sec" id="comp">
    <h2>组件与状态</h2>
    <div class="ds-lead">下列为各组件的默认 / 悬停 / 按下 / 聚焦 / 禁用状态，静态呈现以便对齐实现细节。</div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;">
      <div class="demo-box">
        <div class="demo-label">按钮 BUTTON（36px 高，radius 8px）</div>
        <div class="flex gap-3" style="flex-wrap:wrap;align-items:center;">
          <button class="btn btn-primary">默认</button>
          <button class="btn btn-primary is-hover">悬停</button>
          <button class="btn btn-primary is-active">按下</button>
          <button class="btn btn-primary is-focus">聚焦</button>
          <button class="btn btn-primary" disabled>禁用</button>
        </div>
        <div class="flex gap-3 mt-4" style="flex-wrap:wrap;align-items:center;">
          <button class="btn btn-outline">主要操作</button>
          <button class="btn btn-outline is-hover">主要操作</button>
          <button class="btn btn-soft">次级操作</button>
          <button class="btn btn-ghost">文字操作</button>
          <button class="btn btn-danger">危险操作</button>
          <button class="btn btn-outline btn-sm">小号 30px</button>
          <button class="btn btn-primary btn-lg">大号 44px</button>
        </div>
      </div>

      <div class="demo-box">
        <div class="demo-label">卡片 CARD · 悬停上浮 2px</div>
        <div class="card card-hover is-hover" style="padding:16px;">
          <div style="font-size:14px;font-weight:600;color:var(--ink-900)">知识点卡片（悬停态）</div>
          <div style="font-size:12.5px;color:var(--ink-500);margin-top:6px;line-height:19px;">hover: translateY(-2px) + shadow-md + 边框变 brand-200，左侧出现 3px 靛蓝指示条。</div>
        </div>
        <div class="demo-label mt-5">表单 CONTROL</div>
        <div class="field mb-3"><label class="field-label">默认</label><input class="input" placeholder="请输入课程名称"></div>
        <div class="field mb-3"><label class="field-label">聚焦</label><input class="input is-focus" value="机器学习导论"></div>
        <div class="field"><label class="field-label">错误</label><input class="input is-error" value="API Key"><span class="field-hint" style="color:var(--danger-600)">密钥无效，请检查后重试</span></div>
      </div>

      <div class="demo-box">
        <div class="demo-label">开关 / 单选 / 分段 / 标签页</div>
        <div class="flex gap-5" style="align-items:center;">
          <div class="flex items-center gap-2"><div class="switch on"></div><span style="font-size:13px;color:var(--ink-700)">开启</span></div>
          <div class="flex items-center gap-2"><div class="switch"></div><span style="font-size:13px;color:var(--ink-700)">关闭</span></div>
          <div class="flex items-center gap-2"><span class="check on"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></span><span style="font-size:13px;color:var(--ink-700)">已选</span></div>
        </div>
        <div class="mt-4"><div class="segmented"><button class="active">卡片</button><button>列表</button><button>大纲</button></div></div>
        <div class="tabs mt-5"><span class="tab active">知识点</span><span class="tab">原文</span><span class="tab">问答记录</span></div>
      </div>

      <div class="demo-box">
        <div class="demo-label">进度 / 骨架屏 / 加载</div>
        <div class="progress"><i style="width:68%"></i></div>
        <div class="progress thin mt-3"><i style="width:34%"></i></div>
        <div class="mt-5" style="display:flex;flex-direction:column;gap:8px;">
          <div class="skel" style="width:72%"></div>
          <div class="skel" style="width:94%"></div>
          <div class="skel" style="width:56%"></div>
        </div>
        <div class="flex items-center gap-3 mt-5">
          <span class="typing"><i></i><i></i><i></i></span>
          <span style="font-size:13px;color:var(--ink-500)">AI 正在思考…</span>
        </div>
      </div>

      <div class="demo-box">
        <div class="demo-label">浮层 TOAST · 下拉 · 提示</div>
        <div class="flex gap-3" style="align-items:flex-start;flex-wrap:wrap;">
          <div class="toast">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
            课件解析完成，共提取 24 个知识点
          </div>
        </div>
        <div class="flex gap-3 mt-4" style="align-items:flex-start;">
          <div class="dropdown" style="width:190px;">
            <div class="menu-item">重命名</div>
            <div class="menu-item">复制知识点</div>
            <div class="menu-item">加入思维导图</div>
            <div class="divider" style="margin:4px 0;"></div>
            <div class="menu-item danger">删除</div>
          </div>
          <div style="padding-top:16px;">
            <span class="tooltip" data-tip="复制内容" style="display:inline-block;width:34px;height:34px;border-radius:8px;background:var(--ink-100);display:grid;place-items:center;color:var(--ink-600);">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>
            </span>
            <div style="font-size:11.5px;color:var(--ink-400);margin-top:8px;">悬停显示提示气泡</div>
          </div>
        </div>
      </div>

      <div class="demo-box">
        <div class="demo-label">空状态 EMPTY</div>
        <div class="empty" style="padding:20px 10px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>
          <div style="font-size:14px;font-weight:600;color:var(--ink-700);margin-bottom:4px;">还没有知识点</div>
          <div style="font-size:12.5px;color:var(--ink-400);">上传课件后，系统会自动抽取知识点并在这里展示。</div>
          <button class="btn btn-primary btn-sm mt-4">上传课件</button>
        </div>
      </div>
    </div>
  </section>

  <!-- 动效 -->
  <section class="ds-sec" id="motion">
    <h2>动效</h2>
    <div class="ds-lead">统一缓动与时长：微交互 120ms、标准过渡 200ms、页面切换 320ms、进度动画 600ms；所有动效遵循 prefers-reduced-motion。</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;">
      <div class="demo-box">
        <div class="demo-label">时长 TOKENS</div>
        <table class="spec-table" style="border-radius:8px;">
          <thead><tr><th>令牌</th><th>时长</th><th>适用</th></tr></thead>
          <tbody>
            <tr><td>--dur-1</td><td>120ms</td><td>hover、按钮按下、勾选</td></tr>
            <tr><td>--dur-2</td><td>200ms</td><td>开关、下拉、标签切换、节点折叠</td></tr>
            <tr><td>--dur-3</td><td>320ms</td><td>消息入场、页面切换、卡片浮起</td></tr>
            <tr><td>--dur-4</td><td>600ms</td><td>进度条推进、视口滚动</td></tr>
          </tbody>
        </table>
      </div>
      <div class="demo-box">
        <div class="demo-label">缓动曲线 EASING（下方为实时演示）</div>
        <div style="display:flex;flex-direction:column;gap:10px;">
          <div class="flex items-center gap-3"><span style="width:110px;font-size:12.5px;color:var(--ink-600)">standard</span><div class="ease-demo"></div></div>
          <div class="flex items-center gap-3"><span style="width:110px;font-size:12.5px;color:var(--ink-600)">out-expo</span><div class="ease-demo c3"></div></div>
          <div class="flex items-center gap-3"><span style="width:110px;font-size:12.5px;color:var(--ink-600)">spring</span><div class="ease-demo c4"></div></div>
        </div>
      </div>
    </div>

    <div class="demo-box mt-4">
      <div class="demo-label">关键交互规则</div>
      <table class="spec-table" style="border-radius:8px;">
        <thead><tr><th style="width:180px;">场景</th><th style="width:330px;">效果</th><th>实现要点</th></tr></thead>
        <tbody>
          <tr><td>按钮悬停 / 按下</td><td>hover 上浮 1px + 阴影加深；按下缩放至 0.97</td><td>transform 与 box-shadow 同为 120ms，避免布局抖动</td></tr>
          <tr><td>卡片悬停</td><td>上浮 2px，阴影 sm→md，边框转 brand-200</td><td>知识点卡片左侧同时淡入 3px 靛蓝指示条</td></tr>
          <tr><td>侧边栏选中</td><td>靛蓝底 + 左侧 3px 指示条纵向展开</td><td>指示条使用 scaleY 动画 200ms</td></tr>
          <tr><td>AI 消息入场</td><td>透明度 0→1，位移 10px→0</td><td>320ms ease-out，多条消息依次延迟 60ms</td></tr>
          <tr><td>流式输出</td><td>文字逐字追加 + 三个点的呼吸动画</td><td>三点 1.2s 循环，间隔 150ms</td></tr>
          <tr><td>拖拽上传</td><td>虚线边框转实线 + 淡靛蓝底 + 放大 1%</td><td>dragover / dragleave / drop 三态</td></tr>
          <tr><td>思维导图折叠</td><td>子节点淡出并收起，连线同步消失</td><td>200ms，节点右上角圆形折叠按钮</td></tr>
          <tr><td>进度条</td><td>宽度 600ms 过渡 + 白色微光扫过</td><td>shimmer 1.6s 无限循环</td></tr>
          <tr><td>标签页切换</td><td>靛蓝下划线从中间展开</td><td>scaleX 0.4→1，200ms</td></tr>
          <tr><td>浮层出现</td><td>Toast 从右滑入、下拉从上淡入</td><td>320ms / 200ms ease-out</td></tr>
        </tbody>
      </table>
    </div>
  </section>

  <!-- 页面骨架 -->
  <section class="ds-sec" id="layout">
    <h2>页面骨架</h2>
    <div class="ds-lead">所有页面共用同一外壳：左侧 248px 导航 + 顶部 60px 工具栏 + 内容画布；内容区内部滚动，页面本身不滚动。</div>
    <div class="wire">
      <div class="wire-row">
        <div class="wire-side">
          <div class="flex items-center gap-2 mb-4"><div style="width:26px;height:26px;border-radius:8px;background:linear-gradient(135deg,#6366F1,#4338CA);"></div><span class="wire-lbl">品牌区 64px</span></div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div style="padding:8px;border-radius:8px;background:var(--brand-50);color:var(--brand-700);font-size:12px;font-weight:600;">课程概览</div>
            <div style="padding:8px;border-radius:8px;font-size:12px;color:var(--ink-600);">知识点库</div>
            <div style="padding:8px;border-radius:8px;font-size:12px;color:var(--ink-600);">AI 问答</div>
            <div style="padding:8px;border-radius:8px;font-size:12px;color:var(--ink-600);">思维导图</div>
            <div style="padding:8px;border-radius:8px;font-size:12px;color:var(--ink-600);">解析队列</div>
            <div style="padding:8px;border-radius:8px;font-size:12px;color:var(--ink-600);">设置</div>
          </div>
          <div style="margin-top:16px;padding:8px;border-radius:8px;background:#fff;border:1px dashed var(--ink-200);font-size:11.5px;color:var(--ink-400);">底部：存储用量 + 用户</div>
        </div>
        <div class="wire-main">
          <div class="wire-top">
            <span style="font-size:12.5px;color:var(--ink-400);">学习空间 / 页面标题</span>
            <span style="margin-left:auto;width:120px;height:22px;border-radius:6px;background:var(--ink-100);"></span>
            <span style="width:78px;height:22px;border-radius:6px;background:var(--brand-600);"></span>
          </div>
          <div class="wire-body">
            <div class="wire-blk">主内容区</div>
            <div class="wire-blk">主内容区</div>
            <div class="wire-blk">主内容区</div>
          </div>
          <div style="padding:0 14px 14px;"><div class="wire-blk" style="height:120px;">对话 / 导图画布等全宽模块</div></div>
        </div>
      </div>
    </div>
    <div class="flex gap-4 mt-4" style="flex-wrap:wrap;">
      <span class="tag tag-lg">侧边栏 248px 固定</span>
      <span class="tag tag-lg">顶栏 60px 固定</span>
      <span class="tag tag-lg">内容内边距 24 / 32</span>
      <span class="tag tag-lg">内容最大宽度 1280px</span>
      <span class="tag tag-lg">卡片间距 16px</span>
      <span class="tag tag-lg">三栏布局 260 / 1fr / 300</span>
    </div>
  </section>

</div>
</template>

<style scoped>
.ds-wrap { max-width: 1180px; margin: 0 auto; padding: 0 32px 80px; }
  .ds-hero { padding: 44px 0 28px; border-bottom: 1px solid var(--ink-200); margin-bottom: 32px; }
  .ds-hero h1 { font-size: 34px; font-weight: 700; letter-spacing: -.025em; color: var(--ink-900); }
  .ds-hero p { font-size: 15px; color: var(--ink-500); margin-top: 10px; max-width: 720px; line-height: 26px; }
  .ds-nav { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 20px; }
  .ds-nav a { font-size: 13px; font-weight: 600; color: var(--ink-600); padding: 7px 13px; border-radius: 999px; border: 1px solid var(--ink-200); background: var(--white); transition: all .2s var(--ease); }
  .ds-nav a:hover { border-color: var(--brand-300); color: var(--brand-700); background: var(--brand-50); transform: translateY(-1px); }
  .ds-sec { margin-bottom: 44px; }
  .ds-sec > h2 { font-size: 21px; font-weight: 700; color: var(--ink-900); letter-spacing: -.02em; }
  .ds-sec > .ds-lead { font-size: 14px; color: var(--ink-500); margin: 6px 0 20px; }
  .swatch { border-radius: 12px; overflow: hidden; border: 1px solid var(--ink-150); background: var(--white); }
  .swatch .chipc { height: 64px; }
  .swatch .meta { padding: 10px 12px; }
  .swatch .nm { font-size: 12.5px; font-weight: 600; color: var(--ink-800); }
  .swatch .hx { font-size: 11.5px; color: var(--ink-400); font-family: var(--font-mono); margin-top: 3px; }
  .spec-table { width: 100%; border-collapse: collapse; background: var(--white); border: 1px solid var(--ink-150); border-radius: 12px; overflow: hidden; }
  .spec-table td, .spec-table th { padding: 12px 16px; border-bottom: 1px solid var(--ink-100); font-size: 13px; color: var(--ink-700); text-align: left; }
  .spec-table th { background: var(--ink-50); font-size: 11.5px; font-weight: 600; color: var(--ink-500); letter-spacing: .04em; }
  .spec-table tr:last-child td { border-bottom: none; }
  .demo-box { background: var(--white); border: 1px solid var(--ink-150); border-radius: 12px; padding: 20px; }
  .demo-label { font-size: 11.5px; font-weight: 600; color: var(--ink-400); letter-spacing: .06em; margin-bottom: 12px; }
  .btn.is-hover { background: var(--brand-700); transform: translateY(-1px); box-shadow: 0 6px 18px rgba(79,70,229,.34); }
  .btn.is-active { background: var(--brand-800); transform: scale(.97); box-shadow: var(--sh-brand); }
  .btn.is-focus { box-shadow: var(--ring); }
  .card.is-hover { transform: translateY(-3px); box-shadow: var(--sh-md); border-color: var(--brand-200); }
  .input.is-focus { border-color: var(--brand-500); box-shadow: var(--ring); }
  .input.is-error { border-color: var(--danger-500); }
  .wire { background: var(--white); border: 1px solid var(--ink-200); border-radius: 12px; overflow: hidden; }
  .wire-row { display: flex; height: 320px; }
  .wire-side { width: 210px; background: var(--ink-50); border-right: 1px solid var(--ink-200); padding: 12px; }
  .wire-main { flex: 1; }
  .wire-top { height: 44px; border-bottom: 1px solid var(--ink-200); display: flex; align-items: center; padding: 0 14px; gap: 10px; }
  .wire-body { padding: 14px; display: grid; gap: 10px; grid-template-columns: repeat(3, 1fr); }
  .wire-blk { background: var(--white); border: 1px dashed var(--brand-200); border-radius: 8px; height: 70px; display: grid; place-items: center; font-size: 12px; color: var(--brand-700); background: var(--brand-50); }
  .wire-lbl { font-size: 11px; color: var(--ink-500); font-weight: 600; }
  .ease-demo { height: 44px; border-radius: 8px; background: var(--brand-600); width: 46px; animation: easeSlide 1.6s infinite alternate; }
  @keyframes easeSlide { from { transform: translateX(0) } to { transform: translateX(150px) } }
  .ease-demo.c2 { animation-timing-function: cubic-bezier(.2,.8,.2,1) }
  .ease-demo.c3 { animation-timing-function: cubic-bezier(16,1,.3,1) }
  .ease-demo.c4 { animation-timing-function: cubic-bezier(.34,1.56,.64,1) }
  .skel { height: 12px; border-radius: 6px; background: linear-gradient(90deg,var(--ink-100) 25%,var(--ink-50) 50%,var(--ink-100) 75%); background-size: 200% 100%; animation: sk 1.4s infinite; }
  @keyframes sk { 0% { background-position: 200% 0 } 100% { background-position: -200% 0 } }
</style>
