// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Style resolution and number formats: runs in the jsdom (client) project for DOMParser.
import { describe, expect, it } from 'vitest';
import { SSF } from 'xlsx';
import { formatNumber, resolveCellStyle } from './cell-style.js';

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
	it('prints numbers with a code, falling back to the plain number', () => {
		expect(formatNumber(0.1234, '0.00%', SSF)).toBe('12.34%');
		expect(formatNumber(1234.5, '"$"#,##0.00', SSF)).toBe('$1,234.50');
		expect(formatNumber(1234.5, 'General', SSF)).toBe('1234.5');
		expect(formatNumber(1234.5, '0.00', null)).toBe('1234.5');
	});

	it('prints dates from the 1900 system, or the 1904 system when the workbook uses it', () => {
		expect(formatNumber(45000, 'yyyy-mm-dd', SSF)).toBe('2023-03-15');
		expect(formatNumber(45000, 'yyyy-mm-dd', SSF, false)).toBe('2023-03-15');
		expect(formatNumber(45000, 'yyyy-mm-dd', SSF, true)).toBe('2027-03-16');
		expect(formatNumber(0, 'yyyy-mm-dd', SSF, true)).toBe('1904-01-01');
	});

	it('picks the section for negatives, prints text as is, and counts elapsed hours', () => {
		expect(formatNumber(1234, '#,##0;[Red]-#,##0', SSF)).toBe('1,234');
		expect(formatNumber(-1234, '#,##0;[Red]-#,##0', SSF)).toBe('-1,234');
		expect(formatNumber(12.5, '@', SSF)).toBe('12.5');
		expect(formatNumber(1.5, '[h]:mm', SSF)).toBe('36:00');
		expect(formatNumber(1.5, '[h]:mm', SSF, true)).toBe('36:00');
	});
});
