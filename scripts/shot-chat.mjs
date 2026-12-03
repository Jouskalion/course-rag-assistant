// 截图对话页左侧栏：进入课程 → /#/chat → 截图。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9227;
const profile = path.resolve('scripts/tmp-shots/profile-chat');
fs.rmSync(profile, { force: true, recursive: true });

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--window-size=1440,900', '--disable-gpu', 'about:blank',
], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1500));

// 造 2 条测试会话（列表样式需要非空数据）：项目管理有 ready 资料，会话创建才不会被 EMPTY_SCOPE 拦。
const kb0 = { id: '5f79aaba-20fa-4a3f-9e6e-74ecc9b5e52e' };
for (const title of ['期中复习问答', '第三章习题讨论']) {
  await fetch('http://localhost:8000/api/v1/conversations', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ knowledge_base_id: kb0.id, scope: 'all', title }),
  });
}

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

// 点击标题为“项目管理”的菱形进入课程
const hasCourses = await evalJs('document.querySelectorAll(".level-diamond").length');
console.log('diamonds:', hasCourses);
await evalJs(`[...document.querySelectorAll(".level-diamond")].find(b => b.title === '项目管理')?.click()`);
await sleep(1200);
await command('Page.navigate', { url: 'http://localhost:5173/#/chat' });
await sleep(2000);
const newBtn = await evalJs('!!document.querySelector(".chat-new")');
const groups = await evalJs('[...document.querySelectorAll(".chat-group-heading span")].map(e => e.textContent).join("|")');
const items = await evalJs('document.querySelectorAll(".chat-session").length');
console.log('newBtn:', newBtn, 'groups:', groups, 'items:', items);

const shot = await command('Page.captureScreenshot', { format: 'png' });
if (!shot.result?.data) console.log('shot error:', JSON.stringify(shot).slice(0, 300));
fs.writeFileSync(path.join(outDir, 'chat-side.png'), Buffer.from(shot.result.data, 'base64'));console.log('saved');
socket.close();
chrome.kill();
fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 });
