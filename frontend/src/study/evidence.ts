import { searchDocuments } from '../api/retrieval';
import type { MapSource, SearchHit } from '../api/generated';

export type EvidenceTool = 'assignment' | 'comparison' | 'syllabus';
export interface Evidence extends MapSource { quote: string; role: string }
export interface StudyCell { evidence: Evidence[]; checked: boolean; error: string }
export interface StudyRow { label: string; cells: StudyCell[]; studied: boolean }
export interface Worksheet {
  version: 1; input: string; columns: string; sourceIds: string[] | null;
  rows: StudyRow[]; headings: string[]; resultSourceIds?: string[];
}
export function emptyWorksheet(): Worksheet {
  return { version: 1, input: '', columns: '适用条件，计算代价，例题', sourceIds: null, rows: [], headings: [] };
}

const aliases: Record<string, string[]> = {
  '适用条件': ['条件', '适用', '前提', '要求', 'when', 'requires', 'condition'],
  '计算代价': ['代价', '复杂度', '开销', '成本', '传输', 'cost', 'complexity', 'i/o'],
  '例题': ['示例', '例如', '例题', '举例', 'example', 'exercise'],
  '定义': ['定义', '是指', '指的是', '称为', 'definition', 'defined'],
  '内存要求': ['内存', '缓冲', '缓冲区', 'memory', 'buffer'],
};
const ignore = new Set(('的 了 和 或 在 是 求 从 并 与 对 有 如何 为什么 什么 哪些 一个 根据 简述 计算 说明 下列 分析 比较 判断 掌握 了解 熟悉 理解 学习 课程 本章 本节 能够 试 请 试述 分别 以下 之间 进行 给出 which when what is are the a an of to on using how explain calculate describe find and for in does').split(' '));
const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
const normal = (s: string) => s.normalize('NFKC').toLowerCase();
function terms(s: string) {
  return [...new Set([...segmenter.segment(normal(s))].filter(p => p.isWordLike).map(p => p.segment)
    .filter(t => !ignore.has(t) && !/^\d+$/.test(t) && (t.length > 1 || /[\p{Script=Han}]/u.test(t))))];
}
function aspectTerms(heading: string) {
  return [normal(heading), ...(aliases[heading] ?? terms(heading))];
}
export function matchGoal(a:string,b:string) {
  const left=terms(a),right=terms(b), shared=left.filter(t=>right.includes(t) && t.length>1);
  if (!shared.length) return 0;
  const fraction=shared.length/Math.max(1,Math.min(left.length,right.length));
  return fraction>=0.5?fraction:0;
}
function distinct(items: Evidence[], limit: number) {
  const keys = new Set<string>();
  return items.filter(item => {
    const key = item.document_id + '/' + item.page_no;
    if (keys.has(key)) return false;
    keys.add(key); return true;
  }).slice(0, limit);
}
function passages(hit: SearchHit, topic: string, heading: string) {
  const keywords = terms(topic);
  if (!keywords.length) return [];
  const parts = hit.text.split(/(?<=[。！？；!?;])\s*|(?<=\.)\s+(?=[A-Z\u3400-\u9fff])|\n+/u).map(s => s.trim()).filter(Boolean);
  const choices: { score: number; value: Evidence }[] = [];
  const wanted = heading ? aspectTerms(heading) : [];
  for (let i = 0; i < parts.length; i++) {
    const single = normal(parts[i]);
    const topical = keywords.some(k => single.includes(k));
    const describes = wanted.some(k => single.includes(k));
    // A heading and its explanation may occupy consecutive lines. Prefer a self-contained sentence.
    const together = !!heading && topical && !describes && i+1<parts.length
      && !keywords.some(k => normal(parts[i+1]).includes(k));
    const passage = together ? parts.slice(i,i+2).join(' ') : parts[i];
    const text = normal(passage);
    const overlap = keywords.filter(k => text.includes(k));
    const full = text.includes(normal(topic).trim());
    if (!full && (overlap.length < (keywords.length < 3 ? 1 : 2) || (heading && overlap.length < Math.ceil(keywords.length * 0.65)))) continue;
    if (wanted.length && !wanted.some(k => text.includes(k))) continue;
    const keywordsHere = [...overlap, ...wanted.filter(k => text.includes(k))];
    const first = Math.min(...keywordsHere.map(k => text.indexOf(k)));
    const start = Math.max(0, first - 55);
    const excerpt = passage.slice(start, start + 420);
    // Both the topic and the requested aspect must be visible in the quoted excerpt.
    if (heading && !(overlap.some(k => normal(excerpt).includes(k)) && wanted.some(k => normal(excerpt).includes(k)))) continue;
    const role = /例题|示例|例如|example|exercise/i.test(excerpt) ? '例题或示例'
      : /公式|代价|cost|[=＝∑]/i.test(excerpt) ? '公式或计算'
      : /定义|条件|是指|definition|defined|requires/i.test(excerpt) ? '定义或条件' : '相关原文';
    choices.push({ score: overlap.length / keywords.length + (full ? 1 : 0) + (describes ? 0.4 : 0) - (together ? 0.1 : 0),
      value: { document_id: hit.document_id, file_name: hit.file_name, page_no: hit.page_no, role, quote: excerpt } });
  }
  return choices.sort((a,b) => b.score - a.score).slice(0,1);
}
export async function lookup(course: string, ids: string[], topic: string, heading: string, signal: AbortSignal): Promise<Evidence[]> {
  const query = Array.from([topic, heading, ...(aliases[heading] ?? []).slice(0,3)].filter(Boolean).join(' ')).slice(0,2000).join('');
  const result = await searchDocuments({ knowledge_base_id: course, document_ids: ids, query, strategy: 'bm25', top_k: 10 }, signal);
  if (result.hits.some(h => !ids.includes(h.document_id)) || result.query !== query) throw new Error('返回的出处与本次检索范围不一致。');
  return distinct(result.hits.flatMap(hit => passages(hit, topic, heading)).sort((a,b) => b.score-a.score).map(p => p.value), heading ? 2 : 3);
}
export function splitItems(raw: string, tool: EvidenceTool): string[] {
  const lines = raw.replace(/\r/g, '').split('\n').map(x => x.trim()).filter(Boolean);
  if (tool === 'comparison') return [...new Set(lines)];
  const chapter = /^(?:第\s*[零〇一二三四五六七八九十百\d]+\s*(?:章|节|周)|(?:Chapter|Week)\s*\d+\b)/i;
  const numbered = /^(?:第\s*[零〇一二三四五六七八九十百\d]+\s*题|(?:Question|Problem|Q)\s*\d+\b|\d+(?:\.\d+)+\s+|(?:\d+|[一二三四五六七八九十百]+)\s*[、.)．）](?!\d))/i;
  const sub = /^(?:[（(][\d一二三四五六七八九十a-z]+[)）]|[a-z][.)]\s+|[-*•●▪]\s*)/i;
  if (!lines.some(l => chapter.test(l) || numbered.test(l) || sub.test(l))) return lines;
  const items: string[] = [];
  let section = '', parent = '', parentIndex = -1, preamble = '';
  for (const line of lines) {
    if (tool==='syllabus' && chapter.test(line)) {
      section=line;parent='';parentIndex=items.length;items.push(line);
    } else if (numbered.test(line) || chapter.test(line)) {
      if(section && items.at(-1)===section)items.pop();
      parent=[preamble,section,line].filter(Boolean).join(' · ');parentIndex=items.length;items.push(parent);
    } else if(sub.test(line)){
      if(parentIndex>=0 && parentIndex===items.length-1){items.pop();parentIndex=-1;}
      items.push([parent || section || preamble,line].filter(Boolean).join(' · '));
    } else if(items.length){
      items[items.length-1]+=' '+line;
      if(parentIndex===items.length-1)parent=items[items.length-1];
    } else if(/给定|已知|假设|设关系|consider|assume|given/i.test(line)){
      preamble=[preamble,line].filter(Boolean).join(' ');
    }
  }
  return items;
}
export function splitColumns(value: string) {
  return [...new Set(value.split(/[，,、；;\n]/).map(s => s.trim()).filter(Boolean))];
}
