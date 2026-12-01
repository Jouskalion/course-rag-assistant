<script lang="ts">
import {
  ArrowDown, ArrowRight, ChatDotRound, Check, Collection, Compass, DataAnalysis, Document,
  Edit, Files, FolderOpened, Grid, Plus, Position, Reading, Refresh, Right, Upload,
} from '@element-plus/icons-vue';

const glyphs = {
  book: Reading, courses: Collection, documents: FolderOpened, chat: ChatDotRound, retrieval: DataAnalysis,
  dashboard: Grid, guide: Compass, files: Files, document: Document, upload: Upload,
  add: Plus, edit: Edit, refresh: Refresh, send: Position, check: Check,
  next: Right, chevron: ArrowRight, down: ArrowDown,
};
export type IconName = keyof typeof glyphs;
</script>

<script setup lang="ts">
defineProps<{ name: IconName }>();
</script>

<template>
  <component :is="glyphs[name]" class="ui-icon" aria-hidden="true" focusable="false" />
</template>
