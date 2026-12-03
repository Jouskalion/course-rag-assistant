import { ref, watch } from 'vue';
import type { KnowledgeBase } from '../api/generated';
import { listKnowledgeBases } from '../api/knowledgeBases';
import { useWorkspace } from '../stores/workspace';

// 读取全部课程（分页拉全），供对话页顶栏“切换课程”菜单和未选课空态的下拉菜单共用。
export function useCourseOptions() {
  const workspace = useWorkspace();
  const courses = ref<KnowledgeBase[]>([]);
  const pending = ref(false);
  const failed = ref(false);

  async function read() {
    pending.value = true;
    failed.value = false;
    try {
      const collected: KnowledgeBase[] = [];
      for (let number = 1; ; number++) {
        const result = await listKnowledgeBases(number, 100);
        collected.push(...result.items);
        if (number >= Math.max(1, Math.ceil(result.total / 100))) break;
      }
      courses.value = collected;
    } catch {
      failed.value = true;
    } finally {
      pending.value = false;
    }
  }

  // 课程列表有变更（新建/删除课程）时自动刷新。
  watch(() => workspace.courseListRevision, () => { void read(); });

  return { courses, pending, failed, read };
}
