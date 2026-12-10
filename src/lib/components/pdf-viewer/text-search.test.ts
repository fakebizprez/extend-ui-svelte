// MIT License — Svelte 5 port of Extend UI pdf-viewer. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	findTextMatches,
	normalizeSearchQuery,
	textItemSliceRect,
	type PdfTextItem
} from './text-search.js';

function item(str: string, overrides: Partial<PdfTextItem> = {}): PdfTextItem {
	return { str, hasEOL: false, x: 10, y: 100, width: str.length * 10, height: 10, angle: 0, ...overrides };
}

describe('textItemSliceRect', () => {
	it('slices horizontal text in proportion to its characters', () => {
		expect(textItemSliceRect(item('abcd'), 1, 3)).toEqual({ left: 20, top: 92, width: 20, height: 10 });
	});

	it('bounds vertical text', () => {
		const rect = textItemSliceRect(item('ab', { angle: Math.PI / 2 }), 0, 2);
		expect(rect.left).toBeCloseTo(8);
		expect(rect.top).toBeCloseTo(100);
		expect(rect.width).toBeCloseTo(10);
		expect(rect.height).toBeCloseTo(20);
	});
});

describe('findTextMatches', () => {
	it('returns nothing for a blank query', () => {
		expect(findTextMatches([[item('Total')]], '   ')).toEqual([]);
	});

	it('matches case-insensitively across pages, in page order', () => {
		const matches = findTextMatches([[item('Invoice total')], [item('TOTAL due')]], 'total');
		expect(matches.map((match) => match.pageIndex)).toEqual([0, 1]);
		expect(matches[0].rects).toEqual([{ left: 90, top: 92, width: 50, height: 10 }]);
	});

	it('finds every non-overlapping match in one item', () => {
		expect(findTextMatches([[item('aaaa')]], 'aa')).toHaveLength(2);
	});

	it('matches across text items and collapses whitespace', () => {
		const pages = [[item('Net', { hasEOL: true }), item('30   days', { y: 120 })]];
		const [match] = findTextMatches(pages, 'net 30 days');
		expect(match.rects).toHaveLength(2);
		expect(match.rects[1].top).toBe(112);
	});

	it('normalizes queries like page text', () => {
		expect(normalizeSearchQuery('  Due\n Date ')).toBe('due date');
	});
});
