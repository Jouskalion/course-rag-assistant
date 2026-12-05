<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { KnowledgeBase } from '../api/generated';
import { useDocumentUploads } from '../stores/documentUploads';
import { useWorkspace } from '../stores/workspace';
import UiIcon from './UiIcon.vue';

const props = defineProps<{ courses: KnowledgeBase[] }>();
const emit = defineEmits<{ create: []; catalog: [] }>();
const workspace = useWorkspace(), uploads = useDocumentUploads(), router = useRouter();
const input = ref<HTMLInputElement | null>(null), picker = ref<HTMLDialogElement | null>(null);
const choice = ref(''), files = ref<File[]>([]), depth = ref(0), error = ref('');
const hasBatch = computed(() => !!uploads.batches[workspace.knowledgeBaseId ?? '']?.length);
function browse() { input.value?.click(); }

async function stage(items: File[]) {
  depth.value = 0; error.value = '';
  if (!items.length) return;
  files.value = items;
  if (workspace.course) { assign(workspace.course); return; }
  choice.value = props.courses[0]?.id ?? '';
  await nextTick(); picker.value?.showModal();
}
function assign(course: KnowledgeBase) {
  const message = uploads.selectFiles(course.id, files.value);
  if (message) { error.value = message; files.value = []; picker.value?.close(); return; }
  workspace.selectCourse(course);
  files.value = []; picker.value?.close();
  void router.push('/documents');
}
function choose(event: Event) {
  const el = event.target as HTMLInputElement;
  void stage(Array.from(el.files ?? [])); el.value = '';
}
function resume(course: KnowledgeBase) { if (files.value.length) assign(course); }
function clearFiles() { files.value = []; }
defineExpose({ browse, resume, clearFiles });
</script>

<template>
  <section class="card upload-card">
    <div class="dropzone" :class="{ drag: depth > 0 }" @dragenter.prevent="depth++" @dragleave.prevent="depth = Math.max(0, depth - 1)"
      @dragover.prevent @drop.prevent="stage(Array.from($event.dataTransfer?.files ?? []))">
      <span class="dz-icon"><UiIcon name="upload" /></span>
      <h2>{{ depth ? '松开即可选择课件' : '拖拽课件到此处，或点击选择文件' }}</h2>
      <p>支持 .ppt / .pptx / .pdf，单个文件不超过 20 MiB</p>
      <div class="hero-actions"><button class="btn btn-primary btn-lg" @click="hasBatch ? router.push('/documents') : browse()">{{ hasBatch ? '继续本批上传' : '选择课件文件' }}</button>
        <button class="btn btn-outline btn-lg" @click="emit('catalog')">选择已有课程</button></div>
      <div class="drop-meta"><span>每批最多 5 份</span><span>自动建立索引</span><span>保留课件页码</span></div>
      <input ref="input" type="file" hidden multiple accept=".ppt,.pptx,.pdf" aria-label="选择课程文件" @change="choose" />
    </div>
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    <dialog ref="picker" class="course-dialog" @cancel="files = []">
      <form @submit.prevent="props.courses.find(c => c.id === choice) && assign(props.courses.find(c => c.id === choice)!)">
        <h2>选择课件所属课程</h2><p>{{ files.length }} 份文件等待导入。</p>
        <label v-if="courses.length">目标课程<select v-model="choice" class="input"><option v-for="c in courses" :key="c.id" :value="c.id">{{ c.name }}</option></select></label>
        <div class="dialog-actions"><button class="btn btn-outline" type="button" @click="files = []; picker?.close()">取消</button>
          <button class="btn btn-soft" type="button" @click="picker?.close(); emit('create')">新建课程</button>
          <button v-if="courses.length" class="btn btn-primary" type="submit">使用此课程</button></div>
      </form>
    </dialog>
  </section>
</template>
