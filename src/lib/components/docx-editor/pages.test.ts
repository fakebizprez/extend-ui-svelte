// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Page slices of the editing surface for the thumbnail rail.
import { describe, expect, it } from 'vitest';
import { pageAt, paginate } from './pages.js';

describe('paginate', () => {
	it('slices measured blocks into pages and keeps the text that starts on each', () => {
		const pages = paginate(
			[
				{ top: 0, height: 100, text: 'Alpha' },
				{ top: 100, height: 100, text: ' Beta ' },
				{ top: 200, height: 900, text: 'Tall table' },
				{ top: 1100, height: 50, text: 'Delta' }
			],
			500
		);
		expect(pages).toEqual([
			{ pageNumber: 1, excerpt: 'Alpha Beta Tall table' },
			{ pageNumber: 2, excerpt: 'Tall table' },
			{ pageNumber: 3, excerpt: 'Delta' }
		]);
	});

	it('always has one page, and shortens long excerpts', () => {
		expect(paginate([], 800)).toEqual([{ pageNumber: 1, excerpt: '' }]);
		const [page] = paginate([{ top: 0, height: 10, text: 'x'.repeat(400) }], 800);
		expect(page.excerpt).toHaveLength(160);
		expect(page.excerpt.endsWith('…')).toBe(true);
	});
});

describe('pageAt', () => {
	it('maps an offset to its page, clamped to the page count', () => {
		expect(pageAt(0, 500, 3)).toBe(1);
		expect(pageAt(749, 500, 3)).toBe(2);
		expect(pageAt(5000, 500, 3)).toBe(3);
		expect(pageAt(-20, 500, 3)).toBe(1);
	});
});
