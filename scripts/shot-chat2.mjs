// 截图对话页侧栏（只读验证，不创建任何数据）：未选课空态 + 顶栏⋯菜单 + 会话项⋯菜单。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9227;
const profile = path.resolve('scripts/tmp-shots/profile-chat3');
fs.rmSync(profile, { force: true, recursive: true });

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

// 场景一：未选课程直接进会话页 → 应显示页内"选择课程"下拉。
await command('Page.navigate', { url: 'http://localhost:5173/#/chat' });
await sleep(2500);
const emptyInfo = await evalJs(`(() => {
  const btn = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '选择课程');
  return JSON.stringify({ hasPicker: !!btn });
})()`);
console.log('empty state:', emptyInfo);
await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '选择课程')?.click()`);
await sleep(800);
const menuInfo = await evalJs(`(() => {
  const menu = document.querySelector('.chat-course-menu');
  return JSON.stringify({ open: !!menu, options: [...(menu?.querySelectorAll('.chat-course-option') ?? [])].map(b => b.textContent.trim()) });
})()`);
console.log('picker menu:', menuInfo);
await shot('chat-empty-picker.png');
// 选"项目管理"进入。
await evalJs(`[...document.querySelectorAll('.chat-course-menu .chat-course-option')].find(b => b.textContent.trim() === '项目管理')?.click()`);
await sleep(2000);

// 场景二：已选课程 → 顶栏 ⋯ 菜单。
const base = await evalJs(`(() => {
  const rows = [...document.querySelectorAll('.chat-session-row')];
  return JSON.stringify({
    courseName: document.querySelector('.chat-course-name')?.textContent?.trim(),
    rows: rows.length,
    moreBtns: document.querySelectorAll('.chat-item-more').length,
    sessionWeight: getComputedStyle(document.querySelector('.chat-session')).fontWeight,
    listMargin: getComputedStyle(document.querySelector('.chat-session-list')).marginInline,
  });
})()`);
console.log('sidebar:', base);
await evalJs(`document.querySelector('.chat-side-more')?.click()`);
await sleep(500);
const sideMenu = await evalJs(`(() => {
  const menu = document.querySelector('.chat-side-menu');
  return JSON.stringify({ open: !!menu, actions: [...(menu?.querySelectorAll('.chat-menu-action') ?? [])].map(b => b.textContent.trim()) });
})()`);
console.log('side menu:', sideMenu);
await shot('chat-side-menu.png');
// 展开"切换课程"子列表截图。
await evalJs(`[...document.querySelectorAll('.chat-menu-action')].find(b => b.textContent.trim() === '切换课程')?.click()`);
await sleep(800);
await shot('chat-side-courses.png');
await evalJs(`document.body.click()`);
await sleep(300);

// 场景三：会话项 ⋯ 菜单。
await evalJs(`document.querySelector('.chat-item-more')?.click()`);
await sleep(500);
const itemMenu = await evalJs(`(() => {
  const menu = document.querySelector('.chat-item-menu');
  return JSON.stringify({ open: !!menu, actions: [...(menu?.querySelectorAll(':scope > button') ?? [])].map(b => b.textContent.trim()) });
})()`);
console.log('item menu:', itemMenu);
await shot('chat-item-menu.png');

socket.close();
chrome.kill();
fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 });
console.log('saved');
