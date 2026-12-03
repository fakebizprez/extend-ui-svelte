// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import { XlsxCellError } from '../../engines/xlsx/xlsx.js';
import { fillSourceCell, fillTarget, sortedRows } from './sort-fill.js';

const range = (r1: number, c1: number, r2: number, c2: number) => ({
	start: { row: r1, col: c1 },
	end: { row: r2, col: c2 }
});

describe('sortedRows', () => {
	const values = [3, 'b', null, true, 'A', new XlsxCellError('#N/A'), 1, ''];
	const value = (row: number) => values[row] ?? null;
	const rows = values.map((_, index) => index);

	it('sorts numbers, then text ignoring case, booleans and errors, with blanks last', () => {
		expect(sortedRows(rows, value, 'ascending').map(value)).toEqual([
			1,
			3,
			'A',
			'b',
			true,
			values[5],
			null,
			''
		]);
	});

	it('reverses the order descending but keeps blanks last and ties in place', () => {
		expect(sortedRows(rows, value, 'descending').map(value)).toEqual([
			values[5],
			true,
			'b',
			'A',
			3,
			1,
			null,
			''
		]);
	});
});

describe('fill handle', () => {
	it('stretches the source along the axis the pointer is furthest outside', () => {
		const source = range(1, 0, 2, 0);
		expect(fillTarget(source, { row: 2, col: 0 })).toEqual(source);
		expect(fillTarget(source, { row: 4, col: 1 })).toEqual(range(1, 0, 4, 0));
		expect(fillTarget(source, { row: 1, col: 3 })).toEqual(range(1, 0, 2, 3));
		expect(fillTarget(source, { row: 0, col: 0 })).toEqual(range(0, 0, 2, 0));
	});

	it('repeats the source pattern down, up and across', () => {
		const source = range(1, 0, 2, 1);
		expect(fillSourceCell(source, 3, 0)).toEqual({ row: 1, col: 0 });
		expect(fillSourceCell(source, 4, 1)).toEqual({ row: 2, col: 1 });
		expect(fillSourceCell(source, 0, 0)).toEqual({ row: 2, col: 0 });
		expect(fillSourceCell(source, 1, 2)).toEqual({ row: 1, col: 0 });
	});
});
