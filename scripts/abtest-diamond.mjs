// 菱形弹窗方形区域 A/B 定位测试：每步注入后验证计算样式，再采样扫描线。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const PORT = 9277;
const profile = path.resolve('scripts/tmp-shots/profile-abtest4');
try { fs.rmSync(profile, { force: true, recursive: true }); } catch { /* 忽略 */ }
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--window-size=1440,900', '--disable-gpu', 'about:blank',
], { stdio: 'ignore' });

function decodePNG(buf) {
  let pos = 8; let w, h, colorType; const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos); const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); colorType = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[p++];
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = raw[p + x];
      if (filter === 1) v = (v + a) & 255;
      else if (filter === 2) v = (v + b) & 255;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255; }
      cur[x] = v;
    }
    p += stride;
  }
  return { w, h, bpp, data: out };
}

setTimeout(async () => {
  let id = 0;
  const socket = new WebSocket((await (await fetch(`http://127.0.0.1:${PORT}/json`)).json())[0].webSocketDebuggerUrl);
  await new Promise(r => socket.addEventListener('open', r, { once: true }));
  const command = (method, params = {}) => { socket.send(JSON.stringify({ id: ++id, method, params })); return new Promise(resolve => { const h = m => { const d = JSON.parse(m.data); if (d.id === id) { socket.removeEventListener('message', h); resolve(d); } }; socket.addEventListener('message', h); }); };
  const evalJs = async expr => (await command('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.result?.value;
  await command('Page.enable');
  await command('Page.navigate', { url: 'http://localhost:5173/#/courses' });
  await new Promise(r => setTimeout(r, 2500));
  await evalJs(`(() => { const b = [...document.querySelectorAll('button')].find(b => (b.title || '').includes('新建课程') || (b.getAttribute('aria-label') || '').includes('新建课程')); b?.click(); })()`);
  await new Promise(r => setTimeout(r, 800));
  console.log('open:', await evalJs(`!!document.querySelector('.course-dialog--diamond[open]')`));

  const inject = async css => {
    // 把 CSS 通过 JSON 传进页面，避免转义地狱。
    await evalJs(`(() => { const css = ${JSON.stringify(css)}; let s = document.getElementById('abtest'); if (!s) { s = document.createElement('style'); s.id = 'abtest'; document.head.appendChild(s); } s.textContent = css; })()`);
    await new Promise(r => setTimeout(r, 350));
  };
  const computed = sel => evalJs(`getComputedStyle(document.querySelector('.course-dialog--diamond'), '${sel}').backgroundColor + ' / ' + getComputedStyle(document.querySelector('.course-dialog--diamond'), '${sel}').backdropFilter`);

  const shoot = async () => decodePNG(Buffer.from((await command('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
  const scan = img => {
    const vals = [];
    for (let x = 250; x <= 480; x += 10) vals.push(img.data[(140 * img.w + x) * img.bpp]);
    return vals.join(',');
  };

  console.log('0 baseline   bd=', await computed('::backdrop'), ' y140:', scan(await shoot()));

  await inject('.course-dialog--diamond::backdrop { background: #ff00ff !important; }');
  console.log('1 bd-magenta bd=', await computed('::backdrop'), ' y140:', scan(await shoot()));

  await inject('.course-dialog--diamond { background: #ff00ff !important; }');
  console.log('2 dlg-magenta y140:', scan(await shoot()));

  await inject('.course-dialog--diamond::before { background: #00ff00 !important; }');
  console.log('3 before-green y140:', scan(await shoot()));

  socket.close();
  chrome.kill();
  try { fs.rmSync(profile, { force: true, recursive: true }); } catch { /* 忽略 */ }
}, 1500);
