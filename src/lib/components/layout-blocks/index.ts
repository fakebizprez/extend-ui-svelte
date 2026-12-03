// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import type { ComponentProps } from 'svelte';
import type LayoutBlocks from './LayoutBlocks.svelte';
import type LayoutBlocksBlock from './LayoutBlocksBlock.svelte';
import type OcrBlockOverlay from './OcrBlockOverlay.svelte';
import type PdfBlockResizableShell from './PdfBlockResizableShell.svelte';

export { default as LayoutBlocks } from './LayoutBlocks.svelte';
// Upstream name.
export { default as OcrBlocksPanel } from './LayoutBlocks.svelte';
export { default } from './LayoutBlocks.svelte';
export type LayoutBlocksProps = ComponentProps<typeof LayoutBlocks>;
export { default as LayoutBlocksBlock } from './LayoutBlocksBlock.svelte';
// Upstream name of the PDF + list block.
export { default as OcrBlocksBlock } from './LayoutBlocksBlock.svelte';
export type LayoutBlocksBlockProps = ComponentProps<typeof LayoutBlocksBlock>;
export { default as OcrBlockOverlay } from './OcrBlockOverlay.svelte';
export type OcrBlockOverlayProps = ComponentProps<typeof OcrBlockOverlay>;
export { default as OcrBlocks } from './OcrBlocks.svelte';
export { default as PdfBlockResizableShell } from './PdfBlockResizableShell.svelte';
export type PdfBlockResizableShellProps = ComponentProps<typeof PdfBlockResizableShell>;
export { ATTENTION_OCR_OUTPUT, PDF_URL } from './sample-data.js';
export {
	blockToArea,
	blocksForPage,
	blockToHighlightArea,
	DEFAULT_LAYOUT_BLOCKS_HEIGHT,
	DEFAULT_LAYOUT_BLOCKS_OVERSCAN,
	estimateOcrBlockRowHeight,
	estimateRowTop,
	getOcrBlockOverlayColors,
	getOcrBlocks,
	OCR_BLOCK_TYPE_LABELS,
	OCR_BLOCK_TYPE_RGB,
	pageAreaScrollTarget,
	renderBlockMarkdown,
	revealScrollTop
} from './layout-blocks.js';
export type {
	BoundingBox,
	HighlightArea,
	OcrBlock,
	OcrBlockType,
	ParsedOcrBlock,
	ParsedOcrOutput,
	Point
} from './layout-blocks.js';
