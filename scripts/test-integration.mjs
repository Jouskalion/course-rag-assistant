// node scripts/test-integration.mjs [--browser] [--live-chat | --live]
// Run after scripts/build.ps1. All courses, documents and SQLite files belong to a temporary test home.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { checkBrowser } from './test-browser.mjs';
import { checkSlides } from './test-slides.mjs';
import { runStudyBrowser } from './test-study-browser.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const backend = path.join(root, 'backend');
const jar = path.join(backend, 'target', 'course-rag-backend.jar');
const liveChat = process.argv.includes('--live-chat');
const liveAll = process.argv.includes('--live');
const studyOnly = process.argv.includes('--study-browser');
assert.ok(process.argv.slice(2).every(s => ['--live-chat', '--live', '--browser', '--study-browser'].includes(s))
  && !(liveAll && liveChat) && !(studyOnly && process.argv.slice(2).length > 1), 'Choose one test mode');
await fs.access(jar);
const home = await fs.mkdtemp(path.join(os.tmpdir(), 'courseqa-integration-'));
const requestFetch = globalThis.fetch;
const academicCode = 'CEDAR-417';
const question = 'What is the exact archive code printed in the database lab handout?';
const fixedAnswer = 'The database lab archive code is ' + academicCode + '.';
const signal = new AbortController().signal;
let base;
let app;
let exited;
let appLogs = '';
let stages = 0;

function pass(name) { console.log('PASS ' + (++stages) + '  ' + name); }

function pdf(pages) {
  // A valid PDF with a real cross-reference table and a separately addressable text stream per page.
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_, i) => (4 + i * 2) + ' 0 R').join(' ') + '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  pages.forEach((line, i) => {
    const literal = line.replace(/[\\()]/g, '\\$&').replaceAll('\u00a0', '\\240');
    const content = 'BT /F1 13 Tf 40 720 Td (' + literal + ') Tj ET\n';
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + (5 + i * 2) + ' 0 R >>', '<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream');
  });
  let text = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((value, index) => { offsets.push(text.length); text += (index + 1) + ' 0 obj\n' + value + '\nendobj\n'; });
  const xref = text.length;
  text += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1))
    text += String(offset).padStart(10, '0') + ' 00000 n \n';
  return Buffer.from(text + 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n', 'ascii');
}

const fixture = { badVectors: false, rejectChat: false, pause: null, beforeEmbedding: null };

function vector(text) {
  const result = Array(1024).fill(0);
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    const slot = [...word].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % result.length;
    result[slot]++;
  }
  result[0] += 0.01;
  return result;
}

async function modelReply(req, res) {
  assert.equal(req.headers.authorization, 'Bearer integration-fixture');
  let raw = '';
  for await (const part of req)
    raw += part;
  const body = JSON.parse(raw);
  let result;
  if (req.url === '/v1/embeddings') {
    assert.equal(body.model, 'text-embedding-v4');
    assert.equal(body.dimensions, 1024);
    assert.ok(body.input.length >= 1 && body.input.length <= 10);
    if (fixture.beforeEmbedding) await fixture.beforeEmbedding(body.input);
    const data = body.input.map((text, index) => ({ index, embedding: fixture.badVectors ? [0] : vector(text) })).reverse();
    result = { model: body.model, data, usage: { prompt_tokens: 5 } };
  } else {
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(body.model, 'qwen3.5-plus');
    assert.equal(body.enable_thinking, false);
    assert.equal(body.response_format.type, 'json_object');
    if (fixture.rejectChat) {
      res.writeHead(503).end();
      return;
    }
    const input = JSON.parse(body.messages[1].content);
    let reply;
    if (input.history) {
      reply = { needs_clarification: false, standalone_question: input.question, message: null };
    } else {
      if (fixture.pause) {
        fixture.pause.markEntered();
        await fixture.pause.resume;
      }
      const evidence = input.evidence.find(hit => hit.text.includes(academicCode));
      reply = evidence ? { answer_status: 'answered', answer_blocks: [{ text: fixedAnswer, source_ids: [evidence.source_id] }], message: null }
        : { answer_status: 'insufficient_evidence', answer_blocks: [], message: 'No matching passage.' };
    }
    result = { model: body.model, choices: [{ message: { content: JSON.stringify(reply) } }], usage: { prompt_tokens: 18, completion_tokens: 7 } };
  }
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
}

const model = createServer((req, res) => modelReply(req, res).catch(error => {
  console.error('Provider fixture assertion:', error.message);
  res.writeHead(500).end();
}));

async function frontendApi() {
  const require = createRequire(path.join(root, 'frontend', 'package.json'));
  const ts = require('typescript');
  const apiDir = path.join(root, 'frontend', 'src', 'api');
  const compiled = path.join(home, 'client');
  await fs.mkdir(compiled);
  for (const file of await fs.readdir(apiDir)) {
    if (!file.endsWith('.ts'))
      continue;
    const source = await fs.readFile(path.join(apiDir, file), 'utf8');
    const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    await fs.writeFile(path.join(compiled, file.slice(0, -3) + '.js'), out.outputText);
  }
  return Object.assign({}, ...['knowledgeBases', 'documents', 'retrieval', 'qa', 'mindMaps'].map(name => require(path.join(compiled, name + '.js'))));
}

async function start() {
  const args = ['-Djdk.httpclient.disableRetryConnect=true', '-Djdk.httpclient.enableAllMethodRetry=false',
    '-jar', jar, '--server.port=0', '--server.address=127.0.0.1', '--app.home=' + home];
  if (!liveAll)
    args.push('--app.model.base-url=http://127.0.0.1:' + model.address().port + '/v1', '--app.model.api-key=integration-fixture');
  if (!liveChat && !liveAll)
    args.push('--app.model.generation-model=qwen3.5-plus', '--spring.config.import=optional:classpath:/no-local-config-in-fixture-mode.yml');
  else
    args.push('--app.model.generation-model=deepseek-flash');
  const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
  appLogs = '';
  app = spawn(java, args, { cwd: backend, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  exited = once(app, 'exit');
  app.stdout.on('data', buf => { appLogs = (appLogs + buf.toString()).slice(-32000); });
  app.stderr.on('data', buf => { appLogs = (appLogs + buf.toString()).slice(-32000); });
  for (let i = 0; i < 400; i++) {
    if (app.exitCode !== null)
      break;
    const port = appLogs.match(/Tomcat started on port (\d+)/)?.[1];
    if (port) {
      base = 'http://127.0.0.1:' + port;
      try {
        if ((await requestFetch(base + '/api/v1/health', { signal: AbortSignal.timeout(1500) })).ok)
          return;
      } catch { }
    }
    await delay(100);
  }
  throw Error('The packaged server did not become reachable. ' + appLogs.slice(-2200));
}

async function stop(killSignal) {
  if (app && app.exitCode === null && app.signalCode === null) {
    app.kill(killSignal);
    await exited;
  }
  app = null;
}

async function until(read, done, label) {
  const end = Date.now() + 90000;
  while (Date.now() < end) {
    const result = await read();
    if (done(result))
      return result;
    await delay(70);
  }
  throw Error('Timed out waiting for ' + label);
}

async function rejected(promise, status, code) {
  await assert.rejects(promise, error => error.status === status && error.payload?.error?.code === code);
}

async function checkUploadRollback(api, course, file) {
  const data = path.join(home, 'data');
  const directory = path.join(data, 'documents');
  const before = (await fs.readdir(directory)).sort();
  const db = new DatabaseSync(path.join(data, 'courseqa.db'));
  const requestId = randomUUID();
  try {
    // Fail the second insert in this isolated test database, after the original PDF was written.
    db.exec("CREATE TRIGGER fail_test_upload BEFORE INSERT ON import_jobs BEGIN SELECT RAISE(ABORT, 'test upload rollback'); END");
    await rejected(api.uploadDocument(course, file, requestId, signal), 500, 'INTERNAL_ERROR');
    assert.equal(db.prepare('SELECT count(*) AS rows FROM documents WHERE upload_client_request_id = ?').get(requestId).rows, 0);
    assert.deepEqual((await fs.readdir(directory)).sort(), before, 'a rolled-back upload left an unreferenced PDF');
  } finally {
    db.exec('DROP TRIGGER IF EXISTS fail_test_upload');
    db.close();
  }
}

async function checkUpdateValidation(api, course, doc) {
  const before = await api.getKnowledgeBase(course);
  for (const name of [2026, 2.5, false]) {
    await rejected(api.updateKnowledgeBase(course, { name, description: 'changed' }), 422, 'INVALID_REQUEST');
  }
  await rejected(api.updateKnowledgeBase(course, { name: 'changed', description: 7 }), 422, 'INVALID_REQUEST');
  for (const enabled of ['false', 0, 1, null]) {
    await rejected(api.updateDocument(doc, { enabled }, signal), 422, 'INVALID_REQUEST');
  }
  for (const body of ['{"enabled":true,"enabled":false}', '{"enabled":false} {}']) {
    const response = await requestFetch(base + '/api/v1/documents/' + doc, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body,
    });
    assert.equal(response.status, 422);
    assert.equal((await response.json()).error.code, 'INVALID_REQUEST');
  }
  assert.deepEqual(await api.getKnowledgeBase(course), before);
  assert.equal((await api.getDocument(doc, signal)).enabled, true);
}

async function checkBlankPages(api, course, waitDoc) {
  const upload = pages => api.uploadDocument(course, new File([pdf(pages)], '空白分隔页.pdf',
    { type: 'application/pdf' }), randomUUID(), signal);
  const blank = (await upload(['\u00a0\u00a0\u00a0'])).document.id;
  assert.equal((await waitDoc(blank)).error?.code, 'PDF_NO_TEXT');
  await rejected(api.retryDocument(blank, signal), 409, 'IMPORT_NOT_RETRYABLE');

  const mixed = (await upload(['\u00a0', 'Word\u00a0gap'])).document.id;
  const ready = await waitDoc(mixed);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.file_name, '空白分隔页.pdf');
  assert.ok(ready.warnings.some(w => w.code === 'EMPTY_PAGE' && w.page_no === 1));
  const { items } = await api.listDocumentChunks(mixed, 1, 20, signal);
  assert.deepEqual(items.map(c => [c.page_no, c.text]), [[2, 'Word\u00a0gap']]);
  const db = new DatabaseSync(path.join(home, 'data', 'courseqa.db'), { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT search_text FROM chunks WHERE document_id=?').get(mixed).search_text, 'Word gap');
  } finally {
    db.close();
  }
  for (const id of [blank, mixed]) {
    await api.deleteDocument(id, signal);
    await until(() => api.getDocument(id, signal), d => d.status === 'deleted', 'cleanup of blank-page fixtures');
  }
}

async function checkExclusiveDataHome() {
  // Use a free port so a bind failure cannot mask a second instance running recovery.
  await assert.rejects(promisify(execFile)(app.spawnfile, app.spawnargs.slice(1), {
    cwd: backend, windowsHide: true, timeout: 20000,
  }), error => error.code === 1 && (error.stdout + error.stderr).includes('课程数据目录已被其他服务占用'));
}

async function checkCrashRecovery(api, course, waitDoc, waitTurn, ask) {
  const batchEntered = Promise.withResolvers();
  const chatEntered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const lastPage = 'Last page of the interrupted batch.';
  fixture.beforeEmbedding = inputs => {
    if (inputs.includes(lastPage)) {
      batchEntered.resolve();
      return release.promise;
    }
  };
  fixture.pause = { markEntered: chatEntered.resolve, resume: release.promise };
  const upload = (pages, name) => api.uploadDocument(course, new File([pdf(pages)], name,
    { type: 'application/pdf' }), randomUUID(), signal);
  let active, queued, turn;
  try {
    active = await upload([...Array(10).fill('A page in the first batch.'), lastPage], 'active.pdf');
    turn = await ask(randomUUID());
    await Promise.race([Promise.all([batchEntered.promise, chatEntered.promise]),
      delay(15000, undefined, { ref: false }).then(() => { throw Error('work did not reach the crash checkpoints'); })]);
    queued = await upload(['A separate queued document.'], 'queued.pdf');
    assert.equal((await api.getDocument(queued.document.id, signal)).status, 'queued');
    assert.equal((await api.getImportJob(active.job.id, signal)).chunks_embedded, 10);
    await stop('SIGKILL');
  } finally {
    fixture.beforeEmbedding = null;
    fixture.pause = null;
    release.resolve();
  }
  await start();
  for (const [receipt, stage] of [[active, 'indexing'], [queued, 'queued']]) {
    const doc = await api.getDocument(receipt.document.id, signal);
    const job = await api.getImportJob(receipt.job.id, signal);
    assert.equal(doc.status, 'interrupted');
    assert.equal(doc.error?.code, 'TASK_INTERRUPTED');
    assert.equal(job.status, 'interrupted');
    assert.equal(job.stage, stage);
  }
  assert.equal((await api.getKnowledgeBase(course)).reserved_chunk_count, 0);
  const interrupted = await api.getTurn(turn.id, signal);
  assert.equal(interrupted.status, 'interrupted');
  assert.equal(interrupted.error?.code, 'TASK_INTERRUPTED');
  assert.equal((await api.getConversation(turn.conversation_id, signal)).active_turn_id, null);
  const retried = await api.retryTurn(turn.id, { client_request_id: randomUUID() }, signal);
  assert.equal((await waitTurn(retried.id)).status, 'answered');
  for (const [receipt, count] of [[active, 11], [queued, 1]]) {
    await api.retryDocument(receipt.document.id, signal);
    const ready = await waitDoc(receipt.document.id);
    assert.equal(ready.status, 'ready');
    assert.equal(ready.chunk_count, count);
    assert.equal((await api.getImportJob(receipt.job.id, signal)).chunks_embedded, count);
    assert.equal((await api.listDocumentChunks(ready.id, 1, 100, signal)).total, count);
    await api.deleteDocument(ready.id, signal);
    await until(() => api.getDocument(ready.id, signal), d => d.status === 'deleted', 'recovered document cleanup');
  }
}

async function run() {
  const api = await frontendApi();
  // The original frontend helper uses relative URLs. Supply the same origin as a browser.
  globalThis.fetch = (url, init) => requestFetch(typeof url === 'string' ? new URL(url, base) : url, init);
  const health = await (await requestFetch(base + '/api/v1/health')).json();
  assert.equal(health.application_stage, 'application');
  assert.equal(health.database_ready, true);
  assert.equal(health.model_configured, true, 'Set up the missing model credentials before running a live test');
  const html = await (await requestFetch(base + '/')).text();
  assert.match(html, /<div id="app"><\/div>/);
  const asset = html.match(/src="([^"]+\.js)"/)?.[1];
  assert.ok(asset && (await requestFetch(new URL(asset, base))).ok);
  pass('packaged Vue entry, production assets, Spring and SQLite health');
  const kb = await api.createKnowledgeBase({ name: '  Integration course  ' });
  const course = kb.id;
  assert.equal(kb.name, 'Integration course');
  assert.equal((await api.getKnowledgeBase(course)).embedding_dimensions, 1024);
  assert.equal((await api.listKnowledgeBases(1, 20)).total, 1);
  assert.equal((await api.updateKnowledgeBase(course, { name: 'Database lab', description: 'integration' })).name, 'Database lab');
  pass('course creation, listing, detail and edit');
  const conversation = (spec) => api.createConversation({ knowledge_base_id: course, ...spec }, signal);
  await rejected(conversation({ scope: 'all' }), 422, 'EMPTY_SCOPE');
  pass('empty course cannot open a fixed-scope conversation');
  const primary = pdf(['This handout introduces transactions and scheduling.', fixedAnswer]);
  const file = new File([primary], 'database-lab.pdf', { type: 'application/pdf' });
  const key = randomUUID();
  const accepted = await api.uploadDocument(course, file, key, signal);
  assert.equal(accepted.document.status, 'queued');
  assert.equal(accepted.job.stage, 'queued');
  const doc = accepted.document.id;
  const waitDoc = id => until(() => api.getDocument(id, signal), d => ['ready', 'failed', 'interrupted'].includes(d.status), 'document import');
  const ready = await waitDoc(doc);
  assert.equal(ready.status, 'ready', JSON.stringify(ready.error));
  const job = await api.getImportJob(accepted.job.id, signal);
  assert.equal(job.status, 'completed');
  assert.equal(job.chunks_embedded, ready.chunk_count);
  assert.equal(ready.page_count, 2);
  pass('PDF upload, parsing, indexing, job progress and ready publication');
  await checkUpdateValidation(api, course, doc);
  pass('invalid JSON field types, duplicate keys and trailing values are rejected without changing course or document');
  if (!liveChat && !liveAll) {
    await checkBlankPages(api, course, waitDoc);
    pass('layout-only PDF rejected; mixed PDF preserves original page numbers and text and normalizes search whitespace');
  }
  const chunks = await api.listDocumentChunks(doc, 1, 100, signal);
  assert.equal(chunks.items.length, 2);
  const page = await api.getDocumentPage(doc, 2, signal);
  const hit = chunks.items.find(c => c.page_no === 2);
  assert.equal([...page.text].slice(hit.char_start, hit.char_end).join(''), hit.text);
  assert.deepEqual(Buffer.from(await api.getDocumentPdf(doc, signal)), primary);
  assert.deepEqual((await api.listAllDocuments(course, signal)).map(d => d.id), [doc]);
  pass('page numbers, original PDF bytes, chunks and complete frontend document list');
  await checkUploadRollback(api, course, file);
  pass('failed import job creation rolls back both the database row and the saved PDF');
  const same = await api.uploadDocument(course, file, key, signal);
  assert.equal(same.document.id, doc);
  assert.equal(same.job.id, accepted.job.id);
  await rejected(api.uploadDocument(course, new File([primary], 'different.pdf'), key, signal), 409, 'IDEMPOTENCY_CONFLICT');
  await rejected(api.uploadDocument(course, new File(['invalid'], 'bad.pdf'), randomUUID(), signal), 415, 'INVALID_PDF');
  pass('replayed upload, content conflict and invalid PDF rejection');
  const foreign = await api.createKnowledgeBase({ name: 'Other course' });
  const search = (strategy, ids = [doc], kbId = course, query = question) => api.searchDocuments({ knowledge_base_id: kbId, document_ids: ids,
    query, strategy, top_k: 2 }, signal);
  await rejected(search('bm25', [doc], foreign.id), 422, 'SCOPE_MISMATCH');
  for (const strategy of ['bm25', 'dense', 'hybrid']) {
    const result = await search(strategy);
    assert.ok(result.hits.some(h => h.page_no === 2 && h.text.includes(academicCode)));
    assert.ok(result.hits.every(h => h.document_id === doc && h.file_name === file.name));
    pass(strategy + ' returns the selected document and its actual second page');
  }
  assert.deepEqual((await search('bm25', [doc], course, 'qzxwvuunfindable')).hits, []);
  const c = await conversation({ scope: 'all', title: 'Office hours' });
  const cid = c.id;
  assert.deepEqual(c.document_ids, [doc]);
  assert.equal((await api.renameConversation(cid, 'Lab discussion', signal)).title, 'Lab discussion');
  assert.equal((await api.listConversations(course, 1, 20, signal)).items[0].id, cid);
  pass('conversation creation, immutable scope, rename and pagination');
  const ask = (id, q = question) => api.createTurn(cid, { client_request_id: id, question: q, strategy: 'bm25', top_k: 2 }, signal);
  const waitTurn = id => until(() => api.getTurn(id, signal), t => t.finished_at !== null, 'answer');
  const id = randomUUID();
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  if (!liveChat && !liveAll)
    fixture.pause = { markEntered: entered.resolve, resume: release.promise };
  const first = await ask(id);
  if (fixture.pause) {
    try {
      await Promise.race([entered.promise, delay(10000, undefined, { ref: false }).then(() => { throw Error('generation gate timed out'); })]);
      assert.equal((await ask(id)).id, first.id);
      await rejected(ask(randomUUID()), 409, 'CONVERSATION_BUSY');
      await rejected(api.deleteConversation(cid, signal), 409, 'CONVERSATION_BUSY');
      pass('concurrent replay reuses the in-flight question; second question and deletion are blocked');
      await checkExclusiveDataHome();
      assert.equal((await api.getTurn(first.id, signal)).status, 'generating');
      pass('second server on the same data directory cannot interrupt the first server during generation');
    } finally {
      fixture.pause = null;
      release.resolve();
    }
  }
  const answer = await waitTurn(first.id);
  assert.equal(answer.status, 'answered', JSON.stringify(answer.error ?? answer.message));
  assert.ok(answer.answer_blocks.some(b => b.text.includes(academicCode)));
  const citation = answer.citations.find(s => s.document_id === doc && s.page_no === 2 && s.excerpt.includes(academicCode));
  assert.ok(citation?.source_available && answer.answer_blocks.some(b => b.citation_ids.includes(citation.citation_id)));
  assert.ok(page.text.includes(citation.excerpt));
  pass('answer contains CEDAR-417; its citation opens the same text on page 2');
  assert.equal((await ask(id)).id, first.id);
  await rejected(ask(id, 'A different question?'), 409, 'IDEMPOTENCY_CONFLICT');
  await rejected(api.retryTurn(first.id, { client_request_id: randomUUID() }, signal), 409, 'TURN_NOT_RETRYABLE');
  const vote = await api.putFeedback(first.id, { rating: 'up', reason: 'helpful', comment: '' }, signal);
  const updated = await api.putFeedback(first.id, { rating: 'down', reason: 'other', comment: 'check' }, signal);
  assert.equal(vote.id, updated.id);
  assert.equal((await api.listTurns(cid, 1, 20, signal)).items[0].feedback.comment, 'check');
  pass('turn replay, conflict, retry eligibility, history and feedback overwrite');
  if (!liveChat && !liveAll) {
    fixture.rejectChat = true;
    const failed = await waitTurn((await ask(randomUUID())).id);
    assert.equal(failed.error?.code, 'MODEL_UNAVAILABLE');
    fixture.rejectChat = false;
    const request = { client_request_id: randomUUID() };
    const again = await api.retryTurn(failed.id, request, signal);
    const retried = await waitTurn(again.id);
    assert.equal(retried.status, 'answered');
    assert.equal(retried.retry_of_turn_id, failed.id);
    assert.equal((await api.retryTurn(failed.id, request, signal)).id, retried.id);
    pass('provider failure, persisted retry reason, successful idempotent retry');
    fixture.badVectors = true;
    const third = await api.uploadDocument(course, new File([pdf(['Another lab note on synchronization.'])], 'second.pdf'), randomUUID(), signal);
    assert.equal((await waitDoc(third.document.id)).error?.code, 'EMBEDDING_FAILED');
    fixture.badVectors = false;
    await api.retryDocument(third.document.id, signal);
    assert.equal((await waitDoc(third.document.id)).status, 'ready');
    assert.deepEqual((await api.getConversation(cid, signal)).document_ids, [doc]);
    await api.deleteDocument(third.document.id, signal);
    await until(() => api.getDocument(third.document.id, signal), d => d.status === 'deleted', 'second document cleanup');
    pass('invalid vector, document retry, later upload excluded from original conversation');
  }
  if (!liveChat && !liveAll) {
    await checkCrashRecovery(api, course, waitDoc, waitTurn, ask);
    pass('forced process exit during second embedding batch and answer generation; queued and active work recover and retry');
  } else {
    await stop();
    await start();
  }
  assert.equal((await api.getTurn(first.id, signal)).citations[0].file_name, file.name);
  assert.equal((await api.getImportJob(accepted.job.id, signal)).status, 'completed');
  pass('entire server restarted on the same database and original files');
  await api.updateDocument(doc, { enabled: false }, signal);
  await rejected(search('bm25'), 409, 'SOURCE_UNAVAILABLE');
  await rejected(ask(randomUUID()), 409, 'SOURCE_UNAVAILABLE');
  assert.ok((await api.getTurn(first.id, signal)).citations[0].source_available);
  await api.updateDocument(doc, { enabled: true }, signal);
  assert.ok((await search('bm25')).hits.length);
  pass('disable, cache invalidation, historical PDF access and re-enable');
  await rejected(api.deleteKnowledgeBase(course), 409, 'KNOWLEDGE_BASE_NOT_EMPTY');
  await api.deleteDocument(doc, signal);
  await until(() => api.getDocument(doc, signal), d => d.status === 'deleted', 'document deletion');
  await rejected(api.getDocumentPdf(doc, signal), 404, 'NOT_FOUND');
  const history = await api.getTurn(first.id, signal);
  assert.ok(history.citations.some(s => s.page_no === 2 && !s.source_available && s.excerpt.includes(academicCode)));
  await api.deleteConversation(cid, signal);
  await api.deleteKnowledgeBase(course);
  await api.deleteKnowledgeBase(foreign.id);
  assert.equal((await api.listKnowledgeBases(1, 20)).total, 0);
  pass('deletion, preserved citation excerpt, foreign-key cleanup and empty final catalog');
  const directory = path.join(home,'slide-fixtures');
  const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME,'bin',process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
  await promisify(execFile)(java, [
    '-Dloader.path=' + path.join(backend,'target','test-classes'),
    '-Dloader.main=com.courseqa.fixtures.SlideFixtures', '-cp', jar,
    'org.springframework.boot.loader.launch.PropertiesLauncher', directory,
  ], { windowsHide: true });
  await checkSlides({ api, directory, origin: base, signal, waitDoc, waitTurn, until, rejected, question, marker: academicCode, pass });
  if (!liveAll && !liveChat) {
    const offlineCourse = await api.createKnowledgeBase({ name: 'Offline outline' });
    fixture.badVectors = true;
    try {
      const deck = new File([await fs.readFile(path.join(directory,'并发控制.pptx'))], 'offline.pptx');
      const upload = await api.uploadDocument(offlineCourse.id, deck, randomUUID(), signal);
      const failed = await waitDoc(upload.document.id);
      assert.equal(failed.error?.code, 'EMBEDDING_FAILED');
      const outline = await api.readOutline(failed.id, signal);
      assert.ok(outline.pages.some(p => p.text.includes('可重复读')));
      await api.deleteDocument(failed.id, signal);
      await until(() => api.getDocument(failed.id, signal), d => d.status === 'deleted', 'offline deck cleanup');
      await api.deleteKnowledgeBase(offlineCourse.id);
    } finally {
      fixture.badVectors = false;
    }
    pass('extracted slide outlines remain usable for mind maps when vector indexing fails');
  }
  if (process.argv.includes('--browser')) {
    await checkBrowser(base, home, primary, question, academicCode, pdf(['Supplementary practice exercises.']), directory);
    pass('Chromium verified PowerPoint answer navigation, multi-deck map, desktop canvas, XMind/Markdown review, selective save and version history');
    pass('Chromium verified source selection, first question, restored chat, cited passage, responsive PDF reader, and three retrieval strategies');
  }
}

try {
  if (!liveAll) {
    model.listen(0, '127.0.0.1');
    await once(model, 'listening');
  }
  await start();
  if (studyOnly) {
    const directory = path.join(home,'study-fixtures');
    const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME,'bin',process.platform==='win32'?'java.exe':'java') : 'java';
    for (const name of ['SlideFixtures','StudyFixtures']) {
      await promisify(execFile)(java, ['-Dloader.path='+path.join(backend,'target','test-classes'),
        '-Dloader.main=com.courseqa.fixtures.'+name,'-cp',jar,'org.springframework.boot.loader.launch.PropertiesLauncher',directory], {windowsHide:true});
    }
    const input = async (name,mimeType) => ({name,mimeType,buffer:await fs.readFile(path.join(directory,name))});
    const result = await runStudyBrowser(base,home,pdf,pass,
      await input('并发控制.pptx','application/vnd.openxmlformats-officedocument.presentationml.presentation'),
      await input('syllabus.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
      await input('table-image.pdf','application/pdf'),
      await input('事务基础.ppt','application/vnd.ms-powerpoint'));
    await stop(); await start();
    const persisted=await (await requestFetch(base+'/api/v1/knowledge-bases/'+result.course+'/study-sheets/'+result.sheet)).json();
    assert.equal(persisted.id,result.sheet);
    assert.ok(JSON.parse(persisted.content).rows.some(row=>row.cells.some(cell=>cell.checked)));
    pass('学习记录、人工核对和原页引用在后端重启后保留');
  } else await run();
  console.log('PASS complete: ' + stages + ' groups; ' + (liveAll ? 'live embedding and DeepSeek' : liveChat ? 'test embeddings and live DeepSeek' : 'local model protocol fixtures'));
} finally {
  globalThis.fetch = requestFetch;
  await stop();
  if (model.listening)
    await new Promise(resolve => model.close(resolve));
  await fs.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
