// 聚焦排查：删除请求是否真的发出 + 跨课程上传归属。
import { spawn } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9337;
const outDir = path.join(process.cwd(), 'scripts', 'tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const profile = path.join(outDir, 'profile-' + crypto.randomBytes(4).toString('hex'));

function buildPdf(lines) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + lines.length + ' /Kids [' + lines.map((_, i) => (4 + i * 2) + ' 0 R').join(' ') + '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  lines.forEach((line, i) => {
    const literal = line.replace(/[\\()]/g, '\\$&').replaceAll('\u00a0', '\\240');
    const content = 'BT /F1 13 Tf 40 720 Td (' + literal + ') Tj ET\n';
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + (5 + i * 2) + ' 0 R >>', '<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream');
  });
  let text = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((value, index) => { offsets.push(text.length); text += (index + 1) + ' 0 obj\n' + value + '\nendobj\n'; });
  const xref = text.length;
  text += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1))
    text += String(offset).padStart(10, '0') + ' 00000 n \n';
  return Buffer.from(text + 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n', 'ascii');
}

const proc = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--hide-scrollbars', '--mute-audio',
  '--user-data-dir=' + profile, '--window-size=1440,900', 'about:blank',
], { windowsHide: true, stdio: 'ignore' });

const { setTimeout: delay } = await import('node:timers/promises');
const pending = new Map();
let seq = 0;
let socket;

async function waitForTargets() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      if (res.ok) return await res.json();
    } catch { /* not ready */ }
    await delay(300);
  }
  throw new Error('Chrome debug port not ready');
}

const backendStatus = async id => {
  const res = await fetch(`http://localhost:8000/api/v1/documents/${id}`);
  if (!res.ok) return 'http-' + res.status;
  return (await res.json()).status;
};

try {
  const targets = await waitForTargets();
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
    for (let i = 0; i < 150; i++) {
      if (await fn()) return;
      await delay(200);
    }
    throw new Error('timeout: ' + name);
  };
  const uploadPdf = async (name, bytes) => {
    const b64 = bytes.toString('base64');
    return evaluate(`(async () => {
      const bin = atob('${b64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const pdf = new File([arr], '${name}', { type: 'application/pdf' });
      const input = document.querySelector('input[type=file]');
      const dt = new DataTransfer(); dt.items.add(pdf); input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return 'ok';
    })()`);
  };

  await command('Runtime.enable');
  await command('Page.enable');
  await command('Network.enable');
  const netLog = [];
  socket.addEventListener('message', e => {
    const msg = JSON.parse(e.data);
    if (msg.method === 'Network.requestWillBeSent' && msg.params.request.method !== 'GET') {
      netLog.push(msg.params.request.method + ' ' + msg.params.request.url);
    }
  });
  const origin = 'http://localhost:5173';

  // 进入课程页，真实鼠标点击「项目管理」的菱形
  await command('Page.navigate', { url: origin + '/#/courses' });
  await wait(() => evaluate('!!document.querySelector(".level-diamond")'), 'diamonds');
  await delay(1600); // 等动画
  const names = await evaluate('[...document.querySelectorAll(".level-diamond")].map(d => d.textContent.trim())');
  console.log('diamonds:', JSON.stringify(names));
  const idx = names.indexOf('课程4');
  const box = JSON.parse(await evaluate(`JSON.stringify(document.querySelectorAll(".level-diamond")[${idx}].getBoundingClientRect())`));
  const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await delay(600);
  console.log('selected marker:', await evaluate('document.querySelector(".level-diamond--selected")?.textContent.trim()'));

  // 上传到项目管理
  await command('Page.navigate', { url: origin + '/#/documents' });
  await wait(() => evaluate('!!document.querySelector(".doc-upload-button")'), 'upload button');
  await uploadPdf('tree-guanli.pdf', buildPdf(['Guanli tree file.']));
  await wait(() => evaluate('[...document.querySelectorAll(".doc-tree-file-name")].some(el => el.textContent.includes("tree-guanli"))'), 'file in tree');
  const guanli = await fetch('http://localhost:8000/api/v1/knowledge-bases/ff8a3d83-dafe-4290-afff-0e2f5f571b4e/documents?page=1&page_size=10').then(r => r.json());
  console.log('guanli docs:', guanli.items.map(i => `${i.file_name}:${i.status}`));

  // 删除 tree-guanli（当前课程课程4 的文件）：⋯ → 删除
  const guanliId = guanli.items[0].id;
  await evaluate(`(() => {
    const item = [...document.querySelectorAll(".doc-tree-item")].find(el => el.textContent.includes("tree-guanli"));
    if (!item) throw new Error('tree item not found');
    item.querySelector(".doc-tree-more").click();
  })()`);
  await wait(() => evaluate('!!document.querySelector(".doc-tree-menu")'), 'menu');
  await evaluate('document.querySelector(".doc-tree-menu-danger").click()');
  await wait(() => evaluate('!!document.querySelector("dialog[open]")'), 'dialog');
  await evaluate('[...document.querySelectorAll("dialog[open] button")].find(b => b.textContent.includes("确认删除")).click()');
  // 轮询后端状态 + 抓 toast 文本
  let toastText = '';
  let status = 'ready';
  for (let i = 0; i < 15; i++) {
    toastText = await evaluate('document.querySelector(".action-toast")?.innerText ?? ""');
    status = await backendStatus(guanliId);
    console.log(`t+${i}s toast=${JSON.stringify(toastText)} backend=${status}`);
    if (status === 'deleted') break;
    await delay(1000);
  }
  console.log('network non-GET:', netLog.filter(u => u.includes('/documents/')).slice(-5));
  console.log('saved');
} finally {
  try { socket?.close(); } catch {}
  proc.kill();
  await delay(300);
  fs.rmSync(profile, { recursive: true, force: true });
}
