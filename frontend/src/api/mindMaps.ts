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
export function readOutline(id: string, signal: AbortSignal) {
  return request<SlideOutline>('/documents/' + encodeURIComponent(id) + '/slide-outline', { signal, cache: 'no-store' });
}
