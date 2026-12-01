// Optional Chromium smoke test for the packaged application. Uses a new profile and the public UI.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function checkBrowser(origin, home, pdf, question, marker) {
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
  const file = path.join(home, 'browser-lab.pdf');
  await fs.writeFile(file, pdf);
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
  const clickText = label => wait(() => evaluate('(()=>{const el=[...document.querySelectorAll("button,a")].find(b=>b.textContent.trim()===' + js(label) + '&&!b.disabled);if(!el)return false;el.click();return true})()'), label);
  const fill = (selector, value) => wait(() => evaluate('(()=>{const el=document.querySelector(' + js(selector) + ');if(!el)return false;el.value=' + js(value) + ';el.dispatchEvent(new Event("input",{bubbles:true}));return true})()'), selector);
  const readerPage = page => wait(() => evaluate('document.querySelector('
    + js('dialog[open] canvas[aria-label="PDF 第 ' + page + ' 页"]') + ')?.width > 0'), 'rendered PDF page ' + page);
  async function viewport(width, height) {
    await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width <= 760 });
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
    await wait(() => evaluate('!!document.querySelector(".empty-state--library")'), 'empty course library');
    await viewport(1920, 1080);
    await viewport(1366, 768);
    await capture('course-workspace-desktop');
    await viewport(1024, 768);
    await viewport(768, 1024);
    await viewport(320, 640);
    await viewport(390, 844);
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".site-nav")).position'), 'fixed');
    await capture('course-workspace-mobile');
    await clickText('课程问答');
    await clickText('前往课程管理');
    await viewport(1366, 768);
    await click('.course-hero-action');
    await fill('#course-name', 'Browser lab');
    await click('dialog[open] button[type=submit]');
    await wait(() => evaluate('document.querySelector(".workspace-context strong")?.textContent==="Browser lab"'), 'course selection');
    await clickText('资料管理');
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
    await command('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [file] });
    await clickText('上传所选文件');
    await wait(() => evaluate('[...document.querySelectorAll(".document-row")].some(el=>el.textContent.includes("browser-lab.pdf") && el.textContent.includes("已启用"))'), 'uploaded and indexed document');
    await capture('course-documents');
    await clickText('课程问答');
    await clickText('新建会话');
    await click('dialog[open] button[type=submit]');
    await fill('#chat-question', question);
    await clickText('发送问题');
    await wait(() => evaluate('document.querySelector(".chat-turns")?.textContent.includes(' + js(marker) + ')'), 'grounded answer', 90000);
    await click('.chat-citation-link');
    await wait(() => evaluate('document.querySelector("dialog[open] blockquote")?.textContent.includes(' + js(marker) + ')'), 'citation text');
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
    await viewport(390, 844);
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
    await viewport(1366, 768);
    await clickText('检索调试');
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
    await click('dialog[open] button[autofocus]');
    await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await clickText('课程管理');
    await wait(() => evaluate('!!document.querySelector(".course-hero-action")'), 'return to course management');
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".route-page")).animationName'), 'none');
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
