import type { ReviewTopic } from './topics';

export interface TopicEntry {
  node: ReviewTopic;
  parents: ReviewTopic[];
}

export function indexTopics(root: ReviewTopic) {
  const entries = new Map<number, TopicEntry>();
  function visit(node: ReviewTopic, parents: ReviewTopic[]) {
    entries.set(node.key, { node, parents });
    const path = [...parents, node];
    for (const child of node.children) visit(child, path);
  }
  visit(root, []);
  return entries;
}

export interface RecallMask {
  covered: Set<number>;
  current: number | null;
}
