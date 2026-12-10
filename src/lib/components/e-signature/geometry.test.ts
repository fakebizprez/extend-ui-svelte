// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Unit tests for field geometry: drawing, moving and pointer mapping (node project).
import { describe, expect, it } from 'vitest';
import { setFieldBounds, type SignatureField } from './fields.js';
import {
	clientToPagePoint,
	MIN_FIELD_HEIGHT,
	MIN_FIELD_WIDTH,
	moveBoundingBox,
	normalizeBoundingBox,
	nudgeBoundingBox
} from './geometry.js';

describe('normalizeBoundingBox (upstream docs block)', () => {
	it("keeps upstream's minimum drawn size", () => {
		expect([MIN_FIELD_WIDTH, MIN_FIELD_HEIGHT]).toEqual([96, 34]);
		expect(normalizeBoundingBox({ x: 100, y: 100 }, { x: 110, y: 105 })).toEqual({
			x: 100,
			y: 100,
			width: 96,
			height: 34
		});
	});

	it('spans the drag in any direction', () => {
		expect(normalizeBoundingBox({ x: 100, y: 200 }, { x: 400, y: 300 })).toEqual({
			x: 100,
			y: 200,
			width: 300,
			height: 100
		});
		expect(normalizeBoundingBox({ x: 400, y: 300 }, { x: 100, y: 200 })).toEqual({
			x: 100,
			y: 200,
			width: 300,
			height: 100
		});
	});

	it('stays on the page near its edges', () => {
		expect(normalizeBoundingBox({ x: 580, y: 780 }, { x: 600, y: 790 })).toEqual({
			x: 580,
			y: 780,
			width: 32,
			height: 12
		});
		expect(normalizeBoundingBox({ x: 20, y: 10 }, { x: 0, y: 0 })).toEqual({
			x: 0,
			y: 0,
			width: 20,
			height: 10
		});
	});
});

describe('clientToPagePoint', () => {
	// A page drawn at 1.5x: 918x1188 px with its top-left at (100, 50).
	const size = { width: 918, height: 1188 };

	it('maps a pointer on an unrotated page into 612x792 units', () => {
		const rect = { left: 100, top: 50, width: 918, height: 1188 };
		expect(clientToPagePoint({ x: 100, y: 50 }, rect, size, 0)).toEqual({ x: 0, y: 0 });
		expect(clientToPagePoint({ x: 559, y: 644 }, rect, size, 0)).toEqual({ x: 306, y: 396 });
		expect(clientToPagePoint({ x: 1018, y: 1238 }, rect, size, 0)).toEqual({ x: 612, y: 792 });
	});

	it('clamps pointers outside the page to its edge', () => {
		const rect = { left: 100, top: 50, width: 918, height: 1188 };
		expect(clientToPagePoint({ x: 0, y: 2000 }, rect, size, 0)).toEqual({ x: 0, y: 792 });
	});

	it('undoes the page rotation', () => {
		// Turned 90deg clockwise the page box is 1188 wide and 918 tall; the
		// page's top-left corner is now at the box's top-right.
		const rect = { left: 0, top: 0, width: 1188, height: 918 };
		const corner = clientToPagePoint({ x: 1188, y: 0 }, rect, size, 90);
		expect(corner.x).toBeCloseTo(0);
		expect(corner.y).toBeCloseTo(0);
		const far = clientToPagePoint({ x: 0, y: 918 }, rect, size, 90);
		expect(far.x).toBeCloseTo(612);
		expect(far.y).toBeCloseTo(792);

		const upsideDown = { left: 0, top: 0, width: 918, height: 1188 };
		const flipped = clientToPagePoint({ x: 918, y: 1188 }, upsideDown, size, 180);
		expect(flipped.x).toBeCloseTo(0);
		expect(flipped.y).toBeCloseTo(0);

		const left = clientToPagePoint({ x: 0, y: 918 }, rect, size, 270);
		expect(left.x).toBeCloseTo(0);
		expect(left.y).toBeCloseTo(0);
	});

	it('returns the page origin for an unmeasured page', () => {
		const rect = { left: 0, top: 0, width: 0, height: 0 };
		expect(clientToPagePoint({ x: 10, y: 10 }, rect, { width: 0, height: 0 }, 0)).toEqual({ x: 0, y: 0 });
	});
});

describe('moving fields', () => {
	const bbox = { x: 300, y: 504, width: 250, height: 58 };

	it('moves the box under the pointer, keeping the grab offset (upstream drag)', () => {
		expect(moveBoundingBox(bbox, { x: 120, y: 200 }, { x: 20, y: 10 })).toEqual({
			x: 100,
			y: 190,
			width: 250,
			height: 58
		});
	});

	it('keeps the whole box on the page', () => {
		expect(moveBoundingBox(bbox, { x: 612, y: 792 }, { x: 0, y: 0 })).toEqual({
			x: 362,
			y: 734,
			width: 250,
			height: 58
		});
		expect(moveBoundingBox(bbox, { x: 0, y: 0 }, { x: 50, y: 50 })).toMatchObject({ x: 0, y: 0 });
	});

	it('nudges by whole units and stops at the page edge', () => {
		expect(nudgeBoundingBox(bbox, 1, -10)).toEqual({ x: 301, y: 494, width: 250, height: 58 });
		expect(nudgeBoundingBox(bbox, 100, 0)).toMatchObject({ x: 362 });
	});

	it('stores new bounds and page on one field without touching the others', () => {
		const fields: SignatureField[] = [
			{ id: 'a', label: 'A', page: 1, bbox },
			{ id: 'b', label: 'B', page: 1, bbox }
		];
		const next = setFieldBounds(fields, 'a', { x: 10, y: 20, width: 96, height: 34 }, 2);
		expect(next[0]).toMatchObject({ page: 2, bbox: { x: 10, y: 20, width: 96, height: 34 } });
		expect(next[1]).toBe(fields[1]);
		expect(setFieldBounds(fields, 'a', { x: 1, y: 2, width: 96, height: 34 })[0].page).toBe(1);
		expect(setFieldBounds(fields, 'nope', bbox)).toBe(fields);
	});
});
