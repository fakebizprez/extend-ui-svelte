// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Column sort order and fill-handle geometry for XlsxEditor.
import { XlsxCellError } from '../../engines/xlsx/xlsx.js';
import type { CellValue } from './formulas.js';
import type { CellRange } from './selection.js';
import type { GridPosition } from '../xlsx-viewer/grid-navigation.js';

export type SortDirection = 'ascending' | 'descending';

/** Excel's ascending order by type: numbers, text, booleans, errors; blanks sort last either way. */
function typeRank(value: CellValue): number {
	if (typeof value === 'number') return 0;
	if (typeof value === 'string') return value === '' ? 4 : 1;
	if (typeof value === 'boolean') return 2;
	if (value instanceof XlsxCellError) return 3;
	return 4;
}

/** Compares two cell values as Excel's sort does; text ignores case. */
export function compareCellValues(a: CellValue, b: CellValue, direction: SortDirection): number {
	const rankA = typeRank(a);
	const rankB = typeRank(b);
	if (rankA === 4 || rankB === 4) return rankA - rankB;
	const sign = direction === 'ascending' ? 1 : -1;
	if (rankA !== rankB) return sign * (rankA - rankB);
	let order = 0;
	if (typeof a === 'number' && typeof b === 'number') order = a - b;
	else if (typeof a === 'string' && typeof b === 'string') {
		order = a.localeCompare(b, undefined, { sensitivity: 'base' });
	} else if (typeof a === 'boolean' && typeof b === 'boolean') order = Number(a) - Number(b);
	return sign * order;
}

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
