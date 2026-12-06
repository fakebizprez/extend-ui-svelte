// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Incremental page measuring for the "Toggle pages" rail. Measuring a block
// forces its layout (blocks skip layout off screen through content-visibility),
// so the editor keeps each block's metrics and, after an edit, measures only
// the blocks that changed. Positions are rebuilt from the cached metrics; the
// result matches measuring every block (see page-measure.test.ts).

import type { MeasuredBlock } from './pages.js';

/** A top-level block's size and its offset from the block before it, in CSS pixels at 100% zoom. */
export interface BlockMetrics {
	/** Not rendered (display: none): it takes no space. */
	hidden: boolean;
	/** From the bottom of the previous shown block (or the top of the text area) to this block's top. */
	gap: number;
	height: number;
	/** Hard page breaks inside the block (bottoms of page-break elements), from the block's top. */
	innerBreaks: readonly number[];
	/** The block starts a new page (page-break-before, or the block before it ends a new-page section). */
	breakBefore: boolean;
}

/** What a measurement depends on: when any of it changes, the block is measured again. */
export interface BlockKey {
	id: string;
	/** The model block; edits replace block objects. */
	block: object;
	/** The rendered element; the renderer replaces it when the block or the render options change. */
	element: object;
	hidden: boolean;
	/** The list marker, which earlier paragraphs can change without touching this block. */
	marker: string | null;
}

/** Metrics as cached per block id. `breakBefore` comes from the model on every pass. */
export interface CachedMetrics extends Omit<BlockMetrics, 'breakBefore'> {
	key: BlockKey;
	/** Id of the shown block the gap was measured from (null: the text top). */
	prevId: string | null;
}

/**
 * Indexes of the blocks to measure: blocks that are new or changed, and shown
 * blocks whose gap may have changed because the shown block before them is a
 * different one or changed itself (its margins and size set the gap).
 */
export function staleBlocks(keys: readonly BlockKey[], cache: ReadonlyMap<string, CachedMetrics>): number[] {
	const stale: number[] = [];
	let previous: { id: string; changed: boolean } | null = null;
	keys.forEach((key, index) => {
		const cached = cache.get(key.id);
		const changed =
			!cached ||
			cached.key.block !== key.block ||
			cached.key.element !== key.element ||
			cached.key.hidden !== key.hidden ||
			cached.key.marker !== key.marker;
		const gapChanged = !key.hidden && (cached?.prevId !== (previous?.id ?? null) || Boolean(previous?.changed));
		if (changed || gapChanged) stale.push(index);
		if (!key.hidden) previous = { id: key.id, changed };
	});
	return stale;
}

/** The cache for the next pass: each block's metrics by block id. */
export function metricsById(entries: readonly CachedMetrics[]): Map<string, CachedMetrics> {
	return new Map(entries.map((entry) => [entry.key.id, entry]));
}

/**
 * Block positions and hard breaks from per-block metrics, in the coordinates
 * `paginate` takes. Hidden blocks sit, empty, where the previous block ends.
 */
export function layoutBlocks(metrics: readonly BlockMetrics[]): { measured: MeasuredBlock[]; breaks: number[] } {
	const measured: MeasuredBlock[] = [];
	const breaks: number[] = [];
	let bottom = 0;
	for (const block of metrics) {
		if (block.hidden) {
			measured.push({ top: bottom, height: 0 });
			continue;
		}
		const top = bottom + block.gap;
		measured.push({ top, height: block.height });
		if (block.breakBefore) breaks.push(top);
		for (const offset of block.innerBreaks) breaks.push(top + offset);
		bottom = top + block.height;
	}
	return { measured, breaks };
}

/**
 * Runs `run` when the browser is idle (a timeout after `fallbackMs` where
 * requestIdleCallback is missing). Returns a function that cancels it.
 */
export function scheduleIdle(run: () => void, fallbackMs = 300): () => void {
	if (typeof requestIdleCallback === 'function') {
		const id = requestIdleCallback(() => run(), { timeout: 1000 });
		return () => cancelIdleCallback(id);
	}
	const timer = setTimeout(run, fallbackMs);
	return () => clearTimeout(timer);
}
