import {createRouter,createWebHashHistory} from 'vue-router';
import HomeView from './pages/HomeView.vue';
import CoursesView from './pages/CoursesView.vue';
import DocumentsView from './pages/DocumentsView.vue';
import ChatView from './pages/ChatView.vue';
import RetrievalView from './pages/RetrievalView.vue';
import GuideView from './pages/GuideView.vue';
export default createRouter({history:createWebHashHistory(),routes:[{path:'/',component:HomeView},{path:'/courses',component:CoursesView},{path:'/documents',component:DocumentsView},{path:'/chat',component:ChatView},{path:'/retrieval',component:RetrievalView},{path:'/guide',component:GuideView}]});
