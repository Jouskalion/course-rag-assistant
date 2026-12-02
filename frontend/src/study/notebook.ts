import { onScopeDispose, reactive, ref, watch, type Ref } from 'vue';
import { getSheet, listSheets, putSheet, removeSheet } from '../api/studySheets';
import type { StudySheetSummary, StudySheetWrite } from '../api/generated';
import { ApiFailure } from '../api/http';

export function useNotebook<T extends {version: 1}>(course: string, kind: StudySheetWrite['kind'], title: string, empty: () => T) {
  const key = 'courseqa.study.1/' + course + '/' + kind;
  const meta = reactive({ id: crypto.randomUUID() as string, title, revision: 0, busy: false, message: '', error: '',
    dirty: false, conflict: false, history: [] as StudySheetSummary[] });
  const data = ref(empty()) as Ref<T>;
  const controller = new AbortController();
  const signal = controller.signal;
  onScopeDispose(() => controller.abort());
  const fingerprint = () => JSON.stringify([meta.title, data.value]);
  let base = fingerprint();
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (saved?.data?.version === 1 && typeof saved.id === 'string' && typeof saved.title === 'string') {
      Object.assign(meta, { id: saved.id, title: saved.title, revision: saved.revision, dirty: !!saved.dirty });
      data.value = saved.data;
      base = saved.dirty ? '' : fingerprint();
    }
  } catch { /* A damaged draft does not affect the saved records. */ }
  watch([data, () => meta.title, () => meta.revision, () => meta.id], () => {
    meta.dirty = fingerprint() !== base;
    try { sessionStorage.setItem(key, JSON.stringify({id:meta.id,title:meta.title,revision:meta.revision,dirty:meta.dirty,data:data.value})); }
    catch { meta.message = '浏览器无法暂存这份草稿，请保存到课程。'; }
  }, { deep: true });
  async function list() {
    const result = await listSheets(course, signal);
    if (!signal.aborted) meta.history = result.items.filter(x => x.knowledge_base_id === course && x.kind === kind);
  }
  const fail = (e: unknown) => {
    if (signal.aborted) return;
    meta.conflict = e instanceof ApiFailure && e.status === 409;
    meta.error = e instanceof Error ? e.message : '学习记录操作失败。';
  };
  void list().catch(fail);
  async function perform(fn: () => Promise<void>) {
    if (meta.busy) return;
    meta.busy = true; meta.error = ''; meta.message = ''; meta.conflict = false;
    try { await fn(); } catch(e) { fail(e); } finally { meta.busy = false; }
  }
  function reset() {
    meta.id = crypto.randomUUID(); meta.revision = 0; meta.title = title; data.value = empty();
    base = fingerprint(); meta.dirty = false; meta.message = ''; meta.error = ''; meta.conflict = false;
  }
  async function save(copy = false) {
    const name = meta.title.trim();
    if (!name || Array.from(name).length > 100) { meta.error = '标题须为 1 至 100 个字符。'; return; }
    await perform(async () => {
      if (copy) { meta.id = crypto.randomUUID(); meta.revision = 0; }
      const content = JSON.stringify(data.value);
      const item = await putSheet(course,meta.id,{kind,title:name,expected_revision:meta.revision,content},signal);
      if (signal.aborted) return;
      if (item.knowledge_base_id !== course || item.id !== meta.id) throw Error('保存结果与本课程记录不一致。');
      meta.revision = item.revision; meta.title = name; base = JSON.stringify([name, JSON.parse(content)]);
      meta.dirty = fingerprint() !== base; meta.message = '已保存到课程。'; await list();
    });
  }
  async function open(id: string) {
    await perform(async () => {
      const item = await getSheet(course,id,signal);
      if (item.id !== id || item.kind !== kind || item.knowledge_base_id !== course) throw Error('记录与当前课程不一致。');
      const parsed = JSON.parse(item.content);
      if (parsed?.version !== 1) throw Error('无法读取此版本的记录。');
      data.value = parsed; meta.id = id; meta.title = item.title; meta.revision = item.revision;
      base = fingerprint(); meta.dirty = false; meta.message = '已打开记录。';
    });
  }
  async function remove() {
    await perform(async () => { await removeSheet(course,meta.id,meta.revision,signal); reset(); await list(); meta.message = '已删除这份记录。'; });
  }
  return {meta,data,save,open,reset,remove,refresh: () => perform(list)};
}
