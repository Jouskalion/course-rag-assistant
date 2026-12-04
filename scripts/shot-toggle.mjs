// 只读验证：展开/收起两种状态下三角形与交界线的贴边情况。
// 展开边界线 x = 3.5rem(56) + 14rem(224) = 280；收起边界线 x = 56。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9229;
const profile = path.resolve('scripts/tmp-shots/profile-toggle1');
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

// 进课程页选中课程（新 profile 无选中状态），再去对话页。
await command('Page.navigate', { url: 'http://localhost:5173/#/courses' });
await sleep(2500);
await evalJs(`[...document.querySelectorAll(".level-diamond")].find(b => b.title === '项目管理')?.click()`);
await sleep(1200);
await command('Page.navigate', { url: 'http://localhost:5173/#/chat' });
await sleep(3000);

const probe = `(() => {
  const svg = document.querySelector('.chat-side-toggle svg');
  const btn = document.querySelector('.chat-side-toggle');
  if (!svg || !btn) return JSON.stringify({ missing: true });
  const s = svg.getBoundingClientRect();
  const b = btn.getBoundingClientRect();
  const collapsed = btn.classList.contains('chat-side-toggle--collapsed');
  return JSON.stringify({
    collapsed,
    svgLeft: +s.left.toFixed(1), svgRight: +s.right.toFixed(1),
    btnLeft: +b.left.toFixed(1), btnRight: +b.right.toFixed(1),
    svgW: +s.width.toFixed(1), svgH: +s.height.toFixed(1),
    svgMidY: +(s.top + s.height / 2).toFixed(1), vh: window.innerHeight,
  });
})()`;

console.log('expanded:', await evalJs(probe));
await shot('toggle-expanded.png');

await evalJs(`document.querySelector('.chat-side-toggle')?.click()`);
await sleep(700);
console.log('collapsed:', await evalJs(probe));
await shot('toggle-collapsed.png');

// 局部放大截图：交界线附近区域，便于肉眼确认贴边。
const clip = async name => {
  const s = await command('Page.captureScreenshot', {
    format: 'png', clip: { x: 40, y: 330, width: 360, height: 240, scale: 2 },
  });
  fs.writeFileSync(path.join(outDir, name), Buffer.from(s.result.data, 'base64'));
};
await clip('toggle-collapsed-zoom.png');
await evalJs(`document.querySelector('.chat-side-toggle')?.click()`);
await sleep(700);
await clip('toggle-expanded-zoom.png');
console.log('expanded again:', await evalJs(probe));

socket.close();
chrome.kill();
try { fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略 */ }
console.log('saved');
