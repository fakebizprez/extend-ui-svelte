// MIT License — Svelte 5 port of Extend UI pdf-viewer. Upstream: extend-hq/ui (MIT).
// Thumbnail sidebar layout and page selection, ported from
// apps/v4/components/extend/pdf-viewer.tsx (buildThumbnailLayout,
// getVisibleThumbnailItems, getPageIndexRange, selectThumbnailPage).

export const THUMBNAIL_PAGE_WIDTH = 92;
export const THUMBNAIL_IMAGE_PADDING = 8;
export const THUMBNAIL_WIDTH = THUMBNAIL_PAGE_WIDTH + THUMBNAIL_IMAGE_PADDING * 2;
export const THUMBNAIL_LABEL_HEIGHT = 24;
export const THUMBNAIL_GAP = 12;
export const THUMBNAIL_PANE_PADDING_Y = 16;
/** Thumbnails rendered beyond each edge of the visible list. */
export const THUMBNAIL_BUFFER = 3;

export interface ThumbnailItem {
	pageIndex: number;
	/** Image size in CSS px, after the page's rotation. */
	width: number;
	height: number;
	/** Image, padding and page-number label. */
	wrapperHeight: number;
	top: number;
}

export interface ThumbnailLayout {
	items: ThumbnailItem[];
	totalHeight: number;
}

/** Stack one thumbnail per page; `sizes` are page sizes with every rotation applied. */
export function buildThumbnailLayout(
	sizes: readonly { width: number; height: number }[],
	width = THUMBNAIL_WIDTH
): ThumbnailLayout {
	const innerWidth = Math.max(1, width - THUMBNAIL_IMAGE_PADDING * 2);
	let top = THUMBNAIL_PANE_PADDING_Y;
	const items = sizes.map((size, pageIndex) => {
		const height = size.width > 0 ? Math.round(innerWidth * (size.height / size.width)) : innerWidth;
		const wrapperHeight = THUMBNAIL_IMAGE_PADDING * 2 + height + THUMBNAIL_LABEL_HEIGHT;
		const item = { pageIndex, width: innerWidth, height, wrapperHeight, top };
		top += wrapperHeight + THUMBNAIL_GAP;
		return item;
	});
	return {
		items,
		totalHeight: items.length ? top - THUMBNAIL_GAP + THUMBNAIL_PANE_PADDING_Y : THUMBNAIL_PANE_PADDING_Y * 2
	};
}

/** Thumbnails overlapping the scrolled viewport, plus `buffer` on each side. */
export function visibleThumbnailItems(
	items: readonly ThumbnailItem[],
	scrollTop: number,
	clientHeight: number,
	buffer = THUMBNAIL_BUFFER
): ThumbnailItem[] {
	if (items.length === 0) return [];
	if (clientHeight <= 0) return items.slice(0, Math.min(items.length, buffer * 2));
	const bottom = scrollTop + clientHeight;
	let start = items.findIndex((item) => item.top + item.wrapperHeight >= scrollTop);
	if (start === -1) start = items.length - 1;
	let end = start;
	while (end < items.length && items[end].top <= bottom) end += 1;
	return items.slice(Math.max(0, start - buffer), Math.min(items.length, end + buffer));
}

export type PageSelectionMode = 'replace' | 'toggle' | 'range';

/** Every page index from `from` to `to`, inclusive, in either order. */
export function pageIndexRange(from: number, to: number): Set<number> {
	const start = Math.min(from, to);
	const end = Math.max(from, to);
	const range = new Set<number>();
	for (let index = start; index <= end; index += 1) range.add(index);
	return range;
}

/**
 * Upstream thumbnail selection: click replaces, Cmd/Ctrl-click toggles and
 * moves the anchor, Shift-click selects the range from the anchor.
 */
export function nextPageSelection(
	previous: ReadonlySet<number>,
	anchor: number | null,
	pageIndex: number,
	mode: PageSelectionMode
): { selection: Set<number>; anchor: number } {
	if (mode === 'range') {
		const from = anchor ?? pageIndex;
		return { selection: pageIndexRange(from, pageIndex), anchor: from };
	}
	if (mode === 'toggle') {
		const selection = new Set(previous);
		if (selection.has(pageIndex)) selection.delete(pageIndex);
		else selection.add(pageIndex);
		return { selection, anchor: pageIndex };
	}
	return { selection: new Set([pageIndex]), anchor: pageIndex };
}
