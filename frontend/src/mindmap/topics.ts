import type { NodeObj } from 'mind-elixir';
import { plaintextToMindElixir } from 'mind-elixir/plaintextConverter';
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
  const definition = /^([^:：{}\[\]<>"'`]{1,40})[:：](?![:：])\s*(\S.*)$/u.exec(text);
  if (definition && !/https?$/i.test(definition[1])) return { label: definition[1].trim(), note: definition[2].trim() };
  const points = Array.from(text);
  if (points.length <= 52) return { label: text, note: '' };
  const stop = text.search(/[，。；,;.!?！？]/u);
  const short = stop >= 4 && Array.from(text.slice(0, stop)).length <= 52 ? text.slice(0, stop) : points.slice(0, 48).join('') + '…';
  return { label: short, note: text };
}

export { identity as topicIdentity };

function* slidePages(deck: SlideOutline) {
  for (const page of deck.pages) {
    if (page.document_id !== deck.document_id) throw new Error('幻灯片与所选课件不一致。');
    const lines = page.text.split(/\r?\n/).filter(line => line.trim());
    if (lines.length) yield { lines, source: { document_id: deck.document_id, file_name: deck.file_name, page_no: page.page_no } };
  }
}

export function suggestChildren(decks: SlideOutline[], node: ReviewTopic, isRoot: boolean, omitted: ReadonlySet<number>) {
  const found = new Map<string, MapTopic>();
  const subject = identity(node.title);
  const concept = subject.replace(/协议$/u, '');
  const existing = new Set(node.children.filter(child => !omitted.has(child.key)).map(child => identity(child.title)));
  function propose(label: string, note: string, source: MapSource) {
    const key = identity(label);
    if (!key || key === subject || existing.has(key)) return;
    const child = found.get(key);
    if (!child) {
      found.set(key, { title: label, notes: note, sources: [source], children: [] });
      return;
    }
    if (note && !child.notes.split('\n').includes(note)) child.notes = [child.notes, note].filter(Boolean).join('\n');
    uniqueSource(child.sources, source);
  }
  for (const deck of decks) {
    for (const { source, lines } of slidePages(deck)) {
      const [heading, ...points] = lines;
      const head = caption(heading.trim());
      const name = identity(head.label);
      if (name === subject) {
        for (const line of points) {
          const point = caption(line.trim());
          propose(point.label, point.note, source);
        }
      } else if (isRoot || (concept.length >= 3 && name.includes(concept))) {
        propose(head.label, head.note || points[0]?.trim() || '', source);
      }
    }
  }
  return Array.from(found.values());
}

export function fromSlides(decks: SlideOutline[], title: string): MapTopic {
  // Mind Elixir owns the hierarchy. Reference IDs carry course metadata through its text converter.
  const rows: string[] = [];
  const annotations: { note: string; sources: MapSource[] }[] = [];
  function writeLine(indent: number, label: string, note = '', source?: MapSource) {
    const id = annotations.length;
    annotations.push({ note, sources: source ? [source] : [] });
    const literal = label.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/^([>}])/, '\\$1');
    rows.push(' '.repeat(indent) + '- ' + literal + ' [^s' + id + ']');
    return id;
  }
  const rootId = writeLine(0, title);
  for (const deck of decks) {
    const cover = identity(deck.file_name.replace(/\.pptx?$/i, ''));
    let section: { name: string; title: string } | undefined;
    for (const { source, lines } of slidePages(deck)) {
      const heading = caption(lines[0].trim());
      const name = identity(heading.label);
      if (lines.length === 1 && source.page_no === 1 && name === cover) {
        uniqueSource(annotations[rootId].sources, source);
        continue;
      }
      if (lines.length === 1 && !heading.note && Array.from(heading.label).length <= 40) {
        writeLine(2, heading.label, heading.note, source);
        section = { name, title: heading.label };
        continue;
      }
      const isSection = section !== undefined && section.name === name;
      const headingIndent = section && !isSection ? 4 : 2;
      writeLine(headingIndent, isSection && section ? section.title : heading.label, heading.note, source);
      for (const line of lines.slice(1)) {
        const point = caption(line.trim());
        const indent = line.length - line.trimStart().length;
        if (point.label) writeLine(headingIndent + 2 + indent, point.label, point.note, source);
      }
    }
  }

  const generated = plaintextToMindElixir(rows.join('\n')).nodeData;
  let nodeCount = 0;
  let sourceCount = 0;
  function convert(nodes: NodeObj[], depth: number): MapTopic[] {
    if (depth > 32) throw new Error('导图超过 32 层，请拆分课件中的嵌套大纲。');
    const groups = new Map<string, NodeObj[]>();
    for (const item of nodes) {
      const key = identity(item.topic) || item.topic;
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }
    return Array.from(groups.values(), group => {
      if (++nodeCount > 2500) throw new Error('超过 2500 个主题，请减少本次选择的课件。');
      const entry = topic(group[0].topic);
      const notes = new Set<string>();
      const children: NodeObj[] = [];
      const seen = new Set<string>();
      for (const item of group) {
        const refId: string = item.metadata.refId;
        const meta = annotations[Number(refId.slice(1))];
        if (meta.note) notes.add(meta.note);
        for (const source of meta.sources) {
          const key = source.document_id + '/' + source.page_no;
          if (seen.has(key)) continue;
          if (++sourceCount > 12000) throw new Error('课件出处超过 12000 条，请分批生成导图。');
          seen.add(key);
          entry.sources.push(source);
        }
        if (item.children) children.push(...item.children);
      }
      entry.notes = Array.from(notes).join('\n');
      if (Array.from(entry.notes).length > 16000) throw new Error('单个主题笔记过长，请分批整理课件。');
      if (children.length) entry.children = convert(children, depth + 1);
      return entry;
    });
  }
  const [result] = convert([generated], 0);
  if (!result.children.length && !result.sources.length) throw new Error('所选课件没有可整理的幻灯片文字。');
  return result;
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

export interface BranchSupplement { key: number; children: MapTopic[] }

export function snapshot(node: ReviewTopic, excluded: ReadonlySet<number>, branch?: BranchSupplement): MapTopic {
  const keep = !excluded.has(node.key);
  const children = node.children.filter(child => !child.fresh || !excluded.has(child.key))
    .map(child => snapshot(child, excluded, branch));
  if (keep && node.key === branch?.key) {
    const names = new Set(children.map(child => identity(child.title)));
    for (const child of branch.children) {
      const name = identity(child.title);
      if (!name || !child.sources.length || names.has(name)) continue;
      names.add(name);
      children.push(child);
    }
  }
  return {
    title: node.title, notes: [node.notes, ...(keep ? node.extraNotes : [])].filter(Boolean).join('\n'),
    sources: [...node.sources, ...(keep ? node.additions : [])],
    children,
  };
}
