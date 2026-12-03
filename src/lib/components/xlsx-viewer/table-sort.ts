// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
// Sorting an Excel table's data rows by one column, the job of upstream's
// WorkbookTableHeaderMenu (react-xlsx's table sort). Excel's order: numbers,
// text (case-insensitive), booleans, errors, with blanks last either way;
// equal values keep their order. The view is sorted, never the file. Pure.
import type { XlsxSheetFormatting, XlsxTable } from '../../engines/xlsx/formatting.js';
import type { XlsxSheetGrid } from '../../engines/xlsx/xlsx.js';

export type TableSortDirection = 'ascending' | 'descending';

/** Sorts in view: which column of which table, and which way. */
export interface TableSort {
	table: string;
	/** Zero-based sheet column. */
	col: number;
	direction: TableSortDirection;
}

const isBlank = (value: unknown) => value === null || value === undefined || value === '';

function typeRank(value: unknown): number {
	if (typeof value === 'number') return 0;
	if (typeof value === 'string') return 1;
	if (typeof value === 'boolean') return 2;
	return 3;
}

function compareValues(a: unknown, b: unknown): number {
	const rank = typeRank(a) - typeRank(b);
	if (rank) return rank;
	if (typeof a === 'number') return a - (b as number);
	if (typeof a === 'boolean') return Number(a) - Number(b);
	return String(a).toLowerCase().localeCompare(String(b).toLowerCase());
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
	const sign = direction === 'ascending' ? 1 : -1;
	const sorted = [...rows].sort((a, b) => {
		const left = values[a]?.[col];
		const right = values[b]?.[col];
		const blanks = Number(isBlank(left)) - Number(isBlank(right));
		if (blanks || isBlank(left)) return blanks;
		return sign * compareValues(left, right);
	});
	return new Map(rows.map((row, index) => [row, sorted[index] as number]));
}

function remapKeys<T>(record: Record<string, T>, sourceToView: Map<number, number>): Record<string, T> {
	const result: Record<string, T> = {};
	for (const [key, value] of Object.entries(record)) {
		const separator = key.indexOf(':');
		const row = Number(key.slice(0, separator));
		const view = sourceToView.get(row);
		result[view === undefined ? key : `${view}${key.slice(separator)}`] = value;
	}
	return result;
}

/**
 * A copy of a sheet's grid and formatting with rows moved by `order` (view
 * row to source row): values, formulas, number-format text, cell styles and
 * rich text move; row heights and everything else stay.
 */
export function applyRowOrder(
	grid: XlsxSheetGrid,
	format: XlsxSheetFormatting,
	order: Map<number, number>
): { grid: XlsxSheetGrid; format: XlsxSheetFormatting } {
	const sourceToView = new Map([...order].map(([view, source]) => [source, view]));
	const values = grid.values.slice();
	for (const [view, source] of order) values[view] = grid.values[source] ?? [];
	return {
		grid: {
			...grid,
			values,
			formulas: remapKeys(grid.formulas, sourceToView),
			formatted: remapKeys(grid.formatted, sourceToView)
		},
		format: {
			...format,
			cellStyles: remapKeys(format.cellStyles, sourceToView),
			richText: remapKeys(format.richText, sourceToView)
		}
	};
}
