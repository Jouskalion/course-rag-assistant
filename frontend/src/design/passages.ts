import type { Chunk, Document } from '../api/generated';
import { listDocumentChunks } from '../api/documents';

export const categories = [
  { name: '概念', tone: 'brand' }, { name: '公式', tone: 'accent' }, { name: '定理', tone: 'teal' },
  { name: '案例', tone: 'rose' }, { name: '易错点', tone: 'warn' },
] as const;
export type Category = typeof categories[number]['name'];
export interface Passage {
  id: string; document: Document; page: number; ordinal: number; title: string; text: string; category: Category;
}
function describe(chunk: Chunk, document: Document): Passage {
  const text = chunk.text.trim();
  const first = text.split(/[\n。！？!?]/u).map(s => s.trim()).find(Boolean) ?? text;
  const category: Category = /易错|误区|注意事项|常见错误|pitfall/i.test(text) ? '易错点'
    : /定理|引理|推论|theorem|lemma/i.test(text) ? '定理'
    : /公式|方程|∑|Σ|∫|[\wα-ωθ)]\s*[=≈≤≥]\s*\S/i.test(text) ? '公式'
    : /案例|例题|例如|示例|example|case study/i.test(text) ? '案例' : '概念';
  const chars = Array.from(first);
  return { id: chunk.id, document, page: chunk.page_no, ordinal: chunk.ordinal,
    title: chars.slice(0, 42).join('') + (chars.length > 42 ? '…' : ''), text, category };
}
export async function readPassages(document: Document, signal: AbortSignal): Promise<Passage[]> {
  const items: Passage[] = [];
  for (let page = 1; ; page++) {
    const result = await listDocumentChunks(document.id, page, 100, signal);
    signal.throwIfAborted();
    if (result.page !== page || result.items.some(chunk => chunk.document_id !== document.id || chunk.knowledge_base_id !== document.knowledge_base_id)) {
      throw new Error('课件片段与当前课程或请求分页不一致。');
    }
    items.push(...result.items.map(chunk => describe(chunk, document)));
    if (page * result.page_size >= result.total) return items;
    if (!result.items.length) throw new Error('资料索引发生变化，请重新读取。');
  }
}
export async function readCoursePassages(documents: Document[], signal: AbortSignal) {
  const result: Passage[] = [];
  for (let offset = 0; offset < documents.length; offset += 3) {
    const group = await Promise.all(documents.slice(offset, offset + 3).map(doc => readPassages(doc, signal)));
    group.forEach(items => result.push(...items));
  }
  return result;
}
export function questionFrom(items: Passage[]) {
  const sources = items.map(p => '· ' + p.document.file_name + ' P' + p.page + '：' + p.title);
  return ['请结合课件解释以下知识点，并注明出处。', ...sources].join('\n');
}
export function downloadFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
