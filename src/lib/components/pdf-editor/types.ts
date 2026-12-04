// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Public types of the editor's document model. Upstream hands out EmbedPDF
// objects (PdfAnnotationObject, AnnotationTransferItem, RedactionItem); this
// port uses the plain, JSON-safe shapes below instead.
import type { Snippet } from 'svelte';
import type { PDFViewerScrollAreaViewportResolver } from '../pdf-viewer/types.js';

/** Upstream's PdfEditorScrollAreaViewportResolver: the viewer's resolver shape. */
export type PdfEditorScrollAreaViewportResolver = PDFViewerScrollAreaViewportResolver;

/** Upstream's editor modes. */
export type PdfEditorMode = 'view' | 'annotate' | 'sign' | 'forms' | 'redact';

/** Upstream's feature switches. Everything is enabled by default. */
export interface PdfEditorFeatureFlags {
	/** Text markup, drawing, shapes, text boxes and notes. */
	annotate?: boolean;
	/** Mark text or areas for redaction and permanently apply them. */
	redact?: boolean;
	/** Fill AcroForm fields. */
	forms?: boolean;
	/** Draw, type, or upload signatures and initials, then place them. */
	sign?: boolean;
	/** The Stamps panel: rubber stamp libraries from manifests, imports and custom stamps. */
	stamps?: boolean;
	/** Rotate, reorder and delete pages. */
	pages?: boolean;
	/** The Security dialog: an open password and reader permissions, written on download. */
	security?: boolean;
	/** The Print button, ⌘/Ctrl P and the Print dialog. */
	print?: boolean;
	/** Capture area as image (toolbar button and onCapture). */
	capture?: boolean;
	/** The Outline panel: the bookmark outline; clicking an entry goes to its destination. */
	outline?: boolean;
	/** The Attachments panel: list the embedded files and download them. */
	attachments?: boolean;
	/** The Comments panel listing every annotation. */
	comments?: boolean;
	/** The Full screen toggle (Fullscreen API on the editor root). */
	fullscreen?: boolean;
}

export type PdfEditorResolvedFeatures = Required<PdfEditorFeatureFlags>;

/**
 * A rectangle in page space: the source page at scale 1 with its own /Rotate
 * applied, origin top-left, in PDF points (1/72 inch). This is the space of
 * the PDF engine's page sizes and text items.
 */
export interface PdfEditorRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface PdfEditorPoint {
	x: number;
	y: number;
}

/** A rectangle as percentages (0-100) of the page size, like upstream. */
export interface PdfEditorNormalizedRect {
	top: number;
	left: number;
	width: number;
	height: number;
}

/** Upstream's annotation tool ids that this port implements, plus placed signatures. */
export type PdfEditorAnnotationTool =
	| 'highlight'
	| 'underline'
	| 'strikeout'
	| 'squiggly'
	| 'ink'
	| 'inkHighlighter'
	| 'freeText'
	| 'textComment'
	| 'square'
	| 'circle'
	| 'line'
	| 'lineArrow'
	| 'polyline'
	| 'polygon'
	| 'stamp'
	| 'link'
	| 'insertText'
	| 'replaceText'
	| 'signature'
	| 'initials';

/** One annotation. Geometry is in page space of `pageNumber` (a source page). */
export interface PdfEditorAnnotation {
	id: string;
	tool: PdfEditorAnnotationTool;
	/** 1-based page number in the source document; follows its page when pages move. */
	pageNumber: number;
	/** Bounding box. */
	rect: PdfEditorRect;
	/** Stroke, text, or markup color (#rrggbb). */
	color: string;
	/** 0-1. */
	opacity: number;
	/** Written into the saved annotation as /T. */
	author: string;
	/** ISO date strings. */
	createdAt: string;
	modifiedAt: string;
	/** Comment text, or the text of a text box. */
	contents: string;
	/** Line width in points for ink, shapes and lines. */
	strokeWidth?: number;
	/** Font size in points for text boxes. */
	fontSize?: number;
	/** Text markup: one box per selected line. */
	rects?: PdfEditorRect[];
	/** Ink: strokes as points. */
	paths?: PdfEditorPoint[][];
	/** Line and arrow: start and end. */
	points?: [PdfEditorPoint, PdfEditorPoint];
	/** Text markup: the selected text. */
	text?: string;
	/** Signatures and image stamps: the PNG or JPEG image as a data URL. */
	imageDataUrl?: string;
	/** Polyline and polygon: the vertices. */
	vertices?: PdfEditorPoint[];
	/** Link areas: a web address, or */
	uri?: string;
	/** a 1-based source page number to jump to (follows its page when pages move). */
	targetPage?: number;
	/** Comment replies: the id of the annotation replied to. Replies are not drawn on the page. */
	inReplyTo?: string;
}

export type PdfEditorAnnotationEventType = 'create' | 'update' | 'delete';

/** Upstream's AnnotationEvent, reduced to plain data. */
export interface PdfEditorAnnotationEvent {
	type: PdfEditorAnnotationEventType;
	annotation: PdfEditorAnnotation;
	/** 0-based source page index, like upstream's pageIndex. */
	pageIndex: number;
	/** Always true: the port commits every change immediately (upstream autoCommit). */
	committed: true;
}

/** A redaction mark. `rects` are in page space; `rect` bounds them. */
export interface PdfEditorRedaction {
	id: string;
	kind: 'text' | 'area';
	pageNumber: number;
	rect: PdfEditorRect;
	rects: PdfEditorRect[];
	/** The marked text, for text marks. */
	text?: string;
}

export type PdfEditorFormFieldType =
	| 'text'
	| 'checkbox'
	| 'radio'
	| 'combobox'
	| 'listbox'
	| 'button'
	| 'signature';

/** One AcroForm widget on a page. */
export interface PdfEditorFormWidget {
	pageNumber: number;
	rect: PdfEditorRect;
	/** Radio buttons and checkboxes: the on-state value this widget sets. */
	exportValue?: string;
}

/** One AcroForm field read from the document. */
export interface PdfEditorFormField {
	name: string;
	type: PdfEditorFormFieldType;
	/** Value in the source document, as a string ('Off' for unchecked boxes). */
	value: string;
	readOnly: boolean;
	/** The field must be filled before the form is submitted. */
	required?: boolean;
	/** Choice fields: the selectable options. */
	options: string[];
	multiline: boolean;
	multiSelect: boolean;
	maxLength?: number;
	widgets: PdfEditorFormWidget[];
}

export type PdfEditorFormValues = Record<string, string>;

/** A saved signature or initials image. */
export interface PdfEditorSignatureImage {
	/** PNG data URL. */
	dataUrl: string;
	/** Natural size in CSS pixels, for the aspect ratio. */
	width: number;
	height: number;
}

/** One entry of the signature library, like upstream's signature entries. */
export interface PdfEditorSignatureEntry {
	id: string;
	createdAt: number;
	signature: PdfEditorSignatureImage;
	initials?: PdfEditorSignatureImage;
}

export type PdfEditorNoticeTone = 'info' | 'success' | 'error';

export interface PdfEditorToast {
	message: string;
	tone: PdfEditorNoticeTone;
}

/** Upstream's per-page payload for custom selection actions. */
export interface PdfEditorSelectionPage {
	pageIndex: number;
	pageNumber: number;
	pageSize: { width: number; height: number };
	/** Bounding box in page space. */
	rect: PdfEditorRect;
	/** Per-line boxes in page space. */
	rects: PdfEditorRect[];
	normalizedRect: PdfEditorNormalizedRect;
	normalizedRects: PdfEditorNormalizedRect[];
}

export interface PdfEditorSelectionPayload extends PdfEditorSelectionPage {
	documentId: string;
	text: string;
	pages: PdfEditorSelectionPage[];
}

export interface PdfEditorSelectionAction {
	id: string;
	label: string;
	/** Shown before the label, like upstream's `icon` node. */
	icon?: Snippet;
	onSelect?: (payload: PdfEditorSelectionPayload) => void;
	/** Keep the text selected after the action runs. Defaults to false. */
	keepSelection?: boolean;
}

/** Upstream's PdfPrintOptions. */
export interface PdfEditorPrintOptions {
	/** Print annotations, signatures and filled form values. Defaults to true. */
	includeAnnotations?: boolean;
	/** Pages to print in the edited order, like "1-3, 5". Defaults to every page. */
	pageRange?: string;
}

/**
 * Upstream's PDFEditorHandle: the editor's methods, reached with `bind:this`
 * instead of a React ref. Annotations are the port's plain PdfEditorAnnotation
 * objects instead of EmbedPDF transfer items.
 */
export interface PDFEditorHandle {
	/** Current PDF bytes including annotations, form values and applied redactions. */
	getDocumentBuffer: () => Promise<ArrayBuffer>;
	download: (fileName?: string) => Promise<void>;
	print: (options?: PdfEditorPrintOptions) => Promise<void>;
	exportAnnotations: () => Promise<PdfEditorAnnotation[]>;
	/** Adds the annotations (an annotation with an existing id replaces it) as one undo step. */
	importAnnotations: (items: PdfEditorAnnotation[]) => void;
	/** Every field read so far: all of them once Forms mode or setFormValues has read the form. */
	getFormValues: () => Record<string, string>;
	setFormValues: (values: Record<string, string>) => Promise<void>;
	/** Permanently applies every pending redaction mark, without asking. */
	applyRedactions: () => Promise<void>;
	setMode: (mode: PdfEditorMode) => void;
	/** Activates an annotation tool id such as `highlight` or `ink`; `null` returns to selection. */
	setActiveTool: (toolId: string | null) => void;
	/** Selects a page by its position in the edited order and scrolls the page list to it. */
	scrollToPage: (pageNumber: number, options?: ScrollIntoViewOptions) => void;
	undo: () => void;
	redo: () => void;
	getViewportElement: () => HTMLDivElement | null;
}

export type PdfEditorHandle = PDFEditorHandle;

/** EmbedPDF's rect shape, which upstream's CaptureAreaEvent carries. */
export interface PdfEditorCaptureRect {
	origin: PdfEditorPoint;
	size: { width: number; height: number };
}

/** What onCapture receives, like upstream's CaptureAreaEvent. */
export interface PdfEditorCaptureAreaEvent {
	/** 0-based page of the source file. */
	pageIndex: number;
	/** The captured area in page space (PDF points, top-left origin). */
	rect: PdfEditorCaptureRect;
	/** The image, as the page shows in the editor (edit rotation applied). */
	blob: Blob;
	imageType: string;
	scale: number;
}
