// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Incremental page measuring for the thumbnail rail: cached block metrics give
// the same page slices as measuring every block.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	layoutBlocks,
	scheduleIdle,
	staleBlocks,
	type BlockKey,
	type BlockMetrics,
	type CachedMetrics
} from './page-measure.js';
import { paginate, type MeasuredBlock } from './pages.js';

/** One laid-out top-level block, in viewport pixels, like getBoundingClientRect. */
interface Box {
	hidden?: boolean;
	top: number;
	height: number;
	/** Bottoms of page-break elements inside the block (viewport pixels). */
	pageBreaks?: number[];
	breakBefore?: boolean;
}

/** The previous measurePages: every block's absolute top, scaled into page coordinates. */
function measureFully(boxes: readonly Box[], textTop: number, scale: number) {
	const y = (viewportY: number) => (viewportY - textTop) / scale;
	const measured: MeasuredBlock[] = [];
	const breaks: number[] = [];
	for (const box of boxes) {
		if (box.hidden) {
			const last = measured.at(-1);
			measured.push({ top: last ? last.top + last.height : 0, height: 0 });
			continue;
		}
		measured.push({ top: y(box.top), height: box.height / scale });
		if (box.breakBefore) breaks.push(y(box.top));
		for (const bottom of box.pageBreaks ?? []) breaks.push(y(bottom));
	}
	return { measured, breaks };
}

/** Per-block metrics: each block relative to the previous shown block, as the cache keeps them. */
function metricsOf(boxes: readonly Box[], textTop: number, scale: number): BlockMetrics[] {
	let previousBottom = textTop;
	return boxes.map((box) => {
		if (box.hidden) return { hidden: true, gap: 0, height: 0, innerBreaks: [], breakBefore: false };
		const metrics: BlockMetrics = {
			hidden: false,
			gap: (box.top - previousBottom) / scale,
			height: box.height / scale,
			innerBreaks: (box.pageBreaks ?? []).map((bottom) => (bottom - box.top) / scale),
			breakBefore: Boolean(box.breakBefore)
		};
		previousBottom = box.top + box.height;
		return metrics;
	});
}

// Integer viewport boxes at 100% zoom, so both paths are exact.
const SAMPLE: Box[] = [
	{ hidden: true, top: 0, height: 0 },
	{ top: 104, height: 40 },
	{ top: 152, height: 300, pageBreaks: [300] },
	{ hidden: true, top: 0, height: 0 },
	{ top: 460, height: 600 },
	{ top: 1068, height: 20, breakBefore: true },
	{ top: 1100, height: 900 },
	{ top: 2000, height: 10 }
];

describe('layoutBlocks', () => {
	it('gives the same blocks, breaks and pages as measuring every block', () => {
		const full = measureFully(SAMPLE, 96, 1);
		const incremental = layoutBlocks(metricsOf(SAMPLE, 96, 1));
		expect(incremental).toEqual(full);
		expect(paginate(incremental.measured, 864, incremental.breaks)).toEqual(
			paginate(full.measured, 864, full.breaks)
		);
	});

	it('matches the full measure at a zoom, within float rounding', () => {
		const zoomed = SAMPLE.map((box) => ({
			...box,
			top: box.top * 1.1,
			height: box.height * 1.1,
			pageBreaks: box.pageBreaks?.map((bottom) => bottom * 1.1)
		}));
		const full = measureFully(zoomed, 96 * 1.1, 1.1);
		const incremental = layoutBlocks(metricsOf(zoomed, 96 * 1.1, 1.1));
		incremental.measured.forEach((block, index) => {
			expect(block.top).toBeCloseTo(full.measured[index].top, 6);
			expect(block.height).toBeCloseTo(full.measured[index].height, 6);
		});
		expect(incremental.breaks.length).toBe(full.breaks.length);
		incremental.breaks.forEach((y, index) => expect(y).toBeCloseTo(full.breaks[index], 6));
	});

	it('moves every later block when one block grows, without remeasuring them', () => {
		const metrics = metricsOf(SAMPLE, 96, 1);
		metrics[2] = { ...metrics[2], height: metrics[2].height + 1000 };
		const grown = SAMPLE.map((box, index) =>
			index === 2 ? { ...box, height: box.height + 1000 } : index > 2 && !box.hidden ? { ...box, top: box.top + 1000 } : box
		);
		expect(layoutBlocks(metrics)).toEqual(measureFully(grown, 96, 1));
	});

	it('starts hidden leading blocks at the text top', () => {
		expect(layoutBlocks([{ hidden: true, gap: 0, height: 0, innerBreaks: [], breakBefore: true }])).toEqual({
			measured: [{ top: 0, height: 0 }],
			breaks: []
		});
	});
});

describe('staleBlocks', () => {
	const key = (id: string, overrides: Partial<BlockKey> = {}): BlockKey => ({
		id,
		block: { id },
		element: { id },
		hidden: false,
		marker: null,
		...overrides
	});
	const cacheOf = (keys: BlockKey[]): Map<string, CachedMetrics> => {
		const cache = new Map<string, CachedMetrics>();
		let previous: string | null = null;
		for (const k of keys) {
			cache.set(k.id, { key: k, prevId: k.hidden ? null : previous, hidden: k.hidden, gap: 0, height: 10, innerBreaks: [] });
			if (!k.hidden) previous = k.id;
		}
		return cache;
	};

	it('finds nothing to measure when no block changed', () => {
		const keys = [key('a'), key('b'), key('c')];
		expect(staleBlocks(keys, cacheOf(keys))).toEqual([]);
	});

	it('remeasures a replaced block and the gap of the block after it', () => {
		const keys = [key('a'), key('b'), key('c'), key('d')];
		const cache = cacheOf(keys);
		const edited = [keys[0], key('b'), keys[2], keys[3]];
		expect(staleBlocks(edited, cache)).toEqual([1, 2]);
	});

	it('measures new blocks and the block after an insertion or a deletion', () => {
		const keys = [key('a'), key('b'), key('c'), key('d')];
		const cache = cacheOf(keys);
		expect(staleBlocks([keys[0], key('new'), keys[1], keys[2], keys[3]], cache)).toEqual([1, 2]);
		expect(staleBlocks([keys[0], keys[2], keys[3]], cache)).toEqual([1]);
	});

	it('treats a new element, a hidden toggle or a new list marker as a change', () => {
		const keys = [key('a'), key('b'), key('c')];
		const cache = cacheOf(keys);
		expect(staleBlocks([keys[0], { ...keys[1], element: {} }, keys[2]], cache)).toEqual([1, 2]);
		expect(staleBlocks([keys[0], { ...keys[1], marker: '2.' }, keys[2]], cache)).toEqual([1, 2]);
		// Hiding b: c now follows a, so its gap is measured again.
		expect(staleBlocks([keys[0], { ...keys[1], hidden: true }, keys[2]], cache)).toEqual([1, 2]);
	});

	it('measures everything when the cache is empty', () => {
		expect(staleBlocks([key('a'), key('b')], new Map())).toEqual([0, 1]);
	});
});

describe('scheduleIdle', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it('runs in an idle callback and can be cancelled', () => {
		const callbacks = new Map<number, () => void>();
		vi.stubGlobal('requestIdleCallback', (run: () => void) => {
			callbacks.set(7, run);
			return 7;
		});
		const cancelIdle = vi.fn((id: number) => callbacks.delete(id));
		vi.stubGlobal('cancelIdleCallback', cancelIdle);
		const run = vi.fn();
		const cancel = scheduleIdle(run);
		callbacks.get(7)?.();
		expect(run).toHaveBeenCalledTimes(1);
		scheduleIdle(run)();
		expect(cancelIdle).toHaveBeenCalledWith(7);
		void cancel;
	});

	it('falls back to a timeout without requestIdleCallback', () => {
		vi.useFakeTimers();
		vi.stubGlobal('requestIdleCallback', undefined);
		const run = vi.fn();
		scheduleIdle(run, 300);
		vi.advanceTimersByTime(299);
		expect(run).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(run).toHaveBeenCalledTimes(1);
		const cancelled = vi.fn();
		scheduleIdle(cancelled, 300)();
		vi.advanceTimersByTime(300);
		expect(cancelled).not.toHaveBeenCalled();
	});
});
