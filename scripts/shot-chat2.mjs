// 截图验证（只读，不创建/删除任何数据）：首页（无时钟/小字）、图标栏（问答图标/灰色高亮）、
// 对话页（列表边距/扫光/收起箭头/⋯菜单图标/齿轮弹表单——只看不提交）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9227;
const profile = path.resolve('scripts/tmp-shots/profile-chat5');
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

// 1) 首页：无右下角时钟、非课程按钮无小字、问答图标白色气泡+黑点、当前页灰色。
await command('Page.navigate', { url: 'http://localhost:5173/#/' });
await sleep(2500);
const home = await evalJs(`(() => {
  const counter = document.querySelector('.tech-counter');
  const captions = [...document.querySelectorAll('.tech-card-caption')].map(c => c.textContent.trim());
  const active = document.querySelector('.icon-rail a.router-link-exact-active');
  const chatLink = [...document.querySelectorAll('.icon-rail a')].find(a => a.getAttribute('aria-label') === '问答');
  const bubble = chatLink?.querySelector('svg path');
  const indicator = document.querySelector('.rail-indicator');
  return JSON.stringify({
    counterGone: !counter,
    captions,
    activeColor: active ? getComputedStyle(active).color : null,
    indicatorBg: indicator ? getComputedStyle(indicator).backgroundColor : null,
    chatBubbleFill: bubble ? bubble.getAttribute('fill') : null,
  });
})()`);
console.log('home:', home);
await shot('chat5-home.png');

// 2) 对话页：列表边距、收起箭头位置、扫光动画。
await command('Page.navigate', { url: 'http://localhost:5173/#/courses' });
await sleep(2000);
await evalJs(`[...document.querySelectorAll(".level-diamond")].find(b => b.title === '项目管理')?.click()`);
await sleep(1200);
await command('Page.navigate', { url: 'http://localhost:5173/#/chat' });
await sleep(2200);
const side = await evalJs(`(() => {
  const list = document.querySelector('.chat-session-list');
  const row = document.querySelector('.chat-session');
  const toggle = document.querySelector('.chat-side-toggle');
  const t = toggle?.getBoundingClientRect();
  return JSON.stringify({
    listMargin: list ? getComputedStyle(list).marginInline : null,
    sweepAnim: list ? getComputedStyle(list, '::after').animationName : null,
    rowLeft: row ? Math.round(row.getBoundingClientRect().left) : null,
    toggleLeft: t ? Math.round(t.left) : null,
    toggleTop: t ? Math.round(t.top) : null,
    toggleLabel: toggle?.getAttribute('aria-label') ?? null,
  });
})()`);
console.log('sidebar:', side);
await shot('chat5-sidebar.png');

// 3) 会话项 ⋯ 菜单：图标 + 删除标红。
await evalJs(`document.querySelector('.chat-item-more')?.click()`);
await sleep(400);
const menu = await evalJs(`(() => {
  const m = document.querySelector('.chat-item-menu');
  const buttons = [...(m?.querySelectorAll(':scope > button') ?? [])].map(b => ({
    text: b.textContent.trim(), icon: !!b.querySelector('svg'),
    color: getComputedStyle(b).color,
  }));
  return JSON.stringify(buttons);
})()`);
console.log('item menu:', menu);
await shot('chat5-itemmenu.png');
await evalJs(`document.body.click()`);
await sleep(300);

// 4) 齿轮 → 表单弹窗（只打开检查后立即取消，不创建）。
await evalJs(`[...document.querySelectorAll('.chat-session')][0]?.click()`);
await sleep(1500);
await evalJs(`document.querySelector('.chat-titlebar-gear')?.click()`);
await sleep(800);
const gearForm = await evalJs(`(() => {
  const dlg = document.querySelector('.chat-scope-dialog');
  const radios = [...(dlg?.querySelectorAll('input[type="radio"]') ?? [])].map(r => r.value);
  const checks = dlg?.querySelectorAll('input[type="checkbox"]').length ?? 0;
  const title = dlg?.querySelector('#chat-title')?.value ?? null;
  const submit = [...(dlg?.querySelectorAll('button') ?? [])].find(b => b.textContent.trim() === '创建会话');
  return JSON.stringify({ open: !!dlg?.open, title, radios, checks, hasSubmit: !!submit });
})()`);
console.log('gear form:', gearForm);
await shot('chat5-gearform.png');
await evalJs(`[...document.querySelectorAll('.chat-scope-dialog button')].find(b => b.textContent.trim() === '取消')?.click()`);
await sleep(300);

// 5) 收起/展开箭头功能。
await evalJs(`document.querySelector('.chat-side-toggle')?.click()`);
await sleep(400);
const collapsed = await evalJs(`JSON.stringify({
  sideVisible: !!document.querySelector('.chat-side')?.offsetParent,
  toggleClass: document.querySelector('.chat-side-toggle')?.className,
  toggleLeft: Math.round(document.querySelector('.chat-side-toggle')?.getBoundingClientRect().left ?? -1),
})`);
console.log('collapsed:', collapsed);
await shot('chat5-collapsed.png');
await evalJs(`document.querySelector('.chat-side-toggle')?.click()`);
await sleep(400);

socket.close();
chrome.kill();
try { fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略清理失败 */ }
console.log('saved');
