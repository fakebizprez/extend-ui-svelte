// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Page slices of the editing surface for the thumbnail rail.
import { describe, expect, it } from 'vitest';
import { pageAt, paginate } from './pages.js';

describe('paginate', () => {
	it('slices measured blocks into pages and records the blocks each page shows', () => {
		const pages = paginate(
			[
				{ top: 0, height: 100 },
				{ top: 100, height: 100 },
				{ top: 200, height: 900 },
				{ top: 1100, height: 50 }
			],
			500
		);
		expect(pages).toEqual([
			{ pageNumber: 1, top: 0, height: 500, firstBlock: 0, lastBlock: 2, firstBlockTop: 0 },
			{ pageNumber: 2, top: 500, height: 500, firstBlock: 2, lastBlock: 2, firstBlockTop: 200 },
			{ pageNumber: 3, top: 1000, height: 500, firstBlock: 2, lastBlock: 3, firstBlockTop: 200 }
		]);
	});

	it('always has one page', () => {
		expect(paginate([], 800)).toEqual([
			{ pageNumber: 1, top: 0, height: 800, firstBlock: 0, lastBlock: -1, firstBlockTop: 0 }
		]);
	});

	it('starts a new page at each hard break', () => {
		const blocks = [
			{ top: 0, height: 100 },
			{ top: 100, height: 100 },
			{ top: 200, height: 700 }
		];
		const pages = paginate(blocks, 500, [100, 100, 0, 650]);
		expect(pages.map(({ top, height }) => [top, height])).toEqual([
			[0, 100],
			[100, 500],
			[600, 50],
			[650, 500]
		]);
		expect(pages.map((page) => [page.firstBlock, page.lastBlock])).toEqual([
			[0, 0],
			[1, 2],
			[2, 2],
			[2, 2]
		]);
	});
});

describe('pageAt', () => {
	it('maps an offset to its page, clamped to the first and last page', () => {
		const pages = paginate([{ top: 0, height: 1200 }], 500, [300]);
		expect(pages.map((page) => page.top)).toEqual([0, 300, 800]);
		expect(pageAt(0, pages)).toBe(1);
		expect(pageAt(299, pages)).toBe(1);
		expect(pageAt(300, pages)).toBe(2);
		expect(pageAt(5000, pages)).toBe(3);
		expect(pageAt(-20, pages)).toBe(1);
	});
});
