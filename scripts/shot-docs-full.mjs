// 验证：资料页详情区黑底贴边占满（顶部/右侧/左侧无页面背景露出）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9257;
const profile = path.resolve('scripts/tmp-shots/profile-docs-full');
try { fs.rmSync(profile, { force: true, recursive: true }); } catch { /* 忽略 */ }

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
  } else if (msg.method === 'Page.javascriptDialogOpening') {
    command('Page.handleJavaScriptDialog', { accept: true });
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

const clicked = await evalJs(`(() => { const b = [...document.querySelectorAll(".level-diamond")].find(b => b.title === '第六个课程'); if (b) { b.click(); return true; } return false; })()`);
console.log('entered course:', clicked);
await sleep(1200);
await command('Page.navigate', { url: 'http://localhost:5173/#/documents' });
await sleep(2000);

// 收起侧栏，检查详情区四角与边缘的颜色。
await evalJs(`document.querySelector(".doc-side-toggle")?.click()`);
await sleep(800);
const probe = await evalJs(`(() => {
  const panel = document.querySelector('.document-detail-panel');
  const rect = panel.getBoundingClientRect();
  const px = (x, y) => { const el = document.elementFromPoint(x, y); return el ? el.className.toString().slice(0, 40) : null; };
  return JSON.stringify({
    rect: { l: Math.round(rect.left), t: Math.round(rect.top), r: Math.round(rect.right), b: Math.round(rect.bottom) },
    viewport: { w: innerWidth, h: innerHeight },
    atTopLeft: px(rect.left + 4, rect.top + 4),
    atTopRight: px(rect.right - 4, rect.top + 4),
    atRight: px(innerWidth - 4, Math.round(innerHeight / 2)),
  });
})()`);
console.log('probe:', probe);

const shot = await command('Page.captureScreenshot', { format: 'png' });
if (!shot.result?.data) console.log('shot error:', JSON.stringify(shot).slice(0, 300));
else fs.writeFileSync(path.join(outDir, 'docs-fullbleed.png'), Buffer.from(shot.result.data, 'base64'));

// 展开态：刷新回到未收起的样子，再截一张。
await evalJs(`location.reload()`);
await sleep(2500);
const probe2 = await evalJs(`(() => {
  const panel = document.querySelector('.document-detail-panel');
  const rect = panel.getBoundingClientRect();
  return JSON.stringify({ l: Math.round(rect.left), t: Math.round(rect.top), r: Math.round(rect.right), b: Math.round(rect.bottom) });
})()`);
console.log('expanded probe:', probe2);
const shot2 = await command('Page.captureScreenshot', { format: 'png' });
if (shot2.result?.data) fs.writeFileSync(path.join(outDir, 'docs-fullbleed-expanded.png'), Buffer.from(shot2.result.data, 'base64'));

socket.close();
chrome.kill();
try { fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略 */ }
