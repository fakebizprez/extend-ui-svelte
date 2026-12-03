// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Framework-free geometry for the editor overlay and the pdf-lib export.
//
// Page space: the source page at scale 1 with its own /Rotate applied, origin
// top-left, y down, in PDF points. This is PDF.js's viewport space at scale 1.
// PDF user space: the page's own coordinates, origin bottom-left, y up.
import type { PdfEditorAnnotation, PdfEditorNormalizedRect, PdfEditorPoint, PdfEditorRect } from './types.js';

/** Affine matrix [a, b, c, d, e, f]: (x, y) -> (a x + c y + e, b x + d y + f). */
export type Matrix = [number, number, number, number, number, number];

export function rectFromPoints(a: PdfEditorPoint, b: PdfEditorPoint): PdfEditorRect {
	return {
		x: Math.min(a.x, b.x),
		y: Math.min(a.y, b.y),
		width: Math.abs(a.x - b.x),
		height: Math.abs(a.y - b.y)
	};
}

export function boundingRect(rects: readonly PdfEditorRect[]): PdfEditorRect {
	if (rects.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
	const left = Math.min(...rects.map((r) => r.x));
	const top = Math.min(...rects.map((r) => r.y));
	const right = Math.max(...rects.map((r) => r.x + r.width));
	const bottom = Math.max(...rects.map((r) => r.y + r.height));
	return { x: left, y: top, width: right - left, height: bottom - top };
}

export function boundingRectOfPoints(points: readonly PdfEditorPoint[]): PdfEditorRect {
	return boundingRect(points.map((p) => ({ x: p.x, y: p.y, width: 0, height: 0 })));
}

/** Grow a rect by `amount` on every side. */
export function inflateRect(rect: PdfEditorRect, amount: number): PdfEditorRect {
	return {
		x: rect.x - amount,
		y: rect.y - amount,
		width: rect.width + amount * 2,
		height: rect.height + amount * 2
	};
}

/** True when the rects overlap with a positive area. */
export function rectsIntersect(a: PdfEditorRect, b: PdfEditorRect): boolean {
	return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function rectContains(rect: PdfEditorRect, point: PdfEditorPoint): boolean {
	return (
		point.x >= rect.x &&
		point.x <= rect.x + rect.width &&
		point.y >= rect.y &&
		point.y <= rect.y + rect.height
	);
}

/** Upstream's toNormalizedRect: percentages (0-100) of the page size. */
export function toNormalizedRect(
	rect: PdfEditorRect,
	pageSize: { width: number; height: number }
): PdfEditorNormalizedRect {
	const width = pageSize.width || 1;
	const height = pageSize.height || 1;
	const round = (value: number) => Math.round(value * 1e6) / 1e6;
	return {
		top: round((rect.y / height) * 100),
		left: round((rect.x / width) * 100),
		width: round((rect.width / width) * 100),
		height: round((rect.height / height) * 100)
	};
}

/**
 * Merge the many boxes a browser selection reports into one box per line:
 * boxes that share most of their height and touch horizontally join.
 */
export function mergeLineRects(rects: readonly PdfEditorRect[]): PdfEditorRect[] {
	const sorted = rects
		.filter((r) => r.width > 0.5 && r.height > 0.5)
		.sort((a, b) => a.y - b.y || a.x - b.x);
	const lines: PdfEditorRect[] = [];
	for (const rect of sorted) {
		const line = lines.find((candidate) => {
			const overlap =
				Math.min(candidate.y + candidate.height, rect.y + rect.height) - Math.max(candidate.y, rect.y);
			const gap =
				Math.max(candidate.x, rect.x) - Math.min(candidate.x + candidate.width, rect.x + rect.width);
			return (
				overlap >= Math.min(candidate.height, rect.height) * 0.5 &&
				gap <= Math.max(candidate.height, rect.height)
			);
		});
		if (line) Object.assign(line, boundingRect([line, rect]));
		else lines.push({ ...rect });
	}
	return lines;
}

/**
 * Turn a client (viewport) point into page space, given the displayed page's
 * client box (`left`/`top` of its axis-aligned bounds), the zoom, the extra
 * clockwise display rotation and the page size at scale 1 before that rotation.
 */
export function clientToPagePoint(
	client: PdfEditorPoint,
	box: { left: number; top: number },
	scale: number,
	rotation: number,
	size: { width: number; height: number }
): PdfEditorPoint {
	const s = scale > 0 ? scale : 1;
	const dx = client.x - box.left;
	const dy = client.y - box.top;
	const width = size.width * s;
	const height = size.height * s;
	const turn = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
	let x: number;
	let y: number;
	if (turn === 90) {
		x = dy;
		y = height - dx;
	} else if (turn === 180) {
		x = width - dx;
		y = height - dy;
	} else if (turn === 270) {
		x = width - dy;
		y = dx;
	} else {
		x = dx;
		y = dy;
	}
	return { x: x / s, y: y / s };
}

/** clientToPagePoint for both corners of a client rect. */
export function clientRectToPageRect(
	rect: { left: number; top: number; right: number; bottom: number },
	box: { left: number; top: number },
	scale: number,
	rotation: number,
	size: { width: number; height: number }
): PdfEditorRect {
	const a = clientToPagePoint({ x: rect.left, y: rect.top }, box, scale, rotation, size);
	const b = clientToPagePoint({ x: rect.right, y: rect.bottom }, box, scale, rotation, size);
	return rectFromPoints(a, b);
}

/**
 * PDF.js's PageViewport transform at scale 1: PDF user space -> page space,
 * for the page's view box [x0, y0, x1, y1] (its crop box) and /Rotate.
 */
export function pageViewTransform(
	view: readonly [number, number, number, number],
	rotate: number
): Matrix {
	const [x0, y0, x1, y1] = view;
	const turn = (((Math.round(rotate / 90) * 90) % 360) + 360) % 360;
	const [a, b, c, d] =
		turn === 90 ? [0, 1, 1, 0] : turn === 180 ? [-1, 0, 0, 1] : turn === 270 ? [0, -1, -1, 0] : [1, 0, 0, -1];
	const centerX = (x0 + x1) / 2;
	const centerY = (y0 + y1) / 2;
	const offsetX = a === 0 ? Math.abs(centerY - y0) : Math.abs(centerX - x0);
	const offsetY = a === 0 ? Math.abs(centerX - x0) : Math.abs(centerY - y0);
	return [a, b, c, d, offsetX - a * centerX - c * centerY, offsetY - b * centerX - d * centerY];
}

/** Round away float noise so exported numbers stay stable. */
function clean(value: number): number {
	const rounded = Math.round(value * 1e6) / 1e6;
	return Object.is(rounded, -0) ? 0 : rounded;
}

export function pdfToPagePoint(matrix: Matrix, point: PdfEditorPoint): PdfEditorPoint {
	const [a, b, c, d, e, f] = matrix;
	return { x: clean(a * point.x + c * point.y + e), y: clean(b * point.x + d * point.y + f) };
}

export function pageToPdfPoint(matrix: Matrix, point: PdfEditorPoint): PdfEditorPoint {
	const [a, b, c, d, e, f] = matrix;
	const det = a * d - b * c;
	const x = point.x - e;
	const y = point.y - f;
	return { x: clean((d * x - c * y) / det), y: clean((a * y - b * x) / det) };
}

/** Page-space rect -> axis-aligned PDF user-space rect (x/y = bottom-left corner). */
export function pageRectToPdfRect(matrix: Matrix, rect: PdfEditorRect): PdfEditorRect {
	const corners = [
		pageToPdfPoint(matrix, { x: rect.x, y: rect.y }),
		pageToPdfPoint(matrix, { x: rect.x + rect.width, y: rect.y + rect.height })
	];
	return rectFromPoints(corners[0]!, corners[1]!);
}

/** PDF user-space rect [x1, y1, x2, y2] -> page-space rect. */
export function pdfRectToPageRect(
	matrix: Matrix,
	rect: { x: number; y: number; width: number; height: number }
): PdfEditorRect {
	const a = pdfToPagePoint(matrix, { x: rect.x, y: rect.y });
	const b = pdfToPagePoint(matrix, { x: rect.x + rect.width, y: rect.y + rect.height });
	return rectFromPoints(a, b);
}

/**
 * The boxes of a browser text selection (Range.getClientRects()) that fall on
 * one displayed page, in that page's space, merged into one box per line.
 * `box` is the page's client box; see clientToPagePoint for the rest.
 */
export function selectionPageRects(
	clientRects: Iterable<{ left: number; top: number; right: number; bottom: number }>,
	box: { left: number; top: number; right: number; bottom: number },
	scale: number,
	rotation: number,
	size: { width: number; height: number }
): PdfEditorRect[] {
	const page = { x: 0, y: 0, width: size.width, height: size.height };
	const rects: PdfEditorRect[] = [];
	for (const rect of clientRects) {
		const overlaps =
			rect.left < box.right && box.left < rect.right && rect.top < box.bottom && box.top < rect.bottom;
		if (!overlaps) continue;
		const mapped = clientRectToPageRect(rect, box, scale, rotation, size);
		const left = Math.max(mapped.x, page.x);
		const top = Math.max(mapped.y, page.y);
		const right = Math.min(mapped.x + mapped.width, page.width);
		const bottom = Math.min(mapped.y + mapped.height, page.height);
		if (right > left && bottom > top) {
			rects.push({ x: clean(left), y: clean(top), width: clean(right - left), height: clean(bottom - top) });
		}
	}
	return mergeLineRects(rects);
}

/** Bounding box of an annotation in page space; ink and lines grow by their stroke. */
export function annotationBounds(annotation: PdfEditorAnnotation, defaultStroke = 2): PdfEditorRect {
	const stroke = annotation.strokeWidth ?? defaultStroke;
	if (annotation.paths?.length) return inflateRect(boundingRectOfPoints(annotation.paths.flat()), stroke);
	if (annotation.vertices?.length) return inflateRect(boundingRectOfPoints(annotation.vertices), stroke);
	if (annotation.points) {
		const arrow = annotation.tool === 'lineArrow' ? Math.max(8, stroke * 4) : 0;
		return inflateRect(boundingRectOfPoints(annotation.points), stroke + arrow);
	}
	if (annotation.tool === 'replaceText' && annotation.rects?.length) {
		const caret = caretRect(annotation.rects);
		return boundingRect([...annotation.rects, caret]);
	}
	if (annotation.rects?.length) return boundingRect(annotation.rects);
	return annotation.rect;
}

/** The caret of an insert or replace text mark: under the end of the last selected line. */
export function caretRect(rects: readonly PdfEditorRect[]): PdfEditorRect {
	const last = rects[rects.length - 1] ?? { x: 0, y: 0, width: 0, height: 10 };
	const height = Math.max(4, last.height * 0.6);
	const width = height;
	return { x: last.x + last.width - width / 2, y: last.y + last.height - height / 2, width, height };
}

/** Caret glyph corners (left, apex, right) inside its box. */
export function caretPoints(rect: PdfEditorRect): PdfEditorPoint[] {
	return [
		{ x: rect.x, y: rect.y + rect.height },
		{ x: rect.x + rect.width / 2, y: rect.y },
		{ x: rect.x + rect.width, y: rect.y + rect.height }
	];
}
