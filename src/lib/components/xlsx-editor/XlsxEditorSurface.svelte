<!--
	MIT License — Svelte 5 port of Extend UI XlsxEditorSurface (from
	xlsx-editor.tsx). Upstream: extend-hq/ui (MIT).
	Nearest equivalent of upstream's surface: upstream renders it inside a
	react-xlsx provider that holds the workbook; the port has no provider, so
	this takes XlsxEditor's props (src or data, and the rest) beside
	upstream's surface props:
	- onUploadClick: the Upload button calls it instead of opening the file picker.
	- renderTableHeaderMenu: renders each column's header menu (a snippet
	  given XlsxEditorHeaderMenuProps: the viewer's XlsxTableHeaderMenuRenderProps
	  without an Excel table) instead of WorkbookTableHeaderMenu.
	- showNightRenderToggle: shows the dark-mode switch.
	- workbookIdentity: a new value starts the editor over (edits, history,
	  zoom), as upstream keys its state by it.
	Upstream requires the four; here they are optional, with the same
	defaults as XlsxEditor.
-->
<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import XlsxEditor from './XlsxEditor.svelte';

	type Props = ComponentProps<typeof XlsxEditor> & {
		/** Identifies the open workbook; changing it starts the editor over. */
		workbookIdentity?: string;
	};

	let {
		className,
		isDark,
		onIsDarkChange,
		onUploadClick,
		renderTableHeaderMenu,
		showNightRenderToggle = true,
		workbookIdentity,
		...rest
	}: Props = $props();
</script>

{#key workbookIdentity}
	<XlsxEditor
		{...rest}
		{className}
		{isDark}
		{onIsDarkChange}
		{onUploadClick}
		{renderTableHeaderMenu}
		{showNightRenderToggle}
	/>
{/key}
