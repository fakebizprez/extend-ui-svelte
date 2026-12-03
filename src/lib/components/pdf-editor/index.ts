// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
export {
	default as PdfEditor,
	default as PDFEditor,
	type PdfEditorDocumentInfo,
	type PdfEditorPageOverlayProps,
	type PdfEditorPageOverlayProps as PDFEditorPageOverlayProps,
	type PdfEditorProps,
	type PdfEditorProps as PDFEditorProps,
	type PdfEditorSaveResult,
	type PdfEditorZoomLevel,
	type PdfEditorZoomLevel as PDFEditorZoomLevel
} from './PdfEditor.svelte';
export { default } from './PdfEditor.svelte';
export {
	createEditState,
	deleteEditPage,
	exportEditedPdf,
	getPdfFileName,
	moveEditPage,
	resetEditState,
	rotateEditPage,
	type EditedPdfPage,
	type PdfEditState,
	type PdfRotateDirection
} from './page-model.js';
export type {
	PdfEditorAnnotation,
	PdfEditorAnnotationEvent,
	PdfEditorAnnotationEventType,
	PdfEditorAnnotationTool,
	PdfEditorCaptureAreaEvent,
	PdfEditorCaptureRect,
	PdfEditorFeatureFlags,
	PdfEditorFormField,
	PdfEditorFormFieldType,
	PdfEditorFormValues,
	PdfEditorFormWidget,
	PdfEditorMode,
	PdfEditorNormalizedRect,
	PdfEditorNoticeTone,
	PdfEditorPoint,
	PdfEditorRect,
	PdfEditorRedaction,
	PdfEditorResolvedFeatures,
	PdfEditorSelectionAction,
	PdfEditorSelectionPage,
	PdfEditorSelectionPayload,
	PdfEditorSignatureEntry,
	PdfEditorSignatureImage,
	PdfEditorToast,
	PdfEditorToast as PDFEditorToast
} from './types.js';
