// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import { emptySheetFormatting, type XlsxTable } from '../../engines/xlsx/formatting.js';
import { XlsxCellError, type XlsxSheetGrid } from '../../engines/xlsx/xlsx.js';
import { applyRowOrder, compareCellValues, tableHeaderCells, tableRowOrder } from './table-sort.js';

describe('compareCellValues', () => {
	const error = new XlsxCellError('#N/A');
	const values = [true, '', 'b', error, 3, null, 'A', 1];

	it('orders numbers, text ignoring case, booleans, then errors, with blanks last', () => {
		const sorted = [...values].sort((a, b) => compareCellValues(a, b, 'ascending'));
		expect(sorted).toEqual([1, 3, 'A', 'b', true, error, '', null]);
	});

	it('reverses everything but the blanks descending', () => {
		const sorted = [...values].sort((a, b) => compareCellValues(a, b, 'descending'));
		expect(sorted).toEqual([error, true, 'b', 'A', 3, 1, '', null]);
	});
});

const TABLE: XlsxTable = {
	name: 'Orders',
	range: { startRow: 1, startCol: 0, endRow: 6, endCol: 1 },
	headerRowCount: 1,
	totalsRowCount: 1,
	columns: ['Name', 'Amount']
};

const values = [
	['above', null],
	['Name', 'Amount'],
	['b', 20],
	['A', null],
	['c', 'text'],
	['d', 5],
	['Total', 25],
	['below', null]
];

describe('tableRowOrder', () => {
	it('sorts the data rows between the header and totals rows, blanks last', () => {
		const ascending = tableRowOrder(values, TABLE, 1, 'ascending');
		// Numbers, then text, then blanks; the header and totals rows stay put.
		expect(ascending).toEqual(new Map([[2, 5], [3, 2], [4, 4], [5, 3]]));
		const descending = tableRowOrder(values, TABLE, 1, 'descending');
		expect(descending).toEqual(new Map([[2, 4], [3, 2], [4, 5], [5, 3]]));
	});

	it('compares text case-insensitively', () => {
		expect(tableRowOrder(values, TABLE, 0, 'ascending')).toEqual(
			new Map([[2, 3], [3, 2], [4, 4], [5, 5]])
		);
	});
});

describe('tableHeaderCells', () => {
	it('maps each header cell to its table and column index, skipping headerless tables', () => {
		const headers = tableHeaderCells([TABLE, { ...TABLE, name: 'Bare', headerRowCount: 0 }]);
		expect([...headers.keys()]).toEqual(['1:0', '1:1']);
		expect(headers.get('1:1')).toEqual({ table: TABLE, index: 1 });
	});
});

describe('applyRowOrder', () => {
	it('moves values, formulas, number formats, styles and rich text with their rows, as Excel sorts', () => {
		const grid: XlsxSheetGrid = {
			values: [['x'], ['y'], ['z']],
			formulas: { '0:0': 'A9' },
			formatted: { '1:0': 'Y!' },
			rowHeights: { 0: 30 }
		};
		const format = emptySheetFormatting();
		format.cellStyles = { '0:0': 3, '2:0': 4 };
		format.richText = { '1:0': [{ text: 'y' }] };
		const order = new Map([[0, 1], [1, 0]]);
		const { grid: moved, format: movedFormat } = applyRowOrder(grid, format, order, { startCol: 0, endCol: 0 });
		expect(moved.values).toEqual([['y'], ['x'], ['z']]);
		expect(moved.formulas).toEqual({ '1:0': 'A9' });
		expect(moved.formatted).toEqual({ '0:0': 'Y!' });
		// Row heights stay with the row positions.
		expect(moved.rowHeights).toEqual({ 0: 30 });
		expect(movedFormat.cellStyles).toEqual({ '1:0': 3, '2:0': 4 });
		expect(movedFormat.richText).toEqual({ '0:0': [{ text: 'y' }] });
		// The input is left alone.
		expect(grid.values[0]).toEqual(['x']);
	});
});

describe('applyRowOrder outside the table', () => {
	it("moves only the table's columns, as Excel sorts a table, and leaves cells beside it alone", () => {
		// Table at B1:C3 (header row 0); column E holds unrelated data.
		const grid: XlsxSheetGrid = {
			values: [
				['a', 'Name', 'Qty', null, 'note0'],
				['b', 'y', 2, null, 'note1'],
				['c', 'x', 1, null, 'note2']
			],
			formulas: { '1:2': 'A1*2', '1:4': 'E9' },
			formatted: { '2:4': 'N2' },
			rowHeights: {}
		};
		const format = emptySheetFormatting();
		format.cellStyles = { '1:1': 5, '1:0': 6 };
		format.richText = { '2:4': [{ text: 'n2' }] };
		const order = new Map([[1, 2], [2, 1]]);
		const { grid: moved, format: movedFormat } = applyRowOrder(grid, format, order, { startCol: 1, endCol: 2 });
		expect(moved.values).toEqual([
			['a', 'Name', 'Qty', null, 'note0'],
			['b', 'x', 1, null, 'note1'],
			['c', 'y', 2, null, 'note2']
		]);
		expect(moved.formulas).toEqual({ '2:2': 'A1*2', '1:4': 'E9' });
		expect(moved.formatted).toEqual({ '2:4': 'N2' });
		expect(movedFormat.cellStyles).toEqual({ '2:1': 5, '1:0': 6 });
		expect(movedFormat.richText).toEqual({ '2:4': [{ text: 'n2' }] });
	});
});
