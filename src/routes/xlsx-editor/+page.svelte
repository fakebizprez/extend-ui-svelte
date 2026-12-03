<!-- MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import XlsxEditor from '#lib/components/xlsx-editor/XlsxEditor.svelte';

	const FIXTURE_URL = '/fixtures/sample.xlsx';
	const EXAMPLES = [
		{ id: 'simple', label: 'Simple workbook', src: FIXTURE_URL },
		{ id: 'formatted', label: 'Formatted revenue report', src: '/fixtures/formatted.xlsx' }
	] as const;
	let example = $state<(typeof EXAMPLES)[number]>(EXAMPLES[0]);

	let isDark = $derived(docsTheme.isDark);
	let darkPreview = $derived(docsTheme.isDark);
	let emptyDark = $derived(docsTheme.isDark);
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
		<code>.xls</code>) are rewritten by SheetJS with values and formulas only.
	</li>
	<li>
		Styling is limited to bold, horizontal alignment, and fill. Export writes them as new cell
		formats copied from each cell's own, so its number format, borders and font stay. The grid
		does not show the file's own formatting.
	</li>
	<li>
		Added props: <code>data</code>, <code>showToolbar</code>, <code>rowHeight</code>,
		<code>height</code>, <code>overscan</code>, <code>onCellChange</code>,
		<code>onExport</code>, plus an Export .xlsx button.
	</li>
	<li>
		The dark-mode control is a toolbar switch instead of a workbook actions menu item. It only
		calls <code>onIsDarkChange</code>.
	</li>
	<li>
		Not ported: italic, underline, strikethrough, font family and size, text color, borders,
		number formats, merge cells, wrap text, vertical alignment, add/remove sheet,
		cell formatting from the file, frozen panes, column resize, zoom, the upload menu, and
		read-only mode for files over 5 MB.
	</li>
	<li>
		Exports: <code>XlsxEditorSurface</code> (a react-xlsx context surface) is not ported;
		<code>XlsxEditor</code> is self-contained. Sheet tabs reuse the viewer's
		<code>WorkbookSheetTabs</code>, as upstream does.
	</li>
	<li>
		Keyboard follows upstream: the grid is one Tab stop; the arrows, Ctrl/Cmd+arrows, Home/End,
		PageUp/PageDown, Tab/Shift+Tab, and Enter/Shift+Enter move the active cell; Shift with the
		arrows, Home/End and PageUp/PageDown extends the selection; typing or F2 edits; Delete or
		Backspace clears the selection. In the cell editor Enter commits and stays, Escape cancels,
		and the arrows commit and move. Not ported: the column sort menu (upstream
		<code>WorkbookTableHeaderMenu</code>).
	</li>
	<li>
		Range selection follows upstream: drag across cells, Shift+click, click or drag the row and
		column headers, or click the corner to select a rectangle. The active cell follows the
		moving corner, and bold, alignment and fill apply to the whole range. Ctrl/Cmd+A selects the
		sheet (a port addition). Not ported: several ranges at once (Ctrl/Cmd+click), auto-scroll
		while dragging, and the fill handle.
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
		selects the pasted range. Formulas paste as written (references do not shift) and styles are
		not copied, as upstream. Cut differs: upstream's context-menu Cut clears the cells at once
		and Ctrl/Cmd+X does nothing; here Ctrl/Cmd+X follows Excel, marking the cells with a dashed
		outline and moving them when pasted (Escape or another edit cancels the cut).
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
