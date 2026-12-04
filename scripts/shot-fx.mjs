// 只读验证：图标白色金晕、全站英文字体、引用展开动画、评价弹窗、新建表单细节。不提交数据。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('scripts/tmp-shots');
fs.mkdirSync(outDir, { recursive: true });
const PORT = 9241;
const profile = path.resolve('scripts/tmp-shots/profile-fx3');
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

await command('Page.navigate', { url: 'http://localhost:5173/#/courses' });
await sleep(2500);
await evalJs(`[...document.querySelectorAll(".level-diamond")].find(b => b.title === '项目管理')?.click()`);
await sleep(1200);
await command('Page.navigate', { url: 'http://localhost:5173/#/chat' });
await sleep(3000);
await evalJs(`(() => {
  const items = [...document.querySelectorAll('.chat-session')];
  const target = items.find(b => (b.textContent || '').includes('新会话') && !(b.textContent || '').includes('我的新会话'))
    ?? items.find(b => (b.textContent || '').includes('我的新会话')) ?? items[0];
  target?.click();
})()`);
await sleep(2200);

console.log('toggle:', await evalJs(`(() => {
  const t = document.querySelector('.chat-side-toggle');
  return JSON.stringify({ color: getComputedStyle(t).color, glow: getComputedStyle(t).filter.slice(0, 70),
    hasBar: !!t.querySelector('rect') });
})()`));

console.log('latin:', await evalJs(`(() => {
  const mk = ff => { const s = document.createElement('span'); s.style.cssText = 'position:absolute;visibility:hidden;font-size:32px;font-family:' + ff; s.textContent = 'StorageIndexPDF'; document.body.appendChild(s); const w = s.getBoundingClientRect().width; s.remove(); return w; };
  return JSON.stringify({ zqk: mk('ZQKFreefont'), fallback: mk('Georgia'), applied: mk('ZQKFreefont') !== mk('Georgia') });
})()`));

await evalJs(`document.querySelector('.chat-citation-link')?.click()`);
await sleep(500);
console.log('cite:', await evalJs(`(() => {
  const wrap = document.querySelector('.chat-citation-collapse');
  const inner = document.querySelector('.chat-citation-inline');
  return JSON.stringify({ wrapShown: !!wrap, openClass: wrap?.classList.contains('chat-citation-collapse--open'),
    transition: getComputedStyle(wrap).transitionProperty.slice(0, 40),
    innerH: Math.round(inner.getBoundingClientRect().height) });
})()`));
await shot('fx3-cite.png');
await evalJs(`document.querySelector('.chat-citation-link')?.click()`);
await sleep(400);
console.log('cite-collapsed:', await evalJs(`(() => {
  const inner = document.querySelector('.chat-citation-inline');
  return JSON.stringify({ innerH: Math.round(inner.getBoundingClientRect().height) });
})()`));

await evalJs(`(() => {
  const btn = [...document.querySelectorAll('.chat-feedback button')].find(b => b.textContent.includes('评价') || b.textContent.includes('修改反馈'));
  btn?.click();
})()`);
await sleep(700);
console.log('feedback:', await evalJs(`(() => {
  const dlg = document.querySelector('dialog[open].course-dialog--rect');
  const c = dlg?.querySelector('.dialog-close');
  const d = dlg?.getBoundingClientRect();
  const cr = c?.getBoundingClientRect();
  return JSON.stringify({ open: !!dlg, diamond: !!document.querySelector('dialog[open].course-dialog--diamond'),
    heading: document.querySelector('#feedback-dialog-heading')?.textContent.trim() ?? null,
    triggerText: '见上一轮输出', submitGlyph: dlg?.querySelector('.dialog-rect-submit span')?.textContent ?? null,
    closeFromRight: cr && d ? Math.round(d.right - cr.right) : null });
})()`));
await shot('fx3-feedback.png');
await evalJs(`document.querySelector('dialog[open].course-dialog--rect .dialog-close')?.click()`);
await sleep(400);

await evalJs(`document.querySelector('.chat-titlebar-gear')?.click()`);
await sleep(800);
console.log('create-dlg:', await evalJs(`(() => {
  const dlg = document.querySelector('dialog[open].course-dialog--rect');
  const label = dlg?.querySelector('.field-row > label');
  const picks = dlg?.querySelector('.chat-picks-label');
  const sc = dlg?.querySelector('.chat-scope-choices');
  const pl = dlg?.querySelector('.chat-picks-label');
  const gap = sc && pl ? Math.round(pl.getBoundingClientRect().top - sc.getBoundingClientRect().bottom) : null;
  const btn = dlg?.querySelector('.dialog-rect-submit');
  const br = btn?.getBoundingClientRect();
  return JSON.stringify({ labelText: label?.textContent.trim(), labelSize: label ? getComputedStyle(label).fontSize : null,
    picksSize: picks ? getComputedStyle(picks).fontSize : null,
    scopeGap: gap, btnSize: br ? Math.round(br.width) + 'x' + Math.round(br.height) : null,
    btnGlyph: btn?.textContent.trim() ?? null });
})()`));
await shot('fx3-create.png');
await evalJs(`document.querySelector('dialog[open].course-dialog--rect .dialog-close')?.click()`);
await sleep(300);

socket.close();
chrome.kill();
try { fs.rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略 */ }
console.log('saved');
