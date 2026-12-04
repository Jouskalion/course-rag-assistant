// 只读验证：引用收尾、展开唯一、评价表单改版、超限 toast 右上角。不提交数据。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9245;
const profile = path.resolve('scripts/tmp-shots/profile-fx5');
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
await command('Log.enable');
await command('Page.enable');
socket.addEventListener('message', e => {
  const msg = JSON.parse(e.data);
  if (msg.method === 'Runtime.exceptionThrown') {
    console.log('EXC:', (msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text).slice(0, 300));
  }
});
const evalJs = async expr => {
  const r = await command('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.result?.exceptionDetails) console.log('EVAL-EXC:', (r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text).slice(0, 300));
  return r.result?.result?.value;
};
const shot = async name => {
  const s = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, name), Buffer.from(s.result.data, 'base64'));
};

await command('Page.navigate', { url: 'http://localhost:5173/#/courses' });
await sleep(2500);
await evalJs(`[...document.querySelectorAll(".level-diamond")].find(b => b.title === '项目管理')?.click()`);
await sleep(1200);
await command('Page.navigate', { url: 'http://localhost:5173/#/chat' });
await sleep(1500);
// 等会话列表渲染（最多 20 秒），再选中有问答记录的会话。
for (let i = 0; i < 20; i++) {
  if (await evalJs(`document.querySelectorAll('.chat-session').length > 0`)) break;
  await sleep(1000);
}
await evalJs(`(() => {
  const items = [...document.querySelectorAll('.chat-session')];
  const target = items.find(b => (b.textContent || '').includes('新会话') && !(b.textContent || '').includes('我的新会话')) ?? items[0];
  target?.click();
})()`);
// 轮询等待会话详情面板与问答记录渲染完成（后端可能较慢），最多 20 秒。
for (let i = 0; i < 20; i++) {
  const ready = await evalJs(`!!document.querySelector('.chat-thread') && (document.querySelectorAll('.chat-bubble').length > 0 || !!document.querySelector('.chat-empty'))`);
  if (ready) break;
  await sleep(1000);
}
await sleep(800);
console.log('diag:', await evalJs(`(() => {
  const bubble = document.querySelector('.chat-bubble--answer');
  return JSON.stringify({ bubbles: document.querySelectorAll('.chat-bubble').length,
    answers: document.querySelectorAll('.chat-bubble--answer').length,
    busy: document.querySelector('.chat-thread')?.getAttribute('aria-busy') ?? null,
    cites: document.querySelectorAll('.chat-citation-link').length });
})()`));

console.log('citations:', await evalJs(`(() => {
  const bubble = document.querySelector('.chat-bubble--answer');
  const rows = bubble.querySelectorAll('.chat-citation-row');
  const links = bubble.querySelectorAll('.chat-citation-link');
  const lastBlock = bubble.querySelector('.chat-answer-block:last-of-type');
  const row = rows[0];
  const rowAfterBlocks = lastBlock && row ? !!(row.compareDocumentPosition(lastBlock) & Node.DOCUMENT_POSITION_PRECEDING) : null;
  return JSON.stringify({ rowCount: rows.length, linkCount: links.length,
    singleRowAtEnd: rows.length === 1 && rowAfterBlocks,
    labels: [...links].map(b => b.textContent.trim()).join(',') });
})()`));

await evalJs(`[...document.querySelectorAll('.chat-citation-link')].find(b => b.textContent.includes('引用 2'))?.click()`);
await sleep(500);
console.log('expand:', await evalJs(`(() => {
  const bubble = document.querySelector('.chat-bubble--answer');
  const open = bubble.querySelector('.chat-citation-collapse--open');
  return JSON.stringify({ collapses: bubble.querySelectorAll('.chat-citation-collapse').length,
    openOnes: bubble.querySelectorAll('.chat-citation-collapse--open').length,
    meta: open?.querySelector('.chat-citation-meta')?.textContent.trim().slice(0, 50) ?? null,
    nearEnd: (() => { const row = bubble.querySelector('.chat-citation-row'); const excerpt = bubble.querySelector('.chat-citation-collapse--open'); return row && excerpt ? !!(excerpt.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_PRECEDING) : null; })() });
})()`));
await shot('fx5-cite.png');

await evalJs(`(() => {
  const btn = [...document.querySelectorAll('.chat-feedback button')].find(b => b.textContent.includes('评价') || b.textContent.includes('修改反馈'));
  btn?.click();
})()`);
await sleep(700);
console.log('feedback:', await evalJs(`(() => {
  const dlg = document.querySelector('dialog[open].course-dialog--rect');
  return JSON.stringify({ heading: document.querySelector('#feedback-dialog-heading')?.textContent.trim() ?? null,
    checks: [...(dlg?.querySelectorAll('.chat-scope-choices input[type=checkbox]') ?? [])].map(c => c.parentElement.textContent.trim()),
    counterGone: !(dlg?.textContent.includes('/ 1000')),
    commentLabel: [...(dlg?.querySelectorAll('label') ?? [])].some(l => l.textContent.trim() === '补充说明') });
})()`));

await evalJs(`(() => {
  const ta = document.querySelector('dialog[open] textarea');
  ta.focus(); ta.value = 'x'.repeat(1100); ta.dispatchEvent(new Event('input', { bubbles: true }));
})()`);
await sleep(400);
console.log('toast:', await evalJs(`(() => {
  const t = document.querySelector('dialog[open] .chat-limit-toast--right');
  const r = t?.getBoundingClientRect();
  return JSON.stringify({ shown: !!t, text: t?.textContent.trim(),
    fromRight: r ? Math.round(window.innerWidth - r.right) : null, top: r ? Math.round(r.top) : null });
})()`));
await shot('fx5-feedback.png');

socket.close();
chrome.kill();
try { fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略 */ }
console.log('saved');
