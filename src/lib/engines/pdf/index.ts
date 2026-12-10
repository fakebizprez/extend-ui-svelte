// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
export { createPdfEngine, isPdfLoadSuperseded, isPdfPasswordError, setPdfWorkerSrc } from './pdf-engine.js';
export type { PdfAttachment, PdfOutlineItem } from './document-info.js';
export type {
	PdfEngine,
	PdfLoadOptions,
	PdfPageChangeHandler,
	PdfPageSize,
	PdfRenderOptions,
	PdfSource,
	PdfTextItem
} from './pdf-engine.js';
