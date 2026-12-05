import { createRouter, createWebHashHistory } from 'vue-router';
import CoursesView from './pages/CoursesView.vue';
import DocumentsView from './pages/DocumentsView.vue';
import ChatView from './pages/ChatView.vue';
import RetrievalView from './pages/RetrievalView.vue';

export default createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: CoursesView },
    { path: '/documents', component: DocumentsView },
    { path: '/documents/maps', component: DocumentsView },
    { path: '/parsing', component: () => import('./pages/ParsingView.vue') },
    { path: '/knowledge', component: () => import('./pages/KnowledgeView.vue') },
    { path: '/settings', component: () => import('./pages/SettingsView.vue') },
    { path: '/design', component: () => import('./pages/DesignView.vue') },
    { path: '/chat', component: ChatView },
    { path: '/study', redirect: '/study/assignment' },
    { path: '/study/:tool(assignment|comparison|syllabus|lab|region)', component: () => import('./pages/StudyView.vue') },
    { path: '/retrieval', component: RetrievalView },
  ],
  scrollBehavior: (_to, _from, savedPosition) => savedPosition ?? { top: 0 },
});
