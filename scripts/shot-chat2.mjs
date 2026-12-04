// 截图验证（只读，不创建/删除任何数据）：菱形三角浮动动画、首页卡片等高、
// 彩虹扫光、图标荧光、空会话欢迎语、输入框贴底、超限 toast（不发送）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9227;
const profile = path.resolve('scripts/tmp-shots/profile-chat6');
try { fs.rmSync(profile, { force: true, recursive: true }); } catch { /* 沙箱拦截删除时忽略，复用旧目录 */ }

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--window-size=1440,900', '--disable-gpu', 'about:blank',
], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));

let id = 0;
const pending = new Map();
let socket;
const command = (method, params = {}) => {
  socket.send(JSON.stringify({ id: ++id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
};
socket = new WebSocket((await (await fetch(`http://127.0.0.1:${PORT}/json`)).json())[0].webSocketDebuggerUrl);
await new Promise(r => socket.addEventListener('open', r, { once: true }));
socket.addEventListener('message', e => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve } = pending.get(msg.id);
    pending.delete(msg.id);
    resolve(msg);
  }
});

const sleep = ms => new Promise(r => setTimeout(r, ms));
await command('Runtime.enable');
await command('Page.enable');
const evalJs = async expr => {
  const r = await command('Runtime.evaluate', { expression: expr, returnByValue: true });
  return r.result?.result?.value;
};
const shot = async name => {
  const s = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, name), Buffer.from(s.result.data, 'base64'));
};

// 1) 课程页：先选中“项目管理”，再检查黄三角浮动动画。
await command('Page.navigate', { url: 'http://localhost:5173/#/courses' });
await sleep(2500);
await evalJs(`[...document.querySelectorAll(".level-diamond")].find(b => b.title === '项目管理')?.click()`);
await sleep(1200);
const courses = await evalJs(`(() => {
  const node = document.querySelector('.level-node--selected');
  const tri = node ? getComputedStyle(node, '::before') : null;
  return JSON.stringify({
    selected: !!node,
    triangleAnim: tri?.animationName ?? null,
    triangleIter: tri?.iterationCount ?? null,
  });
})()`);
console.log('courses:', courses);
await shot('chat6-courses.png');

// 2) 首页：四卡等高 + 图标荧光。
await command('Page.navigate', { url: 'http://localhost:5173/#/' });
await sleep(2200);
const home = await evalJs(`(() => {
  const cards = [...document.querySelectorAll('.tech-card')].map(c => Math.round(c.getBoundingClientRect().height));
  const active = document.querySelector('.icon-rail a.router-link-exact-active svg');
  return JSON.stringify({ heights: cards, glow: active ? getComputedStyle(active).filter.slice(0, 60) : null });
})()`);
console.log('home:', home);
await shot('chat6-home.png');

// 3) 对话页（课程已选中）：彩虹扫光 + 选中无记录的会话 → 欢迎语居中 + 输入框贴底。
await command('Page.navigate', { url: 'http://localhost:5173/#/chat' });
await sleep(3000);
const layout = await evalJs(`(() => {
  const list = document.querySelector('.chat-session-list');
  const items = [...document.querySelectorAll('.chat-session')];
  const sweep = list ? getComputedStyle(list, '::after') : null;
  return JSON.stringify({
    sessions: items.length,
    sweepBg: sweep?.backgroundImage?.slice(0, 40) ?? null,
    sweepAnim: sweep?.animationName ?? null,
  });
})()`);
console.log('chat layout:', layout);
const layout2 = JSON.parse(layout);
if (layout2.sessions) {
  await evalJs(`(() => {
    const items = [...document.querySelectorAll('.chat-session')];
    const target = items.find(b => (b.textContent || '').includes('我的新会话')) ?? items[0];
    target?.click();
  })()`);
  await sleep(2000);
}
const empty = await evalJs(`(() => {
  const vh = window.innerHeight;
  const empty = document.querySelector('.chat-empty');
  const bot = document.querySelector('.chat-empty-bot');
  const eyes = document.querySelector('.chat-empty-eyes');
  const composer = document.querySelector('.chat-composer');
  const conv = document.querySelector('.panel.chat-conversation');
  const c = composer?.getBoundingClientRect();
  return JSON.stringify({
    emptyShown: !!empty, bot: !!bot, eyesAnim: eyes ? getComputedStyle(eyes).animationName : null,
    convBg: conv ? getComputedStyle(conv).backgroundColor : null,
    emptyCentered: empty ? Math.round(empty.getBoundingClientRect().top) : null,
    composerBottomGap: c ? Math.round(vh - c.bottom) : null,
    convBottomGap: conv ? Math.round(vh - conv.getBoundingClientRect().bottom) : null,
  });
})()`);
console.log('empty state:', empty);
await shot('chat6-empty.png');

// 3.4) 三角形视觉贴边：svg 左缘应等于列表右缘（56+224=280）。
const tri = await evalJs(`(() => {
  const svg = document.querySelector('.chat-side-toggle svg');
  const t = document.querySelector('.chat-side-toggle');
  return JSON.stringify({ btnLeft: Math.round(t.getBoundingClientRect().left),
    svgLeft: Math.round(svg.getBoundingClientRect().left),
    svgSize: Math.round(svg.getBoundingClientRect().width) + 'x' + Math.round(svg.getBoundingClientRect().height) });
})()`);
console.log('triangle:', tri);

// 3.45) 引用内联展开：选有问答记录的会话 → 点"引用 1"→ 气泡内出现片段，无弹窗。
await evalJs(`(() => {
  const items = [...document.querySelectorAll('.chat-session')];
  const target = items.find(b => (b.textContent || '').includes('新会话') && !(b.textContent || '').includes('我的新会话'))
    ?? items.find(b => (b.textContent || '').includes('我的新会话')) ?? items[0];
  target?.click();
})()`);
await sleep(2200);
await evalJs(`document.querySelector('.chat-citation-link')?.click()`);
await sleep(600);
const cite = await evalJs(`(() => {
  const link = document.querySelector('.chat-citation-link');
  const ls = link ? getComputedStyle(link) : null;
  const inline = document.querySelector('.chat-citation-inline');
  const dialog = document.querySelector('.chat-citation-dialog');
  return JSON.stringify({
    linkColor: ls?.color ?? null, linkBorder: ls?.borderTopWidth ?? null, linkBg: ls?.backgroundColor ?? null,
    inlineShown: !!inline,
    inlineText: inline ? (inline.textContent || '').slice(0, 60).replace(/\\n/g, '|') : null,
    popupShown: !!dialog,
  });
})()`);
console.log('citation:', cite);
await shot('chat8-citation.png');

// 3.47) 齿轮 → 菱形表单（只打开看一眼就关，不提交）。
await evalJs(`document.querySelector('.chat-titlebar-gear')?.click()`);
await sleep(700);
const diamond = await evalJs(`(() => {
  const dlg = document.querySelector('dialog[open].course-dialog--diamond');
  const fields = document.querySelector('.dialog-fields');
  const close = document.querySelector('.dialog-close');
  const submit = document.querySelector('.dialog-diamond-submit');
  const picks = document.querySelector('.chat-document-picks');
  return JSON.stringify({ open: !!dlg, width: Math.round(dlg?.getBoundingClientRect().width ?? 0),
    hasTitle: !!document.querySelector('#chat-dialog-heading'), hasPicks: !!picks,
    close: !!close, diamondSubmit: !!submit });
})()`);
console.log('diamond:', diamond);
await shot('chat8-diamond.png');
await evalJs(`document.querySelector('dialog[open].course-dialog--diamond .dialog-close')?.click()`);
await sleep(400);

// 3.5) 收起/展开：点三角按钮 → 列宽动画到 0、内容区变宽；内容区占满视口（无上/右缝隙、无圆角）。
const fill = await evalJs(`(() => {
  const conv = document.querySelector('.panel.chat-conversation');
  const r = conv?.getBoundingClientRect();
  const layout = document.querySelector('.chat-layout');
  const bar = document.querySelector('.chat-course-bar');
  const toggle = document.querySelector('.chat-side-toggle');
  const digits = document.fonts.check('16px DigitsBold');
  return JSON.stringify({
    top: Math.round(r?.top ?? -1), right: Math.round(window.innerWidth - (r?.right ?? -1)),
    bottom: Math.round(window.innerHeight - (r?.bottom ?? -1)),
    cols: getComputedStyle(layout).gridTemplateColumns,
    radius: conv ? getComputedStyle(conv).borderRadius : null,
    courseBarTop: bar ? Math.round(bar.getBoundingClientRect().top) : null,
    toggleLeft: Math.round(toggle.getBoundingClientRect().left),
    toggleSize: Math.round(toggle.getBoundingClientRect().width) + 'x' + Math.round(toggle.getBoundingClientRect().height),
    digitsFont: digits,
  });
})()`);
console.log('fill:', fill);
await evalJs(`document.querySelector('.chat-side-toggle')?.click()`);
await sleep(700);
const collapsed = await evalJs(`(() => {
  const layout = document.querySelector('.chat-layout');
  const side = document.querySelector('.chat-side');
  const conv = document.querySelector('.panel.chat-conversation');
  const r = conv?.getBoundingClientRect();
  const toggle = document.querySelector('.chat-side-toggle');
  return JSON.stringify({
    cols: getComputedStyle(layout).gridTemplateColumns,
    sideX: side ? Math.round(side.getBoundingClientRect().left) : null,
    sideOpacity: side ? getComputedStyle(side).opacity : null,
    convWidth: Math.round(r?.width ?? 0),
    convLeft: Math.round(r?.left ?? 0),
    toggleLeft: Math.round(toggle.getBoundingClientRect().left),
    toggleSize: toggle ? Math.round(toggle.getBoundingClientRect().width) + 'x' + Math.round(toggle.getBoundingClientRect().height) : null,
  });
})()`);
console.log('collapsed:', collapsed);
await shot('chat7-collapsed.png');
await evalJs(`document.querySelector('.chat-side-toggle')?.click()`);
await sleep(700);
const expanded = await evalJs(`(() => {
  const layout = document.querySelector('.chat-layout');
  const conv = document.querySelector('.panel.chat-conversation');
  return JSON.stringify({ cols: getComputedStyle(layout).gridTemplateColumns,
    convWidth: Math.round(conv.getBoundingClientRect().width) });
})()`);
console.log('expanded:', expanded);
await shot('chat7-expanded.png');

// 3.6) 机器人眼睛随机方向：记录两轮 transform 采样。
const eyes = await evalJs(`(() => {
  const g = document.querySelector('.chat-empty-eyes');
  return JSON.stringify({ inlineTransform: g?.style.transform ?? null });
})()`);
console.log('eyes:', eyes);

// 4) 输入超长文本 → 左上角 toast（不发送）。
await evalJs(`(() => {
  const ta = document.querySelector('.chat-editor');
  if (!ta) return;
  ta.focus();
  ta.value = 'x'.repeat(2100);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await sleep(500);
const toast = await evalJs(`(() => {
  const t = document.querySelector('.chat-limit-toast');
  const r = t?.getBoundingClientRect();
  return JSON.stringify({ shown: !!t, text: t?.textContent.trim() ?? null,
    top: r ? Math.round(r.top) : null, left: r ? Math.round(r.left) : null });
})()`);
console.log('toast:', toast);
await shot('chat6-toast.png');
await evalJs(`(() => {
  const ta = document.querySelector('.chat-editor');
  ta.value = '';
  ta.dispatchEvent(new Event('input', { bubbles: true }));
})()`);

socket.close();
chrome.kill();
try { fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略清理失败 */ }
console.log('saved');
