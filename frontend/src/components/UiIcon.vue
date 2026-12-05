<script lang="ts">
import {
  ArrowDown, Close, Collection, CopyDocument, DataAnalysis, Download, Edit, Files,
  FolderOpened, Grid, Menu, Monitor, Position, Refresh, Right,
} from '@element-plus/icons-vue';

const supplemental = {
  courses: Collection, documents: FolderOpened, retrieval: DataAnalysis, dashboard: Grid, files: Files,
  edit: Edit, refresh: Refresh, send: Position, next: Right, down: ArrowDown, copy: CopyDocument,
  slides: Monitor, download: Download, close: Close, menu: Menu,
};
type DesignIcon = 'home' | 'upload' | 'layers' | 'chat' | 'map' | 'processing' | 'palette' | 'settings' | 'search' | 'bell' | 'sparkle' | 'book' | 'document' | 'check' | 'clock' | 'add' | 'chevron' | 'more';
export type IconName = DesignIcon | keyof typeof supplemental;
function isSupplemental(name: IconName): name is keyof typeof supplemental {
  return Object.hasOwn(supplemental, name);
}
</script>

<script setup lang="ts">
defineProps<{ name: IconName }>();
</script>

<template>
  <component v-if="isSupplemental(name)" :is="supplemental[name]" class="ui-icon" aria-hidden="true" focusable="false" />
  <svg v-else class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <g v-if="name === 'home'"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></g>
    <g v-else-if="name === 'upload'"><path d="M12 15V3m0 0L8 7m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></g>
    <g v-else-if="name === 'layers'"><path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></g>
    <g v-else-if="name === 'chat'"><path d="M21 12a8 8 0 0 1-8 8H7l-4 3 1-4.6A8 8 0 1 1 21 12z"/></g>
    <g v-else-if="name === 'map'"><rect x="9" y="2" width="6" height="5" rx="1.5"/><rect x="2" y="16" width="6" height="5" rx="1.5"/><rect x="16" y="16" width="6" height="5" rx="1.5"/><path d="M12 7v4M5 16v-2h14v2"/></g>
    <g v-else-if="name === 'processing'"><path d="M12 2v4M12 18v4M4.9 4.9l2.9 2.9M16.2 16.2l2.9 2.9M2 12h4M18 12h4M4.9 19.1l2.9-2.9M16.2 7.8l2.9-2.9"/></g>
    <g v-else-if="name === 'palette'"><circle cx="12" cy="12" r="9"/><circle cx="9" cy="9" r="1.2"/><circle cx="15" cy="9" r="1.2"/><circle cx="9" cy="15" r="1.2"/></g>
    <g v-else-if="name === 'settings'"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5v.2a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1h.2a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></g>
    <g v-else-if="name === 'search'"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></g>
    <g v-else-if="name === 'bell'"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></g>
    <g v-else-if="name === 'sparkle'"><path d="M12 3l1.8 4.4L18 9.2l-4.2 1.8L12 15.4l-1.8-4.4L6 9.2l4.2-1.8z"/><path d="M18.5 15.5l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z"/></g>
    <g v-else-if="name === 'book'"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></g>
    <g v-else-if="name === 'document'"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></g>
    <g v-else-if="name === 'check'"><path d="M20 6 9 17l-5-5"/></g>
    <g v-else-if="name === 'clock'"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></g>
    <g v-else-if="name === 'add'"><path d="M12 5v14M5 12h14"/></g>
    <g v-else-if="name === 'chevron'"><path d="M9 6l6 6-6 6"/></g>
    <g v-else-if="name === 'more'"><circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/></g>
  </svg>
</template>
