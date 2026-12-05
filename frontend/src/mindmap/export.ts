import type { MapTopic } from '../api/generated';
import type { ReviewTopic } from './topics';
import { downloadFile } from '../design/passages';

export function exportOutline(root: MapTopic) {
  const lines: string[] = [];
  function visit(n: MapTopic, depth: number) {
    const indent = '  '.repeat(depth);
    lines.push(indent + '- ' + n.title.replace(/\s+/g, ' '));
    if (n.notes) lines.push(indent + '  ' + n.notes.replace(/\n/g, '\n'+indent+'  '));
    for (const s of n.sources) lines.push(indent+'  '+s.file_name+' · P'+s.page_no);
    n.children.forEach(child => visit(child,depth+1));
  }
  visit(root,0);
  downloadFile(new Blob([lines.join('\n')],{type:'text/markdown;charset=utf-8'}),root.title+'.md');
}

// Export visible nodes using the engine's actual layout, independently of the viewport pan and zoom.
export async function exportCanvas(host: HTMLElement, root: ReviewTopic, title: string, print: boolean) {
  const nodes = new Map<number, { rect: DOMRect; depth: number; parent?: number; label: string }>();
  const elements = new Map(Array.from(host.querySelectorAll<HTMLElement>('.me-tpc[data-nodeid]'),
    el => [Number(el.dataset.nodeid?.replace(/^me/,'')),el]));
  function visit(n: ReviewTopic, depth: number, parent?: number) {
    const el = elements.get(n.key);
    if (!el || !el.getClientRects().length) return;
    nodes.set(n.key,{ rect:el.getBoundingClientRect(),depth,parent,label:depth ? n.title : title });
    n.children.forEach(child => visit(child,depth+1,n.key));
  }
  visit(root,0);
  if (!nodes.size) throw new Error('请在导图加载后重试。');
  const boxes = [...nodes.values()].map(n => n.rect);
  const left = Math.min(...boxes.map(r => r.left))-24, top = Math.min(...boxes.map(r => r.top))-24;
  const width = Math.ceil(Math.max(...boxes.map(r => r.right))-left+24);
  const height = Math.ceil(Math.max(...boxes.map(r => r.bottom))-top+24);
  const factor = Math.min(2,8192/width,8192/height,Math.sqrt(16_000_000/(width*height)));
  const canvas = document.createElement('canvas');
  canvas.width=Math.ceil(width*factor); canvas.height=Math.ceil(height*factor);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器无法生成导图图像。');
  ctx.scale(factor,factor);
  const colors = getComputedStyle(host);
  const color = (token: string) => colors.getPropertyValue(token).trim();
  ctx.fillStyle=color('--white'); ctx.fillRect(0,0,width,height); ctx.translate(-left,-top);
  for (const n of nodes.values()) {
    const parent=n.parent === undefined ? undefined : nodes.get(n.parent)?.rect;
    if (!parent) continue;
    const x1=parent.right, x2=n.rect.left, y1=parent.top+parent.height/2, y2=n.rect.top+n.rect.height/2;
    ctx.beginPath(); ctx.moveTo(x1,y1); ctx.bezierCurveTo((x1+x2)/2,y1,(x1+x2)/2,y2,x2,y2);
    ctx.strokeStyle=color('--ink-200'); ctx.lineWidth=1.5; ctx.stroke();
  }
  for (const [id,n] of nodes) {
    const r=n.rect;
    ctx.beginPath(); ctx.roundRect(r.x,r.y,r.width,r.height,Math.min(8,r.height/3));
    const background = color(n.depth === 0 ? '--map-root' : n.depth === 1 ? '--brand-50' : '--white');
    ctx.fillStyle = background;
    ctx.fill();
    ctx.strokeStyle = n.depth === 0 ? background : color('--ink-200');
    ctx.stroke();
    ctx.fillStyle=n.depth===0 ? '#ffffff' : color('--ink-800');
    const el=elements.get(id)!;
    const style=getComputedStyle(el);
    const zoom=r.width/Math.max(1,el.offsetWidth);
    ctx.font=style.fontWeight+' '+Math.max(6,parseFloat(style.fontSize)*zoom)+'px '+style.fontFamily;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const available = Math.max(1, r.width - (parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)) * zoom);
    const lines: string[] = [];
    let line = '';
    for (const token of n.label.match(/[a-zA-Z0-9]+|[^\S\n]+|[\s\S]/gu) ?? []) {
      if (token === '\n' || (line && ctx.measureText(line + token).width > available)) {
        lines.push(line.trimEnd());
        line = '';
      }
      if (token !== '\n' && (line || token.trim())) line += token;
    }
    if (line) lines.push(line);
    const spacing = Math.min(parseFloat(style.lineHeight) * zoom || r.height, r.height / Math.max(1, lines.length));
    lines.forEach((value, index) => {
      const y = r.y + r.height / 2 + (index - (lines.length - 1) / 2) * spacing;
      ctx.fillText(value, r.x + r.width / 2, y, available);
    });
  }
  const blob = await new Promise<Blob>((ok,fail) => canvas.toBlob(value => value ? ok(value) : fail(new Error('导图图像生成失败。')),'image/png'));
  if (!print) { downloadFile(blob,title+'.png'); return; }
  const url=URL.createObjectURL(blob), img=document.createElement('img');
  img.src=url; img.alt=title; img.className='map-print';
  try {
    await img.decode(); document.body.append(img); window.print();
  } finally { img.remove(); URL.revokeObjectURL(url); }
}
