// 只读验证：标题栏原地重命名输入框 + 齿轮弹窗改小圆角矩形。不提交任何数据。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9231;
const profile = path.resolve('scripts/tmp-shots/profile-rect1');
try { fs.rmSync(profile, { force: true, recursive: true }); } catch { /* 复用旧目录 */ }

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
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id).resolve(msg); pending.delete(msg.id); }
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

// 选课 → 进对话页 → 选中第一个会话。
await command('Page.navigate', { url: 'http://localhost:5173/#/courses' });
await sleep(2500);
await evalJs(`[...document.querySelectorAll(".level-diamond")].find(b => b.title === '项目管理')?.click()`);
await sleep(1200);
await command('Page.navigate', { url: 'http://localhost:5173/#/chat' });
await sleep(3000);
await evalJs(`document.querySelector('.chat-session')?.click()`);
await sleep(2000);

// 1) 原地重命名：点铅笔 → h2 消失、输入框出现并聚焦；Esc 取消恢复 h2。
await evalJs(`document.querySelector('.chat-titlebar-icon:not(.chat-titlebar-gear)')?.click()`);
await sleep(500);
const renaming = await evalJs(`(() => {
  const input = document.querySelector('.chat-titlebar-rename');
  const h2 = document.querySelector('.chat-titlebar-title h2');
  return JSON.stringify({
    inputShown: !!input, h2Hidden: !h2,
    focused: document.activeElement === input,
    value: input?.value ?? null,
    maxLength: input?.maxLength ?? null,
    centered: input ? getComputedStyle(input).textAlign : null,
  });
})()`);
console.log('rename-open:', renaming);
await shot('rect-rename-open.png');
await evalJs(`(() => {
  const input = document.querySelector('.chat-titlebar-rename');
  input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
})()`);
await sleep(400);
const renamed = await evalJs(`(() => {
  const input = document.querySelector('.chat-titlebar-rename');
  const h2 = document.querySelector('.chat-titlebar-title h2');
  return JSON.stringify({ inputGone: !input, h2Back: !!h2 });
})()`);
console.log('rename-esc-cancel:', renamed);

// 2) 齿轮弹窗：应为小圆角矩形变体，× 在右上角，底部居中圆角矩形“创建会话”按钮。只看不开。
await evalJs(`document.querySelector('.chat-titlebar-gear')?.click()`);
await sleep(800);
const rect = await evalJs(`(() => {
  const dlg = document.querySelector('dialog[open].course-dialog--rect');
  const diamondOpen = !!document.querySelector('dialog[open].course-dialog--diamond');
  const close = dlg?.querySelector('.dialog-close');
  const cr = close?.getBoundingClientRect();
  const dr = dlg?.getBoundingClientRect();
  const submit = dlg?.querySelector('.dialog-rect-submit');
  const sr = submit?.getBoundingClientRect();
  return JSON.stringify({
    rectOpen: !!dlg, diamondOpen,
    radius: dlg ? getComputedStyle(dlg).borderRadius : null,
    width: Math.round(dr?.width ?? 0),
    closeTopRight: cr && dr ? { fromRight: Math.round(dr.right - cr.right), fromTop: Math.round(cr.top - dr.top) } : null,
    submitText: submit?.textContent.trim() ?? null,
    submitRadius: submit ? getComputedStyle(submit).borderRadius : null,
    submitCentered: sr && dr ? Math.abs((sr.left + sr.width / 2) - (dr.left + dr.width / 2)) < 8 : null,
    submitNearBottom: sr && dr ? Math.round(dr.bottom - sr.bottom) : null,
  });
})()`);
console.log('rect-dialog:', rect);
await shot('rect-dialog.png');
await evalJs(`document.querySelector('dialog[open].course-dialog--rect .dialog-close')?.click()`);
await sleep(400);

socket.close();
chrome.kill();
try { fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略 */ }
console.log('saved');
