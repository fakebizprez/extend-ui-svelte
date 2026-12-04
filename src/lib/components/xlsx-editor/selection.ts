// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Range selection for the editor grid, following upstream react-xlsx's model:
// an anchor that stays put, a focus corner that moves (drag, Shift+click,
// Shift+arrows), and the active cell, which follows the focus as upstream's
// selectCell(cell, { extend: true }) does. Row, column and whole-sheet
// selections put the active cell at the range start, as upstream's
// selectRanges(ranges, "start") does. Pure.
import type { GridPosition } from '../xlsx-viewer/grid-navigation.js';
import { normalizeRange, type CellRange } from '../xlsx-viewer/cell-range.js';
import { columnIndexToLetter } from './formulas.js';

export { normalizeRange, rangeContains, type CellRange } from '../xlsx-viewer/cell-range.js';

export interface GridSelection {
	/** The corner that stays put while the selection extends. */
	anchor: GridPosition;
	/** The corner that moves. */
	focus: GridPosition;
	/** The cell the formula bar, typing and paste act on. */
	active: GridPosition;
}

export function cellSelection(cell: GridPosition): GridSelection {
	return { anchor: cell, focus: cell, active: cell };
}

/** Moves the focus (and the active cell) to `cell`, keeping the anchor. */
export function extendSelection(selection: GridSelection, cell: GridPosition): GridSelection {
	return { anchor: selection.anchor, focus: cell, active: cell };
}

export function selectionRange(selection: GridSelection): CellRange {
	return normalizeRange(selection.anchor, selection.focus);
}

/** Whole rows `from` through `to`; the anchor stays on row `from`. */
export function rowsSelection(from: number, to: number, lastCol: number): GridSelection {
	return {
		anchor: { row: from, col: 0 },
		focus: { row: to, col: lastCol },
		active: { row: Math.min(from, to), col: 0 }
	};
}

/** Whole columns `from` through `to`; the anchor stays on column `from`. */
export function columnsSelection(from: number, to: number, lastRow: number): GridSelection {
	return {
		anchor: { row: 0, col: from },
		focus: { row: lastRow, col: to },
		active: { row: 0, col: Math.min(from, to) }
	};
}

export function allSelection(lastRow: number, lastCol: number): GridSelection {
	return {
		anchor: { row: 0, col: 0 },
		focus: { row: lastRow, col: lastCol },
		active: { row: 0, col: 0 }
	};
}

export function isSingleCell(range: CellRange): boolean {
	return range.start.row === range.end.row && range.start.col === range.end.col;
}

/** Every cell of the range, row by row. */
export function rangeCells(range: CellRange): GridPosition[] {
	const cells: GridPosition[] = [];
	for (let row = range.start.row; row <= range.end.row; row += 1) {
		for (let col = range.start.col; col <= range.end.col; col += 1) cells.push({ row, col });
	}
	return cells;
}

function cellToA1(cell: GridPosition): string {
	return `${columnIndexToLetter(cell.col)}${cell.row + 1}`;
}

/** `B2`, or `B2:D4` for more than one cell. */
export function rangeToA1(range: CellRange): string {
	return isSingleCell(range) ? cellToA1(range.start) : `${cellToA1(range.start)}:${cellToA1(range.end)}`;
}
