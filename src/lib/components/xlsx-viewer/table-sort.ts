// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
// Sorting an Excel table's data rows by one column, the job of upstream's
// WorkbookTableHeaderMenu (react-xlsx's table sort). Excel's order: numbers,
// text (case-insensitive), booleans, errors, with blanks last either way;
// equal values keep their order. The view is sorted, never the file. Pure.
import type { XlsxSheetFormatting, XlsxTable } from '../../engines/xlsx/formatting.js';
import type { XlsxSheetGrid } from '../../engines/xlsx/xlsx.js';

export type TableSortDirection = 'ascending' | 'descending';

const isBlank = (value: unknown) => value === null || value === undefined || value === '';

/** Excel's ascending order by type: numbers, text, booleans, then errors. */
function typeRank(value: unknown): number {
	if (typeof value === 'number') return 0;
	if (typeof value === 'string') return 1;
	if (typeof value === 'boolean') return 2;
	return 3;
}

/**
 * Excel's ascending order of two values, with no special place for blanks
 * (`''` is text): by type, then by value; text ignores case, errors tie.
 */
export function compareValues(a: unknown, b: unknown): number {
	const rank = typeRank(a) - typeRank(b);
	if (rank) return rank;
	if (typeof a === 'number') return a - (b as number);
	if (typeof a === 'string') return a.toLowerCase().localeCompare((b as string).toLowerCase());
	if (typeof a === 'boolean') return Number(a) - Number(b);
	return 0;
}

/** Compares two cell values as Excel's sort does: blanks (null, `''`) last either way. */
export function compareCellValues(a: unknown, b: unknown, direction: TableSortDirection): number {
	if (isBlank(a) || isBlank(b)) return Number(isBlank(a)) - Number(isBlank(b));
	return (direction === 'ascending' ? 1 : -1) * compareValues(a, b);
}

/** Header cells of Excel tables by `row:col`, with the table and the column's index in it. */
export function tableHeaderCells(
	tables: readonly XlsxTable[]
): Map<string, { table: XlsxTable; index: number }> {
	const headers = new Map<string, { table: XlsxTable; index: number }>();
	for (const table of tables) {
		if (table.headerRowCount < 1) continue;
		for (let col = table.range.startCol; col <= table.range.endCol; col += 1) {
			headers.set(`${table.range.startRow}:${col}`, { table, index: col - table.range.startCol });
		}
	}
	return headers;
}

/**
 * The table's data rows sorted by `col`, as a map from each data row's
 * position to the source row now shown there.
 */
export function tableRowOrder(
	values: readonly (readonly unknown[])[],
	table: XlsxTable,
	col: number,
	direction: TableSortDirection
): Map<number, number> {
	const first = table.range.startRow + table.headerRowCount;
	const last = table.range.endRow - table.totalsRowCount;
	const rows: number[] = [];
	for (let row = first; row <= last; row += 1) rows.push(row);
	const sorted = [...rows].sort((a, b) =>
		compareCellValues(values[a]?.[col], values[b]?.[col], direction)
	);
	return new Map(rows.map((row, index) => [row, sorted[index] as number]));
}

type ColumnSpan = { startCol: number; endCol: number };

function remapKeys<T>(
	record: Record<string, T>,
	sourceToView: Map<number, number>,
	{ startCol, endCol }: ColumnSpan
): Record<string, T> {
	const result: Record<string, T> = {};
	for (const [key, value] of Object.entries(record)) {
		const separator = key.indexOf(':');
		const col = Number(key.slice(separator + 1));
		const view =
			col >= startCol && col <= endCol ? sourceToView.get(Number(key.slice(0, separator))) : undefined;
		result[view === undefined ? key : `${view}${key.slice(separator)}`] = value;
	}
	return result;
}

/**
 * A copy of a sheet's grid and formatting with the cells of `columns` (the
 * table's columns) moved by `order` (view row to source row), as Excel sorts
 * a table: values, formulas, number-format text, cell styles and rich text
 * move; cells outside the table, row heights and everything else stay.
 */
export function applyRowOrder(
	grid: XlsxSheetGrid,
	format: XlsxSheetFormatting,
	order: Map<number, number>,
	columns: ColumnSpan
): { grid: XlsxSheetGrid; format: XlsxSheetFormatting } {
	const sourceToView = new Map([...order].map(([view, source]) => [source, view]));
	const values = grid.values.slice();
	for (const [view, source] of order) {
		const row = (grid.values[view] ?? []).slice();
		for (let col = columns.startCol; col <= columns.endCol; col += 1) {
			row[col] = grid.values[source]?.[col] ?? null;
		}
		values[view] = row;
	}
	return {
		grid: {
			...grid,
			values,
			formulas: remapKeys(grid.formulas, sourceToView, columns),
			formatted: remapKeys(grid.formatted, sourceToView, columns)
		},
		format: {
			...format,
			cellStyles: remapKeys(format.cellStyles, sourceToView, columns),
			richText: remapKeys(format.richText, sourceToView, columns)
		}
	};
}
