import type { StudySheet, StudySheetList, StudySheetWrite, RegionRecognition } from './generated';
import { request } from './http';

const sheets = (course: string) => '/knowledge-bases/' + encodeURIComponent(course) + '/study-sheets';

export function listSheets(course: string, signal: AbortSignal) {
  return request<StudySheetList>(sheets(course), { signal, cache: 'no-store' });
}
export function getSheet(course: string, id: string, signal: AbortSignal) {
  return request<StudySheet>(sheets(course) + '/' + encodeURIComponent(id), { signal, cache: 'no-store' });
}
export function putSheet(course: string, id: string, body: StudySheetWrite, signal: AbortSignal) {
  return request<StudySheet>(sheets(course) + '/' + encodeURIComponent(id), { method: 'PUT', json: body, signal });
}
export function removeSheet(course: string, id: string, revision: number, signal: AbortSignal) {
  return request(sheets(course) + '/' + encodeURIComponent(id) + '?revision=' + revision, { method: 'DELETE', signal });
}
export function recognizeRegion(doc: string, page: number, image: Blob, signal: AbortSignal) {
  const form = new FormData();
  form.append('image', image, 'region.png');
  return request<RegionRecognition>('/documents/' + encodeURIComponent(doc) + '/pages/' + page + '/recognize-region',
    { method: 'POST', body: form, signal });
}
