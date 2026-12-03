// MIT License — Svelte 5 port of Extend UI bounding-box-citations. Upstream: extend-hq/ui (MIT).
// Array grid selection: glide-data-grid's GridSelection behavior with the
// defaults upstream uses (rangeSelect "rect", rowSelect/columnSelect "multi",
// exclusive blending).
import { describe, expect, it } from 'vitest';
import {
	EMPTY_GRID_SELECTION,
	extendGridSelection,
	gridCellsToTsv,
	parseGridTsv,
	getSelectedGridCells,
	gridSelectionsEqual,
	growGridSelection,
	isGridCellInRange,
	isGridCellSelected,
	isGridSelectionEmpty,
	moveGridSelection,
	selectAllGridCells,
	selectGridCell,
	selectGridColumn,
	selectGridRow,
	toggleAllGridRows,
	toggleAnchorColumn,
	toggleAnchorRow
} from './grid-selection.js';

const bounds = { columnCount: 4, rowCount: 6 };

describe('cell and range selection', () => {
	it('a click selects one cell and clears whole rows and columns', () => {
		const selection = selectGridCell([1, 2]);
		expect(selection.cell).toEqual([1, 2]);
		expect(selection.range).toEqual({ x: 1, y: 2, width: 1, height: 1 });
		expect(selection.rows).toEqual([]);
		expect(selection.columns).toEqual([]);
		expect(isGridSelectionEmpty(selection)).toBe(false);
		expect(isGridSelectionEmpty(EMPTY_GRID_SELECTION)).toBe(true);
	});

	it('shift-click and drag span a rectangle from the anchor, which stays put', () => {
		const selection = extendGridSelection(selectGridCell([2, 3]), [0, 1]);
		expect(selection.cell).toEqual([2, 3]);
		expect(selection.range).toEqual({ x: 0, y: 1, width: 3, height: 3 });
		expect(isGridCellSelected(selection, 1, 2)).toBe(true);
		expect(isGridCellSelected(selection, 3, 2)).toBe(false);
	});

	it('extending without an anchor selects the cell', () => {
		expect(extendGridSelection(EMPTY_GRID_SELECTION, [1, 1])).toEqual(selectGridCell([1, 1]));
	});

	it('arrow keys move a single-cell selection inside the grid', () => {
		const moved = moveGridSelection(extendGridSelection(selectGridCell([1, 1]), [2, 2]), [1, 0], bounds);
		expect(moved).toEqual(selectGridCell([2, 1]));
		expect(moveGridSelection(selectGridCell([3, 5]), [1, 1], bounds)).toEqual(selectGridCell([3, 5]));
		expect(moveGridSelection(EMPTY_GRID_SELECTION, [0, 1], bounds)).toEqual(selectGridCell([0, 0]));
	});

	it('shift+arrows grow the range away from the anchor, then shrink it back', () => {
		let selection = selectGridCell([1, 1]);
		selection = growGridSelection(selection, [0, 1], bounds);
		selection = growGridSelection(selection, [0, 1], bounds);
		expect(selection.range).toEqual({ x: 1, y: 1, width: 1, height: 3 });
		selection = growGridSelection(selection, [0, -1], bounds);
		expect(selection.range).toEqual({ x: 1, y: 1, width: 1, height: 2 });
		selection = growGridSelection(selection, [0, -1], bounds);
		selection = growGridSelection(selection, [0, -1], bounds);
		expect(selection.range).toEqual({ x: 1, y: 0, width: 1, height: 2 });
		selection = growGridSelection(selection, [1, 0], bounds);
		expect(selection.range).toEqual({ x: 1, y: 0, width: 2, height: 2 });
		selection = growGridSelection(selection, [-1, 0], bounds);
		selection = growGridSelection(selection, [-1, 0], bounds);
		expect(selection.range).toEqual({ x: 0, y: 0, width: 2, height: 2 });
		expect(selection.cell).toEqual([1, 1]);
	});

	it('growing stops at the grid edges', () => {
		const selection = growGridSelection(selectGridCell([3, 5]), [1, 1], bounds);
		expect(selection.range).toEqual({ x: 3, y: 5, width: 1, height: 1 });
	});

	it('select all covers every cell and keeps the anchor', () => {
		const selection = selectAllGridCells(selectGridCell([2, 2]), bounds);
		expect(selection.cell).toEqual([2, 2]);
		expect(selection.range).toEqual({ x: 0, y: 0, width: 4, height: 6 });
		expect(selectAllGridCells(EMPTY_GRID_SELECTION, bounds).cell).toEqual([0, 0]);
	});
});

describe('row marker and column header selection', () => {
	it('a row marker click selects the row alone; clicking it again clears it', () => {
		const selection = selectGridRow(selectGridCell([1, 1]), 2, {});
		expect(selection).toMatchObject({ cell: null, range: null, rows: [2], columns: [] });
		expect(selectGridRow(selection, 2, {}).rows).toEqual([]);
		expect(selectGridRow(selection, 4, {}).rows).toEqual([4]);
	});

	it('Cmd/Ctrl toggles more rows and shift extends from the last picked row', () => {
		let selection = selectGridRow(EMPTY_GRID_SELECTION, 1, {});
		selection = selectGridRow(selection, 4, { multi: true });
		expect(selection.rows).toEqual([1, 4]);
		selection = selectGridRow(selection, 1, { multi: true });
		expect(selection.rows).toEqual([4]);
		selection = selectGridRow(selection, 2, { shift: true });
		expect(selection.rows).toEqual([2, 3, 4]);
		selection = selectGridRow(selectGridRow(EMPTY_GRID_SELECTION, 0, {}), 5, { shift: true, multi: true });
		expect(selection.rows).toEqual([0, 1, 2, 3, 4, 5]);
	});

	it('column headers select columns the same way, and drop row selection', () => {
		let selection = selectGridColumn(selectGridRow(EMPTY_GRID_SELECTION, 1, {}), 2, {});
		expect(selection).toMatchObject({ cell: null, range: null, rows: [], columns: [2] });
		// Cmd/Ctrl-click adds a column and makes it the shift anchor.
		selection = selectGridColumn(selection, 0, { multi: true });
		expect(selection.columns).toEqual([0, 2]);
		selection = selectGridColumn(selection, 3, { shift: true });
		expect(selection.columns).toEqual([0, 1, 2, 3]);
		// A plain click on a selected column deselects just that column.
		expect(selectGridColumn(selection, 3, {}).columns).toEqual([0, 1, 2]);
	});

	it('the corner marker selects every row, then clears them', () => {
		const all = toggleAllGridRows(EMPTY_GRID_SELECTION, 3);
		expect(all.rows).toEqual([0, 1, 2]);
		expect(toggleAllGridRows(all, 3).rows).toEqual([]);
	});

	it('shift+space and ctrl+space toggle the anchor row and column', () => {
		const rows = toggleAnchorRow(selectGridCell([1, 3]));
		expect(rows).toMatchObject({ rows: [3], range: null });
		expect(rows.cell).toEqual([1, 3]);
		expect(toggleAnchorRow(rows).rows).toEqual([]);
		expect(toggleAnchorColumn(selectGridCell([1, 3])).columns).toEqual([1]);
		expect(toggleAnchorRow(EMPTY_GRID_SELECTION)).toEqual(EMPTY_GRID_SELECTION);
	});
});

describe('reading a selection', () => {
	it('lists selected cells anchor first, then in reading order', () => {
		const selection = extendGridSelection(selectGridCell([1, 2]), [0, 1]);
		expect(getSelectedGridCells(selection, bounds)).toEqual([
			[1, 2],
			[0, 1],
			[1, 1],
			[0, 2]
		]);
	});

	it('expands whole rows and columns to their cells', () => {
		expect(getSelectedGridCells(selectGridRow(EMPTY_GRID_SELECTION, 5, {}), bounds)).toEqual([
			[0, 5],
			[1, 5],
			[2, 5],
			[3, 5]
		]);
		expect(getSelectedGridCells(selectGridColumn(EMPTY_GRID_SELECTION, 3, {}), { columnCount: 4, rowCount: 2 })).toEqual([
			[3, 0],
			[3, 1]
		]);
		expect(isGridCellSelected(selectGridRow(EMPTY_GRID_SELECTION, 5, {}), 2, 5)).toBe(true);
	});

	it('mirrors only the cell range onto the paired grid, like upstream highlightRegions', () => {
		const range = extendGridSelection(selectGridCell([0, 0]), [1, 1]);
		expect(isGridCellInRange(range, 1, 1)).toBe(true);
		expect(isGridCellInRange(selectGridRow(EMPTY_GRID_SELECTION, 1, {}), 1, 1)).toBe(false);
	});

	it('compares selections by value', () => {
		expect(gridSelectionsEqual(selectGridCell([1, 1]), selectGridCell([1, 1]))).toBe(true);
		expect(gridSelectionsEqual(selectGridCell([1, 1]), selectGridCell([1, 2]))).toBe(false);
		expect(
			gridSelectionsEqual(selectGridRow(EMPTY_GRID_SELECTION, 1, {}), selectGridRow(EMPTY_GRID_SELECTION, 2, {}))
		).toBe(false);
	});
});

describe('clipboard text', () => {
	it('writes cells as tab-separated rows, quoting tabs, newlines, and quotes', () => {
		expect(gridCellsToTsv([['a', 'b'], ['c', '']])).toBe('a\tb\nc\t');
		expect(gridCellsToTsv([['x\ty', 'say "hi"', 'two\nlines']])).toBe(
			'"x\ty"\t"say ""hi"""\t"two\nlines"'
		);
	});

	it('reads tab-separated text back into rows, unquoting', () => {
		expect(parseGridTsv('a\tb\nc\t')).toEqual([['a', 'b'], ['c', '']]);
		expect(parseGridTsv('"x\ty"\t"say ""hi"""\t"two\nlines"')).toEqual([
			['x\ty', 'say "hi"', 'two\nlines']
		]);
		expect(parseGridTsv('a\r\nb\n')).toEqual([['a'], ['b']]);
		expect(parseGridTsv('')).toEqual([]);
	});
});
