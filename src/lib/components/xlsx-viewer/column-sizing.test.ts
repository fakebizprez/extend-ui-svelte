// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	autofitColumnWidth,
	clampColumnWidth,
	COLUMN_RESIZE_STEP,
	estimateTextWidth,
	clampRowHeight,
	keyboardColumnWidth,
	keyboardRowHeight,
	MAX_COLUMN_WIDTH,
	MAX_ROW_HEIGHT,
	MIN_COLUMN_WIDTH,
	MIN_ROW_HEIGHT,
	ROW_RESIZE_STEP,
	wrappedLineCount,
	wrappedRowHeight
} from './column-sizing.js';
import { cellFont, cellTextInset } from './cell-format.js';

describe('column sizing', () => {
	it('clamps widths between a narrow minimum and 255 characters, as upstream', () => {
		expect(MIN_COLUMN_WIDTH).toBe(16);
		expect(MAX_COLUMN_WIDTH).toBe(1785);
		expect(clampColumnWidth(4)).toBe(MIN_COLUMN_WIDTH);
		expect(clampColumnWidth(5000)).toBe(MAX_COLUMN_WIDTH);
		expect(clampColumnWidth(120.4)).toBe(120);
		expect(clampColumnWidth(Number.NaN)).toBe(MIN_COLUMN_WIDTH);
	});

	it('steps with the arrow keys (Shift for four steps) and jumps with Home and End', () => {
		expect(COLUMN_RESIZE_STEP).toBe(16);
		expect(keyboardColumnWidth('ArrowRight', false, 100)).toBe(116);
		expect(keyboardColumnWidth('ArrowLeft', false, 100)).toBe(84);
		expect(keyboardColumnWidth('ArrowRight', true, 100)).toBe(164);
		expect(keyboardColumnWidth('ArrowLeft', true, 40)).toBe(MIN_COLUMN_WIDTH);
		expect(keyboardColumnWidth('Home', false, 100)).toBe(MIN_COLUMN_WIDTH);
		expect(keyboardColumnWidth('End', false, 100)).toBe(MAX_COLUMN_WIDTH);
		expect(keyboardColumnWidth('Enter', false, 100)).toBeNull();
	});

	it('fits a column to its widest text plus padding, or reports nothing to fit', () => {
		const measure = (text: string, font: string) => text.length * (font.startsWith('700') ? 8 : 7);
		const width = autofitColumnWidth(
			[
				{ text: 'North', font: '13px sans-serif', extra: 17 },
				{ text: 'Great Lakes', font: '13px sans-serif', extra: 17 },
				{ text: 'Region', font: '700 13px sans-serif', extra: 17 },
				{ text: '', font: '13px sans-serif', extra: 17 }
			],
			measure
		);
		expect(width).toBe(11 * 7 + 17);
		expect(autofitColumnWidth([{ text: '', font: '13px sans-serif', extra: 17 }], measure)).toBeNull();
		expect(autofitColumnWidth([{ text: 'x'.repeat(400), font: '13px a', extra: 0 }], measure)).toBe(
			MAX_COLUMN_WIDTH
		);
	});

	it('clamps row heights between 16px and 409pt and steps them with the arrow keys', () => {
		expect(MIN_ROW_HEIGHT).toBe(16);
		expect(MAX_ROW_HEIGHT).toBe(546);
		expect(clampRowHeight(3)).toBe(MIN_ROW_HEIGHT);
		expect(clampRowHeight(900)).toBe(MAX_ROW_HEIGHT);
		expect(clampRowHeight(Number.NaN)).toBe(MIN_ROW_HEIGHT);
		expect(ROW_RESIZE_STEP).toBe(4);
		expect(keyboardRowHeight('ArrowDown', false, 20)).toBe(24);
		expect(keyboardRowHeight('ArrowUp', false, 20)).toBe(16);
		expect(keyboardRowHeight('ArrowDown', true, 20)).toBe(36);
		expect(keyboardRowHeight('End', false, 20)).toBe(MAX_ROW_HEIGHT);
		expect(keyboardRowHeight('Home', false, 20)).toBe(MIN_ROW_HEIGHT);
		expect(keyboardRowHeight('ArrowRight', false, 20)).toBeNull();
	});

	it('counts wrapped lines word by word, breaking long words and line breaks', () => {
		// Each character is 10px wide.
		const measure = (text: string) => text.length * 10;
		expect(wrappedLineCount('', 100, '13px x', measure)).toBe(1);
		expect(wrappedLineCount('one two three', 100, '13px x', measure)).toBe(2);
		expect(wrappedLineCount('one two three four', 70, '13px x', measure)).toBe(3);
		expect(wrappedLineCount('abcdefghijklmnopqrstuvwxyz', 100, '13px x', measure)).toBe(3);
		expect(wrappedLineCount('a\nb\n\nc', 100, '13px x', measure)).toBe(4);
	});

	it('sizes a wrapped row from its line count and font size', () => {
		// One 13px line fits Excel's 15pt (20px) default row.
		expect(wrappedRowHeight(1, 13)).toBe(21);
		expect(wrappedRowHeight(3, 13)).toBe(55);
	});

	it('estimates text width from the font size when no canvas can measure it', () => {
		expect(estimateTextWidth('abcd', '700 20px Calibri')).toBe(48);
		expect(estimateTextWidth('abcd', 'italic 13px sans-serif')).toBeCloseTo(31.2);
	});

	it('builds a canvas font from a cell format', () => {
		expect(cellFont(undefined)).toBe('13px system-ui, sans-serif');
		expect(cellFont({ bold: true, italic: true, fontSize: 22, fontName: 'Calibri' })).toBe(
			'italic 700 26px "Calibri", system-ui, sans-serif'
		);
		// Padding on both sides, indent levels, and the side borders (the 1px grid line by default).
		expect(cellTextInset(undefined)).toBe(17);
		expect(cellTextInset({ indent: 2 })).toBe(35);
		expect(
			cellTextInset({ border: { left: { style: 'thick' }, right: { style: 'medium' } } })
		).toBe(21);
	});
});
