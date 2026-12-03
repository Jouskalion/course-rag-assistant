import { defineStore } from 'pinia';
import type { Conversation, KnowledgeBase } from '../api/generated';

export const useWorkspace = defineStore('workspace', {
  state: () => ({
    course: null as KnowledgeBase | null,
    documentIds: [] as string[],
    conversationId: null as string | null,
    activeTurnId: null as string | null,
    courseWritePending: false,
    courseListRevision: 0,
    unconfirmedCourseName: null as string | null,
    // 资料页跨课程选文件：切换课程会重挂资料组件，暂存待自动选中的资料与是否直接展开原文。
    pendingDocumentId: null as string | null,
    pendingShowPdf: false,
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
        this.selectConversation(null);
      }
      this.course = course;
    },
    setDocumentIds(documentIds: readonly string[]) {
      // A draft selection is separate from the fixed range of a saved conversation.
      if (this.course) this.documentIds = [...new Set(documentIds)];
    },
    selectConversation(conversation: Conversation | null) {
      if (conversation && conversation.knowledge_base_id !== this.knowledgeBaseId) return;
      this.conversationId = conversation?.id ?? null;
      this.activeTurnId = conversation?.active_turn_id ?? null;
    },
  },
});
