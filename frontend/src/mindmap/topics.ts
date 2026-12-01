import type { MapSource, MapTopic, SlideOutline } from '../api/generated';

export interface ReviewTopic {
  key: number;
  title: string;
  notes: string;
  sources: MapSource[];
  children: ReviewTopic[];
  fresh: boolean;
  additions: MapSource[];
  extraNotes: string[];
}

function topic(title: string): MapTopic { return { title, notes: '', sources: [], children: [] }; }

function identity(label: string) {
  return label.normalize('NFKC').toLowerCase()
    .replace(/^(?:第[一二三四五六七八九十百\d]+[章节讲部分]\s*|(?:\d+[.、)]\s*|[一二三四五六七八九十]+、))/, '')
    .replace(/[\s:：。.,，;；]+$/g, '').replace(/\s+/g, '').replace(/[（(]续(?:\d+)?[）)]$/,'');
}

function uniqueSource(list: MapSource[], ref: MapSource) {
  if (!list.some(s => s.document_id === ref.document_id && s.page_no === ref.page_no)) list.push(ref);
}

function caption(line: string) {
  const text = line.replace(/^[•●▪◦]\s*/, '').trim();
  const definition = /^([^:：]{1,40})[:：]\s*(.+)$/u.exec(text);
  if (definition && !/https?$/i.test(definition[1])) return { label: definition[1].trim(), note: definition[2].trim() };
  const points = Array.from(text);
  if (points.length <= 52) return { label: text, note: '' };
  const stop = text.search(/[，。；,;.!?！？]/u);
  const short = stop >= 4 && Array.from(text.slice(0, stop)).length <= 52 ? text.slice(0, stop) : points.slice(0, 48).join('') + '…';
  return { label: short, note: text };
}

export function fromSlides(decks: SlideOutline[], title: string): MapTopic {
  const root = topic(title);
  const lookup = new WeakMap<MapTopic, Map<string, MapTopic>>();
  let count = 1;
  function append(parent: MapTopic, label: string, note: string, ref: MapSource) {
    let index = lookup.get(parent);
    if (!index) { index = new Map(); lookup.set(parent, index); }
    const key = identity(label) || label;
    let node = index.get(key);
    if (!node) {
      if (++count > 2500) throw new Error('超过 2500 个主题，请减少本次选择的课件。');
      node = topic(label); index.set(key, node); parent.children.push(node);
    }
    if (note && !node.notes.split('\n').includes(note)) {
      if (node.notes.length + note.length > 16000) throw new Error('单个主题的资料太多，请分批整理课件。');
      node.notes += (node.notes ? '\n' : '') + note;
    }
    uniqueSource(node.sources, ref);
    return node;
  }
  for (const deck of decks) {
    let section = root;
    const fileTitle = deck.file_name.replace(/\.pptx?$/i, '');
    for (const page of deck.pages) {
      if (page.document_id !== deck.document_id) throw new Error('幻灯片与所选课件不一致。');
      const lines = page.text.split(/\r?\n/).filter(v => v.trim());
      if (!lines.length) continue;
      const ref = { document_id: deck.document_id, file_name: deck.file_name, page_no: page.page_no };
      const heading = caption(lines[0].trim());
      if (lines.length === 1 && page.page_no === 1 && identity(heading.label) === identity(fileTitle)) {
        uniqueSource(root.sources, ref); continue;
      }
      // A title-only slide introduces a section. Keep its number even when the next slides share a title.
      if (lines.length === 1 && heading.note === '' && Array.from(heading.label).length <= 40) {
        section = append(root, heading.label, '', ref); continue;
      }
      const branch = identity(section.title) === identity(heading.label) ? section : append(section, heading.label, heading.note, ref);
      uniqueSource(branch.sources, ref);
      const parents: { indent: number; node: MapTopic }[] = [{ indent: -1, node: branch }];
      for (const line of lines.slice(1)) {
        const indent = line.length - line.trimStart().length;
        while (parents.length > 1 && parents[parents.length - 1].indent >= indent) parents.pop();
        const { label, note } = caption(line.trim());
        if (!label) continue;
        const node = append(parents[parents.length - 1].node, label, note, ref);
        parents.push({ indent, node });
      }
    }
  }
  if (!root.children.length && !root.sources.length) throw new Error('所选课件没有可整理的幻灯片文字。');
  return root;
}

export function prepareReview(generated: MapTopic, baseline?: MapTopic) {
  let sequence = 0;
  function copy(n: MapTopic, fresh = false): ReviewTopic {
    if (++sequence > 2500) throw new Error('合并后超过 2500 个主题，请减少所选课件。');
    return { key: sequence, title: n.title, notes: n.notes, sources: [...n.sources], fresh, additions: [], extraNotes: [],
      children: n.children.map(child => copy(child, fresh)) };
  }
  const root = copy(baseline ?? generated);
  if (!baseline) return root;
  const originals = new Map<string, ReviewTopic[]>();
  function index(n: ReviewTopic) {
    const k = identity(n.title);
    originals.set(k, [...(originals.get(k) ?? []), n]);
    n.children.forEach(index);
  }
  index(root);
  function attach(parent: ReviewTopic, proposal: MapTopic, top: boolean) {
    const id = identity(proposal.title);
    const siblings = parent.children.filter(c => identity(c.title) === id);
    const candidates = siblings.length ? siblings : top ? originals.get(id) ?? [] : [];
    const target = candidates.length === 1 ? candidates[0] : null;
    if (!target) { parent.children.push(copy(proposal, true)); return; }
    for (const ref of proposal.sources) {
      if (!target.sources.some(old => old.document_id === ref.document_id && old.page_no === ref.page_no)) uniqueSource(target.additions, ref);
    }
    const existingNotes = new Set([...target.notes.split('\n'), ...target.extraNotes]);
    for (const line of proposal.notes.split('\n').filter(Boolean)) {
      if (!existingNotes.has(line)) { target.extraNotes.push(line); existingNotes.add(line); }
    }
    proposal.children.forEach(child => attach(target, child, false));
  }
  for (const src of generated.sources) {
    if (!root.sources.some(old => old.document_id === src.document_id && old.page_no === src.page_no)) uniqueSource(root.additions, src);
  }
  generated.children.forEach(child => attach(root, child, true));
  return root;
}

export function snapshot(node: ReviewTopic, excluded: ReadonlySet<number>): MapTopic {
  const keep = !excluded.has(node.key);
  return {
    title: node.title, notes: [node.notes, ...(keep ? node.extraNotes : [])].filter(Boolean).join('\n'),
    sources: [...node.sources, ...(keep ? node.additions : [])],
    children: node.children.filter(child => !child.fresh || !excluded.has(child.key)).map(child => snapshot(child, excluded)),
  };
}
