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
  const face = document.querySelector('.chat-empty-face');
  const composer = document.querySelector('.chat-composer');
  const conv = document.querySelector('.panel.chat-conversation');
  const c = composer?.getBoundingClientRect();
  return JSON.stringify({
    emptyShown: !!empty, face: face?.textContent ?? null,
    emptyCentered: empty ? Math.round(empty.getBoundingClientRect().top) : null,
    composerBottomGap: c ? Math.round(vh - c.bottom) : null,
    convBottomGap: conv ? Math.round(vh - conv.getBoundingClientRect().bottom) : null,
  });
})()`);
console.log('empty state:', empty);
await shot('chat6-empty.png');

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
