import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function checkSlides({ api, directory, origin, signal, waitDoc, waitTurn, until, rejected, question, marker, pass }) {
  const course = (await api.createKnowledgeBase({ name: '课程课件测试' })).id;
  const foreign = (await api.createKnowledgeBase({ name: '其他课程' })).id;
  const file = async name => new File([await fs.readFile(path.join(directory, name))], name);
  const upload = async name => {
    const input = await file(name);
    const key = randomUUID();
    const accepted = await api.uploadDocument(course, input, key, signal);
    const doc = await waitDoc(accepted.document.id);
    assert.equal(doc.status, 'ready', JSON.stringify(doc.error));
    assert.equal((await api.uploadDocument(course, input, key, signal)).document.id, doc.id);
    const original = await fetch(origin + '/api/v1/documents/' + doc.id + '/file');
    assert.match(original.headers.get('content-type'), /powerpoint|presentationml/i);
    assert.deepEqual(Buffer.from(await original.arrayBuffer()), Buffer.from(await input.arrayBuffer()));
    return doc;
  };
  const [legacy, modern] = await Promise.all(['事务基础.ppt', '并发控制.pptx'].map(upload));
  assert.equal(legacy.source_format, 'ppt');
  assert.equal(modern.source_format, 'pptx');
  const oldOutline = await api.readOutline(legacy.id, signal);
  assert.equal(oldOutline.pages.length, 4);
  assert.equal(oldOutline.pages[1].page_no, 2);
  assert.equal(oldOutline.pages[1].text.trim(), '');
  assert.ok(oldOutline.pages[2].text.includes(marker));
  assert.ok((await api.readOutline(modern.id, signal)).pages[2].text.includes('版本链'));
  const empty = (await api.uploadDocument(course, await file('空课件.pptx'), randomUUID(), signal)).document;
  const failed = await waitDoc(empty.id);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.error?.code, 'PRESENTATION_NO_TEXT');
  await rejected(api.uploadDocument(course, new File(['bad'], 'invalid.ppt'), randomUUID(), signal), 415, 'INVALID_PRESENTATION');
  for (const deck of [legacy, modern]) {
    const src = origin + '/api/v1/documents/' + deck.id + '/slides/';
    const response = await fetch(src + '3/image');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /image\/png/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.ok(bytes.readUInt32BE(16) > 500);
    const first = await fetch(src + '1/image');
    assert.notDeepEqual(Buffer.from(await first.arrayBuffer()), bytes);
    assert.equal((await fetch(src + '5/image')).status, 404);
  }
  pass('native PPT and PPTX imports, immutable original bytes, blank slide numbering, real slide PNGs and invalid input');
  for (const strategy of ['bm25', 'dense', 'hybrid']) {
    const result = await api.searchDocuments({ knowledge_base_id: course, document_ids: [legacy.id, modern.id], query: question, strategy, top_k: 5 }, signal);
    assert.ok(result.hits.some(hit => hit.document_id === legacy.id && hit.page_no === 3 && hit.text.includes(marker)), strategy);
  }
  const chat = await api.createConversation({ knowledge_base_id: course, scope: 'selected', document_ids: [legacy.id,modern.id] }, signal);
  const answer = await waitTurn((await api.createTurn(chat.id, { client_request_id: randomUUID(), question, strategy:'bm25', top_k: 4 }, signal)).id);
  assert.equal(answer.status, 'answered', JSON.stringify(answer.error ?? answer.message));
  assert.ok(answer.citations.some(ref => ref.source_available && ref.document_id === legacy.id && ref.page_no === 3 && ref.excerpt.includes(marker)));
  const modernChat = await api.createConversation({ knowledge_base_id: course, scope: 'selected', document_ids: [modern.id] }, signal);
  const modernAnswer = await waitTurn((await api.createTurn(modernChat.id, {
    client_request_id: randomUUID(), question:'What archive code does the snapshot case use?', strategy:'bm25', top_k:3
  }, signal)).id);
  assert.equal(modernAnswer.status, 'answered', JSON.stringify(modernAnswer.error ?? modernAnswer.message));
  assert.ok(modernAnswer.citations.some(ref => ref.document_id === modern.id && ref.page_no === 3 && ref.excerpt.includes(marker)));
  await api.deleteConversation(modernChat.id, signal);
  pass('PowerPoint joins three retrieval strategies and fixed-scope QA with a citation to physical slide 3');
  const [md, xmind, classic] = await Promise.all(['复习底稿.md','课堂底稿.xmind','旧版底稿.xmind'].map(async name => api.importOutline(course, await file(name), signal)));
  assert.equal(md.notes, '个人复习计划');
  assert.equal(md.children[0].notes, '保留我的课堂笔记');
  assert.equal(md.children[0].children[0].title, '自测题');
  assert.equal(xmind.children[0].notes, '先保留手写笔记');
  assert.equal(xmind.children[0].children[0].title, '课堂例题');
  assert.equal(classic.children[0].notes, '原有笔记');
  await rejected(api.importOutline(course, new File(['broken'], 'bad.xmind'), signal), 422, 'INVALID_REQUEST');
  const originalId = randomUUID();
  await api.saveMap(course, originalId, md, signal);
  const extended = structuredClone(md);
  extended.children[0].sources = [legacy,modern].map(doc => ({ document_id:doc.id,file_name:doc.file_name,page_no:1 }));
  const second = randomUUID();
  await api.saveMap(course, second, extended, signal);
  await api.saveMap(course, second, extended, signal);
  await rejected(api.saveMap(course, originalId, extended, signal), 409, 'IDEMPOTENCY_CONFLICT');
  await rejected(api.saveMap(foreign, randomUUID(), extended, signal), 409, 'SCOPE_MISMATCH');
  await rejected(api.readMap(foreign, originalId, signal), 404, 'NOT_FOUND');
  assert.deepEqual((await api.readMap(course,originalId,signal)).root, md);
  assert.deepEqual((await api.readMap(course,second,signal)).root, extended);
  assert.equal((await api.listMaps(course,signal)).items.length, 2);
  pass('Markdown and both XMind formats preserve hierarchy and notes; immutable versions, idempotent saves and course isolation');
  await api.deleteConversation(chat.id, signal);
  for (const doc of [legacy,modern,empty]) {
    await api.deleteDocument(doc.id, signal);
    await until(() => api.getDocument(doc.id, signal), d => d.status === 'deleted', 'test slide cleanup');
  }
  await rejected(api.deleteKnowledgeBase(course), 409, 'KNOWLEDGE_BASE_NOT_EMPTY');
  assert.deepEqual((await api.readMap(course, second, signal)).root.children[0].sources, extended.children[0].sources);
  assert.equal((await fetch(origin + '/api/v1/documents/' + legacy.id + '/slides/1/image')).status, 404);
  await api.deleteMap(course, second, signal);
  assert.equal((await api.listMaps(course,signal)).items[0].id, originalId);
  assert.equal((await api.readMap(course, originalId, signal)).root.notes, md.notes);
  await api.deleteMap(course, originalId, signal);
  await api.deleteKnowledgeBase(course);
  await api.deleteKnowledgeBase(foreign);
}
