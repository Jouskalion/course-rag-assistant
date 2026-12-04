// 只读验证：设置行斜线分界文字可见、无框“已选N份”靠右、菜单宽度=设置行、全选勾选项。
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';

const port = 9300 + Math.floor(Math.random() * 100);
  const profile = `C:/Users/Lenovo/IdeaProjects/course-rag-assistant/scripts/tmp-shots/profile-rows-${Date.now()}`;
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--window-size=1440,900', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });

setTimeout(async () => {
  const ws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json())[0].webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const command = (method, params = {}) => { ws.send(JSON.stringify({ id: ++id, method, params })); return new Promise(r => pending.set(id, r)); };
  const evalJs = async expr => {
    const r = await command('Runtime.evaluate', { expression: expr, returnByValue: true });
    return r.result?.result?.value;
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  await new Promise(r => ws.addEventListener('open', r, { once: true }));

  await command('Page.enable');
  await command('Page.navigate', { url: 'http://localhost:5173/#/retrieval' });
  for (let i = 0; i < 20; i++) { if (await evalJs("!!document.querySelector('.app-shell')")) break; await sleep(800); }
  await sleep(1200);

  await evalJs("document.querySelector('.retrieval-course-switch')?.click()");
  await sleep(1000);
  await evalJs(`(() => {
    const opt = [...document.querySelectorAll('body > .doc-tree-menu .chat-course-option')].find(b => (b.textContent || '').includes('项目管理'));
    opt?.click();
  })()`);
  await sleep(2000);

  console.log('rows:', await evalJs(`(() => {
    const rows = [...document.querySelectorAll('.retrieval-setting-row')];
    const name = rows[0]?.querySelector('.retrieval-row-name');
    const nameStyle = name ? getComputedStyle(name) : null;
    const trig = document.querySelector('.retrieval-scope-trigger');
    const ts = trig ? getComputedStyle(trig) : null;
    const fields = document.querySelector('.retrieval-fields');
    return JSON.stringify({
      nameColor: nameStyle?.color, nameFontWeight: nameStyle?.fontWeight,
      skew: getComputedStyle(name, '::before').transform !== 'none',
      trigText: trig?.textContent.trim(),
      trigBoxed: ts ? ts.borderTopWidth !== '0px' || ts.backgroundColor !== 'rgba(0, 0, 0, 0)' : null,
      trigRightGap: trig && rows[1] ? Math.round(rows[1].getBoundingClientRect().right - trig.getBoundingClientRect().right) : null,
      fieldsMarginTop: fields ? getComputedStyle(fields).marginTop : null,
      fieldsGap: fields ? getComputedStyle(fields).rowGap : null });
  })()`));
  const s1 = await command('Page.captureScreenshot', { format: 'png' });
  writeFileSync('scripts/tmp-shots/rows-page.png', Buffer.from(s1.result.data, 'base64'));

  await evalJs("document.querySelector('.retrieval-scope-trigger')?.click()");
  await sleep(600);
  console.log('menu:', await evalJs(`(() => {
    const menu = document.querySelector('body > .retrieval-scope-menu');
    const row = [...document.querySelectorAll('.retrieval-setting-row')][1];
    const all = menu?.querySelector('.retrieval-scope-all');
    return JSON.stringify({
      open: !!menu,
      widthMatchesRow: menu && row ? Math.abs(menu.getBoundingClientRect().width - row.getBoundingClientRect().width) < 2 : null,
      leftMatchesRow: menu && row ? Math.abs(menu.getBoundingClientRect().left - row.getBoundingClientRect().left) < 2 : null,
      headGone: !menu?.querySelector('.retrieval-scope-menu-head'),
      allCheckbox: all ? all.querySelector('input')?.type + ':' + all.textContent.trim() : null,
      items: menu ? menu.querySelectorAll('.retrieval-scope-options label').length : 0 });
  })()`));
  const s2 = await command('Page.captureScreenshot', { format: 'png' });
  writeFileSync('scripts/tmp-shots/rows-menu.png', Buffer.from(s2.result.data, 'base64'));

  // 勾上全选 → 所有资料被选中，触发器变“已选 N 份”
  await evalJs("document.querySelector('body > .retrieval-scope-menu .retrieval-scope-all input')?.click()");
  await sleep(400);
  console.log('afterAll:', await evalJs(`(() => {
    const checked = document.querySelectorAll('body > .retrieval-scope-menu .retrieval-scope-options input:checked').length;
    return JSON.stringify({ checked, allChecked: document.querySelector('body > .retrieval-scope-menu .retrieval-scope-all input')?.checked,
      trigger: document.querySelector('.retrieval-scope-trigger')?.textContent.trim() });
  })()`));

  await evalJs("document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
  await sleep(300);
  console.log('closed:', await evalJs("!document.querySelector('body > .retrieval-scope-menu')"));

  ws.close(); chrome.kill();
  try { rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略 */ }
  console.log('saved');
}, 1500);
