<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	Deliberate changes vs the React PDFEditor (also listed on the docs page):
	- The upstream editor is built on the React-only @embedpdf plugin stack;
	  this port rebuilds it on PDF.js (display) and pdf-lib (saving): page
	  edits, annotate, sign, forms, redact, search, the text selection menu,
	  area capture, print, the password prompt and undo/redo.
	- Upstream's imperative handle (PDFEditorHandle) is the component's
	  exported methods, reached with `bind:this` instead of a React ref.
	  exportAnnotations/importAnnotations use PdfEditorAnnotation objects,
	  and serializeAnnotationItems/deserializeAnnotationItems
	  (annotation-transfer.ts) wrap them in upstream's file format without
	  its binary `ctx`; getFormValues returns the fields read so far (Forms mode or
	  setFormValues reads them); scrollToPage selects the page in the list.
	- An encrypted PDF shows upstream's password prompt and opens with the
	  right password. pdf-lib cannot decrypt, so security.ts decrypts the
	  standard security handler (RC4 40/128-bit, AES-128, AES-256) and the
	  editor edits and saves the decrypted copy. A file encrypted with an
	  empty open password (owner password only) opens without the prompt and
	  is decrypted the same way, with its permission limits. Certificate
	  (public-key) security is not supported: if PDF.js opens such a file,
	  download, print and capture show a notice.
	- Print (toolbar button, ⌘/Ctrl P) opens upstream's Print dialog (all
	  pages, current page or a range in the edited order; annotations and
	  form values on or off). The exported pages are rendered with PDF.js at
	  144 dpi and printed from a hidden frame, like EmbedPDF's print plugin.
	- Annotate: upstream's markup, pen, text box, sticky note, shape,
	  polyline and polygon (click per point; double-click or Enter finishes,
	  Escape cancels), image (PNG or JPEG, fitted to 200 pt), link area (web
	  address or page) and insert/replace text tools. Annotations are plain
	  JSON (PdfEditorAnnotation) in page space; onAnnotationEvent and
	  onAnnotationsChange receive that shape instead of EmbedPDF objects. The
	  Comments panel lists annotations with their comment and replies; a
	  reply is an annotation with inReplyTo, saved as a Text annotation with
	  IRT, and deleting a comment deletes its replies.
	- Sign: upstream's Create signature dialog (draw with signature_pad,
	  type in upstream's script fonts, or upload an image; signature and
	  initials) and saved-signatures panel. persistSignatures keeps the
	  library in localStorage under upstream's key (or a custom one);
	  entries are plain JSON (PdfEditorSignatureEntry) rather than EmbedPDF's
	  format. A placed signature is an image stamp annotation that can be
	  moved, resized and deleted; Date adds today's date as a text box.
	- Forms: AcroForm fields are read with pdf-lib when Forms mode first
	  opens and filled through HTML controls over the page (text, checkbox,
	  radio, dropdown, list box); outside Forms mode, changed values are
	  drawn read-only. Keystrokes in one field are one undo step.
	  onFormValuesChange receives every field's value. The Forms panel has
	  Export values, Import values and Clear. Download writes the values and
	  regenerates field appearances with pdf-lib. Upstream's Fill/Design
	  switch: Design adds text, checkbox, radio, dropdown and list box fields
	  like upstream, plus signature fields and buttons (not upstream tools);
	  fields are selected, dragged, resized by the corner, deleted, renamed
	  (a taken name is refused; upstream offers to share the field) and
	  configured (read only, required, max length, multiline, options,
	  multiple selection). With a radio group selected, the Radio button tool
	  adds a button to it. In Fill mode a signature field places the first
	  saved signature fitted into it, or asks for one first. Design edits are
	  undoable and saved with pdf-lib.
	- Redact: upstream's Redact (a press on text selects text, anywhere else
	  drags an area), Mark text and Mark area tools, Apply all / Clear,
	  and the Redactions panel; applying confirms first. Applied marks are
	  never undone and remove the annotations under them. On download each
	  redacted page is replaced by one PDF.js-rendered image of itself (marks
	  black, fields and annotations under them deleted): no text, fonts or
	  vector content remain on it (see export-pdf.ts for the exact
	  guarantee). In the editor such a page has no text layer, search and the
	  form layer skip what is under the marks, and annotations drawn over an
	  applied mark later are not saved. onRedactionsApplied also receives the
	  applied marks.
	- Search (⌘/Ctrl F) reuses the PDF viewer's PDF.js text search: results
	  follow the edited page order and skip deleted pages; the search
	  popover's highlights show while it is open.
	- Rendering runs on the shared PDF.js engine wrapper (#lib/engines/pdf)
	  and download runs on pdf-lib, both loaded on the client.
	- The layout is a page list beside a single-page preview instead of the
	  upstream scrolling workspace with side panels. The list is upstream's
	  thumbnail listbox with upstream's multi-page selection (Shift for a range,
	  Ctrl/Cmd to toggle); rotate, move (contiguous selections), insert blank
	  page, append PDF, extract and delete act on it from a toolbar. Delete
	  confirms in-component and keeps the last page. Difference: upstream
	  rewrites and reloads the PDF for insert and append; here the new pages are
	  added to the end of the source PDF and placed in the page order as one
	  undoable edit, so annotations stay editable and undo keeps working. Reset
	  restores the pages as loaded.
	- toolbarActions and renderPageOverlay are snippets instead of a React
	  node and a render prop; renderPageOverlay is laid out in unrotated page
	  space and gets the page's edit rotation (upstream passes 0).
	- Capture area as image (toolbar camera) captures one marquee area like
	  upstream: a PNG at scale 2 in the Captured area dialog (Copy image,
	  Download) and onCapture with upstream's CaptureAreaEvent shape
	  (pageIndex of the source file, rect as origin/size in page space).
	  The image is cut from the exported page rendered by PDF.js, so it has
	  every edit and applied redactions are black; it shows the page as the
	  editor does (edit rotation applied).
	- Selecting text with no tool active shows upstream's selection menu
	  (Copy, markup, Comment, Add link, Mark for redaction, selectionActions
	  with upstream's payload). An action's `icon` is a Svelte snippet instead
	  of a React node. Add link makes one link per selected line, undone as
	  one edit; upstream also groups them under a hidden highlight.
	- Notices show in a bar under the toolbar instead of a toast; onToast
	  receives them instead, like upstream.
	- Dark mode is parent-controlled (isDark + onIsDarkChange) per project
	  contract; the editor never renders its own dark toggle.
	- `class` and `className` are both accepted and merged.
	- Undo/redo is one history of immutable document snapshots covering every
	  edit (pages, annotations, form values, redaction marks); applied
	  redactions are never undone. Shortcuts: ⌘/Ctrl Z, ⌘/Ctrl ⇧Z, Ctrl Y,
	  ⌘/Ctrl S, ⌘/Ctrl P, =, -, 0.
	- Extra props: `onPagesChange`, `height`, `pageWidth`/`pageHeight`
	  (fallback page size when the engine cannot report sizes).
	- resolveScrollAreaViewport receives the preview's
	  data-slot="pdf-editor-scroll-area" container and returns its scrolling
	  element (by default the data-slot="scroll-area-viewport" child), which
	  getViewportElement() then returns. Upstream applies it to every panel's
	  scroll area too; here the side panels scroll on their own.
	- Stamps panel: libraries load when the panel first opens, from upstream's
	  default manifest URL (EmbedPDF default-stamps on jsDelivr, locale "en")
	  plus each `stampManifests` URL; one that fails is skipped with a console
	  warning. Stamps are rendered with PDF.js and placed as image stamps. The
	  custom library also takes stamps made from an image or from text, and
	  lives only as long as the editor (upstream's is in memory too).
	- Outline: upstream's left-panel tab is a toolbar toggle here; the outline
	  replaces the page list while it is open. Entries are read with PDF.js
	  getOutline(); a click selects the page (scrollToPage) and scrolls the
	  preview to the destination's top on unrotated pages.
	- Attachments: a toolbar toggle like Outline. Files are read with PDF.js
	  getAttachments() and download under their own names. Attach file and
	  Remove (modify contents permission) wait in the editor and are written
	  with pdf-lib on save (attachments.ts); a removed file also loses its
	  data and the FileAttachment annotations that point to it. Like
	  upstream's, they are not undoable.
	- Full screen: a toolbar button (upstream's is in the overflow menu) that
	  calls requestFullscreen() on the editor root. In full screen the body
	  fills the screen below the toolbar instead of using `height`.
	- Security: a toolbar button opens upstream's dialog (open password,
	  owner password and permissions). pdf-lib cannot encrypt, so security.ts
	  writes PDF's AES-256 standard security handler (V 5 R 6) with WebCrypto;
	  it applies to Download and onSave, not to print, extracted pages or
	  getDocumentBuffer. An encrypted file is saved encrypted again with its
	  own key and Encrypt dictionary unless Remove protection (owner only) or
	  new protection replaces it. Opened with the user password, the file's
	  permissions turn off annotate, sign, stamps, forms, redact, print, page
	  edits and Attach file/Remove until the owner password is entered in the
	  dialog (upstream's Unlock owner permissions). Upstream also refuses page
	  edits on any encrypted file; here they follow the permissions.
-->
<script lang="ts" module>
	// Shared by every editor instance so each loaded document gets a unique id.
	let documentCounter = 0;
</script>

<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import { VirtualList } from '../../virtual-list/index.js';
	import type { PdfEngine, PdfPageSize } from '../../engines/pdf/index.js';
	// Not from index.js, which loads lazily below and which tests replace with a fake engine.
	import { isPdfPasswordError } from '../../engines/pdf/pdf-engine.js';
	import PdfPage from '../pdf-viewer/PdfPage.svelte';
	import type { PdfTextMatch } from '../pdf-viewer/text-search.js';
	import type { PdfViewerPageOverlayProps } from '../pdf-viewer/types.js';
	import { exportEditorPdf } from './export-pdf.js';
	import PdfEditorSearch, { type PdfEditorSearchResults } from './PdfEditorSearch.svelte';
	import PdfEditorRibbon from './PdfEditorRibbon.svelte';
	import PdfEditorPageLayer from './PdfEditorPageLayer.svelte';
	import PdfEditorAnnotationPanel from './PdfEditorAnnotationPanel.svelte';
	import PdfEditorFormLayer from './PdfEditorFormLayer.svelte';
	import PdfEditorFormsPanel from './PdfEditorFormsPanel.svelte';
	import PdfEditorSignatureDialog from './PdfEditorSignatureDialog.svelte';
	import PdfEditorSignaturePanel from './PdfEditorSignaturePanel.svelte';
	import PdfEditorStampsPanel from './PdfEditorStampsPanel.svelte';
	import PdfEditorOutlinePanel from './PdfEditorOutlinePanel.svelte';
	import PdfEditorAttachmentsPanel from './PdfEditorAttachmentsPanel.svelte';
	import PdfEditorSecurityDialog from './PdfEditorSecurityDialog.svelte';
	import {
		PDF_EDITOR_ALL_PERMISSIONS,
		PDF_EDITOR_PERMISSIONS,
		checkOwnerPassword,
		protectPdf,
		reprotectPdf,
		restrictFeatures,
		unlockPdf,
		UnsupportedEncryptionError,
		type PdfEditorProtection,
		type PdfSourceSecurity
	} from './security.js';
	import {
		applyAttachmentEdits,
		listAttachments,
		type PdfEditorAttachmentEdits,
		type PdfEditorAttachmentItem
	} from './attachments.js';
	import type { PdfAttachment, PdfOutlineItem } from '../../engines/pdf/index.js';
	import {
		CUSTOM_STAMP_LIBRARY_ID,
		addImageStamp,
		addPdfStamp,
		addTextStamp,
		createCustomLibrary,
		libraryFromPdf,
		loadStampManifest,
		removeStamp,
		stampManifestUrls,
		type PdfEditorStampDefinition,
		type PdfEditorStampLibrary
	} from './stamps.js';
	import PdfEditorRedactionPanel from './PdfEditorRedactionPanel.svelte';
	import PdfEditorDialog from './PdfEditorDialog.svelte';
	import { createPageRasterizer } from './rasterize.js';
	import PdfEditorCaptureDialog from './PdfEditorCaptureDialog.svelte';
	import PdfEditorPrintDialog from './PdfEditorPrintDialog.svelte';
	import PdfEditorPasswordPrompt from './PdfEditorPasswordPrompt.svelte';
	import PdfEditorLinkDialog from './PdfEditorLinkDialog.svelte';
	import { parsePageRange, printPdf, type PdfEditorPrintOptions } from './print.js';
	import { CAPTURE_IMAGE_TYPE, CAPTURE_SCALE, captureArea, toCaptureRect } from './capture.js';
	import PdfEditorSelectionMenu from './PdfEditorSelectionMenu.svelte';
	import { boundingRect, caretRect, rectsIntersect, selectionPageRects, toNormalizedRect } from './geometry.js';
	import {
		DEFAULT_SIGNATURE_FONTS_URL,
		createSignatureEntry,
		loadSignatureEntries,
		readSignatureFile,
		saveSignatureEntries,
		signaturePlacementRect,
		signatureStorageKey,
		type PdfEditorSignatureKind
	} from './signatures.js';
	import { emptyFormValue, formValuesOf, readFormFields } from './form-fields.js';
	import PdfEditorFieldSettings from './PdfEditorFieldSettings.svelte';
	import {
		addField,
		addRadioOption,
		removeField as removeDesignField,
		renameField,
		setWidgetRect,
		toDesignFields,
		updateField,
		type PdfEditorDesignField,
		type PdfEditorFieldPatch
	} from './form-design.js';
	import {
		ANNOTATIONS_CHANGE_DEBOUNCE_MS,
		DEFAULT_ANNOTATION_AUTHOR,
		DEFAULT_COLOR_PRESETS,
		DEFAULT_PANEL,
		NOTE_SIZE,
		PDF_EDITOR_MODES,
		TOOL_DEFAULTS,
		availableModes,
		resolveFeatures,
		resolveMode,
		formToolSpec,
		toolSpec,
		type PdfEditorLayerShape,
		type PdfEditorPanel,
		type PdfEditorTool,
		type PdfEditorToolStyle
	} from './constants.js';
	import type {
		PdfEditorAnnotation,
		PdfEditorAnnotationEvent,
		PdfEditorAnnotationTool,
		PdfEditorFeatureFlags,
		PdfEditorFormField,
		PdfEditorFormFieldType,
		PdfEditorFormValues,
		PdfEditorFormWidget,
		PdfEditorMode,
		PdfEditorRect,
		PdfEditorRedaction,
		PdfEditorSelectionAction,
		PdfEditorSelectionPage,
		PdfEditorSelectionPayload,
		PdfEditorCaptureAreaEvent,
		PdfEditorNoticeTone,
		PdfEditorSignatureEntry,
		PdfEditorSignatureImage,
		PdfEditorScrollAreaViewportResolver,
		PdfEditorToast
	} from './types.js';
	import {
		formatZoomPercent,
		isZoomMode,
		resolveZoom,
		rotatedPageSize,
		zoomSelectOptions,
		zoomSelectValue,
		ZOOM_MODES,
		zoomStepByRange,
		type PdfViewerZoomLevel
	} from '../pdf-viewer/zoom.js';
	import {
		createEditState,
		deleteEditPages,
		getPdfFileName,
		insertEditPages,
		isContiguous,
		moveEditBlock,
		rotateEditPages,
		type EditedPdfPage,
		type PdfEditState
	} from './page-model.js';
	import { appendBlankPage, appendPdfPages, extractPdfPages, pagesFileName, type GrownSource } from './page-assembly.js';
	import {
		canRedo,
		canUndo,
		compactHistory,
		createHistory,
		mapHistory,
		pushHistory,
		redoHistory,
		replacePresent,
		undoHistory,
		type History
	} from './history.js';
	import {
		addAnnotation,
		addRedaction,
		clearRedactions,
		createAnnotation,
		createDocumentState,
		createId,
		diffAnnotations,
		pageAnnotations,
		removeAnnotations,
		removeRedaction,
		resizeAnnotation,
		sameDocumentState,
		setFormValue,
		setFormValues as withFormValues,
		translateAnnotation,
		updateAnnotation,
		visibleAnnotations,
		withAppliedRedactions,
		withPages,
		type PdfEditorAnnotationPatch,
		type PdfEditorDocumentState
	} from './document-model.js';

	export type PdfEditorZoomLevel = PdfViewerZoomLevel;

	export interface PdfEditorSaveResult {
		buffer: ArrayBuffer;
		fileName: string;
	}

	/** What renderPageOverlay receives: the page size in page space (points), the zoom, and the page's edit rotation. */
	export interface PdfEditorPageOverlayProps {
		pageNumber: number;
		pageWidth: number;
		pageHeight: number;
		scale: number;
		rotation: number;
	}

	export interface PdfEditorDocumentInfo {
		numPages: number;
		documentId: string;
		fileName: string;
	}

	export interface PdfEditorProps {
		/** A URL, or the PDF bytes as an ArrayBuffer, Uint8Array, Blob, or File. Empty renders the upload prompt. */
		src?: string | ArrayBuffer | Uint8Array | Blob;
		/** File name for downloads and the load payload (the .pdf extension is optional). */
		fileName?: string;
		/** Initial zoom: a scale, or 'fit-page' | 'fit-width' | 'automatic'. */
		defaultZoom?: PdfEditorZoomLevel;
		/** Show the toolbar. */
		showToolbar?: boolean;
		/** Show the download button. */
		showDownload?: boolean;
		/** Show the upload control. */
		showUpload?: boolean;
		/** Called once the document loads. */
		onDocumentLoadSuccess?: (info: PdfEditorDocumentInfo) => void;
		/** Called with the failure message when the document fails to load. */
		onDocumentLoadError?: (message: string) => void;
		/** Called when the selected (active) page changes. */
		onActivePageChange?: (pageNumber: number) => void;
		/** Called with the edited page list after every edit operation. */
		onPagesChange?: (pages: EditedPdfPage[]) => void;
		/** Called with the downloaded bytes and file name. */
		onSave?: (result: PdfEditorSaveResult) => void;
		/** Called with the file chosen through the upload control. */
		onPdfUpload?: (file: File) => void;
		/** Parent-controlled dark mode flag. */
		isDark?: boolean;
		/** Part of the dark-mode contract; the editor itself never toggles dark mode. */
		onIsDarkChange?: (isDark: boolean) => void;
		/** Mode the editor opens in. Defaults to 'view'. */
		defaultMode?: PdfEditorMode;
		/** Called when the editor mode changes. */
		onModeChange?: (mode: PdfEditorMode) => void;
		/** Author written into new annotations. Defaults to 'Guest'. */
		annotationAuthor?: string;
		/** Color swatches of the Properties panel. */
		colorPresets?: string[];
		/** Feature switches; every feature is on by default. */
		features?: PdfEditorFeatureFlags;
		/** Called for each annotation created, updated or deleted, undo and redo included. */
		onAnnotationEvent?: (event: PdfEditorAnnotationEvent) => void;
		/** Called with every annotation on a kept page, 400 ms after the last change. */
		onAnnotationsChange?: (annotations: PdfEditorAnnotation[]) => void;
		/** Called with every form field value (upstream's getFormValues()) after each change. */
		onFormValuesChange?: (values: PdfEditorFormValues) => void;
		/** Called after redaction marks are applied, with the marks applied (upstream passes none). */
		onRedactionsApplied?: (redactions: PdfEditorRedaction[]) => void;
		/** Keep saved signatures in localStorage; a string is a custom storage key. Defaults to true. */
		persistSignatures?: boolean | string;
		/** Extra rubber-stamp manifest URLs (upstream's EmbedPDF manifest format), after the default library. */
		stampManifests?: string[];
		/** Stylesheet for the typed-signature fonts; null loads no web fonts. */
		signatureFontsStylesheetUrl?: string | null;
		/** Receives the editor's notices instead of the built-in notice bar, like upstream. */
		onToast?: (toast: PdfEditorToast) => void;
		/** Extra actions for the text selection menu; each receives the selection in page coordinates. */
		selectionActions?: PdfEditorSelectionAction[];
		/** Called with the action id and the selection when a selectionActions entry runs. */
		onSelectionAction?: (actionId: string, payload: PdfEditorSelectionPayload) => void;
		/** Called with each area captured with Capture area as image (upstream's CaptureAreaEvent shape). */
		onCapture?: (event: PdfEditorCaptureAreaEvent) => void;
		/** Extra toolbar content, shown before Download (upstream's toolbarActions node). */
		toolbarActions?: Snippet;
		/** Content over the previewed page, laid out in unrotated page space (upstream's render prop). */
		renderPageOverlay?: Snippet<[PdfEditorPageOverlayProps]>;
		/**
		 * Finds the scrolling element inside the preview's scroll area
		 * (data-slot="pdf-editor-scroll-area"); defaults to its
		 * [data-slot="scroll-area-viewport"] child, like upstream.
		 */
		resolveScrollAreaViewport?: PdfEditorScrollAreaViewportResolver;
		/** Body height in px. */
		height?: number;
		/** Fallback page CSS width in px at zoom 1, used until real sizes are known. */
		pageWidth?: number;
		/** Fallback page CSS height in px at zoom 1, used until real sizes are known. */
		pageHeight?: number;
		class?: string;
		/** Alias of `class`, matching the React prop name. */
		className?: string;
	}

	type EditorSource =
		| { kind: 'url'; url: string; name: string }
		| { kind: 'bytes'; bytes: Uint8Array; name: string };

	const THUMBNAIL_WIDTH = 96;
	const THUMBNAIL_HEIGHT = 124;
	const ROW_HEIGHT = 160;
	const ACTIONS_HEIGHT = 64;
	const STATUS_HEIGHT = 26;
	// Upstream editor zoom presets, limits, and viewport gap.
	const ZOOM_PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
	const MIN_ZOOM = 0.1;
	const MAX_ZOOM = 8;
	const PAGE_GAP = 24;

	const uid = $props.id();

	let {
		src,
		fileName,
		defaultZoom = 'fit-width',
		showToolbar = true,
		showDownload = true,
		showUpload = true,
		onDocumentLoadSuccess,
		onDocumentLoadError,
		onActivePageChange,
		onPagesChange,
		onSave,
		onPdfUpload,
		isDark = false,
		defaultMode = 'view',
		onModeChange,
		annotationAuthor = DEFAULT_ANNOTATION_AUTHOR,
		colorPresets = [...DEFAULT_COLOR_PRESETS],
		features,
		onAnnotationEvent,
		onAnnotationsChange,
		onFormValuesChange,
		onRedactionsApplied,
		persistSignatures = true,
		stampManifests = [],
		signatureFontsStylesheetUrl = DEFAULT_SIGNATURE_FONTS_URL,
		onToast,
		toolbarActions,
		renderPageOverlay,
		resolveScrollAreaViewport = (container) =>
			container.querySelector<HTMLDivElement>('[data-slot="scroll-area-viewport"]'),
		selectionActions = [],
		onSelectionAction,
		onCapture,
		height = 600,
		pageWidth = 612,
		pageHeight = 792,
		class: classProp = '',
		className = ''
	}: PdfEditorProps = $props();

	type LoadStatus = 'empty' | 'loading' | 'ready' | 'error' | 'password';

	// security.ts decrypts the standard security handler; a file under another one
	// (public-key certificates) opens in PDF.js but cannot be saved.
	const PROTECTED_MESSAGE = "This document's encryption is not supported, so it cannot be saved or printed.";
	/** An export failure for the user: the fallback plus the cause (e.g. which form fields failed). */
	function exportFailureMessage(failure: unknown, fallback: string): string {
		if (!(failure instanceof Error) || !failure.message) return fallback;
		return failure.message === PROTECTED_MESSAGE || failure.message === fallback ? failure.message : `${fallback} ${failure.message}`;
	}

	let engine: PdfEngine | null = $state.raw(null);
	// svelte-ignore state_referenced_locally: `src` intentionally seeds the initial status only.
	let status = $state<LoadStatus>(src ? 'loading' : 'empty');
	let loadError = $state('');
	let numPages = $state(0);
	let pageSizes: PdfPageSize[] = $state.raw([]);
	let loaded = $state.raw<EditorSource | null>(null);
	// One immutable document value per step, so undo/redo covers every edit.
	let history: History<PdfEditorDocumentState> = $state.raw(createHistory(createDocumentState(0)));
	const doc = $derived(history.present);
	let selectedIndex = $state(0);
	// svelte-ignore state_referenced_locally: `defaultZoom` is intentionally uncontrolled after mount.
	let zoomLevel: PdfEditorZoomLevel = $state(defaultZoom);
	let previewWidth = $state(0);
	let previewHeight = $state(0);
	let preview: HTMLDivElement | null = $state(null);
	let previewArea: HTMLDivElement | null = $state(null);
	/** An uploaded file replaces `src` until `src` changes, like upstream. */
	let upload = $state.raw<{ file: File; forSrc: PdfEditorProps['src'] } | null>(null);
	let exporting = $state(false);
	let exportError = $state('');
	/** The password typed for the current input (upstream's retryDocument). */
	let unlock = $state.raw<{ input: unknown; password: string } | null>(null);
	let passwordIncorrect = $state(false);
	/** The loaded document needed a password that security.ts could not decrypt with. */
	let saveBlocked = $state(false);
	/** The loaded file's own encryption; the editor works on the decrypted copy. */
	let sourceSecurity = $state.raw<PdfSourceSecurity | null>(null);
	/** Upstream's Remove protection on an encrypted file: the next download is not encrypted. */
	let sourceProtectionRemoved = $state(false);
	/** What the file lets readers do; everything once the owner password is given. */
	const permissions = $derived(
		sourceSecurity && !sourceSecurity.ownerUnlocked ? sourceSecurity.permissions : PDF_EDITOR_ALL_PERMISSIONS
	);
	const canModifyContents = $derived((permissions & PDF_EDITOR_PERMISSIONS.modifyContents) !== 0);
	const canAssemble = $derived(canModifyContents || (permissions & PDF_EDITOR_PERMISSIONS.assembleDocument) !== 0);
	// Extracted pages are saved unprotected, so they need the file's copy permission.
	const canExtract = $derived((permissions & PDF_EDITOR_PERMISSIONS.copyContents) !== 0);
	let searchOpen = $state(false);

	// Like upstream, the file's permissions turn off what they forbid until the owner unlocks it.
	const resolvedFeatures = $derived(restrictFeatures(resolveFeatures(features), permissions));
	const modeSpecs = $derived(
		PDF_EDITOR_MODES.filter((spec) => availableModes(resolvedFeatures).includes(spec.id))
	);
	// svelte-ignore state_referenced_locally: `defaultMode` only seeds the mode, like upstream.
	let requestedMode: PdfEditorMode = $state(defaultMode);
	const mode = $derived(resolveMode(requestedMode, resolvedFeatures));
	let tool = $state<PdfEditorTool>('select');
	let selectedIds: string[] = $state.raw([]);
	// svelte-ignore state_referenced_locally: the first panel follows the starting mode.
	let panel: PdfEditorPanel | null = $state(DEFAULT_PANEL[resolveMode(defaultMode, resolveFeatures(features))]);
	let toolStyles: Record<PdfEditorAnnotationTool, PdfEditorToolStyle> = $state(structuredClone(TOOL_DEFAULTS));
	let searchResults: PdfEditorSearchResults = $state.raw({ matches: [], active: 0 });
	// AcroForm fields, read with pdf-lib the first time Forms mode opens.
	let sourceFormFields: PdfEditorFormField[] = $state.raw([]);
	let formFieldsStatus: 'idle' | 'loading' | 'ready' | 'error' = $state('idle');
	// Upstream's form design mode, and the field selected in it.
	let formDesign = $state(false);
	let selectedField: string | null = $state(null);
	/** The text field being typed into: its keystrokes share one undo step. */
	let typingField: string | null = null;
	/** The loaded source's bytes, fetched once for URL sources. */
	let sourceBytesCache: { url: string; bytes: Promise<Uint8Array> } | null = null;
	// Sign mode: the saved-signature library and the signature waiting to be placed.
	let signatures: PdfEditorSignatureEntry[] = $state.raw([]);
	let placement = $state<{ entryId: string; kind: PdfEditorSignatureKind } | null>(null);
	let signatureDialogOpen = $state(false);
	// Redact mode: the mark picked in the panel, and the marks waiting for confirmation (null: all).
	let activeRedactionId: string | null = $state(null);
	let redactConfirm = $state<{ ids: string[] | null } | null>(null);
	// Capture area as image: busy while rendering, then the Captured area dialog.
	let capturing = $state(false);
	let captured = $state.raw<{ pageNumber: number; blob: Blob } | null>(null);
	let printDialogOpen = $state(false);
	let securityDialogOpen = $state(false);
	// Upstream's Security dialog settings, written into the next download.
	let protection = $state.raw<PdfEditorProtection | null>(null);
	/** Id of the loaded document, for selection payloads. */
	let documentId = $state('');
	/**
	 * Bumped each time the engine loads a document, including the grown source of Insert
	 * and Append: loading cancels the engine's renders, so pages and search start again.
	 */
	let documentVersion = $state(0);
	// Upstream's text selection menu: the selected text on the previewed page and where the menu sits.
	let textSelection = $state.raw<{
		pageNumber: number;
		rects: PdfEditorRect[];
		text: string;
		at: { x: number; y: number; below: boolean };
	} | null>(null);

	const input = $derived(upload && upload.forSrc === src ? upload.file : src);
	const rootClass = $derived(
		['pdf-editor', isDark && 'dark', classProp, className].filter(Boolean).join(' ')
	);
	const canEdit = $derived(status === 'ready');
	const baseSizes: PdfPageSize[] = $derived(
		pageSizes.length === numPages
			? pageSizes
			: Array.from({ length: numPages }, () => ({ width: pageWidth, height: pageHeight }))
	);
	const zoom = $derived(
		resolveZoom(
			zoomLevel,
			{ width: previewWidth, height: previewHeight, gap: PAGE_GAP },
			baseSizes,
			MIN_ZOOM,
			MAX_ZOOM
		)
	);
	const selectedSafeIndex = $derived(
		doc.pages.length === 0 ? -1 : Math.min(selectedIndex, doc.pages.length - 1)
	);
	const activePage = $derived(selectedSafeIndex < 0 ? 0 : selectedSafeIndex + 1);
	// Upstream's multi-page selection (Shift for a range, Ctrl/Cmd to toggle). Empty means just the active page.
	let pageSelection: number[] = $state.raw([]);
	const selectedIndices = $derived.by(() => {
		const explicit = pageSelection.filter((index) => index < doc.pages.length);
		if (explicit.length) return explicit;
		return selectedSafeIndex < 0 ? [] : [selectedSafeIndex];
	});
	/** Insert, append or extract is running; upstream shows it as the busy label. */
	let assembling: string | null = $state(null);
	let appendInput: HTMLInputElement | null = $state(null);
	const selectedPage = $derived(
		selectedSafeIndex < 0 ? null : doc.pages[selectedSafeIndex]
	);

	const sourceOrder = $derived(doc.pages.map((page) => page.sourcePage));
	const editable = $derived(canEdit && (mode === 'annotate' || mode === 'sign'));
	// The fields after form design, or the source's own.
	const formFields: PdfEditorDesignField[] = $derived(doc.fields ?? sourceFormFields);
	// Creating or changing fields needs both the modify contents and the modify annotations permission (PDF bits 4 and 6).
	const canDesignForms = $derived.by(
		() =>
			canEdit &&
			resolvedFeatures.forms &&
			formFieldsStatus === 'ready' &&
			canModifyContents &&
			(permissions & PDF_EDITOR_PERMISSIONS.modifyAnnotations) !== 0
	);
	const designing = $derived(mode === 'forms' && formDesign && canDesignForms);
	const designField = $derived(designing ? formFields.find((field) => field.name === selectedField) : undefined);
	const visible = $derived(visibleAnnotations(doc));
	// Annotations in edited page order, for the Comments panel.
	const orderedAnnotations = $derived(
		visible
			.filter((item) => !item.inReplyTo)
			.sort((a, b) => sourceOrder.indexOf(a.pageNumber) - sourceOrder.indexOf(b.pageNumber))
	);
	const selection = $derived(selectedIds.filter((id) => visible.some((item) => item.id === id)));
	// Replies are listed under their comment, not drawn on the page.
	const previewAnnotations = $derived(
		selectedPage ? pageAnnotations(doc, selectedPage.sourcePage).filter((item) => !item.inReplyTo) : []
	);
	// Pending marks on kept pages, and what the previewed page shows of them and of applied ones.
	const pendingMarks = $derived(doc.redactions.filter((mark) => sourceOrder.includes(mark.pageNumber)));
	const previewMarks = $derived(
		selectedPage ? doc.redactions.filter((mark) => mark.pageNumber === selectedPage.sourcePage) : []
	);
	const previewRedacted = $derived(selectedPage ? redactedRectsOf(selectedPage.sourcePage) : []);
	const activeAnnotationTool = $derived(annotationToolOf(tool));
	const activeToolStyle = $derived(activeAnnotationTool ? toolStyles[activeAnnotationTool] : null);
	const sidePanel = $derived.by(() => {
		if (!canEdit || !panel) return null;
		const allowed: Record<PdfEditorMode, PdfEditorPanel[]> = {
			view: [],
			annotate: [
				'properties',
				...(resolvedFeatures.comments ? (['comments'] as const) : []),
				...(resolvedFeatures.stamps ? (['stamps'] as const) : [])
			],
			sign: ['signatures'],
			forms: ['forms'],
			redact: ['redactions']
		};
		return allowed[mode].includes(panel) ? panel : null;
	});

	const signatureKey = $derived(signatureStorageKey(persistSignatures));
	// A placement only lasts while the signature tool is active.
	const activePlacement = $derived(tool === 'signature' ? placement : null);

	// Load the saved signatures for the storage key (client only).
	$effect(() => {
		const key = signatureKey;
		if (!key || typeof localStorage === 'undefined') return;
		signatures = loadSignatureEntries(localStorage, key);
	});

	function setSignatures(next: PdfEditorSignatureEntry[]): void {
		signatures = next;
		if (signatureKey && typeof localStorage !== 'undefined') saveSignatureEntries(localStorage, signatureKey, next);
	}

	function saveSignature(
		signature: PdfEditorSignatureImage,
		initials: PdfEditorSignatureImage | undefined,
		drawn: PdfEditorSignatureKind
	): void {
		setSignatures([...signatures, createSignatureEntry(signature, initials)]);
		signatureDialogOpen = false;
		// A signature field asked for this signature: it goes there.
		const target = pendingSignatureField;
		pendingSignatureField = null;
		if (target) {
			placeInField(signature, target.pageNumber, target.rect);
			return;
		}
		panel = 'signatures';
		notify(drawn === 'signature' ? 'Signature saved.' : 'Initials saved.', 'success');
	}

	function deleteSignature(entryId: string): void {
		setSignatures(signatures.filter((entry) => entry.id !== entryId));
		if (placement?.entryId === entryId) {
			placement = null;
			if (tool === 'signature') tool = 'select';
		}
	}

	/** Upstream's togglePlacement: the next click on the page places this signature. */
	function togglePlacement(entryId: string, kind: PdfEditorSignatureKind): void {
		if (activePlacement?.entryId === entryId && activePlacement.kind === kind) {
			placement = null;
			tool = 'select';
			return;
		}
		placement = { entryId, kind };
		tool = 'signature';
		selectedIds = [];
	}

	/** Place the pending signature centred on a page point. */
	function placeSignature(point: { x: number; y: number }, pageNumber: number, pageSize: { width: number; height: number }): void {
		const current = activePlacement;
		const entry = current && signatures.find((item) => item.id === current.entryId);
		const image = entry && current ? (current.kind === 'initials' ? entry.initials : entry.signature) : undefined;
		if (!current || !image) return;
		const annotation = createAnnotation({
			tool: current.kind,
			pageNumber,
			rect: signaturePlacementRect(image, point, current.kind, pageSize),
			color: '#000000',
			author: annotationAuthor,
			imageDataUrl: image.dataUrl
		});
		commit(addAnnotation(doc, annotation));
		selectedIds = [annotation.id];
		placement = null;
		tool = 'select';
	}

	/** Upstream's Date tool: a text box with today's date. */
	function placeDate(point: { x: number; y: number }, pageNumber: number, pageSize: { width: number; height: number }): void {
		const style = toolStyles.freeText;
		const text = new Date().toLocaleDateString();
		const rect = clampToPage(
			{
				x: point.x,
				y: point.y,
				width: Math.ceil(text.length * style.fontSize * 0.6 + 8),
				height: Math.ceil(style.fontSize * 1.25 + 8)
			},
			pageSize
		);
		const annotation = createAnnotation({
			tool: 'freeText',
			pageNumber,
			rect,
			color: style.color,
			opacity: style.opacity,
			author: annotationAuthor,
			contents: text,
			fontSize: style.fontSize
		});
		commit(addAnnotation(doc, annotation));
		selectedIds = [annotation.id];
		tool = 'select';
	}

	/** The annotation a ribbon tool creates, if any. */
	function annotationToolOf(value: PdfEditorTool): PdfEditorAnnotationTool | null {
		if (value === 'date') return 'freeText';
		return toolSpec(value)?.id ?? null;
	}

	export function setMode(next: PdfEditorMode): void {
		if (next === mode) return;
		requestedMode = next;
		textSelection = null;
		tool = 'select';
		selectedIds = [];
		// Like upstream, leaving Forms mode leaves design mode.
		formDesign = false;
		selectedField = null;
		panel = DEFAULT_PANEL[next];
		onModeChange?.(next);
	}

	/** Upstream's Fill/Design switch. */
	function setFormDesign(next: boolean): void {
		formDesign = next && canDesignForms;
		selectedField = null;
		if (formToolSpec(tool) || !formDesign) tool = 'select';
	}

	/** The design list to edit: the current fields, linked to the source on the first edit. */
	function designList(): PdfEditorDesignField[] {
		return doc.fields ?? toDesignFields(sourceFormFields);
	}

	/** A form tool finished on the page: a new field, or another button of the selected radio group. */
	function addDesignedField(type: PdfEditorFormFieldType, pageNumber: number, rect: PdfEditorRect): void {
		const fields = designList();
		const group = fields.find((field) => field.name === selectedField && field.type === 'radio');
		if (type === 'radio' && group) {
			commit({ ...doc, fields: addRadioOption(fields, group.name, pageNumber, rect) });
			return;
		}
		const added = addField(fields, type, pageNumber, rect);
		commit({ ...doc, fields: added.fields });
		selectedField = added.field.name;
		tool = 'select';
	}

	function renameDesignedField(from: string, to: string): string | null {
		const result = renameField(designList(), doc.formValues, from, to);
		if ('error' in result) return result.error;
		if (result.fields !== doc.fields) commit({ ...doc, fields: result.fields, formValues: result.values });
		selectedField = to.trim();
		return null;
	}

	function updateDesignedField(name: string, patch: PdfEditorFieldPatch): void {
		const fields = designList();
		const next = updateField(fields, name, patch);
		if (next !== fields) commit({ ...doc, fields: next });
	}

	function deleteDesignedField(name: string): void {
		const fields = designList();
		const next = removeDesignField(fields, name);
		if (next === fields) return;
		const { [name]: _removed, ...formValues } = doc.formValues;
		commit({ ...doc, fields: next, formValues });
		if (selectedField === name) selectedField = null;
	}

	function moveDesignedWidget(name: string, index: number, rect: PdfEditorRect): void {
		commit({ ...doc, fields: setWidgetRect(designList(), name, index, rect) });
	}

	/**
	 * A signature field in Fill mode: the first saved signature, fitted into
	 * the field, or the Create signature dialog when none is saved yet.
	 */
	let pendingSignatureField: { pageNumber: number; rect: PdfEditorRect } | null = null;

	function signField(widget: PdfEditorFormWidget): void {
		const image = signatures[0]?.signature;
		if (!image) {
			pendingSignatureField = { pageNumber: widget.pageNumber, rect: widget.rect };
			signatureDialogOpen = true;
			return;
		}
		placeInField(image, widget.pageNumber, widget.rect);
	}

	function placeInField(image: PdfEditorSignatureImage, pageNumber: number, box: PdfEditorRect): void {
		const fit = Math.min(box.width / image.width, box.height / image.height);
		const width = image.width * fit;
		const height = image.height * fit;
		const annotation = createAnnotation({
			tool: 'signature',
			pageNumber,
			rect: { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height },
			color: '#000000',
			author: annotationAuthor,
			imageDataUrl: image.dataUrl
		});
		commit(addAnnotation(doc, annotation));
		notify('Signature added.', 'success');
	}

	function togglePanel(next: PdfEditorPanel): void {
		panel = panel === next ? null : next;
	}

	const STROKED_TOOLS = new Set<PdfEditorAnnotationTool>(['ink', 'inkHighlighter', 'square', 'circle', 'line', 'lineArrow', 'polyline', 'polygon']);
	const MARKUP_TOOLS = new Set<PdfEditorAnnotationTool>(['highlight', 'underline', 'strikeout', 'squiggly', 'insertText', 'replaceText']);

	// Image stamps: the page point waiting for an image file.
	let pendingStamp: { pageNumber: number; point: { x: number; y: number }; pageSize: { width: number; height: number } } | null =
		null;
	let stampInput: HTMLInputElement | null = $state(null);
	/** A link area (or text selection) waiting for its target in the Add link dialog. */
	let linkDraft = $state.raw<{ pageNumber: number; rect: PdfEditorRect; rects?: PdfEditorRect[] } | null>(null);
	const STAMP_MAX = 200;

	/** Upstream's Image tool: the chosen PNG or JPEG is placed centred on the clicked point. */
	async function placeStamp(file: File): Promise<void> {
		const target = pendingStamp;
		const placedOn = documentId;
		pendingStamp = null;
		if (!target) return;
		if (!/^image\/(png|jpe?g)$/i.test(file.type)) {
			notify('Choose a PNG or JPEG image.', 'error');
			return;
		}
		let natural: { dataUrl: string; width: number; height: number };
		try {
			natural = await readSignatureFile(file);
		} catch {
			notify('The image could not be read.', 'error');
			return;
		}
		// Another document loaded while the image was read: the click was on the old one.
		if (documentId !== placedOn || !loaded) return;
		const dataUrl = natural.dataUrl;
		const fit = Math.min(1, STAMP_MAX / natural.width, STAMP_MAX / natural.height);
		const width = Math.max(8, natural.width * fit);
		const height = Math.max(8, natural.height * fit);
		const annotation = createAnnotation({
			tool: 'stamp',
			pageNumber: target.pageNumber,
			rect: clampToPage({ x: target.point.x - width / 2, y: target.point.y - height / 2, width, height }, target.pageSize),
			color: '#000000',
			author: annotationAuthor,
			imageDataUrl: dataUrl
		});
		commit(addAnnotation(doc, annotation));
		selectedIds = [annotation.id];
		tool = 'select';
	}

	// Rubber stamps (upstream's Stamps panel): libraries, their thumbnails, and the stamp being placed.
	let stampLibraries = $state.raw<PdfEditorStampLibrary[]>([createCustomLibrary()]);
	let stampThumbnails = $state.raw<Record<string, string>>({});
	let stampsLoading = $state(false);
	let stampsRequested = false;
	let stampsBusy = $state(false);
	let rubberStamp = $state.raw<{ libraryId: string; stampId: string } | null>(null);
	const activeRubberStamp = $derived(tool === 'rubberStamp' ? rubberStamp : null);
	const STAMP_THUMBNAIL_WIDTH = 120;
	// One PDF.js engine renders every library; calls run one at a time because it holds one document.
	let stampRasterizer: ReturnType<typeof createPageRasterizer> | null = null;
	let stampQueue: Promise<unknown> = Promise.resolve();

	function renderStampPage(library: PdfEditorStampLibrary, pageIndex: number, scale: number): Promise<string> {
		stampRasterizer ??= createPageRasterizer({
			createEngine: async () => (await import('../../engines/pdf/index.js')).createPdfEngine()
		});
		const rasterizer = stampRasterizer;
		const run = stampQueue.then(() => rasterizer.rasterize(library.pdf, pageIndex + 1, { rotation: 0, scale }));
		stampQueue = run.catch(() => {});
		return run.then((png) => `data:image/png;base64,${bytesToBase64(png)}`);
	}

	function bytesToBase64(bytes: Uint8Array): string {
		let binary = '';
		for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
		return btoa(binary);
	}

	$effect(() => () => void stampRasterizer?.dispose());

	// Load the manifests the first time the panel opens, like upstream's plugin start-up.
	$effect(() => {
		if (sidePanel !== 'stamps' || stampsRequested) return;
		stampsRequested = true;
		stampsLoading = true;
		void Promise.allSettled(stampManifestUrls(stampManifests).map((url) => loadStampManifest(url))).then((results) => {
			const loadedLibraries: PdfEditorStampLibrary[] = [];
			for (const result of results) {
				if (result.status === 'fulfilled') loadedLibraries.push(result.value);
				else console.warn(result.reason);
			}
			stampLibraries = [...stampLibraries, ...loadedLibraries];
			stampsLoading = false;
		});
	});

	// Render a thumbnail for each stamp that has none yet.
	$effect(() => {
		if (sidePanel !== 'stamps') return;
		for (const library of stampLibraries) {
			for (const stamp of library.stamps) {
				const key = `${library.id}/${stamp.id}`;
				if (key in untrack(() => stampThumbnails)) continue;
				const width = library.sizes[stamp.pageIndex]?.width || STAMP_THUMBNAIL_WIDTH;
				stampThumbnails = { ...stampThumbnails, [key]: '' };
				renderStampPage(library, stamp.pageIndex, STAMP_THUMBNAIL_WIDTH / width).then(
					(url) => (stampThumbnails = { ...stampThumbnails, [key]: url }),
					(error) => console.warn(error)
				);
			}
		}
	});

	/** Upstream's stamp click: the next click on the page places it; clicking it again cancels. */
	function toggleRubberStamp(libraryId: string, stamp: PdfEditorStampDefinition): void {
		if (activeRubberStamp?.libraryId === libraryId && activeRubberStamp.stampId === stamp.id) {
			rubberStamp = null;
			tool = 'select';
			return;
		}
		rubberStamp = { libraryId, stampId: stamp.id };
		tool = 'rubberStamp';
		selectedIds = [];
	}

	/** Place the chosen stamp centred on a page point, at its size in points (at most 200). */
	async function placeRubberStamp(
		point: { x: number; y: number },
		pageNumber: number,
		pageSize: { width: number; height: number }
	): Promise<void> {
		const current = activeRubberStamp;
		const placedOn = documentId;
		rubberStamp = null;
		tool = 'select';
		const library = current && stampLibraries.find((item) => item.id === current.libraryId);
		const stamp = library?.stamps.find((item) => item.id === current?.stampId);
		if (!library || !stamp) return;
		const natural = library.sizes[stamp.pageIndex] ?? { width: 160, height: 60 };
		const fit = Math.min(1, STAMP_MAX / natural.width, STAMP_MAX / natural.height);
		const width = natural.width * fit;
		const height = natural.height * fit;
		let image: string;
		try {
			image = await renderStampPage(library, stamp.pageIndex, CAPTURE_SCALE * fit);
		} catch {
			notify('The stamp could not be placed.', 'error');
			return;
		}
		// Another document loaded while the stamp rendered: the click was on the old one.
		if (documentId !== placedOn || !loaded) return;
		const annotation = createAnnotation({
			tool: 'stamp',
			pageNumber,
			rect: clampToPage({ x: point.x - width / 2, y: point.y - height / 2, width, height }, pageSize),
			color: '#000000',
			author: annotationAuthor,
			contents: stamp.subject,
			imageDataUrl: image
		});
		commit(addAnnotation(doc, annotation));
		selectedIds = [annotation.id];
	}

	/** Run a library change, replacing the library; resolves to its id for the panel to show. */
	async function changeStampLibrary(
		work: () => Promise<PdfEditorStampLibrary>,
		success: string | ((library: PdfEditorStampLibrary) => string),
		failure: string
	): Promise<string | null> {
		stampsBusy = true;
		try {
			const next = await work();
			const exists = stampLibraries.some((item) => item.id === next.id);
			stampLibraries = exists
				? stampLibraries.map((item) => (item.id === next.id ? next : item))
				: [...stampLibraries, next];
			notify(typeof success === 'string' ? success : success(next), 'success');
			return next.id;
		} catch {
			notify(failure, 'error');
			return null;
		} finally {
			stampsBusy = false;
		}
	}

	const customStampLibrary = () =>
		stampLibraries.find((item) => item.id === CUSTOM_STAMP_LIBRARY_ID) ?? createCustomLibrary();
	const SAVED_STAMP = 'Stamp saved to your custom library.';

	function importStampLibrary(file: File): Promise<string | null> {
		const name = file.name.replace(/\.pdf$/i, '') || 'Imported stamps';
		return changeStampLibrary(
			async () => libraryFromPdf(name, new Uint8Array(await file.arrayBuffer())),
			(library) => `Imported ${library.stamps.length} stamp${library.stamps.length === 1 ? '' : 's'}.`,
			'The file could not be read as a PDF.'
		);
	}

	function exportStampLibraries(ids: string[]): void {
		try {
			for (const library of stampLibraries.filter((item) => ids.includes(item.id))) {
				saveBlob(new Blob([library.pdf as BlobPart], { type: 'application/pdf' }), `${library.name}.pdf`);
			}
		} catch {
			notify('The library could not be exported.', 'error');
		}
	}

	async function removeRubberStamp(libraryId: string, stampId: string): Promise<void> {
		const library = stampLibraries.find((item) => item.id === libraryId);
		if (!library || library.readonly) return;
		if (rubberStamp?.libraryId === libraryId && rubberStamp.stampId === stampId) {
			rubberStamp = null;
			if (tool === 'rubberStamp') tool = 'select';
		}
		await changeStampLibrary(() => removeStamp(library, stampId), 'Stamp removed.', 'The stamp could not be removed.');
	}

	function createImageStamp(file: File): Promise<string | null> {
		if (!/^image\/(png|jpe?g)$/i.test(file.type)) {
			notify('Choose a PNG or JPEG image.', 'error');
			return Promise.resolve(null);
		}
		return changeStampLibrary(
			async () => addImageStamp(customStampLibrary(), new Uint8Array(await file.arrayBuffer()), file.type),
			SAVED_STAMP,
			'The image could not be read.'
		);
	}

	function createTextStamp(text: string): Promise<string | null> {
		return changeStampLibrary(() => addTextStamp(customStampLibrary(), text, '#b91c1c'), SAVED_STAMP, 'The stamp could not be saved.');
	}

	/** Upstream's Save selection as stamp: the selected annotation alone, cropped to its box. */
	function createSelectionStamp(): Promise<string | null> {
		const annotation = visible.find((item) => item.id === selection[0]);
		if (!annotation) return Promise.resolve(null);
		const size = baseSizes[annotation.pageNumber - 1] ?? { width: pageWidth, height: pageHeight };
		return changeStampLibrary(
			async () => {
				const { PDFDocument } = await import('pdf-lib');
				const blank = await PDFDocument.create();
				blank.addPage([size.width, size.height]);
				const only = {
					...createDocumentState(1),
					annotations: [{ ...annotation, pageNumber: 1, inReplyTo: undefined }]
				};
				const bytes = await exportEditorPdf(await blank.save(), only);
				return addPdfStamp(customStampLibrary(), bytes, annotation.rect);
			},
			SAVED_STAMP,
			'The stamp could not be saved.'
		);
	}

	// Upstream's left panel tabs: the page list, the bookmark outline, or the attachments.
	let leftPanel = $state<'pages' | 'outline' | 'attachments'>('pages');
	let outline = $state.raw<PdfOutlineItem[] | null>(null);

	function toggleLeftPanel(next: 'outline' | 'attachments'): void {
		leftPanel = leftPanel === next ? 'pages' : next;
	}

	let attachments = $state.raw<PdfAttachment[] | null>(null);
	let attachmentsError = $state('');
	// Upstream's Attach file and Remove, written on save. Like upstream's, they are not undoable.
	let attachmentEdits = $state.raw<PdfEditorAttachmentEdits>({ added: [], removed: [] });
	let attachmentCounter = 0;
	const attachmentItems = $derived(attachments && listAttachments(attachments, attachmentEdits));

	// Read the outline or attachments each time their panel opens on a loaded document, like upstream's panel mount.
	$effect(() => {
		const current = engine;
		const shown = leftPanel;
		void loaded;
		if (shown === 'pages' || !current || status !== 'ready') return;
		let cancelled = false;
		if (shown === 'outline') {
			outline = null;
			(current.getOutline?.() ?? Promise.resolve([])).then(
				(items) => !cancelled && (outline = items),
				() => !cancelled && (outline = [])
			);
		} else {
			attachments = null;
			attachmentsError = '';
			(current.getAttachments?.() ?? Promise.resolve([])).then(
				(items) => !cancelled && (attachments = items),
				(failure: unknown) => {
					if (cancelled) return;
					console.warn('pdf-editor: could not read the attachments.', failure);
					attachments = [];
					attachmentsError = 'The attachments could not be read.';
				}
			);
		}
		return () => {
			cancelled = true;
		};
	});

	/** Upstream's attachment download: the embedded file's bytes under its own name. */
	async function downloadAttachment(item: PdfEditorAttachmentItem): Promise<void> {
		try {
			const added = attachmentEdits.added.find((file) => file.id === item.id);
			const bytes = added ? added.data : await engine!.getAttachmentContent!(item.id);
			saveBlob(new Blob([bytes as BlobPart], { type: item.mimeType || 'application/octet-stream' }), item.name);
		} catch {
			notify('The attachment could not be downloaded.', 'error');
		}
	}

	async function attachFile(file: File): Promise<void> {
		const attachedTo = documentId;
		let data: Uint8Array;
		try {
			data = new Uint8Array(await file.arrayBuffer());
		} catch {
			if (documentId === attachedTo && loaded) notify('The file could not be read.', 'error');
			return;
		}
		// Another document loaded while the file was read: it was attached to the old one.
		if (documentId !== attachedTo || !loaded) return;
		attachmentCounter += 1;
		const added = {
			id: `pdf-editor-added-attachment-${attachmentCounter}`,
			name: file.name,
			description: '',
			mimeType: file.type || 'application/octet-stream',
			data
		};
		attachmentEdits = { ...attachmentEdits, added: [...attachmentEdits.added, added] };
		notify('Attachment added.', 'success');
	}

	function removeAttachment(item: PdfEditorAttachmentItem): void {
		const { added, removed } = attachmentEdits;
		attachmentEdits = added.some((file) => file.id === item.id)
			? { added: added.filter((file) => file.id !== item.id), removed }
			: { added, removed: [...removed, item.id] };
		notify('Attachment removed.', 'success');
	}

	// Upstream's full screen toggle, with the Fullscreen API on the editor root.
	let editorRoot: HTMLDivElement | null = $state(null);
	let isFullscreen = $state(false);
	let fullscreenHeight = $state<number | null>(null);
	// In full screen the body fills the screen below the toolbar instead of the `height` prop.
	const bodyHeight = $derived(fullscreenHeight ?? height);

	function measureFullscreen(): void {
		const body = editorRoot?.querySelector<HTMLElement>('.pdf-editor-body');
		fullscreenHeight = isFullscreen && body ? Math.max(200, window.innerHeight - body.getBoundingClientRect().top) : null;
	}

	$effect(() => {
		const sync = () => {
			isFullscreen = Boolean(editorRoot) && document.fullscreenElement === editorRoot;
			measureFullscreen();
		};
		document.addEventListener('fullscreenchange', sync);
		window.addEventListener('resize', measureFullscreen);
		return () => {
			document.removeEventListener('fullscreenchange', sync);
			window.removeEventListener('resize', measureFullscreen);
		};
	});

	async function toggleFullscreen(): Promise<void> {
		try {
			if (isFullscreen) await document.exitFullscreen();
			else await editorRoot?.requestFullscreen();
		} catch {
			notify('Full screen is not available.', 'error');
		}
	}

	/** Upstream's bookmark navigation: a web address opens; a page is selected and scrolled to the destination's top. */
	function goToBookmark(item: PdfOutlineItem): void {
		if (item.url) {
			window.open(item.url, '_blank', 'noopener');
			return;
		}
		const index = doc.pages.findIndex((page) => page.sourcePage === item.pageNumber);
		if (index < 0) return;
		scrollToPage(index + 1);
		const page = doc.pages[index]!;
		const top = item.top;
		if (top === null || page.rotation !== 0) return;
		const sourceHeight = (baseSizes[page.sourcePage - 1] ?? { height: pageHeight }).height;
		void tick().then(() => preview?.scrollTo?.({ top: Math.max(0, (sourceHeight - top) * zoom) }));
	}

	/** Save the link area from the Add link dialog: a web address or a page in the edited order. */
	function saveLink(target: { uri: string } | { page: number }): void {
		const draft = linkDraft;
		linkDraft = null;
		if (!draft) return;
		const destination =
			'uri' in target ? { uri: target.uri } : { targetPage: doc.pages[target.page - 1]?.sourcePage };
		const links = (draft.rects ?? [draft.rect]).map((rect) =>
			createAnnotation({
				tool: 'link',
				pageNumber: draft.pageNumber,
				rect,
				color: toolStyles.link.color,
				author: annotationAuthor,
				...destination
			})
		);
		// One commit, so one undo removes a link over several lines.
		commit(links.reduce((next, link) => addAnnotation(next, link), doc));
		if (draft.rects) {
			notify('Link added.', 'success');
		} else {
			selectedIds = [links[0]!.id];
			tool = 'select';
		}
	}

	/** Upstream's comment reply: a reply annotation on the comment's page, listed under it. */
	function replyTo(parentId: string, contents: string): void {
		const parent = doc.annotations.find((item) => item.id === parentId);
		if (!parent || !contents.trim()) return;
		commit(
			addAnnotation(
				doc,
				createAnnotation({
					tool: 'textComment',
					pageNumber: parent.pageNumber,
					rect: parent.rect,
					color: parent.color,
					author: annotationAuthor,
					contents: contents.trim(),
					inReplyTo: parent.id
				})
			)
		);
	}

	/** Keep a new box on the page. */
	function clampToPage(rect: PdfEditorRect, size: { width: number; height: number }): PdfEditorRect {
		return {
			...rect,
			x: Math.min(Math.max(rect.x, 0), Math.max(0, size.width - rect.width)),
			y: Math.min(Math.max(rect.y, 0), Math.max(0, size.height - rect.height))
		};
	}

	/** Turn what a tool made on the page into a document change. */
	function handleShape(shape: PdfEditorLayerShape): void {
		const page = selectedPage;
		if (!page) return;
		const pageSize = baseSizes[page.sourcePage - 1] ?? { width: pageWidth, height: pageHeight };
		if (shape.tool === 'redactText' || shape.tool === 'redactArea') {
			markRedaction(shape, page.sourcePage);
			return;
		}
		if (shape.tool === 'capture') {
			void captureRect(shape.rect);
			return;
		}
		if (shape.tool === 'signature') {
			placeSignature(shape.rect, page.sourcePage, pageSize);
			return;
		}
		if (shape.tool === 'date') {
			placeDate(shape.rect, page.sourcePage, pageSize);
			return;
		}
		if (shape.tool === 'rubberStamp') {
			void placeRubberStamp(shape.rect, page.sourcePage, pageSize);
			return;
		}
		const formTool = formToolSpec(shape.tool);
		if (formTool) {
			if (designing) addDesignedField(formTool.type, page.sourcePage, clampToPage(shape.rect, pageSize));
			return;
		}
		const annotationTool = annotationToolOf(shape.tool);
		if (!annotationTool) return;
		if (annotationTool === 'stamp') {
			pendingStamp = { pageNumber: page.sourcePage, point: { x: shape.rect.x, y: shape.rect.y }, pageSize };
			stampInput?.click();
			return;
		}
		if (annotationTool === 'link') {
			linkDraft = { pageNumber: page.sourcePage, rect: shape.rect };
			return;
		}
		const style = toolStyles[annotationTool];
		let rect = shape.rect;
		let contents = '';
		if (annotationTool === 'insertText') {
			rect = caretRect(shape.rects?.length ? shape.rects : [shape.rect]);
		} else if (annotationTool === 'textComment') {
			rect = clampToPage({ x: rect.x - NOTE_SIZE.width / 2, y: rect.y - NOTE_SIZE.height / 2, ...NOTE_SIZE }, pageSize);
		} else if (annotationTool === 'freeText') {
			contents = shape.text ?? '';
		}
		const annotation = createAnnotation({
			tool: annotationTool,
			pageNumber: page.sourcePage,
			rect,
			color: style.color,
			opacity: style.opacity,
			author: annotationAuthor,
			contents,
			strokeWidth: STROKED_TOOLS.has(annotationTool) ? style.strokeWidth : undefined,
			fontSize: annotationTool === 'freeText' ? style.fontSize : undefined,
			rects: annotationTool === 'insertText' ? undefined : shape.rects,
			paths: shape.paths,
			points: shape.points,
			vertices: shape.vertices,
			text: MARKUP_TOOLS.has(annotationTool) ? shape.text : undefined
		});
		commit(addAnnotation(doc, annotation));
		selectedIds = [annotation.id];
		if (annotationTool === 'textComment' && resolvedFeatures.comments) panel = 'comments';
	}

	/** A pending mark from the Mark text or Mark area tool: editable and undoable until applied. */
	function markRedaction(shape: PdfEditorLayerShape, pageNumber: number): void {
		const mark: PdfEditorRedaction = {
			id: createId('redaction'),
			kind: shape.tool === 'redactText' ? 'text' : 'area',
			pageNumber,
			rect: shape.rect,
			rects: shape.rects?.length ? shape.rects : [shape.rect],
			...(shape.tool === 'redactText' && shape.text ? { text: shape.text } : {})
		};
		commit(addRedaction(doc, mark));
		activeRedactionId = mark.id;
	}

	/** Content under an applied redaction is gone: search and the form layer skip it. */
	function isRedacted(pageNumber: number, rect: PdfEditorRect): boolean {
		return doc.appliedRedactions.some(
			(mark) => mark.pageNumber === pageNumber && mark.rects.some((box) => rectsIntersect(box, rect))
		);
	}

	/** Room the selection menu needs above the selection, in px. */
	const MENU_ROOM = 48;

	/** Read the browser's text selection on the previewed page when a press ends. */
	function readTextSelection(): void {
		const page = selectedPage;
		const root = preview;
		const selection = window.getSelection();
		if (!page || !root || !selection || selection.rangeCount === 0 || selection.isCollapsed) {
			textSelection = null;
			return;
		}
		if (!root.contains(selection.getRangeAt(0).commonAncestorContainer)) return;
		const layer = root.querySelector<HTMLElement>('[data-testid="pdf-editor-page-layer"]');
		if (!layer) return;
		const clientRects: { left: number; top: number; right: number; bottom: number }[] = [];
		for (let index = 0; index < selection.rangeCount; index += 1) {
			clientRects.push(...Array.from(selection.getRangeAt(index).getClientRects()));
		}
		const pageSize = baseSizes[page.sourcePage - 1] ?? { width: pageWidth, height: pageHeight };
		const rects = selectionPageRects(clientRects, layer.getBoundingClientRect(), zoom, page.rotation, pageSize);
		const text = selection.toString().trim();
		if (!rects.length || !text) {
			textSelection = null;
			return;
		}
		const body = (root.closest('.pdf-editor-body') ?? root).getBoundingClientRect();
		const left = Math.min(...clientRects.map((rect) => rect.left));
		const right = Math.max(...clientRects.map((rect) => rect.right));
		const top = Math.min(...clientRects.map((rect) => rect.top));
		const bottom = Math.max(...clientRects.map((rect) => rect.bottom));
		const below = top - body.top < MENU_ROOM;
		textSelection = {
			pageNumber: page.sourcePage,
			rects,
			text,
			at: { x: (left + right) / 2 - body.left, y: (below ? bottom : top) - body.top, below }
		};
	}

	$effect(() => {
		if (tool !== 'select' || !canEdit) return;
		const onPointerUp = () => readTextSelection();
		const onPointerDown = (event: PointerEvent) => {
			if (event.target instanceof Element && event.target.closest('.pdf-editor-selection-menu')) return;
			textSelection = null;
		};
		document.addEventListener('pointerup', onPointerUp);
		document.addEventListener('pointerdown', onPointerDown);
		return () => {
			document.removeEventListener('pointerup', onPointerUp);
			document.removeEventListener('pointerdown', onPointerDown);
		};
	});

	function closeTextSelection(clear: boolean): void {
		if (clear) window.getSelection()?.removeAllRanges();
		textSelection = null;
	}

	/** Upstream's selection payload: page coordinates, normalized ones, and the text. */
	function selectionPayload(selected: NonNullable<typeof textSelection>): PdfEditorSelectionPayload {
		const pageSize = baseSizes[selected.pageNumber - 1] ?? { width: pageWidth, height: pageHeight };
		const rect = boundingRect(selected.rects);
		const page: PdfEditorSelectionPage = {
			pageIndex: selected.pageNumber - 1,
			pageNumber: selected.pageNumber,
			pageSize: { width: pageSize.width, height: pageSize.height },
			rect,
			rects: selected.rects,
			normalizedRect: toNormalizedRect(rect, pageSize),
			normalizedRects: selected.rects.map((item) => toNormalizedRect(item, pageSize))
		};
		return { ...page, documentId, text: selected.text, pages: [page] };
	}

	function runSelectionAction(action: PdfEditorSelectionAction): void {
		const selected = textSelection;
		if (!selected) return;
		const payload = selectionPayload(selected);
		action.onSelect?.(payload);
		onSelectionAction?.(action.id, payload);
		closeTextSelection(!action.keepSelection);
	}

	async function copySelection(): Promise<void> {
		const selected = textSelection;
		if (!selected) return;
		closeTextSelection(true);
		try {
			await navigator.clipboard.writeText(selected.text);
		} catch {
			notify('The text could not be copied.', 'error');
		}
	}

	/** Highlight, underline or strike out the selection; Comment also opens the Comments panel. */
	function markupSelection(markup: 'highlight' | 'underline' | 'strikeout', comment = false): void {
		const selected = textSelection;
		if (!selected) return;
		closeTextSelection(true);
		if (comment) setMode('annotate');
		handleShape({ tool: markup, rect: boundingRect(selected.rects), rects: selected.rects, text: selected.text });
		if (comment) panel = 'comments';
	}

	/** Upstream's Add link on a text selection: the dialog, then one link per selected line. */
	function linkSelection(): void {
		const selected = textSelection;
		if (!selected) return;
		closeTextSelection(true);
		linkDraft = { pageNumber: selected.pageNumber, rect: boundingRect(selected.rects), rects: selected.rects };
	}

	/** Upstream's Mark for redaction: a pending text mark, shown in the Redactions panel. */
	function redactSelection(): void {
		const selected = textSelection;
		if (!selected) return;
		closeTextSelection(true);
		setMode('redact');
		markRedaction({ tool: 'redactText', rect: boundingRect(selected.rects), rects: selected.rects, text: selected.text }, selected.pageNumber);
		panel = 'redactions';
	}

	/** Applied redaction boxes of a source page. */
	function redactedRectsOf(pageNumber: number): PdfEditorRect[] {
		return doc.appliedRedactions.filter((mark) => mark.pageNumber === pageNumber).flatMap((mark) => mark.rects);
	}

	/** Show a mark from the Redactions panel on its page. */
	function focusRedaction(mark: PdfEditorRedaction): void {
		activeRedactionId = mark.id;
		const index = doc.pages.findIndex((page) => page.sourcePage === mark.pageNumber);
		if (index < 0) return;
		select(index);
		void tick().then(() => {
			const shown = preview?.querySelector('[data-testid="pdf-editor-redaction-mark"][data-active="true"]');
			shown?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
		});
	}

	/** Upstream confirms before applying: the given marks, or every pending one. */
	function requestApply(ids: string[] | null): void {
		if (pendingMarks.length === 0) return;
		redactConfirm = { ids };
	}

	/**
	 * Apply marks for good: every stored state gets them as applied (and loses
	 * the annotations under them), so undo and redo never bring the content
	 * back; steps left with nothing to undo are dropped.
	 */
	function applyMarks(ids: string[] | null): void {
		redactConfirm = null;
		const marks = ids ? pendingMarks.filter((mark) => ids.includes(mark.id)) : pendingMarks;
		if (marks.length === 0) return;
		const before = doc;
		typingField = null;
		history = compactHistory(
			mapHistory(history, (state) => withAppliedRedactions(state, marks)),
			sameDocumentState
		);
		notifyChange(before, doc);
		onRedactionsApplied?.([...marks]);
		notify(`${marks.length} ${marks.length === 1 ? 'redaction' : 'redactions'} applied.`, 'success');
	}

	function updateSelectedAnnotation(id: string, patch: PdfEditorAnnotationPatch): void {
		commit(updateAnnotation(doc, id, patch));
	}

	function deleteAnnotations(ids: readonly string[]): void {
		if (!ids.length) return;
		commit(removeAnnotations(doc, ids));
		selectedIds = selectedIds.filter((id) => !ids.includes(id));
	}

	/** Select an annotation from a panel and show its page. */
	function focusAnnotation(annotation: PdfEditorAnnotation): void {
		selectedIds = [annotation.id];
		const index = doc.pages.findIndex((page) => page.sourcePage === annotation.pageNumber);
		if (index >= 0 && index !== selectedSafeIndex) select(index);
	}

	function setToolStyle(patch: Partial<PdfEditorToolStyle>): void {
		const target = activeAnnotationTool;
		if (!target) return;
		toolStyles[target] = { ...toolStyles[target], ...patch };
	}

	/** The loaded document's bytes: the source bytes, or the URL's bytes read once (from `read`, else a fetch). */
	function getSourceBytes(source: EditorSource, read?: () => Promise<Uint8Array>): Promise<Uint8Array> {
		if (source.kind === 'bytes') return Promise.resolve(source.bytes);
		if (sourceBytesCache?.url === source.url) return sourceBytesCache.bytes;
		// While the engine holds this document, take PDF.js's bytes: a revoked blob: URL
		// or an expired signed URL cannot be fetched again.
		const eng = engine;
		if (!read && loaded === source && eng?.getData) read = () => eng.getData!();
		const bytes = read
			? read()
			: fetch(source.url).then(async (response) => {
					if (!response.ok) throw new Error(`Download failed with status ${response.status}.`);
					return new Uint8Array(await response.arrayBuffer());
				});
		const entry = { url: source.url, bytes };
		sourceBytesCache = entry;
		// A failed fetch is tried again next time.
		bytes.catch(() => {
			if (sourceBytesCache === entry) sourceBytesCache = null;
		});
		return bytes;
	}

	/** The AcroForm fields being read for the loaded source, once per document. */
	let formFieldsLoad: { source: EditorSource; done: Promise<void> } | null = null;

	// Read the AcroForm fields the first time Forms mode opens for a document.
	$effect(() => {
		if (loaded && status === 'ready' && mode === 'forms' && formFieldsStatus === 'idle') void loadFormFields();
	});

	/** Read the fields once; their values join every stored state without adding an undo step. */
	function loadFormFields(): Promise<void> {
		const source = loaded;
		if (!source) return Promise.resolve();
		if (formFieldsLoad?.source === source) return formFieldsLoad.done;
		formFieldsStatus = 'loading';
		// Insert and Append move this entry to the grown source, so a read in flight still lands.
		const entry = { source, done: Promise.resolve() };
		entry.done = getSourceBytes(source)
			.then(readFormFields)
			.then((fields) => {
				if (formFieldsLoad !== entry) return;
				sourceFormFields = fields;
				formFieldsStatus = 'ready';
				// The document's values join every stored state without adding an undo step.
				const values = formValuesOf(fields);
				// States that shared a values object keep sharing one, so undo sees no change.
				const merged: [PdfEditorFormValues, PdfEditorFormValues][] = [];
				history = mapHistory(history, (state) => {
					let formValues = merged.find(([from]) => from === state.formValues)?.[1];
					if (!formValues) {
						formValues = { ...values, ...state.formValues };
						merged.push([state.formValues, formValues]);
					}
					return { ...state, formValues };
				});
			})
			.catch((failure: unknown) => {
				if (formFieldsLoad !== entry) return;
				console.warn('pdf-editor: could not read the form fields.', failure);
				sourceFormFields = [];
				formFieldsStatus = 'error';
			});
		formFieldsLoad = entry;
		return entry.done;
	}

	/** Fill a field. Keystrokes in one text field share an undo step until it loses focus. */
	function setFieldValue(name: string, value: string, typing: boolean): void {
		const next = setFormValue(doc, name, value);
		if (next !== doc) {
			if (typing && typingField === name) {
				const before = doc;
				history = replacePresent(history, next);
				notifyChange(before, next);
			} else {
				commit(next);
			}
		}
		typingField = typing ? name : null;
	}

	/** Upstream's Forms panel Clear: checkboxes and radios to Off, the rest empty. */
	function clearFormValues(): void {
		commit(withFormValues(doc, Object.fromEntries(formFields.map((field) => [field.name, emptyFormValue(field)]))));
		notify('Form cleared.', 'success');
	}

	function currentFormValues(): PdfEditorFormValues {
		return Object.fromEntries(formFields.map((field) => [field.name, doc.formValues[field.name] ?? field.value]));
	}

	/** Upstream's Export values: the values as `<name>-form-values.json`. */
	function exportFormValues(): void {
		const base = currentFileName(loaded).replace(/\.pdf$/i, '');
		saveBlob(
			new Blob([JSON.stringify(currentFormValues(), null, 2)], { type: 'application/json' }),
			`${base}-form-values.json`
		);
	}

	/** Upstream's Import values: a JSON object of field names to values, as one undo step. */
	async function importFormValues(file: File): Promise<void> {
		let parsed: unknown;
		try {
			parsed = JSON.parse(await file.text());
		} catch {
			notify('The file is not valid JSON.', 'error');
			return;
		}
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			notify('The form values could not be applied.', 'error');
			return;
		}
		const values: PdfEditorFormValues = {};
		const rejected: string[] = [];
		for (const [name, raw] of Object.entries(parsed)) {
			const field = formFields.find((item) => item.name === name);
			const value = field ? importedFieldValue(field, raw) : null;
			if (value === null) rejected.push(name);
			else values[name] = value;
		}
		if (Object.keys(values).length) commit(withFormValues(doc, values));
		if (!rejected.length) {
			notify('Form values imported.', 'success');
			return;
		}
		const names = rejected.map((name) => `"${name}"`).join(', ');
		notify(
			Object.keys(values).length
				? `Form values imported, except ${names}: no such field or not a valid value.`
				: `No form values imported: ${names} ${rejected.length === 1 ? 'is' : 'are'} not a field or not a valid value.`,
			'error'
		);
	}

	/** A JSON value as the field's string value, or null when the field cannot take it. */
	function importedFieldValue(field: PdfEditorFormField, raw: unknown): string | null {
		if (raw === null || raw === undefined) return emptyFormValue(field);
		if (typeof raw === 'boolean') {
			// JSON true/false tick or clear a checkbox; "false" would otherwise read as checked.
			if (field.type !== 'checkbox') return null;
			return raw ? (field.widgets[0]?.exportValue ?? 'Yes') : 'Off';
		}
		if (typeof raw !== 'string' && typeof raw !== 'number') return null;
		const value = String(raw);
		if (field.type === 'radio') return value === '' || value === 'Off' || field.options.includes(value) ? value : null;
		if (field.type === 'combobox') return value === '' || field.options.includes(value) ? value : null;
		if (field.type === 'listbox') {
			return value === '' || value.split('\n').every((option) => field.options.includes(option)) ? value : null;
		}
		return value;
	}

	/** Show a field's page and focus its control. */
	function focusFormField(field: PdfEditorFormField): void {
		const widget = field.widgets[0];
		if (designing) selectedField = field.name;
		if (!widget) return;
		const index = doc.pages.findIndex((page) => page.sourcePage === widget.pageNumber);
		if (index < 0) return;
		if (index !== selectedSafeIndex) select(index);
		void tick().then(() => {
			const control = [...(preview?.querySelectorAll<HTMLElement>('[data-field-name]') ?? [])].find(
				(element) => element.dataset.fieldName === field.name
			);
			control?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
			control?.focus({ preventScroll: true });
		});
	}
	// Search highlights of the previewed page, while the search popover is open.
	const previewHighlights = $derived.by(() => {
		if (!searchOpen || !selectedPage) return [];
		const current = searchResults.matches[searchResults.active];
		return searchResults.matches
			.filter((match) => match.pageIndex + 1 === selectedPage.sourcePage)
			.map((match) => ({ rects: match.rects, active: match === current }));
	});

	/** Show the page of a search result and scroll its highlight into view. */
	function goToMatch(match: PdfTextMatch): void {
		const index = doc.pages.findIndex((page) => page.sourcePage === match.pageIndex + 1);
		if (index < 0) return;
		select(index);
		void tick().then(() => {
			const highlight = preview?.querySelector<HTMLElement>('[data-testid="pdf-search-highlight"][data-active="true"]');
			highlight?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
		});
	}

	/** Page size at zoom 1 after the page's edit rotation. */
	function editedSize(page: EditedPdfPage): PdfPageSize {
		const base = baseSizes[page.sourcePage - 1] ?? { width: pageWidth, height: pageHeight };
		return rotatedPageSize(base, page.rotation);
	}

	function thumbnailScale(page: EditedPdfPage): number {
		const size = editedSize(page);
		return Math.min(THUMBNAIL_WIDTH / size.width, THUMBNAIL_HEIGHT / size.height);
	}

	/** Upstream's naming rules for every accepted `src` form. */
	function sourceFileName(value: string | ArrayBuffer | Uint8Array | Blob, name: string | undefined): string {
		if (typeof value === 'string') return getPdfFileName(name, value);
		if (value instanceof Blob) return getPdfFileName(name ?? (value instanceof File ? value.name : undefined));
		return getPdfFileName(name);
	}

	/** Normalize every accepted `src` form. */
	async function resolveSource(
		value: string | ArrayBuffer | Uint8Array | Blob,
		name: string | undefined
	): Promise<EditorSource> {
		const resolvedName = sourceFileName(value, name);
		if (typeof value === 'string') return { kind: 'url', url: value, name: resolvedName };
		if (value instanceof ArrayBuffer) return { kind: 'bytes', bytes: new Uint8Array(value.slice(0)), name: resolvedName };
		if (value instanceof Uint8Array) return { kind: 'bytes', bytes: new Uint8Array(value), name: resolvedName };
		return { kind: 'bytes', bytes: new Uint8Array(await value.arrayBuffer()), name: resolvedName };
	}

	/** The loaded document's file name under the current `fileName` prop, which may change without a reload. */
	function currentFileName(source: EditorSource | null): string {
		const value = input;
		if (!source || !value) return getPdfFileName(source?.name);
		return sourceFileName(value, upload && value === upload.file ? upload.file.name : fileName);
	}

	// Browser-only: the engine (and PDF.js behind it) loads on the client.
	onMount(() => {
		let cancelled = false;
		(async () => {
			const { createPdfEngine } = await import('../../engines/pdf/index.js');
			if (cancelled) return;
			engine = createPdfEngine();
		})().catch(() => {
			// Upstream shows this as an error state; onDocumentLoadError is only for documents.
			if (cancelled) return;
			status = 'error';
			loadError = 'The PDF engine could not be loaded.';
		});
		return () => {
			cancelled = true;
			const created = engine;
			engine = null;
			void created?.destroy();
		};
	});

	// Client-only: $effect never runs on the server.
	$effect(() => {
		const value = input;
		// Renaming does not reload (and drop the edits); saves read the name when they run.
		const name = upload && value === upload.file ? upload.file.name : untrack(() => fileName);
		const eng = engine;
		const password = unlock && unlock.input === value ? unlock.password : undefined;
		if (!eng) return;
		loaded = null;
		saveBlocked = false;
		sourceSecurity = null;
		sourceProtectionRemoved = false;
		// Protection set for the previous document must not be written into this one.
		protection = null;
		securityDialogOpen = false;
		attachmentEdits = { added: [], removed: [] };
		pageSizes = [];
		sourceFormFields = [];
		formFieldsStatus = 'idle';
		formFieldsLoad = null;
		typingField = null;
		// Password retries of the same URL keep the bytes already read.
		if (sourceBytesCache?.url !== value) sourceBytesCache = null;
		if (!value) {
			status = 'empty';
			numPages = 0;
			history = createHistory(createDocumentState(0));
			selectedIndex = 0;
			return;
		}
		let cancelled = false;
		status = 'loading';
		loadError = '';
		(async () => {
			let source = await resolveSource(value, name);
			if (cancelled) return;
			// A password retry opens the URL's bytes, read once, instead of downloading it again.
			const data =
				source.kind === 'bytes' ? source.bytes : password === undefined ? source.url : await getSourceBytes(source);
			if (cancelled) return;
			const count = await eng.load(data, password === undefined ? undefined : { password });
			// The editor edits and saves the decrypted file; its encryption is kept to write again.
			let security: PdfSourceSecurity | null = null;
			let blocked = false;
			try {
				// A file with an empty open password opens without the prompt; it is decrypted with that empty password.
				if (password !== undefined || (await eng.isEncrypted?.())) {
					// PDF.js already downloaded a URL; take its bytes rather than fetching again.
					const read = eng.getData ? () => eng.getData!() : undefined;
					const unlocked = await unlockPdf(await getSourceBytes(source, read), password ?? '');
					security = unlocked.security;
					if (security) source = { kind: 'bytes', bytes: unlocked.bytes, name: source.name };
				}
			} catch (failure) {
				// Only an encryption security.ts cannot decrypt blocks saving; any other failure fails the load.
				if (!(failure instanceof UnsupportedEncryptionError)) throw failure;
				console.error(failure);
				blocked = true;
			}
			if (cancelled) return;
			// Unreadable sizes fall back to pageWidth/pageHeight instead of failing the load.
			const sizes = await Promise.resolve()
				.then(() => eng.getPageSizes())
				.catch(() => []);
			if (cancelled) return;
			documentCounter += 1;
			const loadedId = `pdf-editor-document-${documentCounter}`;
			documentId = loadedId;
			documentVersion += 1;
			searchResults = { matches: [], active: 0 };
			loaded = source;
			pageSizes = sizes;
			numPages = count;
			loadedPageCount = count;
			pageSelection = [];
			// Each new document starts at defaultZoom, like upstream.
			zoomLevel = defaultZoom;
			history = createHistory(createDocumentState(count));
			selectedIndex = 0;
			sourceSecurity = security;
			saveBlocked = blocked;
			status = 'ready';
			onDocumentLoadSuccess?.({ numPages: count, documentId: loadedId, fileName: source.name });
			reportedPage = 0;
			reportActivePage();
		})().catch((failure: unknown) => {
			if (cancelled) return;
			numPages = 0;
			history = createHistory(createDocumentState(0));
			// Like upstream, a missing or wrong password asks again instead of failing the load.
			if (isPdfPasswordError(failure)) {
				passwordIncorrect = password !== undefined;
				status = 'password';
				return;
			}
			status = 'error';
			loadError = failure instanceof Error ? failure.message : 'The PDF could not be loaded.';
			onDocumentLoadError?.(loadError);
		});
		return () => {
			cancelled = true;
		};
	});

	// Keep the point at the preview's centre fixed when the previewed page is zoomed
	// or rotated, like upstream's EmbedPDF zoom anchoring.
	const previewSize = $derived.by(() => {
		if (!selectedPage) return null;
		const size = editedSize(selectedPage);
		return { width: size.width * zoom, height: size.height * zoom };
	});
	let lastPreview: { index: number; width: number; height: number } | null = null;
	let pendingPreviewScroll: { x: number; y: number } | null = null;

	$effect.pre(() => {
		const size = previewSize;
		const index = selectedSafeIndex;
		const previous = lastPreview;
		lastPreview = size ? { index, ...size } : null;
		const element = preview;
		if (!element || !size || !previous || previous.index !== index) return;
		if (previous.width === size.width && previous.height === size.height) return;
		// Fractions of the page (inside the 24px padding) under the pane's centre.
		pendingPreviewScroll = {
			x: (element.scrollLeft + element.clientWidth / 2 - PAGE_GAP) / previous.width,
			y: (element.scrollTop + element.clientHeight / 2 - PAGE_GAP) / previous.height
		};
	});

	$effect(() => {
		const size = previewSize;
		const element = preview;
		const target = pendingPreviewScroll;
		pendingPreviewScroll = null;
		if (!element || !size || !target) return;
		element.scrollTop = Math.max(0, PAGE_GAP + target.y * size.height - element.clientHeight / 2);
		element.scrollLeft = Math.max(0, PAGE_GAP + target.x * size.width - element.clientWidth / 2);
	});

	// Like upstream's PdfEditorScrollArea: resolve the scroll viewport from its container.
	$effect(() => {
		const container = previewArea;
		if (!container) return;
		const resolved = resolveScrollAreaViewport(container);
		if (!resolved) {
			console.error(
				'PDFEditor could not resolve the scroll viewport. Add [data-slot="scroll-area-viewport"] to your ScrollArea viewport or pass resolveScrollAreaViewport.'
			);
			return;
		}
		preview = resolved;
		const onScroll = () => (textSelection = null);
		resolved.addEventListener('scroll', onScroll);
		return () => {
			resolved.removeEventListener('scroll', onScroll);
			preview = null;
		};
	});

	// Measure the preview pane so fit modes follow resizes, like upstream.
	$effect(() => {
		const element = preview;
		if (!element) return;
		const measure = () => {
			previewWidth = element.clientWidth;
			previewHeight = element.clientHeight;
		};
		measure();
		if (typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	});

	/** Tell the parent what changed between two document states. */
	function notifyChange(before: PdfEditorDocumentState, after: PdfEditorDocumentState): void {
		if (before.pages !== after.pages) onPagesChange?.(after.pages);
		if (before.annotations !== after.annotations) {
			for (const event of diffAnnotations(before.annotations, after.annotations)) onAnnotationEvent?.(event);
		}
		if (before.annotations !== after.annotations || before.pages !== after.pages) scheduleAnnotationsChange();
		if (before.formValues !== after.formValues) onFormValuesChange?.({ ...after.formValues });
	}

	let annotationsTimer: ReturnType<typeof setTimeout> | undefined;

	/** Upstream debounces onAnnotationsChange by 400 ms. */
	function scheduleAnnotationsChange(): void {
		if (!onAnnotationsChange) return;
		clearTimeout(annotationsTimer);
		annotationsTimer = setTimeout(() => onAnnotationsChange?.(visibleAnnotations(doc)), ANNOTATIONS_CHANGE_DEBOUNCE_MS);
	}

	$effect(() => () => clearTimeout(annotationsTimer));

	/** Record a new document state as one undoable step. */
	function commit(next: PdfEditorDocumentState): void {
		const before = doc;
		typingField = null;
		if (next === before) return;
		history = pushHistory(history, next);
		notifyChange(before, next);
	}

	function applyEdit(next: PdfEditState): void {
		commit(withPages(doc, next));
	}

	export function undo(): void {
		if (!canUndo(history) || assembling) return;
		const before = doc;
		typingField = null;
		history = undoHistory(history);
		pageSelection = [];
		notifyChange(before, doc);
		reportActivePage();
	}

	export function redo(): void {
		if (!canRedo(history) || assembling) return;
		const before = doc;
		typingField = null;
		history = redoHistory(history);
		pageSelection = [];
		notifyChange(before, doc);
		reportActivePage();
	}

	function rotateSelected(direction: 'clockwise' | 'counter-clockwise'): void {
		if (!selectedIndices.length || assembling) return;
		applyEdit(rotateEditPages(doc, selectedIndices, direction));
	}

	// Upstream refuses to delete the last page and confirms every delete.
	const NOTICE_DURATION_MS = 4200;
	let notice: PdfEditorToast | null = $state(null);
	let noticeTimer: ReturnType<typeof setTimeout> | undefined;
	let confirmingDelete = $state(false);
	/** A modal dialog is open: the rest of the editor is inert. */
	const modalOpen = $derived(
		confirmingDelete || signatureDialogOpen || redactConfirm !== null || captured !== null || printDialogOpen || securityDialogOpen || linkDraft !== null
	);
	// The selection menu shows while no tool is active and no dialog is open.
	const selectionMenu = $derived(tool === 'select' && !modalOpen ? textSelection : null);
	let deleteButton: HTMLButtonElement | null = $state(null);
	let cancelButton: HTMLButtonElement | null = $state(null);
	let pageList: HTMLDivElement | null = $state(null);

	/** Upstream's notify: onToast when given, otherwise the editor's own notice bar. */
	function notify(message: string, tone: PdfEditorNoticeTone = 'info'): void {
		if (onToast) {
			onToast({ message, tone });
			return;
		}
		notice = { message, tone };
		clearTimeout(noticeTimer);
		noticeTimer = setTimeout(() => (notice = null), NOTICE_DURATION_MS);
	}

	$effect(() => () => clearTimeout(noticeTimer));

	function requestDelete(): void {
		if (assembling) return;
		if (selectedIndices.length >= doc.pages.length) {
			notify('A document needs at least one page.', 'error');
			return;
		}
		confirmingDelete = true;
	}

	// Move focus into the dialog when it opens, like upstream's Dialog.
	$effect(() => {
		cancelButton?.focus();
	});

	function closeDelete(): void {
		confirmingDelete = false;
		// The page area stays inert until the dialog unmounts, so restore focus after the update.
		void tick().then(() => deleteButton?.focus());
	}

	function confirmDelete(): void {
		deleteSelected();
		closeDelete();
	}

	// Escape closes the dialog at document level, like upstream, wherever focus is.
	$effect(() => {
		if (!confirmingDelete) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			closeDelete();
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	});

	function handleDialogKeyDown(event: KeyboardEvent): void {
		if (event.key !== 'Tab') return;
		// Keep focus inside the modal dialog.
		const buttons = [...(event.currentTarget as HTMLElement).querySelectorAll('button')];
		const first = buttons[0];
		const last = buttons[buttons.length - 1];
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last?.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first?.focus();
		}
	}

	/** Upstream's thumbnail listbox keys: ArrowUp/ArrowDown/Home/End move the selection. */
	function handleListKeyDown(event: KeyboardEvent): void {
		const count = doc.pages.length;
		if (count < 1) return;
		const current = selectedSafeIndex < 0 ? 0 : selectedSafeIndex;
		let next: number | null = null;
		if (event.key === 'ArrowDown') next = Math.min(count - 1, current + 1);
		else if (event.key === 'ArrowUp') next = Math.max(0, current - 1);
		else if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = count - 1;
		if (next === null) return;
		event.preventDefault();
		pageSelection = [];
		select(next);
		revealListRow(next);
	}

	/** Upstream's thumbnail click: Shift selects a range from the active page, Ctrl/Cmd toggles one page. */
	function clickPage(index: number, event: MouseEvent): void {
		if (event.shiftKey && selectedSafeIndex >= 0) {
			const from = Math.min(selectedSafeIndex, index);
			pageSelection = Array.from({ length: Math.abs(index - selectedSafeIndex) + 1 }, (_, i) => from + i);
			return;
		}
		if (event.metaKey || event.ctrlKey) {
			const next = new Set(selectedIndices);
			if (!next.has(index)) next.add(index);
			else if (next.size > 1) next.delete(index);
			pageSelection = [...next].sort((a, b) => a - b);
			return;
		}
		pageSelection = [];
		select(index);
	}

	/** Keep a page's option in the virtual list's view. */
	function revealListRow(index: number): void {
		const viewport = pageList?.querySelector<HTMLElement>('[data-testid="virtual-viewport"]');
		if (!viewport) return;
		const top = index * ROW_HEIGHT;
		if (top < viewport.scrollTop) viewport.scrollTop = top;
		else if (top + ROW_HEIGHT > viewport.scrollTop + viewport.clientHeight) {
			viewport.scrollTop = top + ROW_HEIGHT - viewport.clientHeight;
		}
	}

	/** Last page number sent to onActivePageChange; 0 forces the next report. */
	let reportedPage = 0;

	/** Tell the parent whenever the selected page's position changes, however it changed. */
	function reportActivePage(): void {
		if (activePage > 0 && activePage !== reportedPage) {
			reportedPage = activePage;
			onActivePageChange?.(activePage);
		}
	}

	function deleteSelected(): void {
		const indices = selectedIndices;
		const next = deleteEditPages(doc, indices);
		if (next.pages === doc.pages) return;
		// The active page follows its page; deleting it selects the one after it.
		selectedIndex -= indices.filter((index) => index < selectedIndex).length;
		selectedIndex = Math.min(selectedIndex, Math.max(0, next.pages.length - 1));
		pageSelection = [];
		applyEdit(next);
		reportActivePage();
	}

	const canMoveSelection = $derived(isContiguous(selectedIndices));

	/** Upstream's Move up/down: a contiguous selection moves one step as a block. */
	function moveSelected(delta: -1 | 1): void {
		if (assembling) return;
		const indices = selectedIndices;
		const next = moveEditBlock(doc, indices, delta);
		if (next === doc) return;
		const first = indices[0]!;
		const last = indices[indices.length - 1]!;
		applyEdit(next);
		// The active page follows its page, including the neighbour that moves past the block.
		if (selectedIndex >= first && selectedIndex <= last) selectedIndex += delta;
		else if (selectedIndex === first - 1 && delta < 0) selectedIndex = last;
		else if (selectedIndex === last + 1 && delta > 0) selectedIndex = first;
		if (pageSelection.length) pageSelection = pageSelection.map((index) => index + delta);
		reportActivePage();
	}

	function select(index: number): void {
		selectedIndex = index;
		reportActivePage();
	}

	/** Page count of the document as loaded; inserted and appended pages are not part of Reset's original. */
	let loadedPageCount = 0;

	function reset(): void {
		if (assembling) return;
		selectedIndex = 0;
		pageSelection = [];
		applyEdit(createEditState(loadedPageCount));
		reportActivePage();
	}

	/**
	 * Insert blank page and Append PDF: add the new pages to the end of the
	 * source PDF (existing source pages keep their numbers, so annotations,
	 * marks, fields and undo stay valid), reload it, then place the new pages
	 * at `at` in one undoable edit.
	 */
	async function growSource(label: string, at: number, grow: (bytes: Uint8Array) => Promise<GrownSource>): Promise<void> {
		const source = loaded;
		const eng = engine;
		if (!source || !eng || assembling) return;
		if (saveBlocked) {
			notify(PROTECTED_MESSAGE, 'error');
			return;
		}
		assembling = label;
		try {
			const before = numPages;
			const grown = await grow(await getSourceBytes(source));
			if (loaded !== source) return;
			const count = await eng.load(grown.bytes);
			const sizes = await Promise.resolve()
				.then(() => eng.getPageSizes())
				.catch(() => []);
			if (loaded !== source) return;
			loaded = { kind: 'bytes', bytes: grown.bytes, name: source.name };
			// Form fields were read from the same pages; keep them (and a read in flight) for the grown source.
			if (formFieldsLoad?.source === source) formFieldsLoad.source = loaded;
			// The engine cancelled its renders and holds new text: draw the pages again and search afresh.
			documentVersion += 1;
			searchResults = { matches: [], active: 0 };
			pageSizes = sizes;
			numPages = count;
			const added = Array.from({ length: grown.added }, (_, i) => ({ sourcePage: before + i + 1, rotation: 0 }));
			applyEdit(insertEditPages(doc, at, added));
			pageSelection = [];
			selectedIndex = at;
			reportActivePage();
			notify(`${label} applied.`, 'success');
		} catch (failure) {
			// A newer document load replaced this one; it reports its own result.
			if (failure instanceof Error && failure.name === 'AbortError') return;
			console.error(failure);
			notify(exportFailureMessage(failure, `${label} failed.`), 'error');
		} finally {
			assembling = null;
		}
	}

	function insertBlankAfter(): void {
		const reference = selectedIndices[selectedIndices.length - 1] ?? selectedSafeIndex;
		const page = doc.pages[reference];
		if (!page) return;
		const size = editedSize(page);
		void growSource('Insert page', reference + 1, (bytes) => appendBlankPage(bytes, size));
	}

	function appendFile(file: File): void {
		void growSource('Append PDF', doc.pages.length, async (bytes) =>
			appendPdfPages(bytes, new Uint8Array(await file.arrayBuffer()))
		);
	}

	/** Upstream's Extract selected pages: download the selection, as edited, as a new PDF. */
	async function extractSelected(): Promise<void> {
		const source = loaded;
		const indices = selectedIndices;
		if (!source || assembling || !indices.length || !canExtract) return;
		assembling = 'Extract pages';
		try {
			const extracted = await extractPdfPages(await exportState(source, doc), indices);
			saveBlob(new Blob([extracted.slice()], { type: 'application/pdf' }), pagesFileName(currentFileName(source)));
			notify(`Extracted ${indices.length} page${indices.length === 1 ? '' : 's'}.`, 'success');
		} catch (failure) {
			console.error(failure);
			notify(exportFailureMessage(failure, 'Extract pages failed.'), 'error');
		} finally {
			assembling = null;
		}
	}

	/** Upstream's editor shortcuts, for the features this port has. */
	function handleKeyDown(event: KeyboardEvent): void {
		if (!canEdit || modalOpen) return;
		const target = event.target;
		if (
			target instanceof HTMLElement &&
			(target.isContentEditable ||
				target.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']"))
		) {
			if (event.key === 'Escape') target.blur();
			return;
		}
		const key = event.key;
		if (!(event.metaKey || event.ctrlKey)) {
			if (key === 'Escape') {
				if (textSelection) {
					closeTextSelection(true);
					return;
				}
				// Like upstream: Escape leaves the tool and clears the selection.
				if (tool === 'select' && !selectedIds.length) return;
				tool = 'select';
				selectedIds = [];
			} else if ((key === 'Delete' || key === 'Backspace') && editable && selection.length) {
				deleteAnnotations(selection);
			} else if ((key === 'Delete' || key === 'Backspace') && designField) {
				deleteDesignedField(designField.name);
			} else if (key.toLowerCase() === 'v' && editable && !event.altKey) {
				tool = 'select';
			} else {
				return;
			}
			event.preventDefault();
			return;
		}
		if (key.toLowerCase() === 'a' && editable) {
			selectedIds = previewAnnotations.map((item) => item.id);
		} else if (key.toLowerCase() === 'z') {
			if (event.shiftKey) redo();
			else undo();
		} else if (key.toLowerCase() === 'y') {
			redo();
		} else if (key.toLowerCase() === 'f') {
			searchOpen = true;
		} else if (key === '=' || key === '+') {
			zoomLevel = zoomStepByRange(zoom, 1, MIN_ZOOM, MAX_ZOOM);
		} else if (key === '-') {
			zoomLevel = zoomStepByRange(zoom, -1, MIN_ZOOM, MAX_ZOOM);
		} else if (key === '0') {
			zoomLevel = 'fit-page';
		} else if (key.toLowerCase() === 'p' && resolvedFeatures.print) {
			if (doc.pages.length) printDialogOpen = true;
		} else if (key.toLowerCase() === 's' && showDownload) {
			void downloadDocument();
		} else {
			return;
		}
		event.preventDefault();
	}

	function setZoom(value: string): void {
		zoomLevel = isZoomMode(value) ? value : Number(value);
	}

	function handleFileChange(event: Event): void {
		const fileInput = event.currentTarget;
		if (!(fileInput instanceof HTMLInputElement)) return;
		const file = fileInput.files?.[0];
		if (!file) return;
		onPdfUpload?.(file);
		upload = { file, forSrc: src };
		fileInput.value = '';
	}

	/** Upstream's Capture area as image: the marquee captures once. */
	function toggleCapture(): void {
		textSelection = null;
		selectedIds = [];
		tool = tool === 'capture' ? 'select' : 'capture';
	}

	/**
	 * Render the area from the exported page, so the image has every edit
	 * (annotations, form values, signatures, applied redactions) like the download.
	 */
	async function captureRect(rect: PdfEditorRect): Promise<void> {
		const source = loaded;
		const page = selectedPage;
		tool = 'select';
		if (!source || !page || capturing) return;
		if (saveBlocked) {
			notify(PROTECTED_MESSAGE, 'error');
			return;
		}
		capturing = true;
		const state = doc;
		const capturedOn = documentId;
		const createEngine = async () => (await import('../../engines/pdf/index.js')).createPdfEngine();
		try {
			const sourceBytes = await getSourceBytes(source);
			const rasterizer = state.appliedRedactions.some((mark) => mark.pageNumber === page.sourcePage)
				? createPageRasterizer({ createEngine })
				: null;
			let bytes: Uint8Array;
			try {
				bytes = await exportEditorPdf(sourceBytes, { ...state, pages: [page] }, rasterizer ? { rasterize: rasterizer.rasterize } : {});
			} finally {
				void rasterizer?.dispose();
			}
			const pageSize = baseSizes[page.sourcePage - 1] ?? { width: pageWidth, height: pageHeight };
			const blob = await captureArea({ createEngine, bytes, pageNumber: 1, rect, pageSize, rotation: page.rotation });
			// Another document loaded meanwhile: this image belongs to the old one.
			if (documentId !== capturedOn || !loaded) return;
			onCapture?.({
				pageIndex: page.sourcePage - 1,
				rect: toCaptureRect(rect),
				blob,
				imageType: CAPTURE_IMAGE_TYPE,
				scale: CAPTURE_SCALE
			});
			captured = { pageNumber: page.sourcePage, blob };
		} catch (failure: unknown) {
			console.error(failure);
			notify(exportFailureMessage(failure, 'The area could not be captured.'), 'error');
		} finally {
			capturing = false;
		}
	}

	/** Like upstream: Copy image only where the browser can put images on the clipboard. */
	function canCopyImage(): boolean {
		return typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function';
	}

	async function copyCapture(blob: Blob): Promise<void> {
		try {
			await navigator.clipboard.write([new ClipboardItem({ [CAPTURE_IMAGE_TYPE]: blob })]);
			notify('Image copied to the clipboard.', 'success');
		} catch {
			notify('The image could not be copied.', 'error');
		}
	}

	function downloadCapture(shot: { pageNumber: number; blob: Blob }): void {
		const base = currentFileName(loaded).replace(/\.pdf$/i, '');
		saveBlob(shot.blob, `${base}-page-${shot.pageNumber}.png`);
		captured = null;
	}

	/** Hand a file to the browser's download. */
	function saveBlob(blob: Blob, name: string): void {
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.setAttribute('download', name);
		document.body.appendChild(anchor);
		anchor.click();
		anchor.remove();
		// Revoke after the browser has started reading the blob.
		setTimeout(() => URL.revokeObjectURL(url), 0);
	}

	const createExportEngine = async () => (await import('../../engines/pdf/index.js')).createPdfEngine();

	/**
	 * The PDF bytes of a document state, like the download. `annotations: false`
	 * renders redacted pages without the file's annotations and form fields (print).
	 */
	async function exportState(
		source: EditorSource,
		state: PdfEditorDocumentState,
		{ annotations = true }: { annotations?: boolean } = {}
	): Promise<Uint8Array> {
		if (saveBlocked) throw new Error(PROTECTED_MESSAGE);
		const edits = attachmentEdits;
		const sourceBytes = await getSourceBytes(source);
		// Redacted pages are replaced by an image of themselves, rendered by a separate PDF.js engine.
		const rasterizer = state.appliedRedactions.length > 0 ? createPageRasterizer({ createEngine: createExportEngine }) : null;
		try {
			return await applyAttachmentEdits(
				await exportEditorPdf(sourceBytes, state, rasterizer ? { rasterize: rasterizer.rasterize, annotations } : {}),
				edits
			);
		} finally {
			void rasterizer?.dispose();
		}
	}

	/**
	 * Upstream's print: the chosen pages (edited order) of the exported document,
	 * with or without annotations and filled-in values; applied redactions always print black.
	 */
	async function printDocument(options: PdfEditorPrintOptions = {}): Promise<void> {
		const source = loaded;
		if (!source || doc.pages.length === 0 || !resolvedFeatures.print) throw new Error('Printing is not available.');
		const state = doc;
		const positions = options.pageRange?.trim()
			? parsePageRange(options.pageRange, state.pages.length)
			: state.pages.map((_, index) => index + 1);
		const pages = positions.map((position) => state.pages[position - 1]);
		const printed =
			options.includeAnnotations === false
				? { ...state, pages, annotations: [], formValues: {} }
				: { ...state, pages };
		// The file's own annotations and field values are left out at render time,
		// including on redacted pages, which the export already turns into images.
		const annotations = options.includeAnnotations !== false;
		await printPdf(await exportState(source, printed, { annotations }), pages.length, createExportEngine, {
			annotations
		});
	}

	/** Upstream's unlockOwnerPermissions: the owner password lifts the file's permission limits. */
	async function unlockOwner(password: string): Promise<boolean> {
		const security = sourceSecurity;
		if (!security || !(await checkOwnerPassword(security, password))) return false;
		if (sourceSecurity === security) sourceSecurity = { ...security, ownerUnlocked: true };
		notify('Owner permissions unlocked.', 'success');
		return true;
	}

	async function downloadDocument(nameOverride?: string): Promise<void> {
		const source = loaded;
		if (!source || exporting || doc.pages.length === 0) return;
		exporting = true;
		exportError = '';
		// Read before the first await, so a document switched meanwhile cannot lend its protection.
		const newProtection = protection;
		const security = sourceProtectionRemoved ? null : sourceSecurity;
		try {
			const exported = await exportState(source, doc);
			// New protection replaces the file's own, which is kept unless it was removed.
			const edited = newProtection
				? await protectPdf(exported, newProtection)
				: security
					? await reprotectPdf(exported, security)
					: exported;
			const buffer = edited.buffer.slice(
				edited.byteOffset,
				edited.byteOffset + edited.byteLength
			) as ArrayBuffer;
			const name = getPdfFileName(nameOverride ?? currentFileName(source));
			saveBlob(new Blob([buffer], { type: 'application/pdf' }), name);
			onSave?.({ buffer, fileName: name });
		} catch (failure: unknown) {
			console.error(failure);
			exportError = saveBlocked ? PROTECTED_MESSAGE : exportFailureMessage(failure, 'The document could not be saved.');
		} finally {
			exporting = false;
		}
	}

	/* ---- Upstream's imperative handle (PDFEditorHandle), reached with bind:this ---- */

	/** The current PDF bytes with every edit, like Download. */
	export async function getDocumentBuffer(): Promise<ArrayBuffer> {
		const source = loaded;
		if (!source || status !== 'ready') throw new Error('No document is loaded.');
		const bytes = await exportState(source, doc);
		return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
	}

	export function download(fileName?: string): Promise<void> {
		return downloadDocument(fileName);
	}

	export function print(options?: PdfEditorPrintOptions): Promise<void> {
		return printDocument(options);
	}

	export async function exportAnnotations(): Promise<PdfEditorAnnotation[]> {
		return structuredClone(visibleAnnotations(doc));
	}

	/** Add annotations as one undo step; one with an existing id replaces it. Unknown pages are skipped. */
	export function importAnnotations(items: PdfEditorAnnotation[]): void {
		const valid = items.filter((item) => Number.isInteger(item.pageNumber) && item.pageNumber >= 1 && item.pageNumber <= numPages);
		if (!valid.length) return;
		const ids = new Set(valid.map((item) => item.id));
		commit({ ...doc, annotations: [...doc.annotations.filter((item) => !ids.has(item.id)), ...structuredClone(valid)] });
	}

	export function getFormValues(): Record<string, string> {
		return formFields.length ? currentFormValues() : { ...doc.formValues };
	}

	/** Set field values by name (unknown names are ignored) as one undo step. */
	export async function setFormValues(values: Record<string, string>): Promise<void> {
		await loadFormFields();
		const known = new Set(formFields.map((field) => field.name));
		commit(withFormValues(doc, Object.fromEntries(Object.entries(values).filter(([name]) => known.has(name)))));
	}

	export async function applyRedactions(): Promise<void> {
		applyMarks(null);
	}

	/** Upstream's setActiveTool: an annotation tool id switches to Annotate mode; null selects. */
	export function setActiveTool(toolId: string | null): void {
		textSelection = null;
		if (toolId === null) {
			tool = 'select';
			return;
		}
		const spec = toolSpec(toolId);
		if (!spec || !resolvedFeatures.annotate) return;
		setMode('annotate');
		tool = spec.id;
	}

	/** Select a page (1-based, edited order) and bring its thumbnail into view. */
	export function scrollToPage(pageNumber: number, options?: ScrollIntoViewOptions): void {
		const count = doc.pages.length;
		if (!count) return;
		const index = Math.min(Math.max(Math.round(pageNumber) - 1, 0), count - 1);
		select(index);
		revealListRow(index);
		preview?.scrollTo?.({ top: 0, behavior: options?.behavior });
	}

	export function getViewportElement(): HTMLDivElement | null {
		return preview;
	}
</script>

<!-- Thumbnails of redacted pages show the black boxes too. -->
{#snippet thumbnailRedactions(props: PdfViewerPageOverlayProps)}
	<svg class="pdf-editor-thumb-redactions" viewBox={`0 0 ${props.pageWidth} ${props.pageHeight}`} aria-hidden="true">
		{#each redactedRectsOf(props.pageNumber) as rect, index (index)}
			<rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} fill="#000000" data-testid="pdf-editor-thumb-redacted" />
		{/each}
	</svg>
{/snippet}

<!-- Like upstream, shortcuts are scoped to the focused editor (tabindex -1 lets clicks focus it). -->
<!-- svelte-ignore a11y_no_static_element_interactions, a11y_no_noninteractive_tabindex -->
<div
	class={rootClass}
	data-dark={String(isDark)}
	data-testid="pdf-editor"
	data-fullscreen={isFullscreen ? "" : undefined}
	bind:this={editorRoot}
	tabindex="-1"
	onkeydown={handleKeyDown}
>
	{#if showToolbar}
		<div
			role="toolbar"
			aria-label="PDF editor toolbar"
			class="pdf-editor-toolbar"
			inert={modalOpen}
		>
			<span class="pdf-editor-indicator" data-testid="pdf-editor-page-indicator">
				Page {doc.pages.length ? activePage : 1} of {doc.pages.length || '–'}
			</span>
			{#if resolvedFeatures.outline}
				<button
					type="button"
					class="pdf-editor-button"
					aria-label="Outline"
					title="Outline"
					aria-pressed={leftPanel === 'outline'}
					disabled={!canEdit}
					onclick={() => toggleLeftPanel('outline')}
				>
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<path d="M4 6h10M8 12h12M8 18h12M4 12h.01M4 18h.01" />
					</svg>
				</button>
			{/if}
			{#if resolvedFeatures.attachments}
				<button
					type="button"
					class="pdf-editor-button"
					aria-label="Attachments"
					title="Attachments"
					aria-pressed={leftPanel === 'attachments'}
					disabled={!canEdit}
					onclick={() => toggleLeftPanel('attachments')}
				>
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<path d="m21 11-8.5 8.5a5 5 0 0 1-7-7L14 4a3.3 3.3 0 0 1 4.7 4.7L10.2 17.2a1.7 1.7 0 0 1-2.4-2.4L15.5 7" />
					</svg>
				</button>
			{/if}
			<span class="pdf-editor-separator" aria-hidden="true"></span>
			<button
				type="button"
				class="pdf-editor-button"
				aria-label="Undo"
				title="Undo (⌘Z)"
				disabled={!canEdit || !canUndo(history) || assembling !== null}
				onclick={undo}
			>
				&#8630;
			</button>
			<button
				type="button"
				class="pdf-editor-button"
				aria-label="Redo"
				title="Redo (⌘⇧Z)"
				disabled={!canEdit || !canRedo(history) || assembling !== null}
				onclick={redo}
			>
				&#8631;
			</button>
			{#if modeSpecs.length > 1}
				<span class="pdf-editor-separator" aria-hidden="true"></span>
				<div class="pdf-editor-modes" role="group" aria-label="Editor mode">
					{#each modeSpecs as spec (spec.id)}
						<button
							type="button"
							class="pdf-editor-mode"
							aria-pressed={mode === spec.id}
							onclick={() => setMode(spec.id)}
						>
							{spec.label}
						</button>
					{/each}
				</div>
			{/if}
			<span class="pdf-editor-separator" aria-hidden="true"></span>
			<button
				type="button"
				class="pdf-editor-button"
				aria-label="Zoom out"
				disabled={!canEdit || zoom <= MIN_ZOOM}
				onclick={() => (zoomLevel = zoomStepByRange(zoom, -1, MIN_ZOOM, MAX_ZOOM))}
			>
				&minus;
			</button>
			<span class="pdf-editor-zoom">
				<select
					class="pdf-editor-zoom-select"
					aria-label="Zoom level"
					value={zoomSelectValue(zoomLevel, zoom)}
					disabled={!canEdit}
					onchange={(event) => setZoom(event.currentTarget.value)}
				>
					{#each ZOOM_MODES as mode (mode.value)}
						<option value={mode.value}>{mode.label}</option>
					{/each}
					{#each zoomSelectOptions(zoom, ZOOM_PRESETS) as option (option)}
						<option value={String(option)}>{formatZoomPercent(option)}</option>
					{/each}
				</select>
				<!-- Upstream's trigger always shows the current percentage, even in a fit mode. -->
				<span class="pdf-editor-zoom-value" data-testid="pdf-editor-zoom-label" aria-hidden="true">
					{formatZoomPercent(zoom)}
				</span>
			</span>
			<button
				type="button"
				class="pdf-editor-button"
				aria-label="Zoom in"
				disabled={!canEdit || zoom >= MAX_ZOOM}
				onclick={() => (zoomLevel = zoomStepByRange(zoom, 1, MIN_ZOOM, MAX_ZOOM))}
			>
				+
			</button>
			{#if resolvedFeatures.capture}
				<button
					type="button"
					class="pdf-editor-button pdf-editor-capture"
					aria-label="Capture area as image"
					title="Capture area as image"
					aria-pressed={tool === 'capture'}
					disabled={!canEdit || doc.pages.length === 0 || capturing}
					onclick={toggleCapture}
				>
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<path d="M4 8h3l2-3h6l2 3h3v11H4z" />
						<circle cx="12" cy="13" r="3.5" />
					</svg>
				</button>
			{/if}
			<span class="pdf-editor-separator" aria-hidden="true"></span>
			{#if toolbarActions}
				{@render toolbarActions()}
				<span class="pdf-editor-separator" aria-hidden="true"></span>
			{/if}
			{#key documentVersion}
			<PdfEditorSearch
				{engine}
				pageCount={numPages}
				pages={sourceOrder}
				disabled={!canEdit}
				bind:open={searchOpen}
				onResultsChange={(results) => (searchResults = results)}
				onNavigate={goToMatch}
				isHidden={(pageNumber, rect) =>
					isRedacted(pageNumber, { x: rect.left, y: rect.top, width: rect.width, height: rect.height })}
			/>
			{/key}
			{#if resolvedFeatures.print}
				<button
					type="button"
					class="pdf-editor-button"
					aria-label="Print"
					title="Print (⌘P)"
					disabled={!canEdit || doc.pages.length === 0}
					onclick={() => (printDialogOpen = true)}
				>
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M6 14h12v7H6z" />
					</svg>
				</button>
			{/if}
			{#if resolvedFeatures.security}
				<button
					type="button"
					class="pdf-editor-button"
					aria-label="Security"
					title="Security"
					aria-pressed={protection !== null}
					disabled={!canEdit}
					onclick={() => (securityDialogOpen = true)}
				>
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<path d="M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4" />
					</svg>
				</button>
			{/if}
			{#if resolvedFeatures.fullscreen}
				<button
					type="button"
					class="pdf-editor-button"
					aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
					title={isFullscreen ? 'Exit full screen' : 'Full screen'}
					onclick={() => void toggleFullscreen()}
				>
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<path d={isFullscreen ? 'M9 3v6H3M21 9h-6V3M3 15h6v6M15 21v-6h6' : 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6'} />
					</svg>
				</button>
			{/if}
			{#if showDownload}
				<button
					type="button"
					class="pdf-editor-button pdf-editor-export"
					aria-label="Download"
					disabled={!canEdit || doc.pages.length === 0 || exporting}
					onclick={() => void downloadDocument()}
				>
					{exporting ? 'Downloading…' : 'Download'}
				</button>
			{/if}
			<button
				type="button"
				class="pdf-editor-button"
				aria-label="Reset edits"
				disabled={!canEdit || assembling !== null}
				onclick={reset}
			>
				Reset
			</button>
			{#if showUpload}
				<label class="pdf-editor-button pdf-editor-upload">
					Upload
					<input
						type="file"
						accept="application/pdf,.pdf"
						aria-label="Upload PDF"
						class="pdf-editor-file-input"
						onchange={handleFileChange}
					/>
				</label>
			{/if}
		</div>
	{/if}

	{#if showToolbar && canEdit && mode !== 'view'}
		<div inert={modalOpen}>
			<PdfEditorRibbon
				{mode}
				{tool}
				features={resolvedFeatures}
				{panel}
				selectionCount={mode === 'forms' ? (designField ? 1 : 0) : selection.length}
				onToolChange={(next) => (tool = next)}
				onPanelToggle={togglePanel}
				onDeleteSelected={() => (mode === 'forms' ? designField && deleteDesignedField(designField.name) : deleteAnnotations(selection))}
				formDesign={designing}
				{canDesignForms}
				onFormDesignChange={setFormDesign}
				onCreateSignature={() => (signatureDialogOpen = true)}
				pendingRedactions={pendingMarks.length}
				onApplyRedactions={() => requestApply(null)}
				onClearRedactions={() => commit(clearRedactions(doc))}
			/>
		</div>
	{/if}

	{#if status === 'loading'}
		<div class="pdf-editor-state" role="status">Loading PDF…</div>
	{:else if status === 'error'}
		<div class="pdf-editor-state pdf-editor-error" role="alert">
			{loadError || 'The PDF could not be loaded.'}
		</div>
	{:else if status === 'password'}
		<PdfEditorPasswordPrompt
			incorrect={passwordIncorrect}
			onSubmit={(password) => (unlock = { input, password })}
		/>
	{:else if status === 'empty'}
		<div class="pdf-editor-state">
			<p class="pdf-editor-state-title">Upload a PDF to edit</p>
			<p class="pdf-editor-state-hint">
				Pass a PDF URL or bytes with the <code>src</code> prop or use the upload control.
			</p>
		</div>
	{:else}
		{#if exportError || saveBlocked}
			<div class="pdf-editor-state pdf-editor-error" role="alert">{exportError || PROTECTED_MESSAGE}</div>
		{/if}
		{#if notice}
			<div class="pdf-editor-notice" data-tone={notice.tone} role={notice.tone === 'error' ? 'alert' : 'status'}>
				{notice.message}
			</div>
		{/if}
		<div class="pdf-editor-body" style={`height: ${bodyHeight}px;`} inert={modalOpen}>
			<div class="pdf-editor-sidebar">
				{#if leftPanel === 'outline'}
					<PdfEditorOutlinePanel items={outline} onNavigate={goToBookmark} />
				{:else if leftPanel === 'attachments'}
					<PdfEditorAttachmentsPanel
						items={attachmentItems}
						error={attachmentsError}
						canModify={canModifyContents}
						onDownload={(item) => void downloadAttachment(item)}
						onAttach={(file) => void attachFile(file)}
						onRemove={removeAttachment}
					/>
				{:else}
				<!-- Like upstream's pages panel, page actions act on the selection from a toolbar. -->
				<div
					role="toolbar"
					aria-label="Page actions"
					class="pdf-editor-page-actions"
					style={`height: ${ACTIONS_HEIGHT}px;`}
				>
					<button
						type="button"
						class="pdf-editor-icon-button"
						aria-label="Rotate left"
						disabled={!selectedPage || assembling !== null || !canAssemble}
						onclick={() => rotateSelected('counter-clockwise')}
					>
						&#10226;
					</button>
					<button
						type="button"
						class="pdf-editor-icon-button"
						aria-label="Rotate right"
						disabled={!selectedPage || assembling !== null || !canAssemble}
						onclick={() => rotateSelected('clockwise')}
					>
						&#10227;
					</button>
					<span class="pdf-editor-separator" aria-hidden="true"></span>
					<button
						type="button"
						class="pdf-editor-icon-button"
						aria-label="Move up"
						disabled={!canAssemble || assembling !== null || !canMoveSelection || selectedIndices[0] === 0}
						onclick={() => moveSelected(-1)}
					>
						&#8593;
					</button>
					<button
						type="button"
						class="pdf-editor-icon-button"
						aria-label="Move down"
						disabled={!canAssemble || assembling !== null || !canMoveSelection || selectedIndices[selectedIndices.length - 1] === doc.pages.length - 1}
						onclick={() => moveSelected(1)}
					>
						&#8595;
					</button>
					<span class="pdf-editor-separator" aria-hidden="true"></span>
					<button
						type="button"
						class="pdf-editor-icon-button"
						aria-label="Insert blank page after"
						title="Insert blank page after"
						disabled={!selectedPage || assembling !== null || !canAssemble}
						onclick={insertBlankAfter}
					>
						&#43;
					</button>
					<button
						type="button"
						class="pdf-editor-icon-button"
						aria-label="Append PDF"
						title="Append PDF"
						disabled={!loaded || assembling !== null || !canAssemble}
						onclick={() => appendInput?.click()}
					>
						&#8862;
					</button>
					<button
						type="button"
						class="pdf-editor-icon-button"
						aria-label="Extract selected pages"
						title="Extract selected pages"
						disabled={!selectedPage || assembling !== null || !canExtract}
						onclick={() => void extractSelected()}
					>
						&#9986;
					</button>
					<button
						type="button"
						class="pdf-editor-icon-button pdf-editor-delete"
						aria-label="Delete pages"
						disabled={!selectedPage || assembling !== null || !canAssemble}
						bind:this={deleteButton}
						onclick={requestDelete}
					>
						&#10005;
					</button>
					<input
						bind:this={appendInput}
						type="file"
						accept="application/pdf,.pdf"
						class="pdf-editor-sr-only"
						tabindex="-1"
						aria-label="Append PDF file"
						onchange={(event) => {
							const file = event.currentTarget.files?.[0];
							if (file) appendFile(file);
							event.currentTarget.value = '';
						}}
					/>
				</div>
				<div class="pdf-editor-page-status" style={`height: ${STATUS_HEIGHT}px;`}>
					<span>
						{pageSelection.length
							? `${selectedIndices.length} of ${doc.pages.length} selected`
							: `${doc.pages.length} page${doc.pages.length === 1 ? '' : 's'}`}
					</span>
					{#if assembling}
						<span role="status">{assembling}…</span>
					{:else if !canAssemble}
						<span>Unlock the owner permissions to edit pages.</span>
					{:else if pageSelection.length}
						<button type="button" class="pdf-editor-link-button" onclick={() => (pageSelection = [])}>Clear</button>
					{/if}
				</div>
				<!-- Upstream's thumbnail listbox: the list takes focus, arrows move the active option. -->
				<div
					class="pdf-editor-page-list"
					data-testid="pdf-editor-page-list"
					role="listbox"
					aria-label="Pages"
					aria-multiselectable="true"
					tabindex="0"
					aria-activedescendant={activePage > 0 ? `${uid}-page-${activePage}` : undefined}
					bind:this={pageList}
					onkeydown={handleListKeyDown}
					onmousedown={(event) => event.currentTarget.focus({ preventScroll: true })}
				>
					<VirtualList tabindex={null} items={doc.pages} itemHeight={ROW_HEIGHT} height={bodyHeight - ACTIONS_HEIGHT - STATUS_HEIGHT}>
						{#snippet children(page, index)}
							{@const thumbScale = thumbnailScale(page)}
							{@const thumbSize = editedSize(page)}
							<!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus: the listbox owns focus and keys (aria-activedescendant). -->
							<div
								id={`${uid}-page-${index + 1}`}
								class={`pdf-editor-entry${selectedIndices.includes(index) ? ' selected' : ''}`}
								data-testid="pdf-editor-page"
								data-source-page={page.sourcePage}
								data-rotation={page.rotation}
								role="option"
								aria-selected={selectedIndices.includes(index)}
								aria-current={index === selectedSafeIndex ? 'page' : undefined}
								aria-label={`Page ${index + 1}`}
								onclick={(event) => clickPage(index, event)}
							>
								<span class="pdf-editor-thumb">
									{#if engine}
										<!-- A new document load cancels the engine's renders: draw again. -->
										{#key documentVersion}
										<PdfPage
											engine={engine}
											pageNumber={page.sourcePage}
											scale={thumbScale}
											rotation={page.rotation}
											width={thumbSize.width * thumbScale}
											height={thumbSize.height * thumbScale}
											textLayer={false}
											overlay={doc.appliedRedactions.some((mark) => mark.pageNumber === page.sourcePage)
												? thumbnailRedactions
												: undefined}
										/>
										{/key}
									{/if}
								</span>
								<span class="pdf-editor-entry-label">
									{index + 1}
									{#if page.rotation !== 0}
										<span class="pdf-editor-rotation-badge">{page.rotation}°</span>
									{/if}
								</span>
							</div>
						{/snippet}
					</VirtualList>
				</div>
				{/if}
			</div>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex (Scrollable regions need a keyboard focus target.) -->
			<!-- Upstream's PdfEditorScrollArea: resolveScrollAreaViewport finds the scrolling element in this container. -->
			<div class="pdf-editor-preview-area" data-slot="pdf-editor-scroll-area" bind:this={previewArea}>
			<div class="pdf-editor-preview" data-slot="scroll-area-viewport" data-testid="pdf-editor-preview" role="group" aria-label="PDF page preview" tabindex="0">
				{#if selectedPage && engine}
					{@const size = editedSize(selectedPage)}
					{#key documentVersion}
					<PdfPage
						engine={engine}
						pageNumber={selectedPage.sourcePage}
						scale={zoom}
						rotation={selectedPage.rotation}
						width={size.width * zoom}
						height={size.height * zoom}
						highlights={previewHighlights}
						textLayer={previewRedacted.length === 0}
					>
						{#snippet overlay(overlayProps)}
							{#if formFields.length}
								<PdfEditorFormLayer
									fields={formFields}
									sourceFields={sourceFormFields}
									design={designing}
									{selectedField}
									onSelectField={(name) => (selectedField = name)}
									onWidgetRect={moveDesignedWidget}
									onSign={(_field, widget) => signField(widget)}
									pageNumber={overlayProps.pageNumber}
									values={doc.formValues}
									scale={overlayProps.scale}
									interactive={mode === 'forms'}
									isHidden={isRedacted}
									onChange={setFieldValue}
									onCommit={() => (typingField = null)}
								/>
							{/if}
							<PdfEditorPageLayer
								pageSize={{ width: overlayProps.pageWidth, height: overlayProps.pageHeight }}
								scale={overlayProps.scale}
								rotation={overlayProps.rotation}
								annotations={previewAnnotations}
								selectedIds={selection}
								redactions={previewMarks}
								{activeRedactionId}
								redactedRects={previewRedacted}
								tool={editable || mode === 'redact' || tool === 'capture' || (designing && formToolSpec(tool)) ? tool : 'select'}
								toolStyle={activeToolStyle ?? undefined}
								{editable}
								onShape={handleShape}
								onSelect={(ids) => (selectedIds = ids)}
								onMove={(id, dx, dy) => commit(translateAnnotation(doc, id, dx, dy))}
								onResize={(id, rect) => commit(resizeAnnotation(doc, id, rect))}
								onTextChange={(id, text) => updateSelectedAnnotation(id, { contents: text })}
							/>
							{@render renderPageOverlay?.(overlayProps)}
						{/snippet}
					</PdfPage>
					{/key}
				{/if}
			</div>
			</div>
			{#if sidePanel}
				<aside class="pdf-editor-side-panel" aria-label="Side panel" style={`height: ${bodyHeight}px;`}>
					{#if sidePanel === 'properties' || sidePanel === 'comments'}
						<PdfEditorAnnotationPanel
							panel={sidePanel}
							annotations={orderedAnnotations}
							selectedIds={selection}
							pagePosition={(annotation) => sourceOrder.indexOf(annotation.pageNumber) + 1}
							{colorPresets}
							{tool}
							toolStyle={activeToolStyle}
							onSelect={focusAnnotation}
							onUpdate={updateSelectedAnnotation}
							onToolStyleChange={setToolStyle}
							replies={visible.filter((item) => item.inReplyTo)}
							onReply={replyTo}
							onDelete={(id) => deleteAnnotations([id])}
						/>
					{:else if sidePanel === 'stamps'}
						<PdfEditorStampsPanel
							libraries={stampLibraries}
							loading={stampsLoading}
							thumbnails={stampThumbnails}
							active={activeRubberStamp}
							busy={stampsBusy}
							canCreateFromSelection={selection.length === 1}
							onPlace={toggleRubberStamp}
							onRemove={(libraryId, stampId) => void removeRubberStamp(libraryId, stampId)}
							onImport={importStampLibrary}
							onExport={exportStampLibraries}
							onCreateFromSelection={createSelectionStamp}
							onCreateFromImage={createImageStamp}
							onCreateFromText={createTextStamp}
						/>
					{:else if sidePanel === 'signatures'}
						<PdfEditorSignaturePanel
							entries={signatures}
							placement={activePlacement}
							onCreate={() => (signatureDialogOpen = true)}
							onPlace={togglePlacement}
							onDelete={deleteSignature}
						/>
					{:else if sidePanel === 'forms' && formFieldsStatus === 'error'}
						<div class="pdf-editor-state pdf-editor-error" role="alert">The form fields could not be read.</div>
					{:else if sidePanel === 'forms'}
						<PdfEditorFormsPanel
							fields={formFields}
							values={doc.formValues}
							loading={formFieldsStatus !== 'ready'}
							onFocusField={focusFormField}
							onExport={exportFormValues}
							onImport={(file) => void importFormValues(file)}
							onClear={clearFormValues}
							design={designing}
							canDesign={canDesignForms}
							onDesignChange={setFormDesign}
							{selectedField}
						>
							{#snippet settings()}
								{#if designField}
									<PdfEditorFieldSettings
										field={designField}
										onRename={(name) => renameDesignedField(designField.name, name)}
										onUpdate={(patch) => updateDesignedField(designField.name, patch)}
										onDelete={() => deleteDesignedField(designField.name)}
									/>
								{/if}
							{/snippet}
						</PdfEditorFormsPanel>
					{:else if sidePanel === 'redactions'}
						<PdfEditorRedactionPanel
							marks={pendingMarks}
							pagePosition={(mark) => sourceOrder.indexOf(mark.pageNumber) + 1}
							activeId={activeRedactionId}
							appliedCount={doc.appliedRedactions.length}
							onFocus={focusRedaction}
							onApply={(mark) => requestApply([mark.id])}
							onRemove={(mark) => commit(removeRedaction(doc, mark.id))}
							onApplyAll={() => requestApply(null)}
							onClearAll={() => commit(clearRedactions(doc))}
						/>
					{/if}
				</aside>
			{/if}
			{#if selectionMenu}
				<PdfEditorSelectionMenu
					x={selectionMenu.at.x}
					y={selectionMenu.at.y}
					below={selectionMenu.at.below}
					canAnnotate={resolvedFeatures.annotate}
					canComment={resolvedFeatures.comments}
					canRedact={resolvedFeatures.redact}
					actions={selectionActions}
					onCopy={() => void copySelection()}
					onMarkup={(markup) => markupSelection(markup)}
					onComment={() => markupSelection('highlight', true)}
					onLink={linkSelection}
					onRedact={redactSelection}
					onAction={runSelectionAction}
				/>
			{/if}
		</div>
	{/if}
	{#if signatureDialogOpen}
		<PdfEditorSignatureDialog
			fontsStylesheetUrl={signatureFontsStylesheetUrl}
			onSave={saveSignature}
			onClose={() => {
				signatureDialogOpen = false;
				pendingSignatureField = null;
			}}
		/>
	{/if}
	{#if captured}
		{@const shot = captured}
		<PdfEditorCaptureDialog
			pageNumber={shot.pageNumber}
			blob={shot.blob}
			canCopy={canCopyImage()}
			onCopy={() => void copyCapture(shot.blob)}
			onDownload={() => downloadCapture(shot)}
			onClose={() => (captured = null)}
		/>
	{/if}
	{#if linkDraft}
		<PdfEditorLinkDialog pageCount={doc.pages.length} onSave={saveLink} onClose={() => (linkDraft = null)} />
	{/if}
	<input
		bind:this={stampInput}
		type="file"
		accept="image/png,image/jpeg"
		class="pdf-editor-file-input"
		aria-label="Image to place"
		tabindex="-1"
		onchange={(event) => {
			const file = event.currentTarget.files?.[0];
			event.currentTarget.value = '';
			if (file) void placeStamp(file);
			else pendingStamp = null;
		}}
	/>
	{#if printDialogOpen}
		<PdfEditorPrintDialog
			currentPage={activePage}
			pageCount={doc.pages.length}
			onPrint={printDocument}
			onClose={() => (printDialogOpen = false)}
		/>
	{/if}
	{#if securityDialogOpen}
		<PdfEditorSecurityDialog
			{protection}
			sourceEncrypted={sourceSecurity !== null && !sourceProtectionRemoved}
			ownerUnlocked={sourceSecurity?.ownerUnlocked ?? false}
			{permissions}
			onUnlock={unlockOwner}
			onApply={(next) => {
				protection = next;
				securityDialogOpen = false;
				notify('Protection is applied the next time you download the document.', 'success');
			}}
			onRemove={() => {
				protection = null;
				sourceProtectionRemoved = true;
				securityDialogOpen = false;
				notify('Protection is removed the next time you download the document.', 'success');
			}}
			onClose={() => (securityDialogOpen = false)}
		/>
	{/if}
	{#if redactConfirm}
		{@const ids = redactConfirm.ids}
		{@const count = ids ? ids.length : pendingMarks.length}
		<PdfEditorDialog
			title={ids ? 'Apply this redaction?' : `Apply ${count} redaction${count === 1 ? '' : 's'}?`}
			description={ids
				? 'The marked content is removed permanently.'
				: 'Redaction permanently removes the marked content from the document. This cannot be undone.'}
			onClose={() => (redactConfirm = null)}
		>
			{#snippet footer()}
				<button type="button" class="pdf-editor-modal-button" onclick={() => (redactConfirm = null)}>Cancel</button>
				<button type="button" class="pdf-editor-modal-button pdf-editor-modal-danger" onclick={() => applyMarks(ids)}>
					{ids ? 'Apply' : 'Apply redactions'}
				</button>
			{/snippet}
		</PdfEditorDialog>
	{/if}
	{#if confirmingDelete}
		<!-- Like upstream's Base UI Dialog, a press outside the popup dismisses it. -->
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions: Escape is handled at document level. -->
		<div
			class="pdf-editor-dialog-backdrop"
			onclick={(event) => {
				if (event.target === event.currentTarget) closeDelete();
			}}
		>
			<div
				class="pdf-editor-dialog"
				role="dialog"
				aria-modal="true"
				aria-labelledby={`${uid}-delete-title`}
				aria-describedby={`${uid}-delete-description`}
				tabindex="-1"
				onkeydown={handleDialogKeyDown}
			>
				<h2 id={`${uid}-delete-title`} class="pdf-editor-dialog-title">
					Delete {selectedIndices.length === 1 ? 'this page' : `${selectedIndices.length} pages`}?
				</h2>
				<p id={`${uid}-delete-description`} class="pdf-editor-dialog-description">
					Content and annotations on the deleted pages are removed permanently.
				</p>
				<div class="pdf-editor-dialog-actions">
					<button type="button" class="pdf-editor-button" bind:this={cancelButton} onclick={closeDelete}>
						Cancel
					</button>
					<button type="button" class="pdf-editor-button pdf-editor-destructive" onclick={confirmDelete}>
						Delete
					</button>
				</div>
				<!-- Upstream's DialogContent shows an X close button by default. -->
				<button type="button" class="pdf-editor-dialog-close" onclick={closeDelete}>
					<span aria-hidden="true">&times;</span>
					<span class="pdf-editor-sr-only">Close</span>
				</button>
			</div>
		</div>
	{/if}
</div>

<style>
	.pdf-editor {
		--pdf-editor-bg: #ffffff;
		--pdf-editor-fg: #171717;
		--pdf-editor-muted: #525252;
		--pdf-editor-border: #e5e5e5;
		--pdf-editor-canvas-bg: #f5f5f5;
		--pdf-editor-accent: #2563eb;
		position: relative;
		display: flex;
		flex-direction: column;
		width: 100%;
		min-width: 0;
		overflow: hidden;
		background: var(--pdf-editor-bg);
		color: var(--pdf-editor-fg);
		border: 1px solid var(--pdf-editor-border);
		border-radius: 0.75rem;
		font-family:
			system-ui,
			-apple-system,
			'Segoe UI',
			sans-serif;
		font-size: 13px;
	}

	.pdf-editor:focus {
		outline: none;
	}

	.pdf-editor[data-fullscreen] {
		border: 0;
		border-radius: 0;
	}

	.pdf-editor.dark {
		--pdf-editor-bg: #0a0a0a;
		--pdf-editor-fg: #e5e5e5;
		--pdf-editor-muted: #a3a3a3;
		--pdf-editor-border: #262626;
		--pdf-editor-canvas-bg: #171717;
		--pdf-editor-accent: #60a5fa;
	}

	.pdf-editor-toolbar {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--pdf-editor-border);
		flex-wrap: wrap;
	}

	.pdf-editor-button {
		flex: none;
		padding: 0.375rem 0.625rem;
		border: 1px solid var(--pdf-editor-border);
		border-radius: 0.375rem;
		background: transparent;
		color: var(--pdf-editor-fg);
		font: inherit;
		cursor: pointer;
		line-height: 1.25;
	}

	.pdf-editor-capture {
		display: inline-grid;
		place-items: center;
	}

	.pdf-editor-capture[aria-pressed='true'] {
		border-color: var(--pdf-editor-accent);
		background: var(--pdf-editor-accent);
		color: #ffffff;
	}

	.pdf-editor-button:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.pdf-editor-export {
		border-color: var(--pdf-editor-accent);
		color: var(--pdf-editor-accent);
		font-weight: 600;
	}

	.pdf-editor-indicator {
		white-space: nowrap;
		color: var(--pdf-editor-muted);
		font-size: 12px;
		padding: 0 0.25rem;
	}

	.pdf-editor-separator {
		width: 1px;
		align-self: stretch;
		margin: 0.125rem 0.25rem;
		background: var(--pdf-editor-border);
	}

	.pdf-editor-upload {
		cursor: pointer;
	}

	.pdf-editor-file-input {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
		overflow: hidden;
		clip: rect(0 0 0 0);
	}

	.pdf-editor-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		padding: 2.5rem 1rem;
		color: var(--pdf-editor-muted);
		text-align: center;
	}

	.pdf-editor-state-title {
		margin: 0;
		font-weight: 600;
		color: var(--pdf-editor-fg);
	}

	.pdf-editor-state-hint {
		margin: 0;
		font-size: 12px;
	}

	.pdf-editor-error {
		color: #b91c1c;
	}

	.pdf-editor-body {
		position: relative;
		display: flex;
		min-height: 0;
	}

	.pdf-editor-sidebar {
		flex: none;
		display: flex;
		flex-direction: column;
		width: 13rem;
		border-right: 1px solid var(--pdf-editor-border);
		background: var(--pdf-editor-canvas-bg);
		overflow: hidden;
	}

	.pdf-editor-page-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		align-content: center;
		gap: 0.25rem;
		padding: 0 0.5rem;
		border-bottom: 1px solid var(--pdf-editor-border);
		box-sizing: border-box;
	}

	.pdf-editor-page-status {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0 0.75rem;
		border-bottom: 1px solid var(--pdf-editor-border);
		box-sizing: border-box;
		color: var(--pdf-editor-muted);
		font-size: 12px;
	}

	.pdf-editor-link-button {
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.pdf-editor-link-button:hover {
		text-decoration: underline;
	}

	.pdf-editor-page-list:focus-visible {
		outline: 2px solid var(--pdf-editor-accent);
		outline-offset: -2px;
	}

	.pdf-editor-page-list:focus-visible .pdf-editor-entry.selected .pdf-editor-thumb {
		outline-width: 3px;
	}

	.pdf-editor-thumb {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 104px;
		height: 128px;
		border-radius: 0.375rem;
	}

	.pdf-editor-thumb-redactions {
		display: block;
		width: 100%;
		height: 100%;
	}

	.pdf-editor-entry.selected .pdf-editor-thumb {
		outline: 2px solid var(--pdf-editor-accent);
		outline-offset: 2px;
	}

	.pdf-editor-notice {
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--pdf-editor-border);
		color: var(--pdf-editor-fg);
		font-size: 12px;
	}

	.pdf-editor-notice[data-tone='error'] {
		color: #b91c1c;
	}

	.pdf-editor-notice[data-tone='success'] {
		color: #15803d;
	}

	.pdf-editor.dark .pdf-editor-notice[data-tone='error'] {
		color: #f87171;
	}

	.pdf-editor.dark .pdf-editor-notice[data-tone='success'] {
		color: #4ade80;
	}

	.pdf-editor-dialog-backdrop {
		position: absolute;
		inset: 0;
		z-index: 10;
		display: grid;
		place-items: center;
		background: rgb(0 0 0 / 0.4);
	}

	.pdf-editor-dialog {
		position: relative;
		width: min(28rem, calc(100% - 2rem));
		padding: 1.25rem;
		border: 1px solid var(--pdf-editor-border);
		border-radius: 0.75rem;
		background: var(--pdf-editor-bg);
		color: var(--pdf-editor-fg);
		box-shadow: 0 10px 30px rgb(0 0 0 / 0.25);
	}

	.pdf-editor-dialog-close {
		position: absolute;
		top: 0.5rem;
		right: 0.5rem;
		width: 1.75rem;
		height: 1.75rem;
		border: none;
		border-radius: 0.375rem;
		background: transparent;
		color: var(--pdf-editor-muted);
		font-size: 18px;
		line-height: 1;
		cursor: pointer;
	}

	.pdf-editor-sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	.pdf-editor-dialog-title {
		margin: 0 0 0.5rem;
		font-size: 15px;
	}

	.pdf-editor-dialog-description {
		margin: 0 0 1rem;
		color: var(--pdf-editor-muted);
	}

	.pdf-editor-dialog-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}

	.pdf-editor-destructive {
		border-color: #b91c1c;
		background: #b91c1c;
		color: #ffffff;
	}

	.pdf-editor-entry {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.25rem;
		height: 100%;
		padding: 0.5rem;
		box-sizing: border-box;
		cursor: pointer;
	}

	.pdf-editor-entry-label {
		font-size: 12px;
		color: var(--pdf-editor-muted);
	}

	.pdf-editor-rotation-badge {
		margin-left: 0.25rem;
		padding: 0 0.25rem;
		border-radius: 0.25rem;
		background: var(--pdf-editor-accent);
		color: #ffffff;
		font-size: 11px;
	}

	.pdf-editor-icon-button {
		padding: 0.125rem 0.375rem;
		border: 1px solid var(--pdf-editor-border);
		border-radius: 0.375rem;
		background: var(--pdf-editor-bg);
		color: var(--pdf-editor-fg);
		font: inherit;
		font-size: 12px;
		cursor: pointer;
		line-height: 1.25;
	}

	.pdf-editor-icon-button:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.pdf-editor-delete {
		color: #b91c1c;
	}

	.pdf-editor-preview-area {
		flex: 1;
		min-width: 0;
		display: flex;
	}

	.pdf-editor-preview {
		flex: 1;
		min-width: 0;
		display: flex;
		justify-content: safe center;
		align-items: flex-start;
		overflow: auto;
		/* Matches upstream's 24px viewport gap, which the fit modes subtract. */
		padding: 24px;
		box-sizing: border-box;
		background: var(--pdf-editor-canvas-bg);
		/* Fit modes size pages from this width, so wide pages must not widen it. */
		contain: inline-size;
	}

	.pdf-editor-zoom {
		position: relative;
		display: inline-flex;
	}

	/* The select keeps the native list; its own text is hidden under the percentage. */
	.pdf-editor-zoom-select {
		width: 104px;
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--pdf-editor-border);
		border-radius: 0.375rem;
		background: transparent;
		color: transparent;
		font: inherit;
		cursor: pointer;
	}

	.pdf-editor-zoom-select:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.pdf-editor-zoom-select option {
		color: var(--pdf-editor-fg);
		background: var(--pdf-editor-bg);
	}

	.pdf-editor-zoom-value {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		padding: 0 0.625rem;
		pointer-events: none;
		color: var(--pdf-editor-fg);
	}

	.pdf-editor-modes {
		display: inline-flex;
		padding: 0.125rem;
		border: 1px solid var(--pdf-editor-border);
		border-radius: 0.5rem;
		gap: 0.125rem;
	}

	.pdf-editor-mode {
		padding: 0.25rem 0.625rem;
		border: none;
		border-radius: 0.375rem;
		background: transparent;
		color: var(--pdf-editor-muted);
		font: inherit;
		cursor: pointer;
	}

	.pdf-editor-mode[aria-pressed='true'] {
		background: var(--pdf-editor-accent);
		color: #ffffff;
	}

	.pdf-editor-side-panel {
		flex: none;
		width: 16rem;
		overflow: auto;
		border-left: 1px solid var(--pdf-editor-border);
		background: var(--pdf-editor-bg);
		box-sizing: border-box;
	}

	/* The page keeps its real size; the pane scrolls instead. */
	.pdf-editor-preview > :global(.pdf-page) {
		flex: none;
	}

	.pdf-editor-preview:focus-visible {
		outline: 2px solid var(--pdf-editor-accent);
		outline-offset: -2px;
	}
</style>
