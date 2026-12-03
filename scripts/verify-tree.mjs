// 验证课程树改版：资料页无需先进课程、树展示全部课程、⋯ 菜单三功能、
// 停用图标横杠、跨课程点击切换课程。
import { spawn } from 'node:child_process';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9336;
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
  const shot = async name => {
    const { data } = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(outDir, name), Buffer.from(data, 'base64'));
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

  // 1) 未进入课程直接打开资料页：无“您需要先进入课程”，树里能看到课程文件夹
  await command('Page.navigate', { url: origin + '/#/documents' });
  await wait(() => evaluate('!!document.querySelector(".doc-tree")'), 'tree');
  await delay(500);
  console.log('1 no enter-course prompt:', await evaluate('!document.body.innerText.includes("您需要先进入课程")'));
  console.log('1 folders:', await evaluate('[...document.querySelectorAll(".doc-tree-course")].map(el => el.textContent.trim())'));
  console.log('1 upload hidden (no course):', await evaluate('!document.querySelector(".doc-upload-button")'));
  await shot('t1-no-course.png');

  // 2) 选课程 X 并上传一份 PDF
  await command('Page.navigate', { url: origin + '/#/courses' });
  await wait(() => evaluate('!!document.querySelector(".level-diamond")'), 'diamonds');
  await evaluate('document.querySelector(".level-diamond").click()');
  await delay(400);
  await command('Page.navigate', { url: origin + '/#/documents' });
  await wait(() => evaluate('!!document.querySelector(".doc-upload-button")'), 'upload button');
  await uploadPdf('tree-courseX.pdf', buildPdf(['Course X tree file. Alpha beta.']));
  await wait(() => evaluate('[...document.querySelectorAll(".doc-tree-file-name")].some(el => el.textContent.includes("tree-courseX"))'), 'file in tree');
  console.log('2 file under expanded folder:', await evaluate('[...document.querySelectorAll(".doc-tree-folder[aria-expanded=true]")].length > 0'));

  // 3) 悬停文件项 → ⋯ 出现；点击 → 菜单三项
  const moreBox = JSON.parse(await evaluate('JSON.stringify(document.querySelector(".doc-tree-more").getBoundingClientRect())'));
  console.log('3 menu before hover opacity:', await evaluate('getComputedStyle(document.querySelector(".doc-tree-more")).opacity'));
  const mx = Math.round(moreBox.x + moreBox.width / 2), my = Math.round(moreBox.y + moreBox.height / 2);
  await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mx, y: my });
  await delay(300);
  console.log('3 more opacity on hover:', await evaluate('getComputedStyle(document.querySelector(".doc-tree-more")).opacity'));
  await evaluate('document.querySelector(".doc-tree-more").click()');
  await wait(() => evaluate('!!document.querySelector(".doc-tree-menu")'), 'menu');
  console.log('3 menu items:', await evaluate('[...document.querySelectorAll(".doc-tree-menu > button")].map(b => b.textContent.trim())'));
  await shot('t3-menu.png');

  // 4) 禁用 → toast + 图标横杠
  await evaluate('[...document.querySelectorAll(".doc-tree-menu > button")].find(b => b.textContent.trim() === "禁用").click()');
  await wait(() => evaluate('document.querySelector(".action-toast")?.innerText.includes("已停用")'), 'disable toast');
  console.log('4 disabled toast:', await evaluate('document.querySelector(".action-toast")?.innerText.trim()'));
  console.log('4 icon strikethrough:', await evaluate('!!document.querySelector(".doc-tree-file-icon[data-disabled]")'));
  await delay(5300);

  // 5) 启用恢复
  await evaluate('document.querySelector(".doc-tree-more").click()');
  await wait(() => evaluate('!!document.querySelector(".doc-tree-menu")'), 'menu again');
  await evaluate('[...document.querySelectorAll(".doc-tree-menu > button")].find(b => b.textContent.trim() === "启用").click()');
  await wait(() => evaluate('document.querySelector(".action-toast")?.innerText.includes("已启用")'), 'enable toast');
  console.log('5 enable toast ok, strikethrough gone:', await evaluate('!document.querySelector(".doc-tree-file-icon[data-disabled]")'));
  await delay(5300);

  // 6) 查看原件 → 详情区出现 PDF 画布
  await evaluate('document.querySelector(".doc-tree-more").click()');
  await wait(() => evaluate('!!document.querySelector(".doc-tree-menu")'), 'menu 3');
  await evaluate('[...document.querySelectorAll(".doc-tree-menu > button")].find(b => b.textContent.trim() === "查看原件").click()');
  await wait(() => evaluate('!!document.querySelector(".document-detail-panel canvas")'), 'pdf canvas');
  console.log('6 pdf canvas shown: true');
  await shot('t6-original.png');

  // 7) 删除 → 确认对话框 → 文件从树里消失 + 后端状态变 deleted
  const backendStatus = async id => {
    const res = await fetch(`http://localhost:8000/api/v1/documents/${id}`);
    if (!res.ok) return 'http-' + res.status;
    return (await res.json()).status;
  };
  await evaluate('document.querySelector(".doc-tree-more").click()');
  await wait(() => evaluate('!!document.querySelector(".doc-tree-menu")'), 'menu 4');
  await evaluate('document.querySelector(".doc-tree-menu-danger").click()');
  await wait(() => evaluate('!!document.querySelector("dialog[open]")'), 'delete dialog');
  await evaluate('[...document.querySelectorAll("dialog[open] button")].find(b => b.textContent.includes("确认删除")).click()');
  await wait(() => evaluate('document.querySelector(".action-toast")?.innerText.includes("已删除")'), 'delete toast');
  const courseXId = '5f54683b-edf8-4da5-adc1-eff083d1e4ef';
  let status = '';
  for (let i = 0; i < 20; i++) {
    status = await backendStatus(courseXId);
    if (status === 'deleted') break;
    await delay(1000);
  }
  console.log('7 backend status after delete:', status);
  console.log('7 delete requests:', netLog.filter(u => u.includes('/documents/') && u.startsWith('DELETE')));
  await delay(2500);
  console.log('7 file removed from tree:', await evaluate('![...document.querySelectorAll(".doc-tree-file-name")].some(el => el.textContent.includes("tree-courseX"))'));

  // 8) 跨课程：选另一门课程 Y 上传，再回到 X，在树里点 Y 的文件
  const courseCount = await evaluate('document.querySelectorAll(".doc-tree-course").length');
  if (courseCount > 1) {
    await command('Page.navigate', { url: origin + '/#/courses' });
    await wait(() => evaluate('!!document.querySelector(".level-diamond")'), 'diamonds2');
    const diamonds = await evaluate('document.querySelectorAll(".level-diamond").length');
    // 选一门与课程 X（第一个菱形）不同的真实课程：第二个菱形（最后一个可能是“＋”）。
    await evaluate('document.querySelectorAll(".level-diamond")[1].click()');
    await delay(400);
    await command('Page.navigate', { url: origin + '/#/documents' });
    await wait(() => evaluate('!!document.querySelector(".doc-upload-button")'), 'upload button Y');
    await uploadPdf('tree-courseY.pdf', buildPdf(['Course Y tree file. Gamma.']));
    await wait(() => evaluate('[...document.querySelectorAll(".doc-tree-file-name")].some(el => el.textContent.includes("tree-courseY"))'), 'file Y in tree');
    // 回到课程 X
    await command('Page.navigate', { url: origin + '/#/courses' });
    await wait(() => evaluate('!!document.querySelector(".level-diamond")'), 'diamonds3');
    await evaluate('document.querySelector(".level-diamond").click()');
    await delay(400);
    await command('Page.navigate', { url: origin + '/#/documents' });
    await wait(() => evaluate('!!document.querySelector(".doc-tree")'), 'tree again');
    await delay(600);
    // 展开 Y 文件夹并点击 Y 的文件
    await evaluate(`(() => {
      const folders = [...document.querySelectorAll(".doc-tree-folder")];
      const y = folders.find(f => !f.closest("li").querySelector(".doc-tree-file-name")?.textContent.includes("tree-courseY"));
      const target = folders.find(f => {
        f.closest("li");
        return [...f.closest("li").querySelectorAll(".doc-tree-file-name")].some(el => el.textContent.includes("tree-courseY"));
      });
      if (target && target.getAttribute("aria-expanded") !== "true") target.click();
    })()`);
    await delay(400);
    await evaluate('[...document.querySelectorAll(".doc-tree-file-name")].find(el => el.textContent.includes("tree-courseY")).closest("button").click()');
    await wait(() => evaluate('document.querySelector(".document-overview h3")?.textContent.includes("tree-courseY")'), 'detail shows Y file');
    console.log('8 cross-course detail:', await evaluate('document.querySelector(".document-overview h3")?.textContent.trim()'));
    await shot('t8-cross.png');
  } else {
    console.log('8 skipped (only one course)');
  }

  console.log('saved');
} finally {
  try { socket?.close(); } catch {}
  proc.kill();
  await delay(300);
  fs.rmSync(profile, { recursive: true, force: true });
}
