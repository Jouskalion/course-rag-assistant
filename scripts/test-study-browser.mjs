import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const require=createRequire(import.meta.url);

export async function exerciseStudy(page, origin, {pdf, deck, docx, raster, legacyDeck, onPass=console.log, captureDir}={}) {
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror', error=>errors.push(error.message));
  const pass=label=>onPass(label);
  const button=(name,where=page)=>where.getByRole('button',{name,exact:true});
  const link=name=>page.getByRole('link',{name,exact:true});
  async function nav(name, tab = page) {
    const direct = tab.getByRole('navigation', { name:'主导航' }).getByRole('link', { name, exact:true });
    if (await direct.count()) return direct.click();
    await tab.locator('.global-search').click();
    await tab.getByRole('dialog', { name:'搜索工作区' }).getByRole('button', { name, exact:true }).click();
  }
  const selectedCourse = name => page.getByRole('button', { name, exact:true, pressed:true });
  const tab=async name=>{await page.getByRole('navigation',{name:'学习工具'}).getByRole('link',{name,exact:true}).click();};
  const waitText=async text=>{await page.getByText(text,{exact:false}).first().waitFor();};
  const shelf=()=>page.locator('.study-shelf');
  const save=async title=>{
    await page.getByLabel('记录名称').fill(title);
    const put=page.waitForResponse(r=>r.request().method()==='PUT' && r.url().includes('/study-sheets/'));
    await button('保存到课程').click();
    const res=await put;assert.equal(res.status(),200,await res.text());
    await shelf().locator('small').filter({hasText:'已保存'}).waitFor();
    return await res.json();
  };
  const shot=async name=>{if(captureDir){await fs.mkdir(captureDir,{recursive:true});await page.screenshot({path:path.join(captureDir,name+'.png')});}};
  const course='课程试用 '+randomUUID().slice(0,8);
  await page.goto(origin+'/#/study/assignment');
  await page.getByRole('heading',{name:'先选择一门课程'}).waitFor();
  await link('前往课程管理').click(); await button('新建课程').first().click();
  await page.locator('#course-name').fill(course);await button('保存课程').click();
  await selectedCourse(course).waitFor();
  await nav('学习工作台');await waitText('本课程还没有可检索的资料');
  assert.equal(await button('逐题查找课件').isEnabled(),false);
  pass('首次访问、建课、空资料状态和导入入口');

  await link('导入课程资料').click();
  const files=[{name:'db-lecture.pdf',mimeType:'application/pdf',buffer:pdf([
    'Introduction to database courses and laboratory rules.',
    'Hash join requires equality. Hash join cost = 3 * B. Hash join example uses CEDAR-417.',
    'Merge join requires sorted inputs. Merge join cost = 2 * B. A precedence graph represents transaction conflicts.'
  ])},{name:'db-lab.pdf',mimeType:'application/pdf',buffer:pdf(['Hash join example uses one build input and a matching probe input.'])}];
  if(deck)files.push(deck);
  if(legacyDeck)files.push(legacyDeck);
  if(raster)files.push(raster);
  await page.locator('input[type=file]').first().setInputFiles(files);
  await button('上传所选文件').click();
  await page.locator('.document-library-item').filter({hasText:'db-lecture.pdf'}).waitFor();
  await page.waitForFunction(n=>document.querySelectorAll('.document-library-item .course-row-meta').length>=n &&
    [...document.querySelectorAll('.document-library-item .course-row-meta')].every(el=>/可用于问答|可提问|可检索|已就绪|已启用|已完成/.test(el.textContent)),files.length,{timeout:50000});
  pass('同一门课批量上传、真实导入和索引状态完成');

  await nav('学习工作台');await button('逐题查找课件').click();await waitText('请先输入题目');
  await page.locator('input[type=file]').setInputFiles({name:'assignment.pdf',mimeType:'application/pdf',buffer:pdf(['1. Hash join cost','2. astrophotometry quasar'])});
  await page.waitForFunction(()=>document.querySelector('#study-lines')?.value.includes('astrophotometry'));
  assert.match(await page.locator('#study-lines').inputValue(),/^1\. Hash join cost\n2\./);
  await page.locator('#study-lines').fill('1. Hash join cost\n2. astrophotometry quasar\n3. Merge join');
  await button('逐题查找课件').click();
  let row=page.locator('.study-table tbody tr').nth(0);
  await row.getByRole('button',{name:/db-lecture.pdf.*第 2 页/}).first().waitFor();
  await page.locator('.study-table tbody tr').nth(1).getByText('未找到足够依据').waitFor();
  await row.getByRole('button',{name:/db-lecture.pdf.*第 2 页/}).first().click();
  await page.locator('dialog[open] canvas[aria-label="PDF 第 2 页"]').waitFor();
  await page.keyboard.press('Escape');
  assert.match(await page.locator(':focus').innerText(),/db-lecture.pdf/);
  await row.getByRole('checkbox').check();
  const saved=await save('第一次数据库作业');
  await page.reload();await page.locator('.study-table tbody tr').first().waitFor();
  assert.equal(await page.locator('.study-table tbody tr').first().getByRole('checkbox').isChecked(),true);
  pass('真实作业 PDF 分题、编辑、命中页、缺证据、原页返回焦点和刷新恢复');

  await button('新建').click();
  await page.locator('#study-lines').fill('not yet saved');
  await page.locator('.study-history summary').click();
  await button('第一次数据库作业').click();await button('取消',page.locator('dialog[open]')).click();
  assert.equal(await page.locator('#study-lines').inputValue(),'not yet saved');
  await button('第一次数据库作业').click();await button('继续',page.locator('dialog[open]')).click();
  await page.locator('.study-table tbody tr').first().waitFor();await page.locator('.study-history summary').click();
  pass('未保存草稿切换时取消、确认和重新打开已存作业');

  await tab('知识对照表');
  await page.locator('#study-lines').fill('Hash join\nMerge join');
  await page.getByLabel('比较维度').fill('适用条件，计算代价，quantum telemetry');
  await button('生成对照表').click();
  const first=page.locator('.study-table tbody tr').first();
  await first.locator('td').nth(0).getByText(/Hash join requires/, {exact:false}).first().waitFor();
  await first.locator('td').nth(1).getByText(/Hash join cost/, {exact:false}).first().waitFor();
  await first.locator('td').nth(2).getByText('未找到足够依据').waitFor();
  await save('连接算法对照');await shot('comparison');
  await button('编辑并重新检索').click();
  await page.locator('.study-sources summary').click();
  for(const file of files)await page.getByLabel(file.name,{exact:true}).uncheck();
  await button('生成对照表').click();await waitText('请选择 1 至 100 份');
  await button('使用全部可用资料').click();
  pass('对照表逐格原文、缺失值、选择资料、取消全选后恢复');

  await tab('大纲覆盖');
  if(docx){
    await page.locator('input[type=file]').setInputFiles(docx);
    await page.waitForFunction(()=>document.querySelector('#study-lines')?.value.includes('Hash join'));
  }else{
    await page.locator('input[type=file]').setInputFiles({name:'syllabus.md',mimeType:'text/markdown',buffer:Buffer.from('1. Hash join\n2. astrophotometry quasar')});
  }
  await button('检查资料覆盖').click();
  row=page.locator('.study-table tbody tr').first();await row.getByText('相关原文',{exact:false}).or(row.locator('.study-evidence')).first().waitFor();
  await row.getByRole('checkbox',{name:'已学习'}).check();
  await row.getByRole('button',{name:'关联练习与导图'}).click();
  await row.getByRole('link',{name:/第一次数据库作业/}).first().waitFor();await save('数据库本学期大纲');
  await row.getByRole('link',{name:/第一次数据库作业/}).first().click();await page.locator('.study-table tbody tr').first().waitFor();
  assert.match(await page.locator('h2').allTextContents().then(x=>x.join(' ')),/作业定位/);
  pass('大纲文件导入、覆盖缺口、手动标记已学、从目标返回相关作业');

  await tab('计算题推演');await page.getByLabel('事务调度',{exact:true}).fill('R1(A) delete');
  await button('开始推演').click();await waitText('第 2 个操作');
  await button('试做一道题').click();await button('核对这一步').click();
  await button('核对这一步').click();await waitText('再看第 1 步');
  await page.getByRole('checkbox',{name:'T1'}).check();await button('核对这一步').click();
  await button('上一步').click();await page.getByRole('checkbox',{name:'T1'}).check();await button('核对这一步').click();
  await button('核对这一步').click();await page.getByRole('checkbox',{name:'T2'}).check();await button('核对这一步').click();
  await button('可以串行化').click();await waitText('再沿着图的箭头');
  await button('不能串行化').click();await waitText('优先图存在有向环');await save('冲突调度实验');await shot('lab');
  await page.reload();await waitText('优先图存在有向环');
  await button('编辑调度').click();await page.getByLabel('事务调度',{exact:true}).fill('R1(A) R2(A)');
  await button('开始推演').click();await button('核对这一步').click();await button('核对这一步').click();
  await button('可以串行化').click();await waitText('等价串行顺序');
  pass('推演输入纠错、错误冲突、撤回重做、有环、读读无冲突、无环及刷新恢复');
  await button('外部归并排序').click();
  await page.getByLabel('文件页数 B').fill('100');await page.getByLabel('缓冲页数 M').fill('5');
  await button('开始计算').click();
  await page.getByLabel('本步数值').fill('19');await button('核对数值').click();await waitText('余下的页另成一段');
  for(const value of ['20','5','2','1','800']){await page.getByLabel('本步数值').fill(value);await button('核对数值').click();}
  await waitText('推演完成 · 800 次页传输');
  await button('修改参数').click();await page.getByLabel('文件页数 B').fill('4');await page.getByLabel('最后结果写回磁盘').uncheck();
  await button('开始计算').click();for(const value of ['1','4']){await page.getByLabel('本步数值').fill(value);await button('核对数值').click();}
  await waitText('推演完成 · 4 次页传输');
  pass('外部归并排序逐趟计算、错误提示、末趟写回与流水线两种计数约定');

  await tab('作业定位');row=page.locator('.study-table tbody tr').first();
  await row.getByRole('button',{name:/db-lecture.pdf.*第 2 页/}).first().click();
  await page.locator('dialog[open] canvas').waitFor();
  await button('框选公式或表格',page.locator('dialog[open]')).click();
  const capture=page.locator('.region-dialog[open]');
  const area=await capture.locator('.region-paper img').boundingBox();assert.ok(area);
  await page.mouse.move(area.x+area.width*0.02,area.y+area.height*0.03);await page.mouse.down();
  await page.mouse.move(area.x+area.width*0.96,area.y+area.height*0.87,{steps:8});await page.mouse.up();
  await button('确认选区',capture).click();
  const transcription=capture.getByLabel('选区文字，可校正上下标或表格');
  await transcription.waitFor();assert.match(await transcription.inputValue(),/Hash join/);
  await transcription.fill('Hash join cost = 3 * B');await capture.getByLabel('想问什么？').fill('What does B mean in the hash join cost?');
  await button('保存摘录',capture).click();await waitText('已保存，可从学习工作台');await shot('region');
  await button('返回原文',capture).click();await page.keyboard.press('Escape');
  await tab('框选摘录');await page.locator('.region-list button').first().click();
  assert.equal(await page.getByLabel('选区文字，可校正上下标或表格').inputValue(),'Hash join cost = 3 * B');
  assert.ok(await page.locator('.region-detail figure img').evaluate(img=>img.complete && img.naturalWidth>0));
  await button('查看第 2 页原文').click();await page.locator('dialog[open] canvas[aria-label="PDF 第 2 页"]').waitFor();await page.keyboard.press('Escape');
  await button('保存并追问').click();await page.waitForURL(/#\/chat/);
  await waitText('What does B mean');await page.locator('.answer-block, .chat-answer-block, .citation-card').first().waitFor({timeout:45000});
  pass('鼠标框选、选区文字与原图、校正、保存、原页回查、在固定课程范围生成带出处的回答');

  await nav('学习工作台');await tab('大纲覆盖');
  const data=await page.evaluate(async({id,kb})=>{const r=await fetch('/api/v1/knowledge-bases/'+kb+'/study-sheets/'+id);return r.json();},{id:saved.id,kb:saved.knowledge_base_id});
  assert.equal(data.title,'第一次数据库作业');
  for(const width of [1024,1280,1440,1920]) {
    await page.setViewportSize({width,height:900});await page.locator('.study-tabs').waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), 'desktop overflow at '+width);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await tab('计算题推演');await page.keyboard.press('Tab');assert.ok(await page.locator(':focus').count());
  assert.deepEqual(errors,[]);
  pass('四种桌面宽度、键盘导航、减少动态效果和浏览器运行时异常检查');

  async function openFile(name) {
    await nav('课程资料');
    await page.locator('.document-library-item button').filter({hasText:name}).first().click();
    await page.getByRole('heading',{name,exact:true}).waitFor();
    if(await button('查看原文').isVisible())await button('查看原文').click();
  }
  if(raster) {
    await openFile(raster.name);await page.locator('canvas[aria-label="PDF 第 1 页"]').waitFor();
    await button('框选公式或表格').click();const dialog=page.locator('.region-dialog[open]');
    await dialog.getByText('键盘调整选区',{exact:true}).click();
    for(const [label,v] of [['左边距',8],['上边距',44],['宽度',84],['高度',16]]){
      await dialog.getByRole('spinbutton',{name:new RegExp(label)}).fill(String(v));
    }
    const ocr=page.waitForResponse(r=>r.url().includes('/recognize-region'));
    await button('确认选区',dialog).click();const body=await (await ocr).json();
    assert.ok(body.available && /417/.test(body.text),'OS OCR must read the actual raster-only crop: '+JSON.stringify(body));
    assert.match(await dialog.getByLabel('选区文字，可校正上下标或表格').inputValue(),/417/);
    await button('返回原文',dialog).click();
    pass('纯图片表格通过键盘框选和真实的本机 OCR 识别，保留可编辑文字');
  }
  if(legacyDeck) {
    await openFile(legacyDeck.name);
    await button('下一张').click();await page.locator('.slide-sheet img[alt*="第 2 张"]').waitFor();
    await button('下一张').click();
    await page.waitForFunction(()=>{
      const image=document.querySelector('.slide-sheet img');
      return image?.complete && image.naturalWidth>0 && image.alt.includes('第 3 张');
    });
    await button('框选公式或表格').click();const dialog=page.locator('.region-dialog[open]');
    await button('确认选区',dialog).click();await dialog.locator('.region-detail figcaption').waitFor();
    await dialog.getByText('查看本页上下文',{exact:true}).click();
    assert.match(await dialog.getByLabel('本页上下文').inputValue(),/CEDAR-417/);
    await button('返回原文',dialog).click();
    pass('旧版 PPT 和新版课件同时上传，越过空白幻灯片后原始页码与摘录内容仍然一致');
  }
  if(deck) {
    await openFile(deck.name);await page.locator('.slide-sheet img').waitFor();
    await button('下一张').click();
    await page.waitForFunction(()=>{const img=document.querySelector('.slide-sheet img');return img?.complete && img.naturalWidth>0 && img.alt.includes('第 2 张');});
    await button('框选公式或表格').click();const dialog=page.locator('.region-dialog[open]');
    await button('确认选区',dialog).click();await dialog.locator('.region-detail figcaption').waitFor();
    assert.match(await dialog.locator('.region-detail figcaption').innerText(),/第 2 张/);
    await dialog.getByText('查看本页上下文',{exact:true}).click();
    assert.match(await dialog.getByLabel('本页上下文').inputValue(),/共享锁|排他锁/);
    await button('保存摘录',dialog).click();await waitText('已保存，可从学习工作台');await button('返回原文',dialog).click();
    pass('PowerPoint 原件导入、翻页、框选、核对指定幻灯片的上下文并保存');

    await nav('思维导图');
    await page.locator('.deck-options').getByRole('checkbox',{name:new RegExp(deck.name)}).check();
    await button('生成思维导图').click();
    await page.getByLabel('导图名称').fill('并发控制知识图');
    await button('保存为新版本').click();
    await page.getByRole('heading',{name:'并发控制知识图',exact:true}).waitFor();
    await nav('学习工作台');await tab('大纲覆盖');
    await button('编辑并重新检索').click();
    await page.locator('#study-lines').fill('掌握共享锁\n并发控制知识图');
    await button('检查资料覆盖').click();
    const goal=page.locator('.study-table tbody tr').first();
    await goal.getByRole('button',{name:/第 2 张/}).first().click();
    await page.locator('dialog[open] .slide-sheet img[alt*="第 2 张"]').waitFor();
    await page.keyboard.press('Escape');
    await goal.getByRole('button',{name:'关联练习与导图'}).click();
    await goal.getByRole('link',{name:'并发控制知识图 · 共享锁',exact:true}).click();
    await page.getByRole('complementary',{name:'知识点详情'}).getByRole('heading',{name:'共享锁',exact:true}).waitFor();
    await page.goBack();
    const rootGoal=page.locator('.study-table tbody tr').nth(1);
    await rootGoal.getByRole('button',{name:'关联练习与导图'}).click();
    await rootGoal.getByRole('link',{name:'并发控制知识图 · 并发控制知识图',exact:true}).click();
    await page.getByRole('complementary',{name:'知识点详情'}).getByRole('heading',{name:'并发控制知识图',exact:true}).waitFor();
    pass('中文大纲命中课件原页、生成并保存导图、往返定位内部知识点和根主题');
  }

  await nav('学习工作台');await tab('知识对照表');
  await button('编辑并重新检索').click();
  await page.locator('#study-lines').fill('Hash join');await page.getByLabel('比较维度').fill('计算代价');
  let originalScope;
  await page.route('**/api/v1/retrieval/search',route=>{
    originalScope=route.request().postDataJSON().document_ids;
    return route.fulfill({status:503,body:'temporarily unavailable'});
  });
  await button('生成对照表').click();await button('重试此项').waitFor();
  await button('编辑并重新检索').click();await page.locator('.study-sources summary').click();
  await page.getByLabel('db-lecture.pdf',{exact:true}).uncheck();await button('查看上次结果').click();
  await page.reload();await button('重试此项').waitFor();
  await page.unroute('**/api/v1/retrieval/search');
  const retried=page.waitForRequest(r=>r.url().endsWith('/retrieval/search'));
  await button('重试此项').click();
  assert.deepEqual((await retried).postDataJSON().document_ids,originalScope);
  await page.locator('.study-evidence').first().waitFor();await button('编辑并重新检索').click();
  await page.locator('.study-sources summary').click();await button('使用全部可用资料').click();
  await page.route('**/api/v1/retrieval/search',async route=>{await new Promise(resolve=>setTimeout(resolve,900));try{await route.fallback();}catch{}});
  await button('生成对照表').click();await button('停止检索').click();await waitText('已停止，完成的结果已保留');
  await page.unroute('**/api/v1/retrieval/search');await button('重试此项').click();await page.locator('.study-evidence').first().waitFor();
  pass('服务失败后按原资料范围重试单格、主动停止检索、保留进度并继续');

  await tab('作业定位');
  const second=await page.context().newPage();
  try {
    await second.goto(origin+'/#/');
    await second.locator('.course-row').filter({hasText:course}).first().click();
    await nav('学习工作台',second);
    await second.locator('.study-history summary').click();
    await button('第一次数据库作业',second).click();await second.locator('.study-table').waitFor();
    await second.locator('.study-history summary').click();
    await save('第一次数据库作业 · 修订');
    await second.getByLabel('记录名称').fill('同学的核对');
    await button('保存到课程',second).click();await button('另存为副本',second).waitFor();
    await button('另存为副本',second).click();await second.locator('.study-shelf small').filter({hasText:'已保存'}).waitFor();
    await second.locator('.study-history summary').click();
    await button('第一次数据库作业 · 修订',second).waitFor();await button('同学的核对',second).waitFor();
    pass('两个独立窗口同时修改，原修订保留，过期编辑可另存副本');
  } finally {await second.close();}

  await nav('课程概览');await button('新建课程').first().click();await page.locator('#course-name').fill(course+' 第二门');
  await button('保存课程').click();await selectedCourse(course+' 第二门').waitFor();
  await nav('学习工作台');await page.locator('.study-shelf').waitFor();await waitText('本课程还没有可检索的资料');
  assert.equal(await page.locator('#study-lines').inputValue(),'');
  await tab('框选摘录');await waitText('本课程尚未保存框选摘录');
  assert.deepEqual(errors,[]);
  pass('切换课程后作业草稿、引用、已存摘录均隔离');
  return {course:saved.knowledge_base_id, sheet:saved.id};
}

export async function runStudyBrowser(origin, home, pdf, pass, deck, docx, raster, legacyDeck) {
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const exe=process.env.CHROME_BIN || (process.platform==='win32'?path.join(process.env.PROGRAMFILES,'Google/Chrome/Application/chrome.exe'):undefined);
  const browser=await chromium.launch({headless:true,executablePath:exe,args:['--disable-background-networking']});
  try {
    const context=await browser.newContext({viewport:{width:1440,height:900}});
    const page=await context.newPage();
    return await exerciseStudy(page,origin,{pdf,deck,docx,raster,legacyDeck,onPass:pass,captureDir:process.env.COURSEQA_UI_CAPTURE});
  }finally{await browser.close();}
}
