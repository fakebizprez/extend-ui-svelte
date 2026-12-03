// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	autofitColumnWidth,
	clampColumnWidth,
	COLUMN_RESIZE_STEP,
	estimateTextWidth,
	keyboardColumnWidth,
	MAX_COLUMN_WIDTH,
	MIN_COLUMN_WIDTH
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
