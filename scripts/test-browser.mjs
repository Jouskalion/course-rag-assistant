// Optional Chromium smoke test for the packaged application. Uses a new profile and the public UI.
import assert from 'node:assert/strict';
import { checkSlideBrowser } from './test-slide-browser.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function checkBrowser(origin, home, pdf, question, marker, supplementary, directory) {
  let exe;
  for (const candidate of [process.env.CHROME_BIN,
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe')].filter(Boolean)) {
    try {
      await fs.access(candidate);
      exe = candidate;
      break;
    } catch { }
  }
  assert.ok(exe, 'Set CHROME_BIN to a Chromium browser executable');
  const profile = path.join(home, 'browser');
  const file = path.join(home, '数据库实验讲义.pdf');
  const secondFile = path.join(home, '复习提纲.pdf');
  await fs.writeFile(file, pdf);
  await fs.writeFile(secondFile, supplementary);
  const proc = spawn(exe, ['--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking',
    '--disable-extensions', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  const closed = once(proc, 'exit');
  let socket;
  const pending = new Map();
  let seq = 0;
  async function wait(get, label, ms = 45000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const value = await get();
      if (value)
        return value;
      await delay(120);
    }
    throw Error('Browser timed out at ' + label);
  }
  function command(method, params = {}) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails)
      throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  const js = JSON.stringify;
  const click = selector => wait(() => evaluate('(()=>{const el=document.querySelector(' + js(selector) + ');if(!el||el.disabled)return false;el.click();return true})()'), selector);
  const clickText = label => wait(() => evaluate('(()=>{const el=[...document.querySelectorAll("button,a")].find(b=>b.textContent.trim()===' + js(label) + '&&!b.disabled&&b.getClientRects().length);if(!el)return false;el.click();return true})()'), label);
  const fill = (selector, value) => wait(() => evaluate('(()=>{const el=document.querySelector(' + js(selector) + ');if(!el)return false;el.value=' + js(value) + ';el.dispatchEvent(new Event("input",{bubbles:true}));return true})()'), selector);
  async function navigate(name) {
    const link = 'nav[aria-label="主导航"] a[aria-label="' + name + '"]';
    if (await evaluate('!!document.querySelector(' + js(link) + ')')) return click(link);
    await click('.global-search');
    await wait(() => evaluate('(' + (name => {
      const match = [...document.querySelectorAll('.command-dialog[open] .command-results button')]
        .find(item => item.textContent.trim() === name);
      if (!match) return false;
      match.click();
      return true;
    }).toString() + ')(' + js(name) + ')'), name);
  }
  const readerPage = page => wait(() => evaluate('document.querySelector('
    + js('dialog[open] canvas[aria-label="PDF 第 ' + page + ' 页"]') + ')?.width > 0'), 'rendered PDF page ' + page);
  async function viewport(width, height) {
    await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await wait(() => evaluate('innerWidth === ' + width), 'viewport ' + width);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), 'page overflows at ' + width);
  }
  async function capture(name) {
    const output = process.env.COURSEQA_UI_CAPTURE;
    if (!output) return;
    await evaluate('document.fonts.ready.then(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))))');
    const { data } = await command('Page.captureScreenshot', { format: 'png' });
    await fs.mkdir(output, { recursive: true });
    await fs.writeFile(path.join(output, name + '.png'), Buffer.from(data, 'base64'));
  }
  try {
    const port = await wait(async () => {
      if (proc.exitCode !== null)
        throw Error('Chromium exited with ' + proc.exitCode);
      try {
        return (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0];
      } catch {
        return false;
      }
    }, 'Chromium startup');
    const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    socket = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
    await once(socket, 'open');
    socket.addEventListener('message', e => {
      const msg = JSON.parse(e.data);
      const reply = pending.get(msg.id);
      if (!reply)
        return;
      pending.delete(msg.id);
      if (msg.error)
        reply.reject(Error(msg.error.message));
      else
        reply.resolve(msg.result);
    });
    socket.addEventListener('close', () => { for (const p of pending.values())
      p.reject(Error('Chromium closed')); pending.clear(); });
    await command('Page.enable');
    await command('Runtime.enable');
    await command('DOM.enable');
    await command('Page.navigate', { url: origin + '/' });
    await wait(() => evaluate('document.querySelector(".course-table .panel-message")?.textContent.includes("还没有课程")'), 'empty course library');
    await viewport(1920, 1080);
    await viewport(1366, 768);
    await capture('course-workspace-desktop');
    await viewport(1024, 768);
    assert.ok(await evaluate('document.querySelector(".sidebar").getBoundingClientRect().right <= document.querySelector("#main-content").getBoundingClientRect().left + 1'), 'desktop navigation sits beside the workspace');
    await navigate('AI 问答');
    await clickText('前往课程管理');
    await viewport(1366, 768);
    await click('.course-hero-action');
    await fill('#course-name', '数据库原理');
    await click('dialog[open] button[type=submit]');
    await wait(() => evaluate('document.querySelector(".course-row[aria-pressed=true] strong")?.textContent==="数据库原理"'), 'course selection');
    await navigate('课程资料');
    await wait(() => evaluate('!!document.querySelector("input[type=file]")'), 'upload control');
    const drop = (name, type) => evaluate('(' + ((name, type) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['selection check'], name, { type }));
      const zone = document.querySelector('.upload-zone');
      for (const event of ['dragenter', 'drop'])
        zone.dispatchEvent(new DragEvent(event, { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }).toString() + ')(' + js(name) + ',' + js(type) + ')');
    await drop('wrong.txt', 'text/plain');
    await wait(() => evaluate('document.querySelector(".field-error")?.textContent.includes("不是 PDF")'), 'invalid drop feedback');
    await drop('selection.pdf', 'application/pdf');
    await wait(() => evaluate('document.querySelector(".upload-entry-status")?.textContent.includes("待提交")'), 'drop stages without uploading');
    await clickText('取消选择');
    const dom = await command('DOM.getDocument');
    const input = await command('DOM.querySelector', { nodeId: dom.root.nodeId, selector: 'input[type=file]' });
    await command('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [file, secondFile] });
    await clickText('上传所选文件');
    await wait(() => evaluate('document.querySelectorAll(".document-ask").length === 2'), 'both PDFs indexed and eligible for chat');
    await capture('course-documents');
    await click('[aria-label="就《数据库实验讲义.pdf》提问"]');
    await wait(() => evaluate('document.querySelector(".source-picker summary strong")?.textContent === "数据库实验讲义.pdf"'), 'single source carried from library');
    await capture('course-first-question');
    await clickText('梳理知识点');
    assert.ok(await evaluate('document.activeElement.id === "chat-question" && document.activeElement.value.includes("核心知识点") && !document.querySelector(".chat-session")'));
    await click('.source-picker summary');
    await fill('input[aria-label="搜索资料名称"]', '复习');
    assert.equal(await evaluate('document.querySelectorAll(".source-options-list input").length'), 1);
    assert.equal(await evaluate('document.querySelector(".source-options-list input").checked'), false);
    await fill('input[aria-label="搜索资料名称"]', '实验');
    await click('.source-options-list input');
    assert.ok(await evaluate('document.querySelector(".chat-composer button[type=submit]").disabled'));
    await click('.source-options-list input');
    await click('.source-picker summary');
    await navigate('课程资料');
    await navigate('AI 问答');
    await wait(() => evaluate('document.querySelector("#chat-question")?.value.includes("核心知识点")'), 'draft survived a trip to the library');
    await fill('#chat-question', question);
    await evaluate('(()=>{const send=document.querySelector(".chat-composer button[type=submit]");send.click();send.click()})()');
    await wait(() => evaluate('document.querySelector(".chat-turns")?.textContent.includes(' + js(marker) + ')'), 'grounded answer', 90000);
    await wait(() => evaluate('document.querySelectorAll(".chat-session").length === 1 && document.querySelectorAll(".chat-turn").length === 1'), 'one conversation and one first question');
    assert.ok(await evaluate('document.querySelector(".chat-scope ul").textContent.trim() === "数据库实验讲义.pdf"'));
    assert.ok(await evaluate('document.querySelector(".citation-filename")?.textContent === "数据库实验讲义.pdf"'));
    await command('Page.reload');
    await wait(() => evaluate('performance.getEntriesByType("navigation")[0]?.type==="reload" && document.querySelector(".chat-turns")?.textContent.includes(' + js(marker) + ')'), 'course and conversation restored after reload');
    await clickText('复制回答');
    await wait(() => evaluate('document.querySelector(".answer-tools")?.textContent.includes("已复制回答和出处") || document.querySelector(".manual-copy textarea")?.value.includes("数据库实验讲义.pdf，第 2 页")'), 'copy includes a source or offers selectable text');
    if (await evaluate('!!document.querySelector(".manual-copy")')) await clickText('收起');
    await click('.chat-citation-link');
    await wait(() => evaluate('document.querySelector("dialog[open] blockquote")?.textContent.includes(' + js(marker) + ')'), 'citation text');
    await clickText('页内定位');
    await wait(() => evaluate('document.querySelector(".passage-text mark")?.textContent.includes(' + js(marker) + ')'), 'unique passage located in the actual page text');
    assert.ok(await evaluate('document.querySelector(".chat-conversation").getBoundingClientRect().right <= document.querySelector(".citation-reader").getBoundingClientRect().left + 1 && !document.querySelector("dialog:modal")'));
    await fill('#chat-question', '把这段原文和上一个概念对照一下。');
    await capture('course-citation-context');
    await clickText('查看 PDF 原文');
    await readerPage(2);
    // Reopen after Vue flushes the close, without giving the browser a frame to dispatch a deferred close event.
    await evaluate(`(async () => {
      document.querySelector('dialog[open] button[autofocus]').click();
      await Promise.resolve();
      const source = document.querySelector('.citation-page');
      source.focus();
      source.click();
    })()`);
    await readerPage(2);
    await capture('course-citation-reader');
    await viewport(1024, 768);
    await wait(() => evaluate('!!document.querySelector(".citation-reader[open]:not(:modal)")'), 'source stays open in the laptop drawer');
    await capture('course-reader-laptop');
    await click('dialog[open] [aria-label="上一页"]');
    await readerPage(1);
    await clickText('回到引用页（2）');
    await readerPage(2);
    await fill('dialog[open] input[aria-label="跳转页码"]', '1');
    await clickText('跳转');
    await readerPage(1);
    await clickText('放大阅读');
    await wait(() => evaluate('!!document.querySelector("dialog[open] .pdf-canvas.is-zoomed canvas")'), 'enlarged reader');
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await wait(() => evaluate('!document.querySelector("dialog[open]") && document.activeElement?.matches(".citation-page")'), 'focus returned to the source page chip');
    assert.equal(await evaluate('document.querySelector("#chat-question").value'), '把这段原文和上一个概念对照一下。');
    assert.ok(await evaluate('document.querySelector(".chat-session")?.getClientRects().length > 0'), 'session list reappears after the reader closes');
    await viewport(1366, 768);
    await navigate('检索调试');
    await fill('#retrieval-query', question);
    await clickText('选择全部可用资料');
    await clickText('运行对比');
    for (const strategy of ['bm25', 'dense', 'hybrid']) {
      const selector = '[aria-labelledby="retrieval-' + strategy + '-heading"] .retrieval-hit-text';
      await wait(() => evaluate('[...document.querySelectorAll(' + js(selector)
        + ')].some(hit => hit.textContent.includes(' + js(marker) + '))'), strategy + ' result in the comparison');
    }
    await clickText('打开原文第 2 页');
    await readerPage(2);
    await click('dialog[open] [aria-label="上一页"]');
    await readerPage(1);
    await clickText('回到命中页（2）');
    await readerPage(2);
    await clickText('页内定位');
    await wait(() => evaluate('document.querySelector("dialog[open] mark")?.textContent.includes(' + js(marker) + ')'), 'search result highlights its own code-point range');
    await click('dialog[open] button[autofocus]');
    await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await navigate('课程概览');
    await wait(() => evaluate('!!document.querySelector(".course-hero-action")'), 'return to course management');
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".route-page")).animationName'), 'none');
    await navigate('课程资料');
    await wait(() => evaluate(`(() => {
      const row = [...document.querySelectorAll('.document-row')].find(el => el.textContent.includes('数据库实验讲义.pdf'));
      if (!row) return false;
      row.click();
      return true;
    })()`), 'open the source document');
    await clickText('删除资料');
    await clickText('确认删除');
    await wait(() => evaluate('![...document.querySelectorAll(".document-row")].some(el => el.textContent.includes("数据库实验讲义.pdf")) && !!document.querySelector(".document-ask")'), 'test document deleted and other document preserved');
    await navigate('AI 问答');
    await click('.chat-citation-link');
    await wait(() => evaluate('document.querySelector("dialog[open]")?.textContent.includes("原文件当前不可打开")'), 'historical source availability after deletion');
    assert.ok(await evaluate('document.querySelector("dialog[open] blockquote").textContent.includes(' + js(marker) + ') && !document.querySelector("dialog[open] .reader-modes")'));
    await checkSlideBrowser({ directory, question, click, clickText, navigate, evaluate, wait, command, fill, viewport, capture });
  } finally {
    if (socket?.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify({ id: ++seq, method: 'Browser.close' }));
      } catch { }
      socket.close();
    }
    if (proc.exitCode === null && proc.signalCode === null) {
      const ended = await Promise.race([closed.then(() => true), delay(2500).then(() => false)]);
      if (!ended)
        proc.kill();
    }
    await closed;
  }
}
