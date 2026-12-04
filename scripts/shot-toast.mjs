// 验证：课程无资料时点 + 新建会话，错误改为右上角弹窗（不再和顶部重叠）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9253;
const profile = path.resolve('scripts/tmp-shots/profile-toast');
try { fs.rmSync(profile, { force: true, recursive: true }); } catch { /* 沙箱回收站偶发失败，忽略 */ }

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
  } else if (msg.method === 'Fetch.requestPaused') {
    handleFetch(msg.params).catch(() => {});
  } else if (msg.method === 'Page.javascriptDialogOpening') {
    command('Page.handleJavaScriptDialog', { accept: true });
  }
});

const envelope = {
  request_id: '9904d809-111f-428b-9008-eeb5c8f0fa30',
  error: { code: 'EMPTY_SCOPE', message: '本课程没有可用于该会话的资料。', details: [] },
};
const errorBody = Buffer.from(JSON.stringify(envelope)).toString('base64');

// 只拦 POST /conversations（新建会话），返回课程无资料错误；其余放行。
async function handleFetch(params) {
  const { requestId, request } = params;
  if (request.method === 'POST' && request.url.includes('/api/v1/conversations') && !request.url.includes('/search')) {
    await command('Fetch.fulfillRequest', {
      requestId,
      responseCode: 409,
      responseHeaders: [{ name: 'content-type', value: 'application/json' }],
      body: errorBody,
    });
  } else {
    await command('Fetch.continueRequest', { requestId });
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
await command('Runtime.enable');
await command('Page.enable');
await command('Page.navigate', { url: 'http://localhost:5173/#/courses' });
await sleep(2500);

const evalJs = async expr => {
  const r = await command('Runtime.evaluate', { expression: expr, returnByValue: true });
  return r.result?.result?.value;
};

// 进入“第六个课程”（0 份资料）。
const clicked = await evalJs(`(() => { const b = [...document.querySelectorAll(".level-diamond")].find(b => b.title === '第六个课程'); if (b) { b.click(); return true; } return false; })()`);
console.log('entered course:', clicked);
await sleep(1200);
await command('Page.navigate', { url: 'http://localhost:5173/#/chat' });
await sleep(2000);

// 开启请求拦截，点 + 新建会话 → 后端报“课程无资料”。
await command('Fetch.enable', { patterns: [{ urlPattern: 'http://localhost:8000/api/v1/conversations*', requestStage: 'Request' }] });
const course = await evalJs(`document.querySelector(".chat-course-name")?.textContent`);
console.log('course:', course);
await evalJs(`document.querySelector(".chat-side-add")?.click()`);
await sleep(1000);

const toastText = await evalJs(`(() => { const t = document.querySelector('.action-toast'); return t ? t.textContent : null; })()`);
console.log('toast:', toastText);

const shot = await command('Page.captureScreenshot', { format: 'png' });
if (!shot.result?.data) console.log('shot error:', JSON.stringify(shot).slice(0, 300));
else fs.writeFileSync(path.join(outDir, 'chat-error-toast.png'), Buffer.from(shot.result.data, 'base64'));

// 5 秒后应自动消失。
await sleep(5500);
const gone = await evalJs(`!!document.querySelector('.action-toast')`);
console.log('toast auto-dismissed:', !gone);

socket.close();
chrome.kill();
try { fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略 */ }
