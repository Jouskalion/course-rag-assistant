// 诊断：菱形弹窗外接方框内、菱形外的那块区域是什么元素/颜色。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9261;
const profile = path.resolve('scripts/tmp-shots/profile-diag-diamond');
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

// 打开“新建课程”弹窗（页面顶部的 + 按钮）。
const openBtn = await evalJs(`(() => { const b = [...document.querySelectorAll('button')].find(b => (b.title||'').includes('新建课程') || (b.getAttribute('aria-label')||'').includes('新建课程')); if (b) { b.click(); return true; } return false; })()`);
console.log('opened dialog:', openBtn);
await sleep(1000);

const info = await evalJs(`(() => {
  const dlg = document.querySelector('.course-dialog--diamond');
  const r = dlg.getBoundingClientRect();
  // 方框内左上角区域（菱形外）取一点。
  const px = r.left + r.width * 0.12, py = r.top + r.height * 0.12;
  const el = document.elementFromPoint(px, py);
  const cs = dlg ? getComputedStyle(dlg) : null;
  const before = cs ? getComputedStyle(dlg, '::before') : null;
  return JSON.stringify({
    rect: { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    hitAtInnerCorner: el ? el.tagName + '.' + el.className : null,
    dlgBg: cs?.backgroundColor,
    dlgBackdropFilter: cs?.backdropFilter,
    dlgFilter: cs?.filter,
    beforeBg: before?.backgroundColor,
    beforeShadow: before?.boxShadow?.slice(0, 80),
  });
})()`);
console.log('info:', info);

const shot = await command('Page.captureScreenshot', { format: 'png' });
if (shot.result?.data) fs.writeFileSync(path.join(outDir, 'diag-diamond.png'), Buffer.from(shot.result.data, 'base64'));

socket.close();
chrome.kill();
try { fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略 */ }
