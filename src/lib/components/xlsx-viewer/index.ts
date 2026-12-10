// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
import type { ComponentProps } from 'svelte';
import type XlsxViewer from './XlsxViewer.svelte';

export { default as XlsxViewer } from './XlsxViewer.svelte';
/** Upstream React name. */
export { default as XlsxViewerPreview } from './XlsxViewer.svelte';
export { default } from './XlsxViewer.svelte';
/** Sheet tab strip shared by the viewer and editor (upstream WorkbookSheetTabs). */
export { default as WorkbookSheetTabs } from './WorkbookSheetTabs.svelte';
/** Upstream's renderScroller helper, as a snippet, and its component form. */
export { default as XlsxScroller, renderXlsxScroller } from './XlsxScroller.svelte';
export type { XlsxScrollerRenderProps } from './XlsxScroller.svelte';
/** The column sort menu of Excel table headers (upstream WorkbookTableHeaderMenu). */
export { default as WorkbookTableHeaderMenu } from './WorkbookTableHeaderMenu.svelte';
export type { XlsxTableHeaderMenuRenderProps } from './WorkbookTableHeaderMenu.svelte';
/** Toolbar, grid and tabs in one surface, with upstream's prop names. */
export { default as XlsxWorkbookSurface } from './XlsxWorkbookSurface.svelte';
export type XlsxViewerProps = ComponentProps<typeof XlsxViewer>;
