// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Column sort order and fill-handle geometry for XlsxEditor.
import type { CellValue } from './formulas.js';
import type { CellRange } from '../xlsx-viewer/cell-range.js';
import type { GridPosition } from '../xlsx-viewer/grid-navigation.js';
import { compareCellValues, type TableSortDirection } from '../xlsx-viewer/table-sort.js';

export type SortDirection = TableSortDirection;

/** The rows in sorted order by one column's values; ties keep their order. */
export function sortedRows(
	rows: readonly number[],
	value: (row: number) => CellValue,
	direction: SortDirection
): number[] {
	return [...rows].sort((a, b) => compareCellValues(value(a), value(b), direction));
}

/**
 * The range a fill-handle drag covers: the source stretched to the pointer's
 * cell along the axis it lies furthest outside, as in Excel. Inside the
 * source, the source itself.
 */
export function fillTarget(source: CellRange, cell: GridPosition): CellRange {
	const rowsOut = Math.max(cell.row - source.end.row, source.start.row - cell.row, 0);
	const colsOut = Math.max(cell.col - source.end.col, source.start.col - cell.col, 0);
	if (rowsOut === 0 && colsOut === 0) return source;
	if (rowsOut >= colsOut) {
		return {
			start: { row: Math.min(source.start.row, cell.row), col: source.start.col },
			end: { row: Math.max(source.end.row, cell.row), col: source.end.col }
		};
	}
	return {
		start: { row: source.start.row, col: Math.min(source.start.col, cell.col) },
		end: { row: source.end.row, col: Math.max(source.end.col, cell.col) }
	};
}

/** The source cell a filled cell repeats: the source pattern tiled in both directions. */
export function fillSourceCell(source: CellRange, row: number, col: number): GridPosition {
	const height = source.end.row - source.start.row + 1;
	const width = source.end.col - source.start.col + 1;
	const wrap = (offset: number, size: number) => ((offset % size) + size) % size;
	return {
		row: source.start.row + wrap(row - source.start.row, height),
		col: source.start.col + wrap(col - source.start.col, width)
	};
}
