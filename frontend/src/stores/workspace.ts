import { defineStore } from 'pinia';
import type { Conversation, Document, KnowledgeBase } from '../api/generated';

let draftSequence = 0;
function blankQuestion() {
  return { id: ++draftSequence, question: '', title: '', sourceIds: null as string[] | null };
}

export const useWorkspace = defineStore('workspace', {
  state: () => ({
    course: null as KnowledgeBase | null,
    documentIds: [] as string[],
    conversationId: null as string | null,
    newQuestion: blankQuestion(),
    activeTurnId: null as string | null,
    courseWritePending: false,
    courseListRevision: 0,
    unconfirmedCourseName: null as string | null,
  }),
  getters: {
    knowledgeBaseId: state => state.course?.id ?? null,
  },
  actions: {
    invalidateCourses() {
      this.courseListRevision++;
    },
    selectCourse(course: KnowledgeBase | null) {
      if (this.knowledgeBaseId !== (course?.id ?? null)) {
        this.documentIds = [];
        this.newQuestion = blankQuestion();
        this.selectConversation(null);
      }
      this.course = course;
    },
    setDocumentIds(documentIds: readonly string[]) {
      // A draft selection is separate from the fixed range of a saved conversation.
      if (this.course) this.documentIds = [...new Set(documentIds)];
    },
    askFromDocument(doc: Document) {
      if (doc.knowledge_base_id !== this.knowledgeBaseId || doc.status !== 'ready' || !doc.enabled) return false;
      this.beginQuestion([doc.id]);
      return true;
    },
    beginQuestion(sourceIds: string[] | null) {
      this.selectConversation(null);
      this.newQuestion = { ...this.newQuestion, id: ++draftSequence, sourceIds };
    },
    selectConversation(conversation: Conversation | null) {
      if (conversation && conversation.knowledge_base_id !== this.knowledgeBaseId) return;
      this.conversationId = conversation?.id ?? null;
      this.activeTurnId = conversation?.active_turn_id ?? null;
    },
  },
});
