// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	annotationBounds,
	boundingRect,
	clientRectToPageRect,
	clientToPagePoint,
	mergeLineRects,
	pageRectToPdfRect,
	pageToPdfPoint,
	pageViewTransform,
	pdfToPagePoint,
	rectContains,
	rectFromPoints,
	rectsIntersect,
	selectionPageRects,
	toNormalizedRect
} from './geometry.js';

describe('rects', () => {
	it('normalizes two drag points into a rect', () => {
		expect(rectFromPoints({ x: 30, y: 40 }, { x: 10, y: 5 })).toEqual({ x: 10, y: 5, width: 20, height: 35 });
	});

	it('bounds rects and points', () => {
		expect(
			boundingRect([
				{ x: 0, y: 10, width: 5, height: 5 },
				{ x: 20, y: 0, width: 5, height: 5 }
			])
		).toEqual({ x: 0, y: 0, width: 25, height: 15 });
	});

	it('tests overlap and containment', () => {
		const a = { x: 0, y: 0, width: 10, height: 10 };
		expect(rectsIntersect(a, { x: 5, y: 5, width: 10, height: 10 })).toBe(true);
		expect(rectsIntersect(a, { x: 10, y: 0, width: 10, height: 10 })).toBe(false);
		expect(rectContains(a, { x: 5, y: 5 })).toBe(true);
		expect(rectContains(a, { x: 11, y: 5 })).toBe(false);
	});

	it('normalizes rects to page percentages like upstream', () => {
		expect(toNormalizedRect({ x: 61.2, y: 79.2, width: 306, height: 396 }, { width: 612, height: 792 })).toEqual({
			left: 10,
			top: 10,
			width: 50,
			height: 50
		});
	});

	it('merges selection boxes of one line into one rect', () => {
		const merged = mergeLineRects([
			{ x: 0, y: 0, width: 10, height: 12 },
			{ x: 10, y: 1, width: 10, height: 10 },
			{ x: 0, y: 30, width: 5, height: 12 },
			{ x: 0, y: 0, width: 0, height: 0 }
		]);
		expect(merged).toEqual([
			{ x: 0, y: 0, width: 20, height: 12 },
			{ x: 0, y: 30, width: 5, height: 12 }
		]);
	});
});

describe('client to page space', () => {
	const box = { left: 100, top: 50 };
	const size = { width: 200, height: 100 };

	it('undoes zoom for an unrotated page', () => {
		expect(clientToPagePoint({ x: 140, y: 70 }, box, 2, 0, size)).toEqual({ x: 20, y: 10 });
	});

	it('undoes each quarter turn of the displayed page', () => {
		// The displayed box of a 200x100 page turned 90° is 100 wide, 200 tall.
		expect(clientToPagePoint({ x: 100 + 90, y: 50 + 20 }, box, 1, 90, size)).toEqual({ x: 20, y: 10 });
		expect(clientToPagePoint({ x: 100 + 180, y: 50 + 90 }, box, 1, 180, size)).toEqual({ x: 20, y: 10 });
		expect(clientToPagePoint({ x: 100 + 10, y: 50 + 180 }, box, 1, 270, size)).toEqual({ x: 20, y: 10 });
	});

	it('maps a client rect through the rotation', () => {
		const rect = clientRectToPageRect({ left: 100 + 80, top: 50 + 20, right: 100 + 90, bottom: 50 + 60 }, box, 1, 90, size);
		expect(rect).toEqual({ x: 20, y: 10, width: 40, height: 10 });
	});
});

describe('page space to PDF user space', () => {
	it('flips y for an unrotated page', () => {
		const matrix = pageViewTransform([0, 0, 612, 792], 0);
		expect(pageToPdfPoint(matrix, { x: 72, y: 72 })).toEqual({ x: 72, y: 720 });
		expect(pdfToPagePoint(matrix, { x: 72, y: 720 })).toEqual({ x: 72, y: 72 });
	});

	it('honours a media box offset', () => {
		const matrix = pageViewTransform([10, 20, 622, 812], 0);
		expect(pageToPdfPoint(matrix, { x: 0, y: 0 })).toEqual({ x: 10, y: 812 });
	});

	it('follows a page /Rotate of 90 like PDF.js viewports', () => {
		// A 612x792 page shown turned: 792 wide, 612 tall. The top-left of the view
		// is the PDF origin (0, 0); moving right in the view moves up in PDF y.
		const matrix = pageViewTransform([0, 0, 612, 792], 90);
		expect(pageToPdfPoint(matrix, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
		expect(pageToPdfPoint(matrix, { x: 100, y: 50 })).toEqual({ x: 50, y: 100 });
	});

	it('maps a page rect to an axis-aligned PDF rect', () => {
		const matrix = pageViewTransform([0, 0, 612, 792], 0);
		expect(pageRectToPdfRect(matrix, { x: 72, y: 72, width: 100, height: 20 })).toEqual({
			x: 72,
			y: 700,
			width: 100,
			height: 20
		});
	});
});

describe('selectionPageRects', () => {
	const box = { left: 100, top: 50, right: 712, bottom: 842 };
	it('keeps the boxes on the page, in page space, one per line', () => {
		const rects = selectionPageRects(
			[
				{ left: 172, top: 140, right: 232, bottom: 152 },
				{ left: 232, top: 140, right: 272, bottom: 152 },
				{ left: 172, top: 160, right: 200, bottom: 172 },
				// Another page.
				{ left: 900, top: 900, right: 950, bottom: 912 }
			],
			box,
			1,
			0,
			{ width: 612, height: 792 }
		);
		expect(rects).toEqual([
			{ x: 72, y: 90, width: 100, height: 12 },
			{ x: 72, y: 110, width: 28, height: 12 }
		]);
	});

	it('undoes the zoom', () => {
		const rects = selectionPageRects([{ left: 100, top: 50, right: 300, bottom: 74 }], box, 2, 0, {
			width: 612,
			height: 792
		});
		expect(rects).toEqual([{ x: 0, y: 0, width: 100, height: 12 }]);
	});
});

describe('annotationBounds', () => {
	const base = {
		id: 'a',
		pageNumber: 1,
		color: '#000000',
		opacity: 1,
		author: 'A',
		createdAt: '',
		modifiedAt: '',
		contents: ''
	};
	it('uses the rect of boxes and the stroke-grown points of ink and lines', () => {
		expect(annotationBounds({ ...base, tool: 'square', rect: { x: 1, y: 2, width: 3, height: 4 } })).toEqual({
			x: 1,
			y: 2,
			width: 3,
			height: 4
		});
		expect(
			annotationBounds({
				...base,
				tool: 'ink',
				strokeWidth: 2,
				rect: { x: 0, y: 0, width: 0, height: 0 },
				paths: [[{ x: 10, y: 10 }, { x: 20, y: 30 }]]
			})
		).toEqual({ x: 8, y: 8, width: 14, height: 24 });
	});
});
