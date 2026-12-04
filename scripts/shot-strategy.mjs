// 只读验证：策略页改名/新图标/未选课下拉/检索条件标题删除。
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';

const profile = 'C:/Users/Lenovo/IdeaProjects/course-rag-assistant/scripts/tmp-shots/profile-strategy';
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=9277', `--user-data-dir=${profile}`,
  '--window-size=1440,900', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });

setTimeout(async () => {
  const ws = new WebSocket((await (await fetch('http://127.0.0.1:9277/json')).json())[0].webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const command = (method, params = {}) => { ws.send(JSON.stringify({ id: ++id, method, params })); return new Promise(r => pending.set(id, r)); };
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const evalJs = async expr => {
    const r = await command('Runtime.evaluate', { expression: expr, returnByValue: true });
    return r.result?.result?.value;
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  await command('Page.enable');
  await command('Page.navigate', { url: 'http://localhost:5173/#/retrieval' });
  for (let i = 0; i < 20; i++) { if (await evalJs("!!document.querySelector('.app-shell')")) break; await sleep(800); }
  await sleep(1200);

  // 1) 图标栏：标签与图标形状
  console.log('rail:', await evalJs(`(() => {
    const a = [...document.querySelectorAll('.icon-rail a, nav a')].find(x => (x.textContent || '').includes('策略'));
    const svg = a?.querySelector('svg');
    const paths = svg ? [...svg.querySelectorAll('path')].length : 0;
    const d = svg?.querySelector('path')?.getAttribute('d') ?? '';
    return JSON.stringify({ found: !!a, paths, isPodium: d.startsWith('M4 20V9.5'), circleGone: !svg?.querySelector('circle') });
  })()`));

  // 2) 未选课空态：提示 + 选择课程按钮
  console.log('blank:', await evalJs(`(() => {
    const btn = document.querySelector('.retrieval-course-switch');
    const hint = document.querySelector('.empty-state p');
    return JSON.stringify({ hint: hint?.textContent.trim() ?? null, btn: btn?.textContent.trim() ?? null, linkGone: !document.querySelector('.empty-state a') });
  })()`));
  const s0 = await command('Page.captureScreenshot', { format: 'png' });
  writeFileSync('scripts/tmp-shots/strategy-blank.png', Buffer.from(s0.result.data, 'base64'));

  // 3) 点开下拉菜单
  await evalJs("document.querySelector('.retrieval-course-switch')?.click()");
  await sleep(1000);
  console.log('menu:', await evalJs(`(() => {
    const menu = document.querySelector('body > .doc-tree-menu');
    const opts = [...(menu?.querySelectorAll('.chat-course-option') ?? [])].map(b => b.textContent.trim());
    return JSON.stringify({ open: !!menu, options: opts });
  })()`));
  const s1 = await command('Page.captureScreenshot', { format: 'png' });
  writeFileSync('scripts/tmp-shots/strategy-menu.png', Buffer.from(s1.result.data, 'base64'));

  // 4) 选课进入检索页，验证“检索条件”标题与“刷新资料”按钮已删
  await evalJs(`(() => {
    const opt = [...document.querySelectorAll('body > .doc-tree-menu .chat-course-option')].find(b => (b.textContent || '').includes('项目管理'));
    opt?.click();
  })()`);
  await sleep(2000);
  console.log('page:', await evalJs(`(() => {
    const form = document.querySelector('.retrieval-form');
    const h2s = [...document.querySelectorAll('.retrieval-workspace h2')].map(h => h.textContent.trim());
    return JSON.stringify({ formShown: !!form,
      conditionsGone: !h2s.includes('检索条件'), refreshGone: ![...document.querySelectorAll('button')].some(b => b.textContent.trim() === '刷新资料'),
      headings: h2s });
  })()`));
  const s2 = await command('Page.captureScreenshot', { format: 'png' });
  writeFileSync('scripts/tmp-shots/strategy-page.png', Buffer.from(s2.result.data, 'base64'));

  ws.close(); chrome.kill();
  try { rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略 */ }
  console.log('saved');
}, 1500);
