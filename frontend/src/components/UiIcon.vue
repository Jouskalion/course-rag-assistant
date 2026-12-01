<script lang="ts">
import {
  ArrowDown, ArrowRight, ChatDotRound, Check, Collection, Compass, DataAnalysis, Document,
  CopyDocument, Edit, Files, FolderOpened, Grid, Plus, Position, Reading, Refresh, Right, Upload, Share, Monitor,
} from '@element-plus/icons-vue';

const glyphs = {
  book: Reading, courses: Collection, documents: FolderOpened, chat: ChatDotRound, retrieval: DataAnalysis,
  dashboard: Grid, guide: Compass, files: Files, document: Document, upload: Upload,
  add: Plus, edit: Edit, refresh: Refresh, send: Position, check: Check,
  next: Right, chevron: ArrowRight, down: ArrowDown, copy: CopyDocument, map: Share, slides: Monitor,
};
export type IconName = keyof typeof glyphs;
</script>

<script setup lang="ts">
defineProps<{ name: IconName }>();
</script>

<template>
  <component :is="glyphs[name]" class="ui-icon" aria-hidden="true" focusable="false" />
</template>
