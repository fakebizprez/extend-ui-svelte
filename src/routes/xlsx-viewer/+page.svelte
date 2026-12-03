<!-- MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import XlsxViewer from '#lib/components/xlsx-viewer/XlsxViewer.svelte';

	const FIXTURE_URL = '/fixtures/sample.xlsx';
	const EXAMPLES = [
		{ id: 'simple', label: 'Simple workbook', src: FIXTURE_URL },
		{ id: 'formatted', label: 'Formatted revenue report', src: '/fixtures/formatted.xlsx' }
	] as const;
	let example = $state<(typeof EXAMPLES)[number]>(EXAMPLES[0]);

	let isDark = $derived(docsTheme.isDark);
	let darkPreview = $derived(docsTheme.isDark);
	let emptyDark = $derived(docsTheme.isDark);
</script>

<h1>XLSX Viewer</h1>
<p>Svelte 5 port of the Extend UI xlsx-viewer. Workbooks load on the client with SheetJS.</p>

<h2>Fixture workbook</h2>
<p>
	The formatted report has a frozen header row and first column, currency, percent and date
	formats, fonts, fills, borders and a merged note. Use the toolbar to zoom or to search every
	sheet.
</p>
<div class="example-picker" role="group" aria-label="Example workbook">
	{#each EXAMPLES as option (option.id)}
		<button
			type="button"
			aria-pressed={example.id === option.id}
			onclick={() => (example = option)}
		>
			{option.label}
		</button>
	{/each}
</div>
<XlsxViewer
	src={example.src}
	fileName={example.src.split('/').pop()}
	isDark={isDark}
	onIsDarkChange={(value) => (isDark = value)}
/>

<h2>Compact workbook</h2>
<XlsxViewer
	src={FIXTURE_URL}
	fileName="sample.xlsx"
	height={320}
	isDark={darkPreview}
	onIsDarkChange={(value) => (darkPreview = value)}
/>

<h2>Empty state</h2>
<XlsxViewer isDark={emptyDark} onIsDarkChange={(value) => (emptyDark = value)} />

<h2>Differences from upstream</h2>
<p>Also exported as <code>XlsxViewerPreview</code>, the upstream name.</p>
<ul data-testid="differences">
	<li>
		The grid is a row-virtualized native grid over SheetJS values, not
		<code>@extend-ai/react-xlsx</code> (React-only). Like upstream it shows column letters and
		row numbers from A1, with row 1 as data and blank rows kept.
	</li>
	<li>
		Added props: <code>data</code> (workbook bytes), <code>rowHeight</code>,
		<code>height</code>, <code>overscan</code>. The toolbar shows a row count.
	</li>
	<li>
		The dark-mode control is a toolbar switch instead of an item in the workbook actions menu.
		It only calls <code>onIsDarkChange</code>; the parent owns <code>isDark</code>.
	</li>
	<li>
		Cell formatting is read from the file by the port's own reader, because SheetJS Community
		Edition does not expose fonts, borders or frozen panes: number formats, fonts (bold,
		italic, underline, strikethrough, color, size, family), solid fills, borders, alignment,
		wrap, indent, merged cells, column widths, and frozen rows and columns. Plain black text and
		white fills follow the viewer's theme so dark mode stays readable. Not ported: custom row
		heights (rows keep the fixed <code>rowHeight</code> that virtualization needs), hidden rows
		and columns, conditional formats, rich text runs, and text spilling into empty neighbor
		cells.
	</li>
	<li>
		Zoom and search follow upstream. Zoom steps through 10% to 400% and resets to 100% for
		each workbook; the zoom picker is a native select. <em>Search workbook</em> finds text in
		every sheet's shown values and formulas after a 300 ms pause. Enter and Shift+Enter step
		through results with wrap-around, and Clear also clears the selection. Unlike upstream,
		switching sheets by hand after a result is shown does not jump back to it.
	</li>
	<li>
		Not ported: column resize, sheet thumbnails, the formula display mode, and the
		upload/download menu (<code>showDownload</code>, <code>showUpload</code>,
		<code>toolbarActions</code>).
	</li>
	<li>
		Exports: <code>WorkbookSheetTabs</code> is ported and shared with the editor. It takes
		<code>sheets</code>, <code>activeSheetIndex</code>, and
		<code>onActiveSheetIndexChange</code> instead of <code>workbookIdentity</code> plus the
		react-xlsx context, and has no hover thumbnails. Not ported:
		<code>renderXlsxScroller</code> (a react-xlsx scroll-area helper),
		<code>WorkbookTableHeaderMenu</code> (the column sort menu; the port has no sorting), and
		<code>XlsxWorkbookSurface</code> (a context surface; <code>XlsxViewer</code> is
		self-contained).
	</li>
	<li>
		Like upstream's read-only grid, cells can be selected and the grid (one Tab stop) navigates
		with the arrows, Ctrl/Cmd+arrows, Home/End, PageUp/PageDown, Tab, and Enter. Not ported:
		range selection (Shift+arrows move instead of extending) and copy.
	</li>
</ul>

<p><a href="/">Back to overview</a></p>

<style>
	h2 {
		margin-top: 2rem;
	}

	.example-picker {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}

	.example-picker button {
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.example-picker button[aria-pressed='true'] {
		border-color: var(--primary);
		background: var(--primary);
		color: var(--primary-foreground);
	}
</style>
