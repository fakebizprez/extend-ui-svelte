<!-- MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import XlsxViewer from '#lib/components/xlsx-viewer/XlsxViewer.svelte';

	const FIXTURE_URL = '/fixtures/sample.xlsx';
	const EXAMPLES = [
		{ id: 'simple', label: 'Simple workbook', src: FIXTURE_URL },
		{ id: 'formatted', label: 'Formatted revenue report', src: '/fixtures/formatted.xlsx' },
		{ id: 'features', label: 'Pipeline with rules and a table', src: '/fixtures/features.xlsx' }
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
	The formatted report has a frozen header row and first column, row heights from the file (a
	tall header row and note row), currency, percent and date formats, fonts, fills, borders and a
	merged note. Use the toolbar to zoom or to search every sheet, and drag a column header's right
	edge to resize the column (double-click it to fit the text). Hover a sheet tab to preview that
	sheet. The workbook actions menu (the
	last toolbar button) switches dark mode, downloads the workbook, and uploads another
	<code>.xlsx</code> or <code>.xls</code> file in its place until you pick another example.
	The pipeline workbook has conditional formats, rich text, a hidden row and column, text that
	spills into empty cells, a wrapped row that grows to fit, formulas (turn on
	<em>Show formulas</em> in the actions menu or press Ctrl+`), and an Excel table on its
	<em>Orders</em> sheet whose header menus sort it. Shift+click or drag to select a range and
	copy it.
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
<p>
	<code>toolbarActions</code> adds an <em>Open file</em> link before the actions menu, and
	<code>showUpload=&#123;false&#125;</code> leaves only Dark mode and Download in the menu.
</p>
<XlsxViewer
	src={FIXTURE_URL}
	fileName="sample.xlsx"
	height={320}
	showUpload={false}
	isDark={darkPreview}
	onIsDarkChange={(value) => (darkPreview = value)}
>
	{#snippet toolbarActions()}
		<a class="toolbar-link" href={FIXTURE_URL} target="_blank" rel="noreferrer">Open file</a>
	{/snippet}
</XlsxViewer>

<h2>Empty state</h2>
<p>Without <code>src</code> or <code>data</code>, the viewer asks for a workbook to upload.</p>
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
		Added props: <code>data</code> (workbook bytes), <code>rowHeight</code> (the height of rows
		the file gives no height), <code>height</code>, <code>overscan</code>. The toolbar shows a
		row count. Also taken from upstream <code>XlsxWorkbookSurface</code> and react-xlsx:
		<code>renderScroller</code>, <code>renderTableHeaderMenu</code>, <code>onDownload</code>,
		<code>onUploadClick</code> and <code>showNightRenderToggle</code>.
	</li>
	<li>
		The workbook actions menu follows upstream: a <em>Dark mode</em> switch item, then
		<em>Download</em> (the workbook's bytes, named with an <code>.xlsx</code> extension unless
		the name ends in <code>.xlsx</code> or <code>.xls</code>) and <em>Upload</em>
		(<code>.xlsx</code> or <code>.xls</code>). An upload replaces <code>src</code> or
		<code>data</code> until either changes. <code>showDownload</code> and
		<code>showUpload</code> hide those items, and <code>toolbarActions</code> renders before the
		menu. Dark mode only calls <code>onIsDarkChange</code>; the parent owns
		<code>isDark</code>. The menu is the port's own <code>role="menu"</code> (arrows, Home, End,
		Escape) rather than Radix. Unlike upstream, <code>showUpload=&#123;false&#125;</code> also
		hides the <em>Upload XLSX</em> button of the empty and error states.
	</li>
	<li>
		Cell formatting is read from the file by the port's own reader, because SheetJS Community
		Edition does not expose fonts, borders or frozen panes: number formats, fonts (bold,
		italic, underline, strikethrough, color, size, family), solid fills, borders, alignment,
		wrap, indent, merged cells, column widths, and frozen rows and columns. Plain black text and
		white fills follow the viewer's theme so dark mode stays readable. Row heights come from the
		file too: each row's stored height and the sheet's default row height, with rows drawn at
		least 16px tall as upstream does; rows are windowed by their offsets. Also read: hidden rows
		and columns (drawn zero-size and skipped by the keyboard), rich text runs, and conditional
		formats (cell value and formula expression rules, text, blank, error, date period,
		top/bottom, average, duplicate and unique rules, color scales, data bars and icon sets, by
		priority with stopIfTrue). Formulas run on a small evaluator: same-sheet references and
		ranges, arithmetic, comparisons and common functions such as AND, OR, IF, MOD, ROW, ISBLANK,
		SEARCH, SUM and TODAY; a formula it cannot read formats nothing. Icons are drawn as colored
		text glyphs at the cell's left edge. Wrapped rows that store no height grow to fit their
		text, like Excel's auto-fit (cells wrapped by their own, row or column format; merged cells
		skipped). Text that is not wrapped or merged spills over empty neighbor cells as in Excel:
		right from left-aligned text, left from right-aligned, both ways when centered, within its
		frozen pane.
	</li>
	<li>
		Zoom and search follow upstream. Zoom steps through 10% to 400% and resets to 100% for
		each workbook; the zoom picker is a native select. <em>Search workbook</em> finds text in
		every sheet's shown values and formulas after a 300 ms pause. Enter and Shift+Enter step
		through results with wrap-around, and Clear also clears the selection. Unlike upstream,
		switching sheets by hand after a result is shown does not jump back to it.
	</li>
	<li>
		Columns resize as in upstream's preview: drag a column header's right edge, and double-click
		it to fit the column to its text. Added: the edge is a focusable separator that the arrow
		keys resize (Shift for bigger steps; Home and End for the narrowest and widest). Widths are
		kept per sheet until another workbook loads. Rows resize the same way: drag a row number's
		bottom edge, use the arrow keys on that separator, or double-click it to fit the row.
	</li>
	<li>
		Sheet thumbnails follow upstream: hovering a sheet tab for 500 ms shows a picture of that
		sheet above it, and while it is open, hovering another tab switches it at once. The picture
		is painted on a canvas the way react-xlsx's <code>useXlsxViewerThumbnails</code> does (the
		used range from its first cell, up to 200 rows or 900px and 80 columns or 1440px, with
		fills, borders, text and headers, at up to 560 by 360). Pictures are made on first hover
		rather than for every sheet up front. Conditional fills and hidden rows and columns are
		drawn; rich text runs and data bars are drawn plain. Not drawn: images, charts, shapes and
		sparklines, which the port does not read.
	</li>
	<li>
		Added (react-xlsx has none): formula display mode, as Excel's Show Formulas. The
		<em>Show formulas</em> item of the actions menu and Ctrl+` on the grid show each formula,
		left-aligned, instead of its result; it resets for each workbook.
	</li>
	<li>
		Exports: <code>WorkbookSheetTabs</code> is ported and shared with the editor. It takes
		<code>sheets</code>, <code>activeSheetIndex</code>, and
		<code>onActiveSheetIndexChange</code> instead of <code>workbookIdentity</code> plus the
		react-xlsx context, and takes its previews from an optional <code>getThumbnail</code>
		(sheet index to image URL; without it there are none). The preview card is fixed-position
		beside the tabs instead of portaled to the page body. <code>renderXlsxScroller</code> is a
		snippet exported from <code>XlsxScroller.svelte</code> that spreads
		<code>viewportProps</code> (an attachment stands in for React's ref) on a plain scrolling
		div, as the port has no ScrollArea. <code>WorkbookTableHeaderMenu</code> is the column menu
		of Excel tables (read from the file's table parts): <em>Sort ascending</em> and
		<em>Sort descending</em> sort the table's data rows in view (numbers, then text, then
		booleans, blanks last). <code>XlsxWorkbookSurface</code> wraps <code>XlsxViewer</code> with
		upstream's props and loads its own workbook from <code>src</code> or <code>data</code>, as
		there is no react-xlsx provider; <code>workbookIdentity</code> is the name it shows.
	</li>
	<li>
		Like upstream's read-only grid, cells can be selected and the grid (one Tab stop) navigates
		with the arrows, Ctrl/Cmd+arrows, Home/End, PageUp/PageDown, Tab, and Enter. Ranges are
		selected as upstream: Shift+click, Shift with the arrows, Home/End and PageUp/PageDown,
		dragging, and Ctrl/Cmd+A. Ctrl/Cmd+C copies the range as shown, as tab-separated text and an
		HTML table (not react-xlsx's own clipboard format).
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

	.toolbar-link {
		align-self: center;
		padding: 0 0.5rem;
		color: inherit;
		font-size: 0.8125rem;
	}

	.example-picker button[aria-pressed='true'] {
		border-color: var(--primary);
		background: var(--primary);
		color: var(--primary-foreground);
	}
</style>
