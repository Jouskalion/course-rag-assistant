// 详情区片段列表截图：选中 项目管理 的 PDF，等待聊天式片段列表渲染。
import { spawn } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9342;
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
  // 展开 项目管理 并点击其 PDF
  await evaluate(`(() => {
    const folders = [...document.querySelectorAll(".doc-tree-folder")];
    const target = folders.find(f => f.querySelector(".doc-tree-course")?.textContent.trim() === "项目管理");
    if (target && target.getAttribute("aria-expanded") !== "true") target.click();
  })()`);
  await wait(() => evaluate('[...document.querySelectorAll(".doc-tree-file")].some(f => f.querySelector(".doc-tree-file-name")?.textContent.includes("Storage"))'), 'file');
  await evaluate('[...document.querySelectorAll(".doc-tree-file")].find(f => f.querySelector(".doc-tree-file-name")?.textContent.includes("Storage")).click()');
  await wait(() => evaluate('!!document.querySelector(".chunk-list")'), 'chunk list');
  await delay(1200);
  const count = await evaluate('document.querySelectorAll(".chunk-item").length');
  console.log('chunk items rendered:', count);
  const { data } = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, 'chunk-list.png'), Buffer.from(data, 'base64'));
  // 查看原件大弹窗：⋯ 菜单 → 查看原件
  await evaluate('[...document.querySelectorAll(".doc-tree-item")].find(el => el.textContent.includes("Storage")).querySelector(".doc-tree-more").click()');
  await wait(() => evaluate('!!document.querySelector(".doc-tree-menu")'), 'menu');
  await evaluate('[...document.querySelectorAll(".doc-tree-menu > button")].find(b => b.textContent.trim() === "查看原件").click()');
  await wait(() => evaluate('!!document.querySelector("dialog.pdf-dialog[open]")'), 'pdf dialog');
  console.log('pdf dialog open:', true);
  await delay(2500);
  const canvasOk = await evaluate('!!document.querySelector(".pdf-dialog canvas")');
  console.log('pdf canvas in dialog:', canvasOk);
  const { data: d2 } = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, 'pdf-dialog.png'), Buffer.from(d2, 'base64'));
  console.log('saved');
} finally {
  try { socket?.close(); } catch {}
  proc.kill();
  await delay(300);
}
