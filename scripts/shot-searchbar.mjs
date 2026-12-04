// 只读验证：策略页搜索胶囊条/实心柱图标/首页小字不被削顶。
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';

const profile = 'C:/Users/Lenovo/IdeaProjects/course-rag-assistant/scripts/tmp-shots/profile-searchbar';
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=9281', `--user-data-dir=${profile}`,
  '--window-size=1440,900', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });

setTimeout(async () => {
  const ws = new WebSocket((await (await fetch('http://127.0.0.1:9281/json')).json())[0].webSocketDebuggerUrl);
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

  // 1) 首页：卡片小字是否被削顶（用 scrollHeight > clientHeight 检测 overflow:hidden 裁切）+ 实心柱图标
  await command('Page.navigate', { url: 'http://localhost:5173/#/' });
  await sleep(2500);
  console.log('home:', await evalJs(`(() => {
    const caps = [...document.querySelectorAll('.tech-card-caption')].map(c => ({
      text: c.textContent.trim().slice(0, 12), clipped: c.scrollHeight > c.clientHeight + 1,
    }));
    const rects = document.querySelectorAll('.tech-card-icon rect');
    return JSON.stringify({ caps, solidBars: rects.length, firstFill: rects[0]?.getAttribute('fill') ?? null });
  })()`));
  const s0 = await command('Page.captureScreenshot', { format: 'png' });
  writeFileSync('scripts/tmp-shots/searchbar-home.png', Buffer.from(s0.result.data, 'base64'));

  // 2) 图标栏策略图标
  console.log('rail:', await evalJs(`(() => {
    const a = [...document.querySelectorAll('.icon-rail a')].find(x => (x.textContent || '').includes('策略'));
    const r = a?.querySelector('rect');
    return JSON.stringify({ hasRect: !!r, fill: r?.getAttribute('fill') ?? null, stroke: r?.getAttribute('stroke') ?? null });
  })()`));

  // 3) 策略页：先选课再进页面
  await command('Page.navigate', { url: 'http://localhost:5173/#/courses' });
  await sleep(2500);
  await evalJs("[...document.querySelectorAll('.level-diamond')].find(b => b.title === '项目管理')?.click()");
  await sleep(1500);
  await command('Page.navigate', { url: 'http://localhost:5173/#/retrieval' });
  for (let i = 0; i < 20; i++) { if (await evalJs("!!document.querySelector('.retrieval-form')")) break; await sleep(800); }
  await sleep(1000);
  console.log('searchbar:', await evalJs(`(() => {
    const bar = document.querySelector('.retrieval-searchbar');
    const input = bar?.querySelector('.retrieval-searchbar-input');
    const go = bar?.querySelector('.retrieval-searchbar-go');
    const br = bar?.getBoundingClientRect();
    return JSON.stringify({ shown: !!bar, placeholder: input?.placeholder ?? null,
      centered: br ? Math.abs((br.left + br.width / 2) - document.querySelector('.retrieval-workspace').getBoundingClientRect().left - document.querySelector('.retrieval-workspace').getBoundingClientRect().width / 2) < 8 : null,
      radius: bar ? getComputedStyle(bar).borderRadius : null,
      goBg: go ? getComputedStyle(go).backgroundColor : null, counterGone: !document.querySelector('.retrieval-form')?.textContent.includes('/ 2000') });
  })()`));
  // 输入超限 → 右上角 toast
  await evalJs(`(() => {
    const input = document.querySelector('.retrieval-searchbar-input');
    input.focus(); input.value = 'x'.repeat(2100);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await sleep(400);
  console.log('toast:', await evalJs(`(() => {
    const t = document.querySelector('.chat-limit-toast--right');
    const r = t?.getBoundingClientRect();
    return JSON.stringify({ shown: !!t, text: t?.textContent.trim(), right: r ? Math.round(window.innerWidth - r.right) : null, top: r ? Math.round(r.top) : null });
  })()`));
  const s2 = await command('Page.captureScreenshot', { format: 'png' });
  writeFileSync('scripts/tmp-shots/searchbar-page.png', Buffer.from(s2.result.data, 'base64'));

  ws.close(); chrome.kill();
  try { rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略 */ }
  console.log('saved');
}, 1500);
