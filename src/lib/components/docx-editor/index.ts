// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
import type { ComponentProps } from 'svelte';
import type DocxEditor from './DocxEditor.svelte';

export { default as DocxEditor } from './DocxEditor.svelte';
/** Upstream React export name. */
export { default as DocxEditorPreview } from './DocxEditor.svelte';
export { default } from './DocxEditor.svelte';
export { default as DocxChangesPanel } from './DocxChangesPanel.svelte';
export {
	DEFAULT_ZOOM_SCALE,
	DOCX_UPLOAD_ACCEPT,
	ensureDocxExtension,
	formatDocumentName,
	IMAGE_UPLOAD_ACCEPT,
	normalizeZoomScale,
	ZOOM_OPTIONS
} from './DocxEditor.svelte';
export {
	blocksToDocumentXml,
	blocksToEditorHtml,
	buildDocxParts,
	DOCX_MIME_TYPE,
	elementToBlocks,
	escapeXml,
	exportDocxBytes,
	exportDocxPackage,
	patchDocxParts
} from './export.js';
export type { DocxEditorBlock, DocxEditorBlockType, DocxEditorRun } from './export.js';
export { DocxPackageError, openDocxPackage } from './package.js';
export type { DocxPackage } from './package.js';
export {
	FONT_FAMILIES,
	FONT_SIZE_OPTIONS,
	HIGHLIGHT_COLORS,
	LINE_SPACING_OPTIONS
} from './formatting.js';
export type { EditorSelection, EditorState, TrackOptions } from './commands.js';
export type DocxEditorProps = ComponentProps<typeof DocxEditor>;
