// 截图对话页侧栏（只读验证，不创建任何数据）：贴边检查 + 课程切换菜单。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9227;
const profile = path.resolve('scripts/tmp-shots/profile-chat2');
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
await command('Page.navigate', { url: 'http://localhost:5173/#/courses' });
await sleep(2500);

const evalJs = async expr => {
  const r = await command('Runtime.evaluate', { expression: expr, returnByValue: true });
  return r.result?.result?.value;
};

const hasCourses = await evalJs('document.querySelectorAll(".level-diamond").length');
console.log('diamonds:', hasCourses);
await evalJs(`[...document.querySelectorAll(".level-diamond")].find(b => b.title === '项目管理')?.click()`);
await sleep(1200);
await command('Page.navigate', { url: 'http://localhost:5173/#/chat' });
await sleep(2000);

// 贴边检查：面板左缘应=56px（3.5rem），会话项左缘=面板左缘。
const layout = await evalJs(`(() => {
  const side = document.querySelector('.chat-side');
  const item = document.querySelector('.chat-session');
  const btn = document.querySelector('.chat-new');
  return JSON.stringify({
    sideLeft: side?.getBoundingClientRect().left,
    itemLeft: item?.getBoundingClientRect().left,
    newBtn: !!btn,
    newBtnTop: btn ? Math.round(btn.getBoundingClientRect().top) : null,
    listTop: document.querySelector('.chat-session-list')?.getBoundingClientRect().top ?? null,
    courseName: document.querySelector('.chat-course-name')?.textContent?.trim() ?? null,
  });
})()`);
console.log('layout:', layout);

let shot = await command('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(outDir, 'chat-side2.png'), Buffer.from(shot.result.data, 'base64'));

// 打开课程切换菜单并截图。
await evalJs(`document.querySelector('.chat-course-switch')?.click()`);
await sleep(600);
const menuInfo = await evalJs(`(() => {
  const menu = document.querySelector('.chat-course-menu');
  return JSON.stringify({
    open: !!menu,
    options: [...(menu?.querySelectorAll('.chat-course-option') ?? [])].map(b => b.textContent.trim()),
  });
})()`);
console.log('menu:', menuInfo);
shot = await command('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(outDir, 'chat-menu.png'), Buffer.from(shot.result.data, 'base64'));

socket.close();
chrome.kill();
fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 });
console.log('saved');
