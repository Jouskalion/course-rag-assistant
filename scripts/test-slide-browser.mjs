import assert from 'node:assert/strict';
import path from 'node:path';

export async function checkSlideBrowser({ directory, question, click, clickText, navigate, evaluate, wait, command, fill, viewport, capture }) {
  async function files(selector, names) {
    await wait(() => evaluate('!!document.querySelector(' + JSON.stringify(selector) + ')'), selector);
    const dom = await command('DOM.getDocument');
    const input = await command('DOM.querySelector', { nodeId: dom.root.nodeId, selector });
    await command('DOM.setFileInputFiles', { nodeId: input.nodeId, files: names.map(n => path.join(directory,n)) });
  }
  const slide = n => wait(() => evaluate('(()=>{const i=document.querySelector("dialog[open] .slide-sheet img");return i?.naturalWidth>500 && i.alt.includes("第 '+n+' 张")})()'), 'rendered slide ' + n);
  const mapTopic = name => click('.me-tpc[title="' + name + '"]');
  async function checkFoldAnchor(title) {
    const selector = '.me-tpc[title="' + title + '"] + .me-epd';
    const read = () => evaluate('(' + (selector => {
      const root = document.querySelector('.me-root').getBoundingClientRect();
      const button = document.querySelector(selector);
      const rect = button.getBoundingClientRect();
      const branches = [...document.querySelectorAll('.me-main > .me-wrapper > .me-parent')].map(node => {
        const bounds = node.getBoundingClientRect();
        return { title: node.querySelector('.me-tpc').title, left: bounds.left < root.left, y: bounds.top };
      });
      const order = left => branches.filter(branch => branch.left === left).sort((a,b) => a.y - b.y).map(branch => branch.title);
      return { x: rect.left, y: rect.top, expanded: button.ariaExpanded, sides: [order(true), order(false)],
        zoom: document.querySelector('[aria-label="当前缩放比例"]').textContent };
    }).toString() + ')(' + JSON.stringify(selector) + ')');
    await evaluate('document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({block:"nearest",inline:"nearest"})');
    let before = await read();
    for (let toggle = 0; toggle < 2; toggle++) {
      await click(selector);
      await wait(async () => (await read()).expanded !== before.expanded, 'selected branch changed its fold state');
      const after = await read();
      assert.deepEqual(after.sides, before.sides, 'fold preserves first-level branch sides and order');
      assert.equal(after.zoom, before.zoom, 'fold preserves zoom');
      assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 1.5, 'fold stays under the pointer');
      before = after;
    }
  }
  const draw = async name => {
    await evaluate('document.querySelector(".atlas-tools").scrollIntoView({block:"start"})');
    await capture(name);
  };
  await click('dialog[open] button[autofocus]');
  await navigate('课程资料');
  await files('.upload-zone input[type=file]', ['事务基础.ppt','并发控制.pptx']);
  await clickText('上传所选文件');
  await wait(() => evaluate('document.querySelectorAll(".map-select").length===2 && !!document.querySelector(\'[aria-label="就《事务基础.ppt》提问"]\')'), 'both slide decks are imported');
  await click('[aria-label="就《事务基础.ppt》提问"]');
  await fill('#chat-question', question);
  await click('.chat-composer button[type=submit]');
  await wait(() => evaluate('[...document.querySelectorAll(".citation-page")].some(b=>b.ariaLabel.includes("第 3 张"))'), 'PowerPoint answer cites slide 3',90000);
  await click('.citation-page[aria-label*="事务基础.ppt"]');
  await slide(3);
  await click('dialog[open] [aria-label="上一张"]');
  await slide(2);
  await clickText('回到引用页');
  await slide(3);
  await capture('mind-map-slide-reader');
  await click('dialog[open] button[autofocus]');
  await navigate('课程资料');
  await click('[aria-label="选择 事务基础.ppt 生成导图"]');
  await click('[aria-label="选择 并发控制.pptx 生成导图"]');
  await clickText('生成导图');
  await wait(() => evaluate('document.querySelectorAll(".deck-options :checked").length===2'), 'selected decks carried to map tool');
  await clickText('生成思维导图');
  await mapTopic('事务隔离');
  await checkFoldAnchor('事务隔离');
  await wait(() => evaluate('document.querySelectorAll(".atlas-sources button").length===2'), 'merged concept retains two original sources');
  if (await evaluate('!!document.querySelector(\'.me-epd[aria-label="展开事务隔离"]\')')) {
    await click('.me-epd[aria-label="展开事务隔离"]');
  }
  await wait(() => evaluate('!!document.querySelector(\'.me-tpc[title="可重复读"]\')'), 'branch expansion reveals teaching points');
  await draw('mind-map-overview');
  await viewport(1024,768);
  await mapTopic('可重复读');
  await wait(() => evaluate('document.querySelector(".atlas-note")?.textContent.includes("得到相同的值")'), 'inspector shows notes on a laptop');
  const beforeZoom = await evaluate('document.querySelector(".map-canvas").style.transform');
  await click('[aria-label="放大导图"]');
  await wait(() => evaluate('document.querySelector(".map-canvas").style.transform!==' + JSON.stringify(beforeZoom)), 'interactive canvas zoom');
  await click('[aria-label="缩小导图"]');
  await evaluate('document.querySelector(\'.me-tpc[title="可重复读"]\').scrollIntoView({block:"nearest",inline:"nearest"})');
  await draw('mind-map-laptop');
  await click('.atlas-sources button');
  await slide(1);
  assert.ok(await evaluate('document.querySelector("dialog[open] .slide-sheet img").alt.includes("并发控制.pptx")'));
  await clickText('返回导图');
  await clickText('追问');
  await fill('#map-live-question','What archive code does the snapshot case use?');
  await click('.map-live-chat .study-ask button[type=submit]');
  await wait(() => evaluate('!!document.querySelector(\'.map-conversation .citation-page[aria-label*="并发控制.pptx"]\')'), 'node question uses its slide deck', 90000);
  assert.ok(await evaluate('document.querySelector(".map-conversation .chat-question").textContent.includes("可重复读")'));
  await click('.map-conversation .citation-page');
  await slide(3);
  await clickText('返回知识点追问');
  assert.equal(await evaluate('document.querySelector(".atlas-inspect h3").textContent.trim()'),'可重复读');
  await clickText('出处');
  await viewport(1366,768);
  await click('.me-epd[aria-label="收起事务隔离"]');
  await wait(() => evaluate('!document.querySelector(\'.me-tpc[title="可重复读"]\')'), 'branch collapse');
  await fill('#map-title','两份课件复习图');
  await wait(() => evaluate('!!document.querySelector(\'.me-root .me-tpc[title="两份课件复习图"]\')'), 'preview root title follows edit');
  await clickText('保存为新版本');
  await wait(() => evaluate('location.hash.includes("map=") && document.querySelector(".map-heading h2")?.textContent==="两份课件复习图"'), 'saved multi-deck map');
  const originalUrl = await evaluate('location.href');
  await command('Page.reload');
  await wait(() => evaluate('document.querySelector(".map-heading h2")?.textContent==="两份课件复习图" && !!document.querySelector(".atlas")'), 'saved map restored after reload');
  await clickText('用课件补充此图');
  await wait(() => evaluate('document.querySelectorAll(".deck-options input").length===2'), 'both decks available for supplement');
  await evaluate('document.querySelectorAll(".deck-options input:not(:checked)").forEach(input=>input.click())');
  await wait(() => evaluate('document.querySelector(".map-build strong")?.textContent==="2"'), 'rapid checkbox changes preserve both decks');
  await files('[aria-label="导入导图底稿"]',['课堂底稿.xmind']);
  await clickText('预览补充内容');
  await mapTopic('事务隔离');
  await wait(() => evaluate('document.querySelector(".atlas-note")?.textContent.includes("先保留手写笔记")'), 'XMind notes retained');
  assert.equal(await evaluate('document.querySelectorAll(".atlas-sources button").length'),2);
  if (await evaluate('!!document.querySelector(\'.me-epd[aria-label="展开事务隔离"]\')')) {
    await click('.me-epd[aria-label="展开事务隔离"]');
  }
  await wait(() => evaluate('!!document.querySelector(\'.me-tpc[title="课堂例题"]\')'), 'original XMind children retained');
  await draw('mind-map-supplement');
  await click('details.map-review summary');
  const declined = await evaluate(`(()=>{const label=[...document.querySelectorAll(".map-review label")].find(l=>l.textContent.includes("新增分支")); if(!label)return "";const name=label.childNodes[1].textContent.trim();label.querySelector("input").click();return name})()`);
  assert.ok(declined, 'user can deselect a new branch');
  await clickText('保存为新版本');
  await wait(() => evaluate('document.querySelector(".map-heading h2")?.textContent==="课堂提纲" && location.hash.includes("map=")'), 'XMind supplement saved');
  const updated = await evaluate('location.hash');
  assert.notEqual(updated, new URL(originalUrl).hash);
  const excludedTitle = JSON.stringify(declined);
  await evaluate('document.querySelectorAll(".me-epd[aria-expanded=false]").forEach(b=>b.click())');
  await wait(() => evaluate('!!document.querySelector(\'.me-tpc[title="课堂例题"]\')'), 'saved supplement retains original hierarchy');
  assert.ok(await evaluate('![...document.querySelectorAll(".me-tpc")].some(b=>b.title==='+excludedTitle+')'));
  await clickText('用课件补充此图');
  await files('[aria-label="导入导图底稿"]',['复习底稿.md']);
  await clickText('预览补充内容');
  await mapTopic('事务隔离');
  await wait(() => evaluate('document.querySelector(".atlas-note")?.textContent==="保留我的课堂笔记"'), 'Markdown imports existing notes');
  await clickText('导图列表');
  await wait(() => evaluate('document.querySelectorAll(".map-library li").length===2'), 'unsaved Markdown preview creates no version');
  await command('Page.navigate',{url:originalUrl});
  await wait(() => evaluate('document.querySelector(".map-heading h2")?.textContent==="两份课件复习图" && !!document.querySelector(".atlas")'), 'first version still opens');
  await mapTopic('事务隔离');
  assert.equal(await evaluate('document.querySelectorAll(".atlas-sources button").length'),2);
  await clickText('补充分支');
  await wait(() => evaluate('document.querySelectorAll(".study-scope input:checked").length === 2'), 'both original outlines are available');
  await clickText('查找补充建议');
  await wait(() => evaluate('document.querySelector(".study-panel-body")?.textContent.includes("未找到可补充内容")'), 'source points already on the branch are not suggested again');
}
