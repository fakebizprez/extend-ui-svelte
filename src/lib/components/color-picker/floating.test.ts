// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Placement math for the color picker's popover and tooltips, checked against
// Base UI's Positioner defaults (Floating UI offset, flip, shift with limit).
import { describe, expect, it } from 'vitest';
import { computePosition, type Rect } from './floating.js';

const viewport = { width: 1000, height: 800 };
const anchor: Rect = { x: 500, y: 100, width: 40, height: 20 };
const popup = { width: 200, height: 100 };

describe('computePosition', () => {
	it('places the popup below the anchor, aligned to its start, past the side offset', () => {
		expect(computePosition(anchor, popup, viewport, { side: 'bottom', align: 'start', sideOffset: 8 })).toMatchObject({
			x: 500,
			y: 128,
			side: 'bottom',
			align: 'start'
		});
	});

	it('aligns end edges and centers like Base UI', () => {
		expect(computePosition(anchor, popup, viewport, { align: 'end' })).toMatchObject({ x: 340, y: 120 });
		// Base UI defaults: side bottom, align center, no offsets.
		expect(computePosition(anchor, popup, viewport)).toMatchObject({
			x: 420,
			y: 120,
			side: 'bottom',
			align: 'center'
		});
	});

	it('applies alignOffset inward: forward for start and center, backward for end', () => {
		expect(computePosition(anchor, popup, viewport, { align: 'start', alignOffset: 4 }).x).toBe(504);
		expect(computePosition(anchor, popup, viewport, { align: 'center', alignOffset: 4 }).x).toBe(424);
		expect(computePosition(anchor, popup, viewport, { align: 'end', alignOffset: 4 }).x).toBe(336);
	});

	it('flips to the top when the bottom overflows and the top fits', () => {
		const low = { ...anchor, y: 700 };
		expect(computePosition(low, popup, viewport, { side: 'bottom', sideOffset: 8 })).toMatchObject({
			y: 592,
			side: 'top'
		});
		// Flips back down for a top placement near the top edge.
		expect(computePosition(anchor, { ...popup, height: 120 }, viewport, { side: 'top', sideOffset: 8 })).toMatchObject({
			y: 128,
			side: 'bottom'
		});
	});

	it('keeps the side with less overflow when neither fits, and caps the available height', () => {
		const short = { width: 1000, height: 300 };
		const tall = { width: 200, height: 400 };
		const result = computePosition(anchor, tall, short, { side: 'bottom', sideOffset: 8 });
		expect(result).toMatchObject({ side: 'bottom', y: 128 });
		// Viewport height minus the 5px collision padding minus the popup's top.
		expect(result.availableHeight).toBe(167);
	});

	it('swaps start and end when the requested alignment overflows', () => {
		const nearLeft = { ...anchor, x: 10 };
		expect(computePosition(nearLeft, popup, viewport, { align: 'end' })).toMatchObject({ x: 10, align: 'start' });
		const nearRight = { ...anchor, x: 950 };
		expect(computePosition(nearRight, popup, viewport, { align: 'start' })).toMatchObject({
			x: 790,
			align: 'end'
		});
	});

	it('shifts along the alignment axis to stay inside the collision padding', () => {
		const nearRight = { ...anchor, x: 950 };
		expect(computePosition(nearRight, popup, viewport, { align: 'center' })).toMatchObject({
			x: 795,
			align: 'center'
		});
		expect(computePosition(nearRight, popup, viewport, { align: 'center', collisionPadding: 0 }).x).toBe(800);
	});

	it('never shifts the popup off its anchor, so it follows an anchor scrolled out of view', () => {
		const offscreen = { ...anchor, x: -300 };
		expect(computePosition(offscreen, popup, viewport, { align: 'start' }).x).toBe(-260);
	});

	it('reports the available width inside the collision padding', () => {
		expect(computePosition(anchor, popup, viewport).availableWidth).toBe(990);
		expect(computePosition(anchor, popup, { width: 3, height: 3 }).availableWidth).toBe(0);
	});

	it('places on the left and right sides along the vertical alignment axis', () => {
		expect(computePosition(anchor, popup, viewport, { side: 'right', align: 'start', sideOffset: 4 })).toMatchObject({
			x: 544,
			y: 100,
			side: 'right'
		});
		const nearRight = { ...anchor, x: 900 };
		expect(computePosition(nearRight, popup, viewport, { side: 'right', align: 'start' })).toMatchObject({
			x: 700,
			side: 'left'
		});
	});

	it('rounds to whole pixels', () => {
		const odd = { x: 100.4, y: 100.6, width: 41, height: 20 };
		const result = computePosition(odd, { width: 200, height: 100 }, viewport, { align: 'center' });
		expect(Number.isInteger(result.x)).toBe(true);
		expect(Number.isInteger(result.y)).toBe(true);
	});
});
