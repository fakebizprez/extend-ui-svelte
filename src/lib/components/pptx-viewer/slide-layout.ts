// MIT License — Svelte 5 port of Extend UI pptx-viewer. Upstream: extend-hq/ui (MIT).
// Framework-free zoom, slide-list layout and navigation helpers. Ported from
// apps/v4/components/extend/pptx-viewer.tsx (ZOOM_OPTIONS, getNextZoom, the
// slide-number control) and the @extend-ai/react-pptx continuous list it
// drives (resolveViewerZoom, the 24 px slide gap, the current-slide pick and
// the zoom scroll anchor).

/** Zoom modes computed from the viewport and slide size, as upstream. */
export type PptxZoomMode = 'fit-page' | 'fit-width' | 'automatic';

/** A zoom percentage (100 is the slide's natural size) or a zoom mode, as the upstream prop. */
export type PptxZoomLevel = number | PptxZoomMode;

export interface PptxSize {
	width: number;
	height: number;
}

export const DEFAULT_ZOOM = 100;
export const MIN_ZOOM = 10;
export const MAX_ZOOM = 400;
/** The toolbar's zoom steps, in percent. */
export const ZOOM_OPTIONS = [25, 50, 75, 100, 125, 150, 175, 200, 300, 400] as const;
export const ZOOM_MODES: ReadonlyArray<{ value: PptxZoomMode; label: string }> = [
	{ value: 'fit-page', label: 'Fit page' },
	{ value: 'fit-width', label: 'Fit width' },
	{ value: 'automatic', label: 'Automatic' }
];

/** Space between slides, in CSS px at every zoom. */
export const SLIDE_GAP = 24;
/** Padding inside the slide viewport (upstream `px-4 py-6`). */
export const VIEWPORT_PADDING_X = 16;
export const VIEWPORT_PADDING_Y = 24;

export function isZoomMode(value: unknown): value is PptxZoomMode {
	return value === 'fit-page' || value === 'fit-width' || value === 'automatic';
}

/** Clamp a numeric level into 10–400%; NaN becomes 100%. Modes pass through. */
export function normalizeZoomLevel(level: PptxZoomLevel): PptxZoomLevel {
	if (typeof level !== 'number') return isZoomMode(level) ? level : DEFAULT_ZOOM;
	if (Number.isNaN(level)) return DEFAULT_ZOOM;
	return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, level));
}

/**
 * Zoom percentage for a level. Modes measure the viewport's content box
 * (inside its padding) against the slide's natural size: fit-width fills the
 * width, fit-page fits the whole slide, automatic is fit-width but never
 * above 100%. An unmeasured viewport counts as exactly one slide.
 */
export function resolveZoom(level: PptxZoomLevel, viewport: PptxSize, slide: PptxSize): number {
	const normalized = normalizeZoomLevel(level);
	if (typeof normalized === 'number') return normalized;
	const slideWidth = Number.isFinite(slide.width) && slide.width > 0 ? slide.width : 1;
	const slideHeight = Number.isFinite(slide.height) && slide.height > 0 ? slide.height : 1;
	const width = Number.isFinite(viewport.width) && viewport.width > 0 ? viewport.width : slideWidth;
	const height = Number.isFinite(viewport.height) && viewport.height > 0 ? viewport.height : slideHeight;
	const fitWidth = (width / slideWidth) * 100;
	const fitHeight = (height / slideHeight) * 100;
	const resolved =
		normalized === 'fit-width'
			? fitWidth
			: normalized === 'fit-page'
				? Math.min(fitWidth, fitHeight)
				: Math.min(fitWidth, 100);
	return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, resolved));
}

/** The next toolbar step above (1) or below (-1) the current zoom; stays put at the ends. */
export function nextZoom(current: number, direction: 1 | -1): number {
	if (direction > 0) return ZOOM_OPTIONS.find((value) => value > current) ?? current;
	for (let index = ZOOM_OPTIONS.length - 1; index >= 0; index -= 1) {
		const value = ZOOM_OPTIONS[index]!;
		if (value < current) return value;
	}
	return current;
}

/** Zoom select value: the mode, or the numeric level. */
export function zoomSelectValue(level: PptxZoomLevel): string {
	return typeof level === 'number' ? String(level) : level;
}

/** Zoom select percentages, with the current zoom added (to two decimals) when it is not a step. */
export function zoomSelectOptions(resolvedZoom: number): number[] {
	const rounded = Number(resolvedZoom.toFixed(2));
	const steps: number[] = [...ZOOM_OPTIONS];
	return steps.includes(rounded) ? steps : [...steps, rounded].sort((left, right) => left - right);
}

/** Parse a zoom select value back into a level. */
export function parseZoomValue(value: string): PptxZoomLevel {
	return isZoomMode(value) ? value : normalizeZoomLevel(Number(value));
}

/** One column of equally sized slides at a zoom. */
export interface SlideListLayout {
	/** Slide size in CSS px at this zoom. */
	slideWidth: number;
	slideHeight: number;
	/** Slide height plus the gap: the distance from one slide's top to the next. */
	stride: number;
	/** Scrollable content size, padding included. */
	contentWidth: number;
	contentHeight: number;
}

export function slideListLayout(count: number, slide: PptxSize, zoom: number): SlideListLayout {
	const scale = zoom / 100;
	const slideWidth = slide.width * scale;
	const slideHeight = slide.height * scale;
	const stride = slideHeight + SLIDE_GAP;
	// Gaps sit between slides only, as in upstream's windowed list.
	return {
		slideWidth,
		slideHeight,
		stride,
		contentWidth: slideWidth + VIEWPORT_PADDING_X * 2,
		contentHeight: count > 0 ? count * stride - SLIDE_GAP + VIEWPORT_PADDING_Y * 2 : 0
	};
}

/** Top of a slide inside the scrolled content, in CSS px. */
export function slideTop(layout: SlideListLayout, index: number): number {
	return VIEWPORT_PADDING_Y + index * layout.stride;
}

/** Half-open `[start, end)` slide index range to render, with `overscan` slides beyond each edge. */
export function slideWindow(
	layout: SlideListLayout,
	count: number,
	scrollTop: number,
	viewportHeight: number,
	overscan: number
): { start: number; end: number } {
	if (count <= 0 || layout.stride <= 0) return { start: 0, end: 0 };
	const offset = Math.max(0, scrollTop - VIEWPORT_PADDING_Y);
	const first = Math.min(count - 1, Math.floor(offset / layout.stride));
	const last = Math.min(count - 1, Math.floor((offset + Math.max(0, viewportHeight)) / layout.stride));
	return { start: Math.max(0, first - overscan), end: Math.min(count, last + 1 + overscan) };
}

/**
 * The current slide as upstream picks it: the slide with the most rows on
 * screen. A later slide wins only with at least half a pixel more, so ties
 * go to the earlier slide.
 */
export function currentSlideAt(
	layout: SlideListLayout,
	count: number,
	scrollTop: number,
	viewportHeight: number
): number {
	if (count <= 0 || layout.stride <= 0) return 0;
	const offset = scrollTop - VIEWPORT_PADDING_Y;
	const height = Math.max(0, viewportHeight);
	const first = Math.max(0, Math.min(count - 1, Math.floor(offset / layout.stride)));
	const last = Math.min(count - 1, Math.max(first, Math.floor((offset + height) / layout.stride)));
	let best = first;
	let bestOverlap = Number.NEGATIVE_INFINITY;
	for (let index = first; index <= last; index += 1) {
		const start = index * layout.stride;
		const overlap = Math.min(offset + height, start + layout.slideHeight) - Math.max(offset, start);
		if (overlap > bestOverlap + 0.5) {
			bestOverlap = overlap;
			best = index;
		}
	}
	return best;
}

/** Scroll offset that centers a slide in the viewport (upstream `block: "center"`), never below 0. */
export function centeredScrollTop(layout: SlideListLayout, index: number, viewportHeight: number): number {
	return Math.max(0, slideTop(layout, index) - (viewportHeight - layout.slideHeight) / 2);
}

/**
 * Scroll offset that keeps the current slide in place after a zoom, as
 * upstream's windowed list: the offset from the current slide's top scales
 * with the slide (past its bottom, the gap part stays put). Above the first
 * slide nothing moves.
 */
export function anchoredScrollTop(
	previous: SlideListLayout,
	next: SlideListLayout,
	anchorIndex: number,
	scrollTop: number
): number {
	const listOffset = scrollTop - VIEWPORT_PADDING_Y;
	if (listOffset < 0) return scrollTop;
	const offset = listOffset - anchorIndex * previous.stride;
	const scaled =
		previous.slideHeight <= 0
			? offset
			: offset <= previous.slideHeight
				? offset * (next.slideHeight / previous.slideHeight)
				: next.slideHeight + (offset - previous.slideHeight);
	return Math.max(0, VIEWPORT_PADDING_Y + anchorIndex * next.stride + scaled);
}

/**
 * The slide-number box: a whole number clamped to the deck, as a 0-based
 * index, or null while the text is not a whole number. Upstream jumps on
 * every valid keystroke.
 */
export function parseSlideDraft(value: string, count: number): number | null {
	const trimmed = value.trim();
	if (!trimmed) return null;
	const parsed = Number(trimmed);
	if (!Number.isInteger(parsed)) return null;
	return Math.min(Math.max(parsed, 1), Math.max(count, 1)) - 1;
}

/** The 0-based slide for the 1-based `initialSlide` prop, clamped once the slide count is known. */
export function initialSlideIndex(initialSlide: number, count?: number): number {
	const requested = Number.isFinite(initialSlide) ? Math.max(0, Math.round(initialSlide) - 1) : 0;
	return count === undefined ? requested : Math.min(requested, Math.max(0, count - 1));
}

/** Thumbnail list geometry, from upstream's sidebar classes (`p-2`, `gap-2`, `pb-2`, 12 px list padding). */
export const THUMBNAIL_LIST_PADDING = 12;
export const THUMBNAIL_ROW_INSET = 8;
export const THUMBNAIL_OPTION_PADDING = 8;
export const THUMBNAIL_LABEL_GAP = 8;
export const THUMBNAIL_LABEL_HEIGHT = 16;
export const THUMBNAIL_ROW_GAP = 8;

/** Width of a sidebar thumbnail image for a sidebar of `paneWidth` CSS px. */
export function thumbnailImageWidth(paneWidth: number): number {
	return Math.max(32, paneWidth - THUMBNAIL_ROW_INSET * 2 - THUMBNAIL_OPTION_PADDING * 2);
}

/** Height of one thumbnail row (option plus the gap below it). */
export function thumbnailRowHeight(imageWidth: number, slide: PptxSize): number {
	const aspect = slide.width > 0 && slide.height > 0 ? slide.width / slide.height : 16 / 9;
	return (
		THUMBNAIL_OPTION_PADDING * 2 +
		Math.round(imageWidth / aspect) +
		THUMBNAIL_LABEL_GAP +
		THUMBNAIL_LABEL_HEIGHT +
		THUMBNAIL_ROW_GAP
	);
}

/** Half-open thumbnail range to render; nothing is rendered beyond the visible rows, as upstream. */
export function thumbnailWindow(
	count: number,
	rowHeight: number,
	scrollTop: number,
	viewportHeight: number
): { start: number; end: number } {
	if (count <= 0 || rowHeight <= 0) return { start: 0, end: 0 };
	// Before the pane is measured, render the first few rows.
	if (viewportHeight <= 0) return { start: 0, end: Math.min(count, 6) };
	const offset = Math.max(0, scrollTop - THUMBNAIL_LIST_PADDING);
	const start = Math.min(count - 1, Math.floor(offset / rowHeight));
	const end = Math.min(count, Math.ceil((offset + viewportHeight) / rowHeight));
	return { start, end: Math.max(start + 1, end) };
}

/** Scroll offset that brings a thumbnail row into view with the least movement (`align: "auto"`). */
export function revealThumbnailScrollTop(
	index: number,
	rowHeight: number,
	scrollTop: number,
	viewportHeight: number
): number {
	const top = THUMBNAIL_LIST_PADDING + index * rowHeight;
	const bottom = top + rowHeight;
	if (top < scrollTop) return Math.max(0, top - THUMBNAIL_LIST_PADDING);
	if (viewportHeight > 0 && bottom > scrollTop + viewportHeight) {
		return bottom - viewportHeight + THUMBNAIL_LIST_PADDING;
	}
	return scrollTop;
}

/** Canvas render width for a CSS width: device pixels, in 64 px buckets so small zoom changes reuse the bitmap. */
export function renderWidthFor(cssWidth: number, devicePixelRatio = 1, maxWidth = 4096): number {
	const target = Math.max(1, cssWidth) * Math.max(1, devicePixelRatio);
	return Math.min(maxWidth, Math.max(64, Math.ceil(target / 64) * 64));
}
