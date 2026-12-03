// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	allSelection,
	cellSelection,
	columnsSelection,
	extendSelection,
	isSingleCell,
	rangeCells,
	rangeContains,
	rangeToA1,
	rowsSelection,
	selectionRange
} from './selection.js';

describe('editor range selection', () => {
	it('starts as one cell that is anchor, focus and active cell', () => {
		const selection = cellSelection({ row: 2, col: 1 });
		expect(selection).toEqual({
			anchor: { row: 2, col: 1 },
			focus: { row: 2, col: 1 },
			active: { row: 2, col: 1 }
		});
		expect(selectionRange(selection)).toEqual({ start: { row: 2, col: 1 }, end: { row: 2, col: 1 } });
		expect(isSingleCell(selectionRange(selection))).toBe(true);
	});

	it('extends from the anchor and moves the active cell to the focus, like upstream', () => {
		const extended = extendSelection(cellSelection({ row: 3, col: 3 }), { row: 1, col: 0 });
		expect(extended.anchor).toEqual({ row: 3, col: 3 });
		expect(extended.active).toEqual({ row: 1, col: 0 });
		expect(selectionRange(extended)).toEqual({ start: { row: 1, col: 0 }, end: { row: 3, col: 3 } });
		expect(isSingleCell(selectionRange(extended))).toBe(false);
	});

	it('selects whole rows and columns with the active cell at the range start', () => {
		const rows = rowsSelection(4, 2, 5);
		expect(selectionRange(rows)).toEqual({ start: { row: 2, col: 0 }, end: { row: 4, col: 5 } });
		expect(rows.active).toEqual({ row: 2, col: 0 });
		// The anchor stays on the first row clicked, so Shift+click extends from it.
		expect(rows.anchor.row).toBe(4);

		const columns = columnsSelection(1, 3, 9);
		expect(selectionRange(columns)).toEqual({ start: { row: 0, col: 1 }, end: { row: 9, col: 3 } });
		expect(columns.active).toEqual({ row: 0, col: 1 });

		const all = allSelection(9, 5);
		expect(selectionRange(all)).toEqual({ start: { row: 0, col: 0 }, end: { row: 9, col: 5 } });
		expect(all.active).toEqual({ row: 0, col: 0 });
	});

	it('tests membership, lists cells row by row, and writes A1 references', () => {
		const range = selectionRange(extendSelection(cellSelection({ row: 1, col: 1 }), { row: 2, col: 3 }));
		expect(rangeContains(range, 2, 2)).toBe(true);
		expect(rangeContains(range, 0, 2)).toBe(false);
		expect(rangeContains(range, 2, 4)).toBe(false);
		expect(rangeCells(range)).toEqual([
			{ row: 1, col: 1 },
			{ row: 1, col: 2 },
			{ row: 1, col: 3 },
			{ row: 2, col: 1 },
			{ row: 2, col: 2 },
			{ row: 2, col: 3 }
		]);
		expect(rangeToA1(range)).toBe('B2:D3');
		expect(rangeToA1(selectionRange(cellSelection({ row: 0, col: 27 })))).toBe('AB1');
	});
});
