// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Pages of the continuous editing surface, for the "Toggle pages" thumbnail
// rail. Upstream paginates through @extend-ai/react-docx (React-only); this
// editor is one page-wide surface, so a page is a page-height slice of the
// fully measured content that also ends early at a hard page break.

/** One measured top-level block, in CSS pixels at 100% zoom from the top of the text area. */
export interface MeasuredBlock {
	top: number;
	height: number;
}

/** One page of the surface. */
export interface EditorPage {
	pageNumber: number;
	/** Where the page starts, in the same coordinates as MeasuredBlock.top. */
	top: number;
	/** Height of the page's slice: the page's text height, less when a hard break ends it. */
	height: number;
	/** Indexes of the first and last block the page shows (lastBlock < firstBlock when none). */
	firstBlock: number;
	lastBlock: number;
	/** Top of the first block, which can start on an earlier page. */
	firstBlockTop: number;
}

/**
 * Splits measured blocks into pages of `pageHeight` (the page's text height).
 * `breaks` are offsets where a hard break (a page break, a page-break-before
 * paragraph or a new-page section) starts the next page.
 */
export function paginate(
	blocks: readonly MeasuredBlock[],
	pageHeight: number,
	breaks: readonly number[] = []
): EditorPage[] {
	const height = Math.max(1, pageHeight);
	const bottom = Math.max(0, ...blocks.map((block) => block.top + block.height));
	const hard = [...new Set(breaks)].filter((y) => y > 0).sort((a, b) => a - b);
	const pages: EditorPage[] = [];
	let start = 0;
	do {
		const end = Math.min(start + height, hard.find((y) => y > start + 0.001) ?? Infinity);
		const on = (block: MeasuredBlock) =>
			block.top < end && (block.top + block.height > start || block.top >= start);
		const firstBlock = Math.max(0, blocks.findIndex(on));
		pages.push({
			pageNumber: pages.length + 1,
			top: start,
			height: end - start,
			firstBlock,
			lastBlock: blocks.findLastIndex(on),
			firstBlockTop: blocks[firstBlock]?.top ?? start
		});
		start = end;
	} while (start < bottom - 0.001);
	return pages;
}

/** The 1-based page under a y offset (CSS pixels at 100% zoom from the top of the text area). */
export function pageAt(y: number, pages: readonly EditorPage[]): number {
	let found = 1;
	for (const page of pages) if (page.top <= y) found = page.pageNumber;
	return found;
}
