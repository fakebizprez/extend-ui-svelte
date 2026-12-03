// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Style resolution and number formats: runs in the jsdom (client) project for DOMParser.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SSF } from 'xlsx';
import { formatNumber, readCellNumberFormats, resolveCellStyle } from './cell-style.js';

describe('resolveCellStyle', () => {
	it('layers edits over the file format and removes what null or false turn off', () => {
		const file = {
			bold: true,
			italic: true,
			fill: '#FFF2CC',
			horizontal: 'left',
			border: { bottom: { style: 'thin' }, top: { style: 'double', color: '#1F4E79' } }
		};
		expect(
			resolveCellStyle(file, {
				italic: false,
				underline: true,
				fill: null,
				align: 'center',
				vertical: 'top',
				wrap: true,
				fontSize: 14,
				border: { bottom: null, left: { style: 'thick', color: '#111827' } }
			})
		).toEqual({
			bold: true,
			underline: 'single',
			horizontal: 'center',
			vertical: 'top',
			wrap: true,
			fontSize: 14,
			border: { top: { style: 'double', color: '#1F4E79' }, left: { style: 'thick', color: '#111827' } }
		});
		expect(resolveCellStyle(file, undefined)).toBe(file);
		expect(resolveCellStyle(undefined, { border: { top: null } })).toEqual({});
	});
});

describe('number formats', () => {
	it("reads each cell format's code, resolving built-in ids", async () => {
		const codes = await readCellNumberFormats(readFileSync('tests/fixtures/formatted.xlsx'));
		expect(codes[0]).toBe('General');
		expect(codes[2]).toBe('"$"#,##0.00');
		expect(codes[4]).toBe('0.0%');
		expect(await readCellNumberFormats(new Uint8Array([1, 2, 3]))).toEqual([]);
	});

	it('prints numbers with a code, falling back to the plain number', () => {
		expect(formatNumber(0.1234, '0.00%', SSF)).toBe('12.34%');
		expect(formatNumber(1234.5, '"$"#,##0.00', SSF)).toBe('$1,234.50');
		expect(formatNumber(1234.5, 'General', SSF)).toBe('1234.5');
		expect(formatNumber(1234.5, '0.00', null)).toBe('1234.5');
	});
});
