<!-- MIT License — Svelte 5 port of Extend UI pdf-viewer. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import { PdfViewer, type PDFViewerHandle } from '#lib/components/pdf-viewer/index.js';

	let darkPreview = $derived(docsTheme.isDark);
	let viewer: PDFViewerHandle | undefined = $state();
	let lastPointer = $state('Click a page.');
</script>

<h1>PDF Viewer</h1>
<p>Svelte 5 port of the Extend UI pdf-viewer. Rendering runs on the client with PDF.js.</p>

<h2>Fixture document</h2>
<!-- Matches the upstream docs preview, which starts at 50%. -->
<PdfViewer isDark={docsTheme.isDark} src="/fixtures/sample.pdf" fileName="sample" defaultZoom={0.5} />

<h2>Parent-controlled theme, fit width</h2>
<p>
	Dark mode is controlled by the parent through <code>isDark</code> and
	<code>onIsDarkChange</code>; this switch lives on the page, outside the viewer.
</p>
<button
	type="button"
	role="switch"
	aria-checked={darkPreview}
	onclick={() => (darkPreview = !darkPreview)}
>
	Dark mode
</button>
<PdfViewer
	src="/fixtures/sample.pdf"
	fileName="sample"
	defaultZoom="fit-width"
	isDark={darkPreview}
	onIsDarkChange={(value) => (darkPreview = value)}
/>

<h2>Empty source</h2>
<PdfViewer isDark={docsTheme.isDark} />

<h2>Handle, page pointer callbacks and tiling</h2>
<p>
	Bind the viewer to call <code>scrollToPage</code> and <code>scrollToPageArea</code> (area in percent
	of the page). Pointer callbacks get the event and the page number, and
	<code>event.currentTarget</code> is the page. At 200% the pages render as tiles.
</p>
<button type="button" onclick={() => viewer?.scrollToPage(3)}>Go to page 3</button>
<button type="button" onclick={() => viewer?.scrollToPageArea(2, { top: 50 })}>Middle of page 2</button>
<p role="status" data-testid="pdf-pointer-status">{lastPointer}</p>
<PdfViewer
	bind:this={viewer}
	isDark={docsTheme.isDark}
	src="/fixtures/sample.pdf"
	fileName="sample"
	defaultZoom={2}
	onPagePointerDown={(event, pageNumber) => {
		const box = event.currentTarget.getBoundingClientRect();
		const x = Math.round(((event.clientX - box.left) / box.width) * 100);
		const y = Math.round(((event.clientY - box.top) / box.height) * 100);
		lastPointer = `Page ${pageNumber} at ${x}%, ${y}%`;
	}}
/>

<h2>Differences from upstream</h2>
<ul>
	<li>Renders with PDF.js through the shared engine instead of EmbedPDF; zoom modes use EmbedPDF's formulas.</li>
	<li>Dark mode is parent-controlled with <code>isDark</code> and <code>onIsDarkChange</code>; the viewer renders no dark toggle.</li>
	<li><code>renderPageOverlay</code> is the <code>pageOverlay</code> snippet and <code>toolbarActions</code> is a snippet.</li>
	<li><code>class</code> and <code>className</code> are both accepted.</li>
	<li>Extra props: <code>height</code>, <code>pageWidth</code>/<code>pageHeight</code> (fallback page size), <code>pageGap</code>, <code>overscan</code>.</li>
	<li>The toolbar adds previous/next page buttons; Download and Upload are buttons instead of a menu.</li>
	<li>
		The thumbnail sidebar, multi-page selection (rotate applies to the selected pages), page-number
		jump, text search and text selection are ported onto PDF.js. Thumbnails render through the shared
		engine. Selection and copy use PDF.js's <code>TextLayer</code>, so they are the browser's native
		selection. Search matches PDF.js text items and slices each item's box by character, so highlight
		boxes can be slightly wider or narrower than upstream's PDFium character boxes.
	</li>
	<li>
		The ref handle (<code>PDFViewerHandle</code>: <code>scrollToPage</code>, <code>scrollToPageArea</code>,
		<code>getViewportElement</code>) is exported from the component instance, so use
		<code>bind:this</code> instead of <code>ref</code>. The viewer renders its own scroll viewport,
		marked <code>data-slot="scroll-area-viewport"</code>; <code>resolveScrollAreaViewport</code> picks the
		scrolling element inside the <code>data-slot="pdf-viewer-scroll-area"</code> container.
	</li>
	<li>
		Tiling follows upstream's tiling layer on PDF.js: the page canvas is capped at 100%, and only the
		visible 768px tiles render at the full zoom and device pixel ratio.
	</li>
	<li>Port-only exports: <code>PdfViewer</code> (the same component as <code>PDFViewer</code>) and the framework-free zoom, rotation, download-name and page-layout helpers <code>clampZoom</code>, <code>computeFitZoom</code>, <code>computePageLayout</code>, <code>DEFAULT_ZOOM</code>, <code>ensurePdfExtension</code>, <code>formatZoomPercent</code>, <code>getPdfDownloadFileName</code>, <code>getRotatedPdfDownloadFileName</code>, <code>isZoomMode</code>, <code>MAX_ZOOM</code>, <code>MIN_ZOOM</code>, <code>normalizeRotation</code>, <code>pageAtOffset</code>, <code>pageWindow</code>, <code>resolveZoom</code>, <code>rotateClockwise</code>, <code>rotateCounterClockwise</code>, <code>rotatedPageSize</code>, <code>ZOOM_MODES</code>, <code>ZOOM_OPTIONS</code>, <code>zoomSelectOptions</code>, <code>zoomSelectValue</code>, <code>zoomStepIn</code>, <code>zoomStepOut</code>. Port-only types: <code>PdfViewerProps</code>, <code>PdfViewerPageOverlayProps</code>, <code>PdfViewerZoomLevel</code>, <code>PdfViewerZoomMode</code>, <code>PdfLayoutSize</code>, <code>PdfPageLayout</code>, <code>ZoomViewport</code> (upstream's <code>PDFViewerProps</code>, <code>PDFViewerPageOverlayProps</code>, <code>PDFViewerZoomLevel</code>, <code>PDFViewerHandle</code> and <code>PDFViewerScrollAreaViewportResolver</code> are exported too).</li>
</ul>

<p><a href="/">Back to overview</a></p>

<style>
	h2 {
		margin-top: 2rem;
	}
</style>
