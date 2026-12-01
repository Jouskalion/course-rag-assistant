import { ref } from 'vue';

export function useDocumentSelection() {
  const ids = ref<string[]>([]);

  function choose(id: string, event: Event) {
    const checked = (event.currentTarget as HTMLInputElement).checked;
    const index = ids.value.indexOf(id);
    if (checked && index < 0) ids.value.push(id);
    if (!checked && index >= 0) ids.value.splice(index, 1);
  }

  return { ids, choose };
}
