import type { ReviewTopic } from './topics';

export interface MapPoint { node: ReviewTopic; x: number; y: number; width: number; height: number; level: number; color: number; parent?: MapPoint; side: number }
export function placeTopics(root: ReviewTopic, expanded: ReadonlySet<number>, compact: boolean) {
  const points: MapPoint[] = [];
  const weights = new Map<number, number>();
  const nodeWidth = (level: number) => level === 0 ? (compact ? 134 : 188) : compact ? 150 : 180;
  const step = compact ? 171 : 226;
  function height(node: ReviewTopic, level: number) {
    const children = expanded.has(node.key) ? node.children : [];
    const own = level === 0 ? 86 : 64;
    const branch = children.reduce((sum, child) => sum + height(child,level + 1), 0);
    const value = Math.max(own + 18, branch);
    weights.set(node.key, value);
    return value;
  }
  height(root,0);
  const sides = [[], []] as {node: ReviewTopic; color: number}[][];
  const sums = [0,0];
  if (expanded.has(root.key)) root.children.forEach((node,i) => {
    const side = compact || sums[1] <= sums[0] ? 1 : 0;
    sides[side].push({node,color:i % 5});
    sums[side] += weights.get(node.key)!;
  });
  const fullHeight = Math.max(264,...sums) + 48;
  const center: MapPoint = { node:root,x:0,y:fullHeight / 2,width:nodeWidth(0),height:84,level:0,color:0,side:0 };
  points.push(center);
  function visit(node: ReviewTopic, parent: MapPoint, side: number, y: number, color: number) {
    const level = parent.level + 1;
    const point: MapPoint = { node, parent, level, side, color, x:level * step * side, y, width:nodeWidth(level), height:60 };
    points.push(point);
    if (expanded.has(node.key)) {
      let top = y - node.children.reduce((sum,c) => sum + weights.get(c.key)!, 0) / 2;
      for (const c of node.children) { const h = weights.get(c.key)!; visit(c,point,side,top + h/2,color); top += h; }
    }
  }
  sides.forEach((nodes,i) => {
    let y = (fullHeight - sums[i]) / 2;
    for (const {node,color} of nodes) {
      const size = weights.get(node.key)!; visit(node,center,i === 0 ? -1 : 1,y+size/2,color); y += size;
    }
  });
  const left = Math.min(...points.map(p => p.x-p.width/2)) - 24;
  const right = Math.max(...points.map(p => p.x+p.width/2)) + 24;
  points.forEach(p => { p.x -= left; });
  return { points, width:right-left, height:fullHeight };
}

export function connector(p: MapPoint) {
  if (!p.parent) return '';
  const a = p.parent, x1 = a.x + a.width * p.side / 2, x2 = p.x - p.width * p.side / 2;
  const y1 = a.level === 0 ? a.y : a.y + 20, y2 = p.y + 20, middle = (x1+x2)/2;
  return `M ${x1} ${y1} C ${middle} ${y1}, ${middle} ${y2}, ${x2} ${y2}`;
}
