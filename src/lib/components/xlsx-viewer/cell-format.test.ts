// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	alignmentCss,
	borderCss,
	borderLine,
	cellColors,
	cellFontSize,
	cellStyleView,
	generalJustify
} from './cell-format.js';

describe('cellStyleView', () => {
	it('maps fonts, fills, borders and alignment to inline CSS', () => {
		const view = cellStyleView({
			bold: true,
			italic: true,
			underline: 'double',
			strike: true,
			fontSize: 22,
			fontName: 'Calibri',
			color: '#ffffff',
			fill: '#1f4e79',
			horizontal: 'center',
			vertical: 'top',
			wrap: true,
			border: { bottom: { style: 'double', color: '#1F4E79' }, left: { style: 'thin' } }
		});
		expect(view.css.split('; ')).toEqual([
			'background: #1F4E79',
			'color: #FFFFFF',
			'font-weight: 700',
			'font-style: italic',
			'text-decoration-line: underline line-through',
			'text-decoration-style: double',
			'font-size: 26px',
			'font-family: "Calibri", var(--xlsx-font-family)',
			'border-bottom: 3px double #1F4E79',
			'border-left: 1px solid var(--xlsx-fg)'
		]);
		expect(view).toMatchObject({ justify: 'center', align: 'flex-start', wrap: true });
	});

	it('scales font size and indent with zoom', () => {
		expect(cellStyleView({ fontSize: 11 }, 2).css).toBe('');
		expect(cellStyleView({ fontSize: 22 }, 0.5).css).toBe('font-size: 13px');
		expect(cellStyleView({ indent: 1 }, 2).css).toBe('padding-left: 34px');
		expect(cellStyleView({ indent: 1, horizontal: 'right' }).css).toBe('padding-right: 17px');
	});

	it('leaves automatic-looking black text and white fills to the theme', () => {
		expect(cellStyleView({ color: '#000000' }).css).toBe('');
		expect(cellStyleView({ fill: '#FFFFFF', color: '#000000' }).css).toBe('');
		// On a fill, black text is kept so it stays readable in dark mode.
		expect(cellStyleView({ fill: '#FFF2CC', color: '#000000' }).css).toBe(
			'background: #FFF2CC; color: #000000'
		);
	});

	it('never lets file values inject CSS', () => {
		const view = cellStyleView({
			color: 'red; background: url(x)',
			fill: '#12345',
			fontName: 'Evil"; background: url(x); x: "',
			border: { top: { style: 'thin', color: 'url(x)' } }
		});
		expect(view.css).toBe(
			'font-family: "Evil background urlx x", var(--xlsx-font-family); border-top: 1px solid var(--xlsx-fg)'
		);
	});

	it('returns an empty view for a missing style', () => {
		expect(cellStyleView(undefined)).toEqual({ css: '', wrap: false });
	});
});

describe('alignment', () => {
	it('aligns General cells like Excel', () => {
		expect(generalJustify(12)).toBe('flex-end');
		expect(generalJustify(true)).toBe('center');
		expect(generalJustify({ code: '#N/A' })).toBe('center');
		expect(generalJustify('text')).toBe('flex-start');
		expect(generalJustify(null)).toBe('flex-start');
	});

	it('writes justify, text-align and optional vertical alignment', () => {
		expect(alignmentCss('flex-end', undefined)).toBe('justify-content: flex-end; text-align: right');
		expect(alignmentCss('center', 'flex-start')).toBe(
			'justify-content: center; text-align: center; align-items: flex-start'
		);
	});

	it('maps unknown border styles to a thin solid line', () => {
		expect(borderCss({ style: 'mystery', color: '#00FF00' })).toBe('1px solid #00FF00');
	});
});

describe('canvas helpers', () => {
	it('gives fill and text colors with the same theme rules as the grid CSS', () => {
		expect(cellColors({ fill: '#ffeb9c', color: '#9c5700' })).toEqual({ fill: '#FFEB9C', color: '#9C5700' });
		expect(cellColors({ fill: '#ffffff', color: '#000000' })).toEqual({});
		expect(cellColors({ fill: '#dbeafe', color: '#000000' })).toEqual({ fill: '#DBEAFE', color: '#000000' });
		expect(cellColors({ fill: 'red;x', color: 'url(x)' })).toEqual({});
		expect(cellColors(undefined)).toEqual({});
	});

	it('gives border widths and colors', () => {
		expect(borderLine({ style: 'medium', color: '#ff0000' })).toEqual({ width: 2, color: '#FF0000' });
		expect(borderLine({ style: 'thick' })).toEqual({ width: 3, color: undefined });
		expect(borderLine({ style: 'unknown' })).toEqual({ width: 1, color: undefined });
	});

	it('gives font sizes in px', () => {
		expect(cellFontSize(undefined)).toBe(13);
		expect(cellFontSize({ fontSize: 22 }, 2)).toBe(52);
	});
});
