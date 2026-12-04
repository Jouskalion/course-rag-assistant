// 只读验证：结果页三卡片 + 片段折叠小卡片 + 导出按钮置底；用 mock 数据不花向量额度。
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';

const port = 9600 + Math.floor(Math.random() * 100);
const profile = `C:/Users/Lenovo/IdeaProjects/course-rag-assistant/scripts/tmp-shots/profile-res-${Date.now()}`;
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--window-size=1440,900', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });

setTimeout(async () => {
  const ws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json())[0].webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const command = (method, params = {}) => { ws.send(JSON.stringify({ id: ++id, method, params })); return new Promise(r => pending.set(id, r)); };
  const evalJs = async expr => (await command('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.result?.value;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  await new Promise(r => ws.addEventListener('open', r, { once: true }));

  await command('Page.enable');
  // 先注入 fetch mock 再加载应用
  await command('Page.addScriptToEvaluateOnNewDocument', { source: `
    const origFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.includes('/retrieval/search') && init?.method === 'POST') {
        const body = JSON.parse(init.body);
        const s = body.strategy;
        const mk = (i) => ({
          source_id: 'S' + (i + 1), chunk_id: 'c' + (i + 1), document_id: body.document_ids[i % body.document_ids.length],
          file_name: '12-Storage and Indexing-08-openGauss Storage.pdf', page_no: 2 + i, char_start: 0, char_end: 200,
          text: '这是第 ' + (i + 1) + ' 名片段的原文内容，用于验证折叠卡片的展开效果。'
            + ' additional padding text to make it longer. '.repeat(3),
          bm25_rank: s === 'dense' ? null : i + 1, dense_rank: s === 'bm25' ? null : i + 1,
          bm25_score: s === 'dense' ? null : 0.9 - i * 0.1, dense_score: s === 'bm25' ? null : 0.6 - i * 0.05,
          rrf_score: s === 'hybrid' ? 0.03 - i * 0.005 : null,
        });
        return new Response(JSON.stringify({
          query: body.query, strategy: s, document_ids: body.document_ids, top_k: body.top_k,
          hits: [0, 1, 2].map(mk), query_embedding_ms: s === 'bm25' ? null : 890, retrieval_ms: 40,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return origFetch(input, init);
    };` });
  await command('Page.navigate', { url: 'http://localhost:5173/#/retrieval' });
  for (let i = 0; i < 20; i++) { if (await evalJs("!!document.querySelector('.app-shell')")) break; await sleep(800); }
  await sleep(1200);
  await evalJs("document.querySelector('.retrieval-course-switch')?.click()");
  await sleep(1000);
  await evalJs("[...document.querySelectorAll('body > .doc-tree-menu .chat-course-option')].find(b => (b.textContent || '').includes('项目管理'))?.click()");
  await sleep(1500);
  // 勾选资料并输入问题
  await evalJs("document.querySelector('.retrieval-scope-trigger')?.click()");
  await sleep(400);
  await evalJs("document.querySelector('body > .retrieval-scope-menu .retrieval-scope-all input')?.click()");
  await sleep(300);
  await evalJs("document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
  await evalJs(`(() => {
    const input = document.querySelector('.retrieval-searchbar-input');
    input.value = '数据库';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evalJs("document.querySelector('.retrieval-searchbar-go')?.click()");
  await sleep(1500);

  console.log('checks:', await evalJs(`(() => {
    const text = document.body.textContent;
    const cards = document.querySelectorAll('.retrieval-strategy-card');
    const hits = document.querySelectorAll('.retrieval-hit');
    const exportBtn = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '导出结果 JSON');
    const lastCard = cards[cards.length - 1]?.getBoundingClientRect();
    const er = exportBtn?.getBoundingClientRect();
    const oldBtns = [...document.querySelectorAll('button')].filter(b => (b.textContent || '').includes('打开原文')).length;
    return JSON.stringify({
      cards: cards.length, hits: hits.length,
      descGone: !text.includes('按关键词相关性排序') && !text.includes('按归一化向量点积排序') && !text.includes('按两路候选'),
      summaryGone: !text.includes('本次范围') && !text.includes('各策略分数') && !text.includes('已返回'),
      sourceBtnGone: oldBtns === 0,
      exportText: exportBtn?.textContent.trim() ?? null,
      exportAtBottom: er && lastCard ? er.top > lastCard.bottom : null,
      exportParenGone: exportBtn ? !exportBtn.textContent.includes('（') : null,
      chips: document.querySelectorAll('.retrieval-stat-chip').length });
  })()`));
  const s1 = await command('Page.captureScreenshot', { format: 'png' });
  writeFileSync('scripts/tmp-shots/results-page.png', Buffer.from(s1.result.data, 'base64'));

  // 展开第一个片段小卡片
  await evalJs("document.querySelector('.retrieval-hit-summary')?.click()");
  await sleep(400);
  console.log('collapse:', await evalJs(`(() => {
    const btn = document.querySelector('.retrieval-hit-summary');
    const body = document.querySelector('.retrieval-hit-body');
    return JSON.stringify({ expanded: btn?.getAttribute('aria-expanded'),
      bodyVisible: body ? body.getBoundingClientRect().height > 40 : false });
  })()`));
  const s2 = await command('Page.captureScreenshot', { format: 'png' });
  writeFileSync('scripts/tmp-shots/results-open.png', Buffer.from(s2.result.data, 'base64'));

  ws.close(); chrome.kill();
  try { rmSync(profile, { force: true, recursive: true, maxRetries: 3 }); } catch { /* 忽略 */ }
  console.log('saved');
}, 1500);
