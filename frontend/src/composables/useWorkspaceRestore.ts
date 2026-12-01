import { onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { ApiFailure } from '../api/http';
import { getKnowledgeBase } from '../api/knowledgeBases';
import { assertConversation, getConversation } from '../api/qa';
import { useWorkspace } from '../stores/workspace';

const storageKey = 'courseqa.workspace.' + import.meta.env.BASE_URL;

function readBookmark(): { course: string; conversation: string | null } | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
    if (typeof value?.course === 'string' && value.course) {
      return { course: value.course, conversation: typeof value.conversation === 'string' ? value.conversation : null };
    }
  } catch { /* Storage may be disabled in a private browser. */ }
  return null;
}

export function useWorkspaceRestore() {
  const workspace = useWorkspace();
  let bookmark = readBookmark();
  let request: AbortController | undefined;
  const pending = ref(!!bookmark);
  const error = shallowRef<Error | null>(null);

  function persist() {
    if (bookmark) return;
    try {
      if (workspace.knowledgeBaseId) {
        sessionStorage.setItem(storageKey, JSON.stringify({ course: workspace.knowledgeBaseId, conversation: workspace.conversationId }));
      } else sessionStorage.removeItem(storageKey);
    } catch { /* The workspace still works without a bookmark. */ }
  }

  function finish() {
    bookmark = null;
    pending.value = false;
    error.value = null;
    persist();
  }

  async function restore() {
    if (!bookmark) return;
    const saved = bookmark;
    request?.abort();
    const controller = new AbortController();
    request = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    pending.value = true;
    error.value = null;
    try {
      const course = await getKnowledgeBase(saved.course, signal);
      if (course.id !== saved.course) throw new Error('返回的课程与上次选择不一致。');
      let conversation = null;
      if (saved.conversation) {
        try {
          conversation = await getConversation(saved.conversation, signal);
          assertConversation(conversation, saved.course, saved.conversation);
        } catch (failure) {
          if (!(failure instanceof ApiFailure && failure.status === 404)) throw failure;
        }
      }
      signal.throwIfAborted();
      workspace.selectCourse(course);
      workspace.selectConversation(conversation);
      finish();
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiFailure && failure.status === 404) finish();
      else {
        pending.value = false;
        error.value = failure instanceof Error ? failure : new Error('暂时无法读取上次打开的课程。');
      }
    }
  }

  watch([() => workspace.knowledgeBaseId, () => workspace.conversationId], persist);
  onMounted(restore);
  onScopeDispose(() => request?.abort());
  return { pending, error, restore, forget: finish };
}
