// MIT License — Svelte 5 port of Extend UI pptx-viewer. Upstream: extend-hq/ui (MIT).
// Pure layout math for the PPTX viewer: zoom, the windowed slide list,
// navigation and the thumbnail list, checked against react-pptx's behavior.
import { describe, expect, it } from 'vitest';
import {
	anchoredScrollTop,
	centeredScrollTop,
	currentSlideAt,
	initialSlideIndex,
	nextZoom,
	normalizeZoomLevel,
	parseSlideDraft,
	parseZoomValue,
	renderWidthFor,
	resolveZoom,
	revealThumbnailScrollTop,
	SLIDE_GAP,
	slideListLayout,
	slideTop,
	slideWindow,
	thumbnailImageWidth,
	thumbnailRowHeight,
	thumbnailWindow,
	VIEWPORT_PADDING_Y,
	zoomSelectOptions,
	zoomSelectValue
} from './slide-layout.js';

const SLIDE = { width: 960, height: 540 };

describe('zoom', () => {
	it('keeps a percentage within 10–400 and passes fit modes through', () => {
		expect(normalizeZoomLevel(5)).toBe(10);
		expect(normalizeZoomLevel(900)).toBe(400);
		expect(normalizeZoomLevel(Number.NaN)).toBe(100);
		expect(normalizeZoomLevel('fit-page')).toBe('fit-page');
	});

	it('resolves fit width, fit page and automatic from the viewport', () => {
		const wide = { width: 1920, height: 540 };
		expect(resolveZoom('fit-width', wide, SLIDE)).toBe(200);
		expect(resolveZoom('fit-page', wide, SLIDE)).toBe(100);
		// Automatic never zooms past 100%, but shrinks to fit a narrow viewport.
		expect(resolveZoom('automatic', wide, SLIDE)).toBe(100);
		expect(resolveZoom('automatic', { width: 480, height: 800 }, SLIDE)).toBe(50);
		expect(resolveZoom(150, wide, SLIDE)).toBe(150);
	});

	it('falls back to the slide size when the viewport is not measured', () => {
		expect(resolveZoom('fit-width', { width: 0, height: 0 }, SLIDE)).toBe(100);
	});

	it('steps to the next zoom option in each direction', () => {
		expect(nextZoom(100, 1)).toBe(125);
		expect(nextZoom(100, -1)).toBe(75);
		expect(nextZoom(110, 1)).toBe(125);
		expect(nextZoom(110, -1)).toBe(100);
		expect(nextZoom(400, 1)).toBe(400);
		expect(nextZoom(25, -1)).toBe(25);
	});

	it('lists a fit zoom among the options and round-trips select values', () => {
		expect(zoomSelectOptions(100)).toEqual([25, 50, 75, 100, 125, 150, 175, 200, 300, 400]);
		expect(zoomSelectOptions(87.456)).toContain(87.46);
		expect(zoomSelectValue('fit-width')).toBe('fit-width');
		expect(zoomSelectValue(125)).toBe('125');
		expect(parseZoomValue('automatic')).toBe('automatic');
		expect(parseZoomValue('75')).toBe(75);
	});
});

describe('slide list', () => {
	const layout = slideListLayout(10, SLIDE, 100);

	it('sizes slides at the zoom with a gap between them and none after the last', () => {
		expect(layout.slideWidth).toBe(960);
		expect(layout.slideHeight).toBe(540);
		expect(layout.stride).toBe(540 + SLIDE_GAP);
		expect(layout.contentHeight).toBe(10 * 564 - SLIDE_GAP + 2 * VIEWPORT_PADDING_Y);
		expect(slideListLayout(2, SLIDE, 50).slideWidth).toBe(480);
	});

	it('places each slide below the top padding', () => {
		expect(slideTop(layout, 0)).toBe(24);
		expect(slideTop(layout, 3)).toBe(24 + 3 * 564);
	});

	it('windows only the slides in view plus the overscan', () => {
		expect(slideWindow(layout, 10, 0, 600, 0)).toEqual({ start: 0, end: 2 });
		expect(slideWindow(layout, 10, 0, 600, 1)).toEqual({ start: 0, end: 3 });
		expect(slideWindow(layout, 10, slideTop(layout, 9), 600, 1)).toEqual({ start: 8, end: 10 });
		expect(slideWindow(layout, 0, 0, 600, 1)).toEqual({ start: 0, end: 0 });
	});

	it('takes the slide that fills most of the viewport as current', () => {
		expect(currentSlideAt(layout, 10, 0, 600)).toBe(0);
		// Scrolled so slide 2 covers most of the view.
		expect(currentSlideAt(layout, 10, slideTop(layout, 2) - 100, 600)).toBe(2);
		expect(currentSlideAt(layout, 10, slideTop(layout, 9), 600)).toBe(9);
	});

	it('centers a slide in the viewport, never above the top', () => {
		expect(centeredScrollTop(layout, 3, 740)).toBe(slideTop(layout, 3) - 100);
		expect(centeredScrollTop(layout, 0, 2000)).toBe(0);
	});

	it('keeps the anchor slide at the same place on screen when zooming', () => {
		const zoomed = slideListLayout(10, SLIDE, 200);
		const scrollTop = slideTop(layout, 4) + 100;
		const next = anchoredScrollTop(layout, zoomed, 4, scrollTop);
		// The viewport top was 100 px into slide 4 at 100%; at 200% it is 200 px in.
		expect(next).toBe(slideTop(zoomed, 4) + 200);
		// Above the first slide, the scroll position is left alone.
		expect(anchoredScrollTop(layout, zoomed, 0, 10)).toBe(10);
	});
});

describe('slide numbers', () => {
	it('parses a typed slide number to a clamped 0-based index', () => {
		expect(parseSlideDraft('3', 12)).toBe(2);
		expect(parseSlideDraft(' 12 ', 12)).toBe(11);
		expect(parseSlideDraft('40', 12)).toBe(11);
		expect(parseSlideDraft('0', 12)).toBe(0);
		expect(parseSlideDraft('', 12)).toBeNull();
		expect(parseSlideDraft('2.5', 12)).toBeNull();
		expect(parseSlideDraft('abc', 12)).toBeNull();
	});

	it('turns the 1-based initialSlide into an index within the deck', () => {
		expect(initialSlideIndex(1)).toBe(0);
		expect(initialSlideIndex(6)).toBe(5);
		expect(initialSlideIndex(0)).toBe(0);
		expect(initialSlideIndex(Number.NaN)).toBe(0);
		expect(initialSlideIndex(20, 12)).toBe(11);
		expect(initialSlideIndex(3, 0)).toBe(0);
	});
});

describe('thumbnails', () => {
	it('sizes thumbnail rows from the pane width and slide aspect', () => {
		const width = thumbnailImageWidth(240);
		expect(width).toBeGreaterThan(0);
		expect(width).toBeLessThan(240);
		expect(thumbnailRowHeight(width, SLIDE)).toBeGreaterThan((width * 9) / 16);
	});

	it('windows the visible thumbnail rows', () => {
		const rows = thumbnailWindow(50, 120, 0, 600);
		expect(rows.start).toBe(0);
		expect(rows.end).toBeGreaterThanOrEqual(5);
		expect(rows.end).toBeLessThan(50);
		expect(thumbnailWindow(0, 120, 0, 600)).toEqual({ start: 0, end: 0 });
	});

	it('scrolls only as far as needed to reveal a thumbnail', () => {
		// Already in view: stays put.
		expect(revealThumbnailScrollTop(1, 120, 0, 600)).toBe(0);
		// Below the view: scrolled so its row's bottom is in view.
		const below = revealThumbnailScrollTop(20, 120, 0, 600);
		expect(below).toBeGreaterThan(0);
		expect(revealThumbnailScrollTop(20, 120, below, 600)).toBe(below);
		// Above the view: scrolled up to it.
		expect(revealThumbnailScrollTop(0, 120, below, 600)).toBeLessThan(below);
	});
});

describe('renderWidthFor', () => {
	it('draws at device resolution in 64 px steps within the limits', () => {
		expect(renderWidthFor(960)).toBe(960);
		expect(renderWidthFor(960, 2)).toBe(1920);
		expect(renderWidthFor(1000)).toBe(1024);
		expect(renderWidthFor(10)).toBe(64);
		expect(renderWidthFor(3000, 2)).toBe(4096);
		expect(renderWidthFor(300, 2, 1024)).toBe(640);
	});
});
