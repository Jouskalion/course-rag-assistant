// 截图对话页（只读验证，不创建/删除任何数据）：固定侧栏+独立滚动、金色选中、悬停⋯、
// 顶栏菜单向右展开、详情区黑底+置中标题栏+聊天气泡+输入框发送图标。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9227;
const profile = path.resolve('scripts/tmp-shots/profile-chat4');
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

await command('Page.navigate', { url: 'http://localhost:5173/#/courses' });
await sleep(2500);
await evalJs(`[...document.querySelectorAll(".level-diamond")].find(b => b.title === '项目管理')?.click()`);
await sleep(1200);
await command('Page.navigate', { url: 'http://localhost:5173/#/chat' });
await sleep(2000);

// 1) 侧栏固定 + 独立滚动 + 金色选中 + ⋯悬停隐藏。
const side = await evalJs(`(() => {
  const side = document.querySelector('.chat-side');
  const body = document.querySelector('.chat-side-body');
  const row = document.querySelector('.chat-session-row--active');
  const more = document.querySelector('.chat-item-more');
  const cs = side ? getComputedStyle(side) : null;
  return JSON.stringify({
    position: cs?.position, top: cs?.top, left: Math.round(side?.getBoundingClientRect().left ?? -1),
    bodyOverflow: body ? getComputedStyle(body).overflowY : null,
    activeBg: row ? getComputedStyle(row).backgroundColor : null,
    activeColor: row ? getComputedStyle(row.querySelector('.chat-session')).color : null,
    moreOpacity: more ? getComputedStyle(more).opacity : null,
  });
})()`);
console.log('sidebar:', side);
await shot('chat4-sidebar.png');

// 2) 课程切换菜单（⇄）向右展开：menu.left ≈ button.right + 8。
await evalJs(`document.querySelector('.chat-side-switch')?.click()`);
await sleep(500);
const sideMenu = await evalJs(`(() => {
  const btn = document.querySelector('.chat-side-switch').getBoundingClientRect();
  const menu = document.querySelector('.chat-side-menu');
  const m = menu?.getBoundingClientRect();
  const options = [...(menu?.querySelectorAll('.chat-course-option') ?? [])].map(o => o.textContent.trim());
  const pressed = menu?.querySelector('.chat-course-option[aria-pressed="true"]');
  return JSON.stringify({ open: !!menu, btnRight: Math.round(btn.right), menuLeft: Math.round(m?.left ?? -1),
    menuTop: Math.round(m?.top ?? -1), options, activeHighlighted: pressed?.textContent.trim() ?? null });
})()`);
console.log('course menu:', sideMenu);
await shot('chat4-sidemenu.png');
await evalJs(`document.body.click()`);
await sleep(300);

// 3) 逐个点开会话，找到有问答记录的那个 → 详情区。
for (let i = 0; i < 3; i++) {
  await evalJs(`[...document.querySelectorAll('.chat-session')][${i}]?.click()`);
  await sleep(1800);
  const probe = await evalJs(`JSON.stringify({ bubbles: document.querySelectorAll('.chat-bubble').length })`);
  console.log(`session[${i}]:`, probe);
  if (JSON.parse(probe).bubbles > 0) break;
}
const detail = await evalJs(`(() => {
  const conv = document.querySelector('.chat-conversation');
  const bar = document.querySelector('.chat-titlebar');
  const thread = document.querySelector('.chat-thread');
  const q = document.querySelector('.chat-bubble--question');
  const a = document.querySelector('.chat-bubble--answer');
  const pencil = document.querySelector('.chat-titlebar-title .chat-titlebar-icon');
  const gear = document.querySelector('.chat-titlebar-gear');
  const scopeBar = document.querySelector('.chat-scope');
  const oldBtn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('更换范围并新建'));
  const titleBox = document.querySelector('.chat-titlebar-title');
  const h2 = document.querySelector('.chat-titlebar h2');
  return JSON.stringify({
    bg: conv ? getComputedStyle(conv).backgroundColor : null,
    titlebar: !!bar,
    titleCentered: bar ? getComputedStyle(bar).justifyContent : null,
    pencilNextToTitle: !!pencil && !!titleBox?.contains(h2),
    gearRight: gear ? Math.round(gear.getBoundingClientRect().right) : null,
    barRight: bar ? Math.round(bar.getBoundingClientRect().right) : null,
    scopeBarGone: !scopeBar, oldScopeBtnGone: !oldBtn,
    threadOverflow: thread ? getComputedStyle(thread).overflowY : null,
    threadText: (thread?.innerText ?? '').slice(0, 120).replace(/\\n/g, '|'),
    qAlign: q ? getComputedStyle(q).alignSelf : null,
    aAlign: a ? getComputedStyle(a).alignSelf : null,
    textWeight: q ? getComputedStyle(q.querySelector('.chat-message-text')).fontWeight : null,
    digitFont: h2 ? getComputedStyle(h2).fontFamily.split(',')[0] : null,
  });
})()`);
console.log('detail:', detail);
await shot('chat4-detail.png');

socket.close();
chrome.kill();
try { fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略清理失败 */ }
console.log('saved');
