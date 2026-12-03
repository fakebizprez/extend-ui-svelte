// MIT License — Svelte 5 port of Extend UI pdf-viewer. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	buildThumbnailLayout,
	nextPageSelection,
	pageIndexRange,
	THUMBNAIL_GAP,
	THUMBNAIL_PANE_PADDING_Y,
	visibleThumbnailItems
} from './thumbnails.js';

describe('buildThumbnailLayout', () => {
	it('stacks thumbnails at the upstream width with their aspect ratio', () => {
		const { items, totalHeight } = buildThumbnailLayout([
			{ width: 612, height: 792 },
			{ width: 792, height: 612 }
		]);
		expect(items[0]).toMatchObject({ pageIndex: 0, width: 92, height: 119, top: THUMBNAIL_PANE_PADDING_Y });
		expect(items[1].height).toBe(71);
		expect(items[1].top).toBe(items[0].top + items[0].wrapperHeight + THUMBNAIL_GAP);
		expect(totalHeight).toBe(items[1].top + items[1].wrapperHeight + THUMBNAIL_PANE_PADDING_Y);
	});
});

describe('visibleThumbnailItems', () => {
	const { items } = buildThumbnailLayout(Array.from({ length: 50 }, () => ({ width: 612, height: 792 })));

	it('windows the list around the viewport', () => {
		const visible = visibleThumbnailItems(items, items[20].top, 400, 2);
		expect(visible[0].pageIndex).toBe(18);
		expect(visible.length).toBeLessThan(10);
	});

	it('renders a small first batch before the pane is measured', () => {
		expect(visibleThumbnailItems(items, 0, 0, 3)).toHaveLength(6);
	});
});

describe('nextPageSelection', () => {
	it('replaces, toggles and selects ranges like upstream', () => {
		const replaced = nextPageSelection(new Set([0]), 0, 3, 'replace');
		expect([...replaced.selection]).toEqual([3]);

		const toggled = nextPageSelection(replaced.selection, replaced.anchor, 5, 'toggle');
		expect([...toggled.selection].sort()).toEqual([3, 5]);
		expect(toggled.anchor).toBe(5);

		const untoggled = nextPageSelection(toggled.selection, toggled.anchor, 3, 'toggle');
		expect([...untoggled.selection]).toEqual([5]);

		const ranged = nextPageSelection(untoggled.selection, 5, 2, 'range');
		expect([...ranged.selection]).toEqual([2, 3, 4, 5]);
		expect(ranged.anchor).toBe(5);
	});

	it('builds inclusive ranges in either direction', () => {
		expect([...pageIndexRange(4, 2)]).toEqual([2, 3, 4]);
	});
});
