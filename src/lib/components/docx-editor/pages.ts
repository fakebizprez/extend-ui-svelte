// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Page slices of the continuous editing surface, for the "Toggle pages"
// thumbnail rail. Upstream paginates through @extend-ai/react-docx (React-only)
// and paints page canvases; this editor is one page-wide surface, so its pages
// are page-height slices of the measured content.

/** One measured top-level block, in CSS pixels at 100% zoom from the top of the text area. */
export interface MeasuredBlock {
	top: number;
	height: number;
	text: string;
}

/** One page of the surface: its number and the text that starts on it. */
export interface EditorPage {
	pageNumber: number;
	excerpt: string;
}

const EXCERPT_LENGTH = 160;

/**
 * Splits measured blocks into pages of `pageHeight` (the page's text height).
 * A page no block starts on (inside a tall table or image) shows the block
 * that runs across it.
 */
export function paginate(blocks: readonly MeasuredBlock[], pageHeight: number): EditorPage[] {
	const height = Math.max(1, pageHeight);
	const bottom = Math.max(0, ...blocks.map((block) => block.top + block.height));
	const count = Math.max(1, Math.ceil(bottom / height - 0.001));
	return Array.from({ length: count }, (_, index) => {
		const start = index * height;
		const end = start + height;
		let on = blocks.filter((block) => block.top >= start && block.top < end);
		if (on.length === 0) on = blocks.filter((block) => block.top < start && block.top + block.height > start).slice(-1);
		const text = on
			.map((block) => block.text.trim())
			.filter(Boolean)
			.join(' ')
			.replace(/\s+/g, ' ');
		return { pageNumber: index + 1, excerpt: text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH - 1)}…` : text };
	});
}

/** The 1-based page under a y offset (CSS pixels at 100% zoom from the top of the text area). */
export function pageAt(y: number, pageHeight: number, pageCount: number): number {
	return Math.min(Math.max(1, Math.floor(y / Math.max(1, pageHeight)) + 1), Math.max(1, pageCount));
}
