import { request } from './http';
import type { MapTopic, MindMapList, SavedMindMap, SlideOutline } from './generated';

const collection = (course: string) => '/knowledge-bases/' + encodeURIComponent(course) + '/mind-maps';

export function listMaps(course: string, signal: AbortSignal) {
  return request<MindMapList>(collection(course), { signal, cache: 'no-store' });
}
export function readMap(course: string, id: string, signal: AbortSignal) {
  return request<SavedMindMap>(collection(course) + '/' + encodeURIComponent(id), { signal, cache: 'no-store' });
}
export function saveMap(course: string, id: string, root: MapTopic, signal: AbortSignal) {
  return request<SavedMindMap>(collection(course) + '/' + encodeURIComponent(id), { method: 'PUT', json: root, signal });
}
export function deleteMap(course: string, id: string, signal: AbortSignal) {
  return request<void>(collection(course) + '/' + encodeURIComponent(id), { method: 'DELETE', signal });
}
export function importOutline(course: string, file: File, signal: AbortSignal) {
  const body = new FormData();
  body.append('file', file);
  return request<MapTopic>(collection(course) + '/import', { method: 'POST', body, signal });
}
export async function readOutline(id: string, signal: AbortSignal) {
  const outline = await request<SlideOutline>('/documents/' + encodeURIComponent(id) + '/slide-outline', { signal, cache: 'no-store' });
  if (outline.document_id !== id) throw new Error('课件响应不匹配，请重试。');
  return outline;
}

export async function readSlideOutlines(ids: readonly string[], signal: AbortSignal) {
  const outlines: SlideOutline[] = [];
  for (let start = 0; start < ids.length; start += 3) {
    const group = await Promise.all(ids.slice(start, start + 3).map(id => readOutline(id, signal)));
    outlines.push(...group);
  }
  return outlines;
}
