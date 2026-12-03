<!-- MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import { PdfEditor } from '#lib/components/pdf-editor/index.js';
	import type {
		EditedPdfPage,
		PdfEditorAnnotation,
		PdfEditorAnnotationEvent,
		PdfEditorDocumentInfo,
		PdfEditorFormValues,
		PdfEditorMode
	} from '#lib/components/pdf-editor/index.js';

	let isDark = $derived(docsTheme.isDark);
	let pages: EditedPdfPage[] = $state([]);
	let savedFile = $state('');
	let loadedInfo: PdfEditorDocumentInfo | null = $state(null);
	let mode: PdfEditorMode = $state('view');
	let annotations: PdfEditorAnnotation[] = $state([]);
	let lastEvent: PdfEditorAnnotationEvent | null = $state(null);
	let formValues: PdfEditorFormValues = $state({});
	let redactedCount = $state(0);
	let shareClicks = $state(0);
	let quoted = $state('');
	const selectionActions = [{ id: 'quote', label: 'Quote' }];
	let capturedArea = $state('');
</script>

<h1>PDF Editor</h1>
<p>
	Svelte 5 port of the Extend UI pdf-editor: page edits (rotate, delete, reorder), annotations,
	signatures, form filling, redaction, search, and undo/redo, saved into the downloaded PDF. Rendering runs on the
	client with PDF.js; downloads run on pdf-lib.
</p>

<h2>Fixture document</h2>
<p>
	Dark mode is controlled by the parent through <code>isDark</code> and
	<code>onIsDarkChange</code>; this switch lives on the page, outside the editor.
</p>
<button type="button" role="switch" aria-checked={isDark} onclick={() => (isDark = !isDark)}>
	Dark mode
</button>
<PdfEditor
	src="/fixtures/sample.pdf"
	fileName="sample"
	isDark={isDark}
	onIsDarkChange={(value) => (isDark = value)}
	onDocumentLoadSuccess={(info) => (loadedInfo = info)}
	annotationAuthor="Docs reader"
	onModeChange={(next) => (mode = next)}
	onAnnotationEvent={(event) => (lastEvent = event)}
	onAnnotationsChange={(next) => (annotations = next)}
	onPagesChange={(next) => (pages = next)}
	onSave={(result) => (savedFile = result.fileName)}
	{selectionActions}
	onSelectionAction={(id, payload) => (quoted = `${id}: "${payload.text}" on page ${payload.pageNumber}`)}
	onCapture={(event) =>
		(capturedArea = `page ${event.pageIndex + 1}, ${Math.round(event.rect.size.width)}×${Math.round(event.rect.size.height)} pt at scale ${event.scale}, ${event.imageType}`)}
>
	{#snippet toolbarActions()}
		<button type="button" class="docs-share" onclick={() => (shareClicks += 1)}>Share</button>
	{/snippet}
	{#snippet renderPageOverlay({ pageNumber, scale })}
		<span class="docs-page-stamp" style={`font-size: ${Math.max(8, 10 * scale)}px;`} data-testid="pdf-editor-docs-overlay">
			Docs overlay · page {pageNumber}
		</span>
	{/snippet}
</PdfEditor>

<p data-testid="pdf-editor-docs-state">
	{#if loadedInfo}
		<span data-testid="pdf-editor-docs-loaded"
			>Loaded {loadedInfo.fileName}, {loadedInfo.numPages} pages, id {loadedInfo.documentId}</span
		><br />
	{/if}
	Mode: <span data-testid="pdf-editor-docs-mode">{mode}</span>. Annotations:
	<span data-testid="pdf-editor-docs-annotations">{annotations.length}</span>{#if lastEvent}
		(last: {lastEvent.type} {lastEvent.annotation.tool} by {lastEvent.annotation.author}){/if}.<br />
	Edited pages: {pages.length === 0 ? 'none yet' : pages.map((page) => `#${page.sourcePage}@${page.rotation}°`).join(', ')}
	{#if savedFile}
		<span data-testid="pdf-editor-docs-saved">Last download: {savedFile}</span>
	{/if}
	<br />The Share button is a <code>toolbarActions</code> snippet (clicked
	<span data-testid="pdf-editor-docs-share">{shareClicks}</span> times); the page label comes from
	<code>renderPageOverlay</code>. Select text on the page for the selection menu; its Quote entry
	is a <code>selectionActions</code> item:
	<span data-testid="pdf-editor-docs-quote">{quoted || 'nothing quoted yet'}</span>. The camera
	button captures an area as an image; <code>onCapture</code> last received:
	<span data-testid="pdf-editor-docs-capture">{capturedArea || 'no capture yet'}</span>.
</p>

<h2>Form document</h2>
<p>
	A two-page AcroForm fixture (text, checkbox, radio, dropdown, multi-line text and list fields)
	opened with <code>defaultMode="forms"</code>. Fill the fields on the page, or use the Form
	fields panel to export, import or clear the values. In Sign mode, create a signature and place
	it on the "Sign here" line of page 2. In Redact mode, mark the account number on page 1 with
	Mark text or Mark area, review it in the Redactions panel, then apply it. Download writes
	everything into the PDF; the redacted page is saved as an image with no text.
</p>
<PdfEditor
	src="/fixtures/form.pdf"
	fileName="form"
	defaultMode="forms"
	height={560}
	isDark={isDark}
	onIsDarkChange={(value) => (isDark = value)}
	onFormValuesChange={(values) => (formValues = values)}
	onRedactionsApplied={(marks) => (redactedCount += marks.length)}
/>
<p>
	<code>onFormValuesChange</code>:
	<span data-testid="pdf-editor-docs-form-values">{JSON.stringify(formValues)}</span><br />
	<code>onRedactionsApplied</code>: <span data-testid="pdf-editor-docs-redactions">{redactedCount}</span> applied.
</p>

<h2>Differences from upstream</h2>
<ul>
	<li>Built on PDF.js and pdf-lib instead of EmbedPDF: page edits, annotate, sign, forms, redact, search, the text selection menu, area capture and undo/redo. Not ported yet: print, password prompts, and the imperative handle.</li>
	<li>Annotate mode has upstream's markup (highlight, underline, strikethrough, squiggly), pen, highlighter pen, text box, sticky note, rectangle, ellipse, line and arrow tools, with select, move, resize, delete, a Properties panel (color presets, opacity, stroke, font size, comment) and a Comments panel. Not ported: polyline, polygon, image stamps, link areas, insert/replace text, and comment replies.</li>
	<li><code>onAnnotationEvent</code> and <code>onAnnotationsChange</code> receive plain <code>PdfEditorAnnotation</code> objects (page-space geometry, author, color, comment) instead of EmbedPDF annotation objects; <code>onAnnotationsChange</code> is debounced by 400 ms like upstream.</li>
	<li>Sign mode has upstream's Create signature dialog (draw with signature_pad, type in upstream's four script fonts loaded from <code>signatureFontsStylesheetUrl</code>, or upload an image; signature and initials; black, blue, red or a custom color) and the saved-signatures panel. <code>persistSignatures</code> keeps the library in <code>localStorage</code> under upstream's <code>pdf-editor:signatures</code> key or a custom key; entries are plain JSON (<code>PdfEditorSignatureEntry</code>) rather than EmbedPDF's format. A placed signature is saved as an image stamp annotation and can be moved, resized and deleted; Date adds today's date as a text box.</li>
	<li>Forms mode reads AcroForm fields with pdf-lib when it first opens and fills them through HTML controls over the page (text, checkbox, radio, dropdown, list box); outside Forms mode, changed values are drawn read-only. Keystrokes in one field are one undo step, and <code>onFormValuesChange</code> receives every field's value. The Form fields panel exports, imports and clears values like upstream's. Download writes the values and regenerates field appearances. Not ported: form design mode (adding or editing fields), and signature or button fields.</li>
	<li>Redact mode has upstream's Mark text and Mark area tools, the pending count with Apply all and Clear, and the Redactions panel (Apply or Remove mark per mark, Clear all, Apply all). Applying asks for confirmation first, like upstream. Pending marks can be undone; applied ones never come back with undo or redo, and annotations under them are removed. <code>onRedactionsApplied</code> also receives the applied marks (<code>PdfEditorRedaction</code>). Upstream's combined Redact tool (text or area, by where the drag starts) is not ported.</li>
	<li>What a downloaded redaction guarantees: every page with an applied redaction is replaced by one image of itself (rendered with PDF.js at 144 dpi, marks painted black), so that page holds no text, fonts, vector content, annotations or form fields any more; annotations and form fields under a mark are deleted, not drawn into the image. Other pages keep their text. Not covered: text outside the page content (document metadata, bookmark titles, structure-tree alt text) and images or other resources that an unredacted page also shows. In the editor, a page with applied redactions has no selectable text, search skips text under the marks, and form fields under them are hidden. Annotations drawn over an applied redaction afterwards are not saved.</li>
	<li>Search (<kbd>⌘/Ctrl F</kbd>) runs on PDF.js text items with the PDF viewer's matcher instead of EmbedPDF's search plugin: results follow the edited page order, skip deleted pages, and are highlighted while the search popover is open.</li>
	<li>Keyboard shortcuts while the editor has focus: <kbd>⌘/Ctrl Z</kbd> undo, <kbd>⌘/Ctrl ⇧Z</kbd> and <kbd>Ctrl Y</kbd> redo, <kbd>⌘/Ctrl S</kbd> download, <kbd>⌘/Ctrl =</kbd> and <kbd>⌘/Ctrl -</kbd> zoom, <kbd>⌘/Ctrl 0</kbd> fit page. Undo/redo is one history of document snapshots that covers every edit; applied redactions are never undone. Upstream's print shortcut is not ported.</li>
	<li>A page list beside a single-page preview replaces the upstream scrolling workspace and side panels. The list follows upstream's thumbnail listbox (focus the list, then ArrowUp/ArrowDown/Home/End); page actions (rotate, move, delete) sit in a toolbar above it, like upstream's pages panel.</li>
	<li>Page actions apply to the one selected page. Not ported yet from upstream's pages panel: multi-page selection (Shift/⌘-click), insert blank page, append PDF, and extract pages.</li>
	<li>Delete asks for confirmation in the editor and never removes the last page, like upstream; the notice shows inline instead of as a toast.</li>
	<li>Renders with PDF.js through the shared engine and downloads with pdf-lib instead of EmbedPDF; zoom modes use EmbedPDF's formulas.</li>
	<li>Dark mode is parent-controlled with <code>isDark</code> and <code>onIsDarkChange</code>; the editor renders no dark toggle.</li>
	<li><code>class</code> and <code>className</code> are both accepted.</li>
	<li>Extra props: <code>onPagesChange</code>, <code>height</code>, <code>pageWidth</code>/<code>pageHeight</code> (fallback page size).</li>
	<li><code>toolbarActions</code> and <code>renderPageOverlay</code> are Svelte snippets instead of a React node and a render prop. <code>renderPageOverlay</code> receives <code>&#123; pageNumber, pageWidth, pageHeight, scale, rotation &#125;</code> (<code>PdfEditorPageOverlayProps</code>) and is laid out in unrotated page space at the zoom, turning with the page; <code>rotation</code> is the page's edit rotation (upstream always passes 0).</li>
	<li>Selecting text with no tool active shows upstream's selection menu: Copy, Highlight, Underline, Strikethrough, Comment (switches to Annotate with the Comments panel open), Mark for redaction (switches to Redact with the Redactions panel open), then the <code>selectionActions</code> entries, which call their <code>onSelect</code> and <code>onSelectionAction</code> with upstream's payload (<code>PdfEditorSelectionPayload</code>: page and normalized coordinates, text, document id). A selection covers the one previewed page, so <code>pages</code> has one entry. Not ported: Add link, and action icons (actions show their label).</li>
	<li>Capture area as image (the camera button) works like upstream: one marquee, a PNG at scale 2 in the Captured area dialog (Copy image where the browser allows it, Download), and <code>onCapture</code> with upstream's <code>CaptureAreaEvent</code> shape (<code>PdfEditorCaptureAreaEvent</code>: <code>pageIndex</code> of the source file, <code>rect</code> as <code>origin</code>/<code>size</code> in page space, <code>blob</code>, <code>imageType</code>, <code>scale</code>). The image is cut from the exported page rendered by PDF.js, so it includes every edit and applied redactions are black; it shows the page as the editor does, with the edit rotation applied.</li>
	<li>Not accepted: <code>stampManifests</code> (stamp libraries are not ported) and <code>resolveScrollAreaViewport</code> (the port has its own scrolling preview, not upstream's scroll area).</li>
	<li>Notices (for example "Signature saved." or "A document needs at least one page.") show in a bar under the toolbar instead of a toast; <code>onToast</code> receives them instead, like upstream.</li>
	<li>Port-only exports: <code>PdfEditor</code> (the same component as <code>PDFEditor</code>) and the page-model helpers <code>createEditState</code>, <code>deleteEditPage</code>, <code>exportEditedPdf</code>, <code>getPdfFileName</code>, <code>moveEditPage</code>, <code>resetEditState</code>, <code>rotateEditPage</code>. Port-only types: <code>PdfEditorProps</code>, <code>PdfEditorDocumentInfo</code>, <code>PdfEditorSaveResult</code>, <code>PdfEditorZoomLevel</code>, <code>EditedPdfPage</code>, <code>PdfEditState</code>, <code>PdfRotateDirection</code> (upstream's <code>PDFEditorProps</code> and <code>PDFEditorZoomLevel</code> are exported too). <code>PDFEditorToast</code> and <code>PDFEditorPageOverlayProps</code> are exported under those names and as <code>PdfEditorToast</code> and <code>PdfEditorPageOverlayProps</code>. Not exported: upstream's <code>serializeAnnotationItems</code>, <code>deserializeAnnotationItems</code> and <code>PDFEditorHandle</code>, which belong to features not ported.</li>
</ul>

<p><a href="/">Back to overview</a></p>

<style>
	h2 {
		margin-top: 2rem;
	}

	.docs-share {
		padding: 0.25rem 0.625rem;
		border: 1px solid currentColor;
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.docs-page-stamp {
		position: absolute;
		top: 0.5rem;
		right: 0.5rem;
		padding: 0.125rem 0.375rem;
		border-radius: 0.25rem;
		background: rgb(37 99 235 / 0.12);
		color: #1d4ed8;
		font-family: system-ui, sans-serif;
	}
</style>
