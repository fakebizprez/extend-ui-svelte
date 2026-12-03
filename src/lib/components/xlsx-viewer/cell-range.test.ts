// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import { clipboardHtml, clipboardText, normalizeRange, rangeContains, rangeSize } from './cell-range.js';

describe('cell ranges', () => {
	it('normalizes two corners into a top-left to bottom-right range', () => {
		const range = normalizeRange({ row: 4, col: 1 }, { row: 2, col: 3 });
		expect(range).toEqual({ start: { row: 2, col: 1 }, end: { row: 4, col: 3 } });
		expect(rangeContains(range, 3, 2)).toBe(true);
		expect(rangeContains(range, 1, 2)).toBe(false);
		expect(rangeSize(range)).toEqual({ rows: 3, cols: 3 });
	});

	it('writes tab-separated text, quoting fields that need it, like spreadsheets', () => {
		expect(clipboardText([['a', 'b'], ['c\td', 'say "hi"\nthere']])).toBe(
			'a\tb\n"c\td"\t"say ""hi""\nthere"'
		);
	});

	it('writes an escaped HTML table', () => {
		expect(clipboardHtml([['<b>', 'x & y']])).toBe(
			'<table style="border-collapse:collapse"><tr><td>&lt;b&gt;</td><td>x &amp; y</td></tr></table>'
		);
	});
});
