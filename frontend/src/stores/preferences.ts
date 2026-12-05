import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { TurnCreate } from '../api/generated';

export interface Preferences {
  strategy: NonNullable<TurnCreate['strategy']>;
  topK: number;
  appearance: 'light' | 'dark' | 'system';
  fontSize: 'small' | 'standard' | 'large';
  reduceMotion: boolean;
  knowledgeView: 'cards' | 'list';
}
export const defaults: Preferences = {
  strategy: 'hybrid', topK: 6, appearance: 'light', fontSize: 'standard', reduceMotion: false, knowledgeView: 'cards',
};
const key = 'studymate.preferences.v1';
function parse(raw: string | null): Preferences {
  const value = JSON.parse(raw ?? '{}') ?? {};
  return {
    strategy: ['bm25','dense','hybrid'].includes(value.strategy) ? value.strategy : defaults.strategy,
    topK: Number.isInteger(value.topK) && value.topK >= 1 && value.topK <= 10 ? value.topK : defaults.topK,
    appearance: ['light','dark','system'].includes(value.appearance) ? value.appearance : defaults.appearance,
    fontSize: ['small','standard','large'].includes(value.fontSize) ? value.fontSize : defaults.fontSize,
    reduceMotion: value.reduceMotion === true, knowledgeView: value.knowledgeView === 'list' ? 'list' : 'cards',
  };
}
export const usePreferences = defineStore('preferences', () => {
  let starting = { ...defaults };
  try { starting = parse(localStorage.getItem(key)); } catch { /* Use defaults if storage is unavailable. */ }
  const saved = ref(starting);
  function save(next: Preferences) {
    const value = parse(JSON.stringify(next));
    localStorage.setItem(key, JSON.stringify(value));
    saved.value = value;
  }
  return { saved, save };
});
