export interface Operation { tx: string; item: string; write: boolean }
export interface Edge { from: string; to: string; first: number; second: number; item: string }

export function parseSchedule(input: string): Operation[] {
  const tokens = input.normalize('NFKC').toUpperCase().trim().split(/[\s,;，；、→]+/).filter(Boolean);
  if (tokens.length < 2 || tokens.length > 36) throw Error('请输入 2 至 36 个有序的读写操作。');
  const operations = tokens.map((token, index) => {
    const m = /^([RW])(?:_?T?)(\d{1,3})\(([A-Z][A-Z0-9_]{0,15})\)$/.exec(token);
    if (!m) throw Error('第 ' + (index+1) + ' 个操作「' + token + '」格式有误，请使用 R1(A) 或 W2(B)。');
    return { tx: 'T' + Number(m[2]), item: m[3], write: m[1] === 'W' };
  });
  if (new Set(operations.map(o=>o.tx)).size < 2) throw Error('至少需要两个不同的事务。');
  return operations;
}
export function stepEdges(ops: Operation[], index: number): Edge[] {
  const current = ops[index], sources = new Set<string>(), edges: Edge[] = [];
  for (let i=0;i<index;i++) {
    const prior = ops[i];
    if (prior.tx === current.tx || prior.item !== current.item || (!prior.write && !current.write) || sources.has(prior.tx)) continue;
    sources.add(prior.tx);
    edges.push({from: prior.tx, to: current.tx, first:i, second:index, item:current.item});
  }
  return edges;
}
export function graphEdges(ops: Operation[], count: number): Edge[] {
  const unique = new Map<string,Edge>();
  for (let i=0;i<count;i++) for (const e of stepEdges(ops,i)) if (!unique.has(e.from+'>'+e.to)) unique.set(e.from+'>'+e.to,e);
  return [...unique.values()];
}
export function serialOrder(ops: Operation[]): string[] | null {
  const todo = new Set(ops.map(o=>o.tx)), edges = graphEdges(ops,ops.length), order: string[] = [];
  while (todo.size) {
    const next = [...todo].find(tx => !edges.some(e => e.to===tx && todo.has(e.from)));
    if (!next) return null;
    todo.delete(next); order.push(next);
  }
  return order;
}
export const opText = (op: Operation) => (op.write ? 'W' : 'R') + op.tx.slice(1) + '(' + op.item + ')';
