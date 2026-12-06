// 验证：1) 课程菱形点按后三个圆形图标不被相邻菱形盖住；2) 首页 WELCOME 下副标题。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9279;
const profile = path.resolve('scripts/tmp-shots/profile-nodeaction');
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

// 首页副标题。
console.log('subtitle:', await evalJs(`document.querySelector('.tech-hero-sub')?.textContent ?? null`));

// 点第二个课程的菱形（使其获得焦点展开图标），检查右侧图标是否被相邻菱形盖住。
const probe = await evalJs(`(() => {
  const nodes = [...document.querySelectorAll('.level-node')];
  if (nodes.length < 3) return 'nodes=' + nodes.length;
  const node = nodes[1];
  const btn = node.querySelector('.level-diamond');
  btn.focus();
  const actions = [...node.querySelectorAll('.node-action')];
  const covered = actions.map(a => {
    const r = a.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return node.contains(el) ? 'ok' : (el ? el.className.toString().slice(0, 30) : 'none');
  });
  return JSON.stringify({ count: actions.length, covered });
})()`);
console.log('node-action probe:', probe);

const shot = await command('Page.captureScreenshot', { format: 'png' });
if (shot.result?.data) fs.writeFileSync(path.join(outDir, 'node-action-z.png'), Buffer.from(shot.result.data, 'base64'));

socket.close();
chrome.kill();
try { fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略 */ }
