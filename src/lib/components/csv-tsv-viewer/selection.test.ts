// MIT License — Svelte 5 port of Extend UI csv-viewer. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	clipboardHtml,
	clipboardText,
	moveCell,
	normalizeRange,
	rangeAddress,
	rangeContains
} from './selection.js';

describe('CSV selection ranges', () => {
	it('normalizes corners and tests membership', () => {
		const range = normalizeRange({ row: 3, col: 2 }, { row: 1, col: 0 });
		expect(range).toEqual({ start: { row: 1, col: 0 }, end: { row: 3, col: 2 } });
		expect(rangeContains(range, 2, 1)).toBe(true);
		expect(rangeContains(range, 4, 1)).toBe(false);
	});

	it('names a range with column letters and 1-based rows', () => {
		expect(rangeAddress(normalizeRange({ row: 0, col: 1 }, { row: 0, col: 1 }))).toBe('B1');
		expect(rangeAddress(normalizeRange({ row: 0, col: 0 }, { row: 2, col: 27 }))).toBe('A1:AB3');
	});
});

describe('moveCell', () => {
	const bounds = { rowCount: 10, colCount: 4, pageRows: 3 };
	const key = (k: string, extra: Partial<KeyboardEvent> = {}) =>
		({ key: k, ctrlKey: false, metaKey: false, ...extra }) as KeyboardEvent;

	it('moves with the arrows and stops at the edges', () => {
		expect(moveCell(key('ArrowDown'), { row: 0, col: 0 }, bounds)).toEqual({ row: 1, col: 0 });
		expect(moveCell(key('ArrowUp'), { row: 0, col: 0 }, bounds)).toEqual({ row: 0, col: 0 });
		expect(moveCell(key('ArrowRight'), { row: 0, col: 3 }, bounds)).toEqual({ row: 0, col: 3 });
		expect(moveCell(key('ArrowLeft'), { row: 0, col: 3 }, bounds)).toEqual({ row: 0, col: 2 });
	});

	it('jumps with Ctrl/Cmd, Home, End and the page keys', () => {
		expect(moveCell(key('ArrowDown', { metaKey: true }), { row: 2, col: 1 }, bounds)).toEqual({
			row: 9,
			col: 1
		});
		expect(moveCell(key('Home'), { row: 2, col: 3 }, bounds)).toEqual({ row: 2, col: 0 });
		expect(moveCell(key('End', { ctrlKey: true }), { row: 2, col: 0 }, bounds)).toEqual({
			row: 9,
			col: 3
		});
		expect(moveCell(key('PageDown'), { row: 8, col: 1 }, bounds)).toEqual({ row: 9, col: 1 });
		expect(moveCell(key('PageUp'), { row: 4, col: 1 }, bounds)).toEqual({ row: 1, col: 1 });
		expect(moveCell(key('a'), { row: 4, col: 1 }, bounds)).toBeNull();
	});
});

describe('CSV clipboard', () => {
	it('writes tab-separated text, quoting fields that need it', () => {
		expect(clipboardText([['a', 'b\tc'], ['say "hi"', 'x']])).toBe('a\t"b\tc"\n"say ""hi"""\tx');
	});

	it('writes an escaped HTML table', () => {
		expect(clipboardHtml([['<b>', 'a&b']])).toBe(
			'<table style="border-collapse:collapse"><tr><td>&lt;b&gt;</td><td>a&amp;b</td></tr></table>'
		);
	});
});
