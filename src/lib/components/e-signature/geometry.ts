// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Framework-free field geometry for editable fields: drawing a new box,
// moving one, and mapping pointers into 612x792 page units. Ported from
// upstream's docs block (apps/v4/components/e-signature-docs.tsx:
// normalizeBoundingBox, getPointerPagePoint and its drag handler).
import { PAGE_HEIGHT, PAGE_WIDTH, type BoundingBox } from './fields.js';

/** Smallest drawn field width in page units (upstream MIN_FIELD_WIDTH). */
export const MIN_FIELD_WIDTH = 96;

/** Smallest drawn field height in page units (upstream MIN_FIELD_HEIGHT). */
export const MIN_FIELD_HEIGHT = 34;

/** A point in page units, from the top-left corner. */
export interface PagePoint {
	x: number;
	y: number;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}

/**
 * The box spanned by a drag from `start` to `end`, at least 96x34 where the
 * page leaves room, and never past the page edge (upstream).
 */
export function normalizeBoundingBox(start: PagePoint, end: PagePoint): BoundingBox {
	const isDraggingRight = end.x >= start.x;
	const isDraggingDown = end.y >= start.y;
	const maxWidth = isDraggingRight ? PAGE_WIDTH - start.x : start.x;
	const maxHeight = isDraggingDown ? PAGE_HEIGHT - start.y : start.y;
	const width = Math.min(
		Math.max(Math.abs(end.x - start.x), Math.min(MIN_FIELD_WIDTH, maxWidth)),
		maxWidth
	);
	const height = Math.min(
		Math.max(Math.abs(end.y - start.y), Math.min(MIN_FIELD_HEIGHT, maxHeight)),
		maxHeight
	);
	const x = isDraggingRight ? start.x : start.x - width;
	const y = isDraggingDown ? start.y : start.y - height;
	return {
		x: clamp(x, 0, PAGE_WIDTH),
		y: clamp(y, 0, PAGE_HEIGHT),
		width: clamp(width, 0, PAGE_WIDTH - x),
		height: clamp(height, 0, PAGE_HEIGHT - y)
	};
}

/** Exact cosine and sine for quarter turns, so 90deg maps without float noise. */
function turn(rotation: number): { cos: number; sin: number } {
	const degrees = ((rotation % 360) + 360) % 360;
	const exact: Record<number, { cos: number; sin: number }> = {
		0: { cos: 1, sin: 0 },
		90: { cos: 0, sin: 1 },
		180: { cos: -1, sin: 0 },
		270: { cos: 0, sin: -1 }
	};
	const radians = (degrees * Math.PI) / 180;
	return exact[degrees] ?? { cos: Math.cos(radians), sin: Math.sin(radians) };
}

/**
 * A pointer position in page units, clamped to the page. `rect` is the
 * on-screen box of the page overlay layer (getBoundingClientRect), `size`
 * its unrotated size in px, and `rotation` the clockwise CSS rotation it is
 * drawn with. Upstream maps against the box alone, which only holds for
 * unrotated pages.
 */
export function clientToPagePoint(
	client: PagePoint,
	rect: { left: number; top: number; width: number; height: number },
	size: { width: number; height: number },
	rotation: number
): PagePoint {
	if (!(size.width > 0 && size.height > 0)) return { x: 0, y: 0 };
	const dx = client.x - (rect.left + rect.width / 2);
	const dy = client.y - (rect.top + rect.height / 2);
	const { cos, sin } = turn(rotation);
	const localX = dx * cos + dy * sin + size.width / 2;
	const localY = -dx * sin + dy * cos + size.height / 2;
	return {
		x: clamp((localX / size.width) * PAGE_WIDTH, 0, PAGE_WIDTH),
		y: clamp((localY / size.height) * PAGE_HEIGHT, 0, PAGE_HEIGHT)
	};
}

/**
 * The box moved so the grabbed point (`offset` from its corner) sits under
 * `point`, kept wholly on the page (upstream drag).
 */
export function moveBoundingBox(bbox: BoundingBox, point: PagePoint, offset: PagePoint): BoundingBox {
	return {
		...bbox,
		x: clamp(point.x - offset.x, 0, PAGE_WIDTH - bbox.width),
		y: clamp(point.y - offset.y, 0, PAGE_HEIGHT - bbox.height)
	};
}

/** The box shifted by (dx, dy) page units, kept wholly on the page. */
export function nudgeBoundingBox(bbox: BoundingBox, dx: number, dy: number): BoundingBox {
	return moveBoundingBox(bbox, { x: bbox.x + dx, y: bbox.y + dy }, { x: 0, y: 0 });
}
