// 一张悬停态截图：课程行悬停（+出现、背景贴边）+ 展开的资料行缩进。
import { spawn } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9341;
const outDir = path.join(process.cwd(), 'scripts', 'tmp-shots');
const profile = path.join(outDir, 'profile-' + crypto.randomBytes(4).toString('hex'));
const proc = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--hide-scrollbars', '--mute-audio',
  '--user-data-dir=' + profile, '--window-size=1440,900', 'about:blank',
], { windowsHide: true, stdio: 'ignore' });

const { setTimeout: delay } = await import('node:timers/promises');
const pending = new Map();
let seq = 0;
let socket;
try {
  let targets = null;
  for (let i = 0; i < 30 && !targets; i++) {
    try { targets = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()); } catch { await delay(300); }
  }
  const page = targets.find(t => t.type === 'page');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
  socket.addEventListener('message', e => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    }
  });
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = expression => command('Runtime.evaluate', { expression, returnByValue: true })
    .then(r => { if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; });
  const wait = async (fn, name) => {
    for (let i = 0; i < 100; i++) { if (await fn()) return; await delay(200); }
    throw new Error('timeout: ' + name);
  };
  await command('Runtime.enable');
  await command('Page.enable');
  await command('Page.navigate', { url: 'http://localhost:5173/#/documents' });
  await wait(() => evaluate('!!document.querySelector(".doc-tree-folder-row")'), 'tree');
  await delay(800);
  // 悬停第二个课程行（未展开的课程）
  const row = JSON.parse(await evaluate('JSON.stringify(document.querySelectorAll(".doc-tree-folder-row")[1].getBoundingClientRect())'));
  const x = Math.round(row.x + row.width / 2), y = Math.round(row.y + row.height / 2);
  await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await delay(400);
  const plusOpacity = await evaluate('getComputedStyle(document.querySelectorAll(".doc-tree-folder-add")[1]).opacity');
  console.log('folder hover + opacity:', plusOpacity);
  const rowBox = JSON.parse(await evaluate('JSON.stringify(document.querySelectorAll(".doc-tree-folder-row")[1].getBoundingClientRect())'));
  const innerLeft = await evaluate('document.querySelector(".doc-sidebar-inner").getBoundingClientRect().left');
  const innerRight = await evaluate('document.querySelector(".doc-sidebar-inner").getBoundingClientRect().right');
  console.log('row left vs sidebar left:', rowBox.left, innerLeft, 'right:', rowBox.right, innerRight);
  const { data } = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, 'hover-folder.png'), Buffer.from(data, 'base64'));
  // 展开第一个课程，看资料行缩进
  await evaluate('document.querySelectorAll(".doc-tree-folder")[0].click()');
  await delay(400);
  const fileLeft = await evaluate('document.querySelector(".doc-tree-file").getBoundingClientRect().left');
  console.log('file item left vs folder row left:', fileLeft, rowBox.left);
  const { data: data2 } = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, 'hover-expanded.png'), Buffer.from(data2, 'base64'));
  console.log('saved');
} finally {
  try { socket?.close(); } catch {}
  proc.kill();
  await delay(300);
}
