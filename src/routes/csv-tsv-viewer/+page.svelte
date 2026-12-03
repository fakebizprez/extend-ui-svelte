<!-- MIT License — Svelte 5 port of Extend UI csv-viewer. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import CsvTsvViewer from '../../lib/components/csv-tsv-viewer/CsvTsvViewer.svelte';

	const SAMPLE_CSV = `Invoice,Customer,Status,Amount,Submitted
INV-1001,Northstar Supply,Approved,4280.50,2026-04-28
INV-1002,Bluebird Medical,Needs review,1190.00,2026-04-29
INV-1003,Aster Logistics,Approved,845.75,2026-04-30
INV-1004,Juniper Foods,Exception,3499.99,2026-05-01
INV-1005,Keystone Labs,Approved,920.10,2026-05-02
INV-1006,Monarch Studio,Processing,1510.45,2026-05-03
INV-1007,Orchard Bank,Approved,7820.00,2026-05-04
INV-1008,Riverstone Energy,Needs review,632.25,2026-05-05
INV-1009,Summit Health,Approved,2730.00,2026-05-06
INV-1010,Westhaven Legal,Processing,410.80,2026-05-07`;

	const SAMPLE_TSV = `Order\tItem\tQty\tWarehouse
A-9001\tResistor kit\t120\tReno
A-9002\tCapacitor set\t85\tAustin
A-9003\tBreadboard\t200\tReno
A-9004\tJumper wires\t340\tAustin`;

	// 2,000 rows: only the visible window renders, and search scrolls to matches.
	const LONG_CSV = [
		'Load,Lane,Pallets',
		...Array.from({ length: 2000 }, (_, i) => `L-${i + 1},Lane ${(i % 40) + 1},${(i % 9) + 1}`)
	].join('\n');

	let isDark = $derived(docsTheme.isDark);
	let tsvDark = $derived(docsTheme.isDark);
</script>

<h1>CSV/TSV Viewer</h1>
<p>Svelte 5 port of the Extend UI csv-viewer. Parsing runs on the client with papaparse.</p>

<h2>CSV with search</h2>
<p>
	Open the search button, type a value, then use next/previous (or Enter / Shift+Enter) to step
	through matches. Zoom from 75% to 200% with the toolbar. Drag a column header's right edge to
	resize it, or focus the edge and use the arrow keys; double-click resets it. The actions menu
	downloads the table or uploads a CSV or TSV file in its place.
</p>
<!-- The theme toggle lives in the parent; the viewer only reflects isDark. -->
<button type="button" data-testid="page-dark-toggle" onclick={() => (isDark = !isDark)}>
	{isDark ? 'Use light mode' : 'Use dark mode'}
</button>
<CsvTsvViewer
	data={SAMPLE_CSV}
	search
	isDark={isDark}
	onIsDarkChange={(value) => (isDark = value)}
/>

<h2>TSV with search</h2>
<CsvTsvViewer
	data={SAMPLE_TSV}
	search
	height={240}
	isDark={tsvDark}
	onIsDarkChange={(value) => (tsvDark = value)}
/>

<h2>Long CSV (2,000 rows)</h2>
<CsvTsvViewer isDark={docsTheme.isDark} data={LONG_CSV} search height={320} />

<h2>Empty input</h2>
<p>With no data, the viewer offers an upload, as upstream.</p>
<CsvTsvViewer isDark={docsTheme.isDark} data="" />

<h2>Differences from upstream</h2>
<p>Also exported as <code>CsvViewer</code>, the upstream name.</p>
<ul data-testid="differences">
	<li>
		Dark mode is controlled by the parent through <code>isDark</code>
		(<code>onIsDarkChange</code> is accepted but never called). Upstream reads the
		<code>.dark</code> class from the document.
	</li>
	<li>
		The grid is a native table windowed locally instead of glide-data-grid. Search works like
		upstream: a find popover that steps through matches, selects the active match's cell and
		scrolls it into view, and closes on an outside click or when the data changes.
	</li>
	<li>
		Zoom, upload and download work as upstream: 75–200% zoom scales rows, headers, column
		widths and text, and the actions menu downloads <code>data.csv</code> (or the uploaded
		file's name) and uploads a file in place of <code>data</code> until <code>data</code>
		changes. The zoom picker is a native select. A <code>.tsv</code> upload downloads
		tab-separated; upstream writes commas whatever the name.
	</li>
	<li>
		Columns can be resized by dragging a header's edge or with the arrow keys on it, and
		double-click resets one. Upstream's grid keeps no resized width, because it is given no
		<code>onColumnResize</code> to store one. Resized widths reset when the data changes.
	</li>
	<li>
		Added props: <code>delimiter</code>, <code>isDark</code>, <code>onIsDarkChange</code>,
		<code>rowHeight</code> (at 100% zoom), <code>height</code>, <code>overscan</code>. The
		toolbar shows a row count.
	</li>
	<li>
		Cell selection stands in for glide-data-grid's: press a cell to select it, Shift+press or
		drag for a range, a row number for its row (Shift extends) and a header for its column. With
		a cell selected, the arrows, Ctrl/Cmd+arrows, Home/End and PageUp/PageDown on the focused
		table move it and Shift extends it; without one they scroll. Ctrl/Cmd+A selects all, Escape
		clears, and Ctrl/Cmd+C copies the range as tab-separated text and an HTML table. The active
		search match is selected, as upstream. Ctrl/Cmd+click on row numbers picks several rows, as
		glide's multi-row selection does, and copies them in order.
	</li>
</ul>

<p><a href="/">Back to overview</a></p>

<style>
	h2 {
		margin-top: 2rem;
	}
</style>
