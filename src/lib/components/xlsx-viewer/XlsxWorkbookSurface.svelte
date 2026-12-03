<!--
	MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
	XlsxWorkbookSurface: the workbook toolbar, grid and sheet tabs in one
	640px-tall surface, with upstream's prop names. Differences from upstream:
	- Upstream reads the workbook from a react-xlsx XlsxViewerProvider; the
	  port has no provider, so the surface loads its own workbook from src or
	  data (added props) through XlsxViewer.
	- workbookIdentity is the name the toolbar shows (upstream also keys the
	  sheet tabs with it).
	- onUploadClick and showNightRenderToggle are optional: without
	  onUploadClick, Upload opens the viewer's own file picker, and the Dark
	  mode item shows unless showNightRenderToggle is false.
	- showDownloadButton and showUploadButton map to XlsxViewer's
	  showDownload and showUpload; height (added) is the row area in px.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import XlsxViewer from './XlsxViewer.svelte';
	import type { XlsxTableHeaderMenuRenderProps } from './WorkbookTableHeaderMenu.svelte';

	interface Props {
		/** Parent-controlled dark mode flag. */
		isDark: boolean;
		/** Called when the user toggles dark mode. */
		onIsDarkChange: (isDark: boolean) => void;
		/** Workbook URL. */
		src?: string;
		/** Workbook bytes. Takes precedence over src. */
		data?: ArrayBuffer | Uint8Array;
		/** The workbook's name, shown in the toolbar. */
		workbookIdentity?: string;
		/** Replaces the built-in Download action. */
		onDownload?: () => void;
		/** Replaces opening the file picker for Upload. */
		onUploadClick?: () => void;
		/** Renders the column menu in Excel table headers. */
		renderTableHeaderMenu?: Snippet<[XlsxTableHeaderMenuRenderProps]>;
		showDownloadButton?: boolean;
		showNightRenderToggle?: boolean;
		showToolbar?: boolean;
		showUploadButton?: boolean;
		/** Extra toolbar content, before the workbook actions menu. */
		toolbarActions?: Snippet;
		/** Height of the row area in px. Defaults to fill the 640px surface. */
		height?: number;
		className?: string;
	}

	let {
		isDark,
		onIsDarkChange,
		src,
		data,
		workbookIdentity,
		onDownload,
		onUploadClick,
		renderTableHeaderMenu,
		showDownloadButton = true,
		showNightRenderToggle = true,
		showToolbar = true,
		showUploadButton = true,
		toolbarActions,
		height = 520,
		className = ''
	}: Props = $props();
</script>

<XlsxViewer
	{isDark}
	{onIsDarkChange}
	{src}
	{data}
	fileName={workbookIdentity}
	{onDownload}
	{onUploadClick}
	{renderTableHeaderMenu}
	showDownload={showDownloadButton}
	{showNightRenderToggle}
	{showToolbar}
	showUpload={showUploadButton}
	{toolbarActions}
	{height}
	class={['xlsx-workbook-surface', className].filter(Boolean).join(' ')}
/>
