<!-- MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import XlsxEditor from '#lib/components/xlsx-editor/XlsxEditor.svelte';
	import XlsxEditorSurface from '#lib/components/xlsx-editor/XlsxEditorSurface.svelte';

	const FIXTURE_URL = '/fixtures/sample.xlsx';
	const EXAMPLES = [
		{ id: 'simple', label: 'Simple workbook', src: FIXTURE_URL },
		{ id: 'formatted', label: 'Formatted revenue report', src: '/fixtures/formatted.xlsx' }
	] as const;
	let example = $state<(typeof EXAMPLES)[number]>(EXAMPLES[0]);

	let isDark = $derived(docsTheme.isDark);
	let darkPreview = $derived(docsTheme.isDark);
	let emptyDark = $derived(docsTheme.isDark);
	let surfaceDark = $derived(docsTheme.isDark);
	let surfaceUploads = $state(0);
	let lastChange = $state('');
	let lastExport = $state('');
	// Each reload hands the editor a new src, so it starts over like a new file.
	let reloads = $state(0);
	const fixtureSrc = $derived(reloads ? `${example.src}?reload=${reloads}` : example.src);
</script>

<h1>XLSX Editor</h1>
<p>
	Svelte 5 port of the Extend UI xlsx-editor. Double-click a cell to edit it, type
	<code>=SUM(C2:C6)</code> for a local formula, drag or Shift+click to select a range and style
	it, copy and paste with Ctrl/Cmd+C and Ctrl/Cmd+V, undo with Ctrl/Cmd+Z, then export back to
	<code>.xlsx</code>.
</p>

<h2>Fixture workbook</h2>
<p>
	Export writes your edits into the original file, so the formatted report keeps its number
	formats, fonts, fills, borders, column widths, merged note and frozen panes.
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
<button type="button" data-testid="reload-workbook" onclick={() => (reloads += 1)}>
	Reload file (drops edits and styles)
</button>
<XlsxEditor
	src={fixtureSrc}
	fileName={example.src.split('/').pop()}
	isDark={isDark}
	onIsDarkChange={(value) => (isDark = value)}
	onCellChange={(change) =>
		(lastChange = `${change.sheet} row ${change.row + 1}, col ${change.col + 1} → ${String(change.value)}`)}
	onExport={(_bytes, fileName) => (lastExport = fileName)}
/>
<p data-testid="last-change">Last edit: {lastChange || 'none yet'}</p>
<p data-testid="last-export">Last export: {lastExport || 'none yet'}</p>

<h2>Compact workbook</h2>
<XlsxEditor
	src={FIXTURE_URL}
	fileName="sample.xlsx"
	height={320}
	isDark={darkPreview}
	onIsDarkChange={(value) => (darkPreview = value)}
/>

<h2>Editor surface</h2>
<p>
	<code>XlsxEditorSurface</code> with an upload handler of the page's own and no dark-mode switch.
</p>
<XlsxEditorSurface
	src={FIXTURE_URL}
	fileName="sample.xlsx"
	height={260}
	workbookIdentity="sample"
	isDark={surfaceDark}
	onIsDarkChange={(value) => (surfaceDark = value)}
	onUploadClick={() => (surfaceUploads += 1)}
	showNightRenderToggle={false}
/>
<p data-testid="surface-uploads">Upload clicks: {surfaceUploads}</p>

<h2>Empty state</h2>
<XlsxEditor isDark={emptyDark} onIsDarkChange={(value) => (emptyDark = value)} />

<h2>Differences from upstream</h2>
<p>Also exported as <code>XlsxEditorPreview</code>, the upstream name.</p>
<ul data-testid="differences">
	<li>
		Formulas are kept from the file and shown in the formula bar; each shows the file's saved
		value until it or one of its inputs is edited. Then SUM, AVERAGE, MIN, MAX, COUNT, PRODUCT,
		TRUE/FALSE, and arithmetic over same-sheet references recalculate locally with Excel's
		argument rules; other formulas (cross-sheet references, other functions, comparisons)
		keep the saved value and do not recalculate.
	</li>
	<li>
		Export writes the edits into the original file instead of through
		<code>react-xlsx</code>: only edited cells change, keeping their format, and every other part
		(number formats, fonts, fills, borders, alignment, column widths, row heights, merges,
		frozen panes, sheet order and names) is kept, because the community SheetJS writer drops
		styles. Formulas are saved with the value the grid shows and the file asks spreadsheet apps
		to recalculate on open. Sources that are not <code>.xlsx</code> packages (such as
		<code>.xls</code>) are rewritten by SheetJS with values, formulas, merges and column widths.
	</li>
	<li>
		The toolbar follows upstream: font family and size, bold, italic, underline, strikethrough,
		text and fill color, No fill, horizontal and vertical alignment, wrap text, number format,
		borders (one side, all, outside, none, with a border color) and Merge &amp; Center, Merge
		Across, Merge Cells and Unmerge Cells. The grid shows the file's own formats with the edits
		on top, and export writes the edits as new cell formats copied from each cell's own, and
		merges as the sheet's merged ranges. Pickers and menus are native selects and color inputs,
		upstream's ellipsis <em>More alignment</em> menu (Do not wrap, Shrink to fit, Do not shrink)
		included. Shrink to fit is written to the file; the grid does not draw that text smaller.
		Merging keeps only each merge's top-left value, as Excel does.
	</li>
	<li>
		Added props: <code>data</code>, <code>showToolbar</code>, <code>rowHeight</code>,
		<code>height</code>, <code>overscan</code>, <code>onCellChange</code>,
		<code>onExport</code>, plus an Export .xlsx button; and upstream
		<code>XlsxEditorSurface</code>'s <code>onUploadClick</code>,
		<code>renderTableHeaderMenu</code> and <code>showNightRenderToggle</code>.
	</li>
	<li>
		The dark-mode control is a toolbar switch instead of a workbook actions menu item. It only
		calls <code>onIsDarkChange</code>.
	</li>
	<li>
		Workbook controls follow upstream: Add sheet, Remove active sheet (not the last one) and an
		Active sheet select, each one undo step and written to the file; the file's frozen panes;
		column widths from the file, resized by dragging or with the arrow keys on a column header's
		handle and written on export; zoom from 50% to 400%; and files over 5 MB open read-only with
		a notice, where zoom and column resize still work.
		Upload is a toolbar button next to Export .xlsx instead of a workbook actions menu; the
		uploaded file replaces the source until <code>data</code> or <code>src</code> changes.
	</li>
	<li>
		Exports: <code>XlsxEditorSurface</code> is the nearest equivalent of upstream's react-xlsx
		context surface. Upstream renders it inside a provider that holds the workbook; the port has
		none, so it takes <code>XlsxEditor</code>'s props (<code>src</code> or <code>data</code>)
		beside upstream's <code>onUploadClick</code>, <code>renderTableHeaderMenu</code>,
		<code>showNightRenderToggle</code> and <code>workbookIdentity</code> (a new value starts the
		editor over). Upstream requires those four; here they are optional. Sheet tabs reuse the
		viewer's <code>WorkbookSheetTabs</code>, as upstream does.
	</li>
	<li>
		Keyboard follows upstream: the grid is one Tab stop; the arrows, Ctrl/Cmd+arrows, Home/End,
		PageUp/PageDown, Tab/Shift+Tab, and Enter/Shift+Enter move the active cell; Shift with the
		arrows, Home/End and PageUp/PageDown extends the selection; typing or F2 edits; Delete or
		Backspace clears the selection. In the cell editor Enter commits and stays, Escape cancels,
		and the arrows commit and move. The header's column menus and resize handles stay out of the
		Tab order: Alt+ArrowDown opens the active column's menu and Alt+Shift+ArrowLeft/Right resize
		its column (port additions).
	</li>
	<li>
		Sorting follows upstream: the header cells of the file's Excel tables carry
		<code>WorkbookTableHeaderMenu</code> (Sort ascending, Sort descending), which sorts the
		table's data rows (between its header and totals rows) within its columns. Added: the letter
		header of each column outside a table has the same menu, which sorts every row under the
		frozen rows (or under the first row) across the sheet. Rows move with their formulas
		(relative references follow the row) and formats, as one undo step. It does not sort over
		merged cells, and a column outside a table does not sort rows that cross a table.
	</li>
	<li>
		Range selection follows upstream: drag across cells, Shift+click, click or drag the row and
		column headers, or click the corner to select a rectangle. The active cell follows the
		moving corner, and formatting applies to the whole range. Ctrl/Cmd+click or drag adds more
		ranges, and formatting and Delete reach them all (merging needs one range). Dragging near an
		edge scrolls the grid. The fill handle at the selection's corner repeats it down, up or
		across (values, formulas with relative references moved as in Excel, and formats) as one undo step. Ctrl/Cmd+A selects the
		sheet (a port addition).
	</li>
	<li>
		Undo and Redo follow upstream: the toolbar buttons, Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and
		Ctrl/Cmd+Y. Each step holds the cells one edit changed (typing, clearing, styling) with the
		selection before and after, switches back to its sheet, and the last 100 steps are kept. One
		color-picker drag is one step. Loading another file clears the history.
	</li>
	<li>
		Copy and paste follow upstream: Ctrl/Cmd+C writes tab-separated text of the shown values,
		an HTML table, and the editor's own payload, which keeps formulas. Ctrl/Cmd+V pastes that
		payload, or rows copied from Excel, Google Sheets or a text editor, at the active cell and
		selects the pasted range. Styles are not copied, as upstream. Formulas differ: upstream
		pastes them as written; here a pasted copy moves their relative references by the distance
		it moved, as Excel does. Cut differs too: upstream's context-menu Cut clears the cells at once
		and Ctrl/Cmd+X does nothing; here Ctrl/Cmd+X follows Excel, marking the cells with a dashed
		outline and moving them, references unchanged, when pasted (Escape or another edit cancels
		the cut).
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
