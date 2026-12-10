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
	stampManifests={['/fixtures/stamps/manifest.json']}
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
	<li>Built on PDF.js and pdf-lib instead of EmbedPDF: page edits, annotate, sign, forms, redact, search, the text selection menu, area capture, print, the password prompt and undo/redo.</li>
	<li>Upstream's imperative handle (<code>PDFEditorHandle</code>) is the component's exported methods, reached with <code>bind:this</code> instead of a React ref: <code>getDocumentBuffer</code>, <code>download</code>, <code>print</code>, <code>exportAnnotations</code>, <code>importAnnotations</code>, <code>getFormValues</code>, <code>setFormValues</code>, <code>applyRedactions</code>, <code>setMode</code>, <code>setActiveTool</code>, <code>scrollToPage</code>, <code>undo</code>, <code>redo</code> and <code>getViewportElement</code>. Annotations are <code>PdfEditorAnnotation</code> objects instead of EmbedPDF transfer items; <code>getFormValues</code> returns the fields read so far (Forms mode or <code>setFormValues</code> reads them); <code>scrollToPage</code> selects the page in the page list.</li>
	<li>An encrypted PDF shows upstream's password prompt (Password required, then "The password was incorrect. Try again." after a wrong one) and opens with the right password; <code>onDocumentLoadError</code> is not called while it waits. pdf-lib cannot decrypt, so the port decrypts PDF's standard security handler itself (RC4 40 and 128-bit, AES-128 and AES-256, object streams included) and the editor edits and saves the decrypted copy; upstream does this through PDFium. A file encrypted with only an owner password (an empty open password) opens without the prompt and is decrypted the same way, so its permission limits, Unlock owner permissions and Remove protection work as for a prompted file. Certificate (public-key) security is not supported: if PDF.js opens such a file, Download, Print and Capture show "This document's encryption is not supported, so it cannot be saved or printed."</li>
	<li>Print (the printer button or <kbd>⌘/Ctrl P</kbd>) opens upstream's Print dialog: all pages, the current page, or a page range like <code>1-3, 5</code> in the edited order, with annotations and form values on or off. The exported pages are rendered with PDF.js at 144 dpi and printed from a hidden frame, the way EmbedPDF's print plugin prints images; applied redactions always print black.</li>
	<li>Annotate mode has upstream's markup (highlight, underline, strikethrough, squiggly), pen, highlighter pen, text box, sticky note, rectangle, ellipse, line, arrow, polyline and polygon tools, plus the Insert group: Image (pick a PNG or JPEG; it is placed on the clicked point, fitted to 200 pt), Link area (drag a rectangle, then link it to a web address or a page) and the insert and replace text marks (select text). Polyline and polygon add a point per click; double-click or Enter finishes and Escape cancels. Tools come with select, move, resize, delete, a Properties panel (color presets, opacity, stroke, font size, comment) and a Comments panel where each comment can be replied to. Replies are saved as Text annotations pointing at their comment, and deleting a comment deletes its replies.</li>
	<li><code>onAnnotationEvent</code> and <code>onAnnotationsChange</code> receive plain <code>PdfEditorAnnotation</code> objects (page-space geometry, author, color, comment) instead of EmbedPDF annotation objects; <code>onAnnotationsChange</code> is debounced by 400 ms like upstream.</li>
	<li>Sign mode has upstream's Create signature dialog (draw with signature_pad, type in upstream's four script fonts loaded from <code>signatureFontsStylesheetUrl</code>, or upload an image; signature and initials; black, blue, red or a custom color) and the saved-signatures panel. <code>persistSignatures</code> keeps the library in <code>localStorage</code> under upstream's <code>pdf-editor:signatures</code> key or a custom key; entries are plain JSON (<code>PdfEditorSignatureEntry</code>) rather than EmbedPDF's format. A placed signature is saved as an image stamp annotation and can be moved, resized and deleted; Date adds today's date as a text box.</li>
	<li>Forms mode reads AcroForm fields with pdf-lib when it first opens and fills them through HTML controls over the page (text, checkbox, radio, dropdown, list box); outside Forms mode, changed values are drawn read-only. Keystrokes in one field are one undo step, and <code>onFormValuesChange</code> receives every field's value. The Form fields panel exports, imports and clears values like upstream's. Download writes the values and regenerates field appearances. The ribbon's Fill/Design switch (also in the Form fields panel) turns on upstream's design mode: add text fields, checkboxes, radio buttons, dropdowns, list boxes, signature fields and buttons (click for a default size, or drag), then select a field to drag it, resize it by its corner, delete it, or change its name, read only, required, max length, multiline, options and multiple selection. With a radio group selected, the Radio button tool adds another button to the group. In Fill mode, a signature field places your first saved signature inside it, or opens Create signature first. Design edits undo like any other edit and are saved with pdf-lib. Differences: upstream's design tools stop at list boxes (signature fields and buttons are extra here); renaming a field to a taken name is refused instead of offering to share the field; and in the editor, a source field that was moved or deleted is covered in white where the page drew it.</li>
	<li>Redact mode has upstream's Redact tool (a drag that starts on text selects text, anywhere else it marks an area), Mark text and Mark area tools, the pending count with Apply all and Clear, and the Redactions panel (Apply or Remove mark per mark, Clear all, Apply all). Applying asks for confirmation first, like upstream. Pending marks can be undone; applied ones never come back with undo or redo, and annotations under them are removed. <code>onRedactionsApplied</code> also receives the applied marks (<code>PdfEditorRedaction</code>).</li>
	<li>What a downloaded redaction guarantees: every page with an applied redaction is replaced by one image of itself (rendered with PDF.js at 144 dpi, marks painted black), so that page holds no text, fonts, vector content, annotations or form fields any more; annotations and form fields under a mark are deleted, not drawn into the image. Other pages keep their text. Not covered: text outside the page content (document metadata, bookmark titles, structure-tree alt text) and images or other resources that an unredacted page also shows. In the editor, a page with applied redactions has no selectable text, search skips text under the marks, and form fields under them are hidden. Annotations drawn over an applied redaction afterwards are not saved.</li>
	<li>Search (<kbd>⌘/Ctrl F</kbd>) runs on PDF.js text items with the PDF viewer's matcher instead of EmbedPDF's search plugin: results follow the edited page order, skip deleted pages, and are highlighted while the search popover is open.</li>
	<li>Keyboard shortcuts while the editor has focus: <kbd>⌘/Ctrl Z</kbd> undo, <kbd>⌘/Ctrl ⇧Z</kbd> and <kbd>Ctrl Y</kbd> redo, <kbd>⌘/Ctrl S</kbd> download, <kbd>⌘/Ctrl P</kbd> print, <kbd>⌘/Ctrl =</kbd> and <kbd>⌘/Ctrl -</kbd> zoom, <kbd>⌘/Ctrl 0</kbd> fit page. Undo/redo is one history of document snapshots that covers every edit; applied redactions are never undone.</li>
	<li>A page list beside a single-page preview replaces the upstream scrolling workspace and side panels. The list follows upstream's thumbnail listbox (focus the list, then ArrowUp/ArrowDown/Home/End); page actions (rotate, move, delete) sit in a toolbar above it, like upstream's pages panel.</li>
	<li>The page list has upstream's multi-page selection (Shift-click for a range, Ctrl/⌘-click to toggle) and its page actions: rotate, move (a contiguous selection moves as a block), insert blank page after, append PDF, extract selected pages, and delete. Difference: upstream rewrites and reloads the PDF to insert or append pages, which flattens annotations and clears undo; here the new pages join the document as one undoable edit and annotations stay editable. Reset restores the pages as loaded.</li>
	<li>Delete asks for confirmation in the editor and never removes the last page, like upstream; the notice shows inline instead of as a toast.</li>
	<li>Renders with PDF.js through the shared engine and downloads with pdf-lib instead of EmbedPDF; zoom modes use EmbedPDF's formulas.</li>
	<li>Dark mode is parent-controlled with <code>isDark</code> and <code>onIsDarkChange</code>; the editor renders no dark toggle.</li>
	<li><code>class</code> and <code>className</code> are both accepted.</li>
	<li>Extra props: <code>onPagesChange</code>, <code>height</code>, <code>pageWidth</code>/<code>pageHeight</code> (fallback page size).</li>
	<li><code>toolbarActions</code> and <code>renderPageOverlay</code> are Svelte snippets instead of a React node and a render prop. <code>renderPageOverlay</code> receives <code>&#123; pageNumber, pageWidth, pageHeight, scale, rotation &#125;</code> (<code>PdfEditorPageOverlayProps</code>) and is laid out in unrotated page space at the zoom, turning with the page; <code>rotation</code> is the page's edit rotation (upstream always passes 0).</li>
	<li>Selecting text with no tool active shows upstream's selection menu: Copy, Highlight, Underline, Strikethrough, Comment (switches to Annotate with the Comments panel open), Add link (one link per selected line, to a web address or a page), Mark for redaction (switches to Redact with the Redactions panel open), then the <code>selectionActions</code> entries, which call their <code>onSelect</code> and <code>onSelectionAction</code> with upstream's payload (<code>PdfEditorSelectionPayload</code>: page and normalized coordinates, text, document id). A selection covers the one previewed page, so <code>pages</code> has one entry. An action's <code>icon</code> is a Svelte snippet (upstream takes a React node) shown before its label.</li>
	<li>Capture area as image (the camera button) works like upstream: one marquee, a PNG at scale 2 in the Captured area dialog (Copy image where the browser allows it, Download), and <code>onCapture</code> with upstream's <code>CaptureAreaEvent</code> shape (<code>PdfEditorCaptureAreaEvent</code>: <code>pageIndex</code> of the source file, <code>rect</code> as <code>origin</code>/<code>size</code> in page space, <code>blob</code>, <code>imageType</code>, <code>scale</code>). The image is cut from the exported page rendered by PDF.js, so it includes every edit and applied redactions are black; it shows the page as the editor does, with the edit rotation applied.</li>
	<li><code>resolveScrollAreaViewport</code> receives the preview's <code>data-slot="pdf-editor-scroll-area"</code> container and returns its scrolling element (by default the <code>data-slot="scroll-area-viewport"</code> child); <code>getViewportElement()</code> returns that element. Upstream also applies it to the side panels' scroll areas.</li>
	<li>Stamps panel: libraries load when the panel first opens, from upstream's default manifest (EmbedPDF default-stamps on jsDelivr, locale <code>en</code>) plus each <code>stampManifests</code> URL; one that fails is skipped. Stamps render with PDF.js and are placed as image stamps. Besides upstream's import from a PDF, export as a PDF, and save selection as stamp, the custom library takes stamps made from an image or from text. Custom stamps last as long as the editor.</li>
	<li>Outline: upstream's left-panel tab is the Outline toolbar toggle here, and the outline replaces the page list while open. Bookmarks are read with PDF.js <code>getOutline()</code>; clicking one selects its page and scrolls the preview to the destination's top (unrotated pages). Web-address bookmarks open in a new tab.</li>
	<li>Attachments: the Attachments toolbar toggle lists the files embedded in the PDF (read with PDF.js <code>getAttachments()</code>) with their type, size and description, and downloads each under its own name. Attach file and Remove work like upstream's (they need the modify contents permission); the changes are written with pdf-lib when the document is saved: an added file is embedded with <code>PDFDocument.attach</code>, and a removed one leaves the <code>/EmbeddedFiles</code> name tree together with its data and any FileAttachment annotation that points to it. Like upstream's, attaching and removing are not undoable.</li>
	<li>Full screen: a toolbar button (upstream's sits in the overflow menu) puts the editor root in full screen with the Fullscreen API; the body then fills the screen instead of using <code>height</code>. The root carries <code>data-fullscreen</code> while it is full screen.</li>
	<li>Security: a toolbar button opens upstream's Security dialog (require a password to open, restrict printing, copying, editing and other permissions behind an owner password, or remove pending protection). pdf-lib cannot encrypt, so the port writes PDF's AES-256 standard security handler (V 5, R 6) itself with WebCrypto; it applies to Download and <code>onSave</code>, not to printing, extracted pages or <code>getDocumentBuffer</code>. A file that is itself encrypted is saved encrypted again with its own key, passwords and permissions, unless Remove protection or new protection replaces them. Opened with the user password, its permissions turn off what they forbid (annotate, sign, stamps, forms, redact, print, page edits, Attach file and Remove) and the dialog's settings stay locked until the owner password is entered under Unlock owner permissions; opened with the owner password, nothing is limited. Upstream refuses page edits on every encrypted file; here they follow the permissions.</li>
	<li>Notices (for example "Signature saved." or "A document needs at least one page.") show in a bar under the toolbar instead of a toast; <code>onToast</code> receives them instead, like upstream.</li>
	<li>Port-only exports: <code>PdfEditor</code> (the same component as <code>PDFEditor</code>) and the page-model helpers <code>createEditState</code>, <code>deleteEditPage</code>, <code>exportEditedPdf</code>, <code>getPdfFileName</code>, <code>moveEditPage</code>, <code>resetEditState</code>, <code>rotateEditPage</code>. Port-only types: <code>PdfEditorProps</code>, <code>PdfEditorDocumentInfo</code>, <code>PdfEditorSaveResult</code>, <code>PdfEditorZoomLevel</code>, <code>EditedPdfPage</code>, <code>PdfEditState</code>, <code>PdfRotateDirection</code> (upstream's <code>PDFEditorProps</code> and <code>PDFEditorZoomLevel</code> are exported too). <code>PDFEditorToast</code>, <code>PDFEditorPageOverlayProps</code> and <code>PDFEditorHandle</code> are exported under those names and as <code>PdfEditorToast</code>, <code>PdfEditorPageOverlayProps</code> and <code>PdfEditorHandle</code>. Upstream's <code>serializeAnnotationItems</code> and <code>deserializeAnnotationItems</code> use its file format (<code>extend-ui/pdf-editor-annotations</code>, version 1) around <code>PdfEditorAnnotation</code> objects; items have no <code>ctx</code>, because images are already data URLs.</li>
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
