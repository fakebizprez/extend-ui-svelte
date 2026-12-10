// MIT License — Svelte 5 port of Extend UI csv-viewer. Upstream: extend-hq/ui (MIT).
// Cell, range, row and column selection for the CSV/TSV viewer, standing in
// for glide-data-grid's selection in upstream, and the clipboard text a
// copied range becomes (tab-separated text and an HTML table, as glide
// copies). Kept here rather than shared with the XLSX viewer so the two
// registry items stay independent. Pure.

export interface CellPosition {
	row: number;
	col: number;
}

/** Zero-based inclusive range with `start` top-left and `end` bottom-right. */
export interface CellRange {
	start: CellPosition;
	end: CellPosition;
}

export function normalizeRange(a: CellPosition, b: CellPosition): CellRange {
	return {
		start: { row: Math.min(a.row, b.row), col: Math.min(a.col, b.col) },
		end: { row: Math.max(a.row, b.row), col: Math.max(a.col, b.col) }
	};
}

export function rangeContains(range: CellRange, row: number, col: number): boolean {
	return row >= range.start.row && row <= range.end.row && col >= range.start.col && col <= range.end.col;
}

/** Zero-based column index to spreadsheet letters (0 is A, 26 is AA). */
export function columnLetters(index: number): string {
	let letters = '';
	for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
		letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
	}
	return letters;
}

/** A1-style address of a range: "B2" for one cell, "A1:C3" otherwise. */
export function rangeAddress(range: CellRange): string {
	const start = `${columnLetters(range.start.col)}${range.start.row + 1}`;
	const end = `${columnLetters(range.end.col)}${range.end.row + 1}`;
	return start === end ? start : `${start}:${end}`;
}

export interface MoveBounds {
	rowCount: number;
	colCount: number;
	/** Rows a PageUp or PageDown moves. */
	pageRows: number;
}

/**
 * Where a key moves the active cell: arrows by one (to the edge with
 * Ctrl/Cmd), Home and End along the row (to the table's corners with
 * Ctrl/Cmd), PageUp and PageDown by a page. Null for other keys.
 */
export function moveCell(
	event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey'>,
	from: CellPosition,
	{ rowCount, colCount, pageRows }: MoveBounds
): CellPosition | null {
	const jump = event.ctrlKey || event.metaKey;
	const lastRow = rowCount - 1;
	const lastCol = colCount - 1;
	const clamp = (value: number, last: number) => Math.min(Math.max(0, value), last);
	switch (event.key) {
		case 'ArrowDown':
			return { row: jump ? lastRow : clamp(from.row + 1, lastRow), col: from.col };
		case 'ArrowUp':
			return { row: jump ? 0 : clamp(from.row - 1, lastRow), col: from.col };
		case 'ArrowRight':
			return { row: from.row, col: jump ? lastCol : clamp(from.col + 1, lastCol) };
		case 'ArrowLeft':
			return { row: from.row, col: jump ? 0 : clamp(from.col - 1, lastCol) };
		case 'Home':
			return jump ? { row: 0, col: 0 } : { row: from.row, col: 0 };
		case 'End':
			return jump ? { row: lastRow, col: lastCol } : { row: from.row, col: lastCol };
		case 'PageDown':
			return { row: clamp(from.row + pageRows, lastRow), col: from.col };
		case 'PageUp':
			return { row: clamp(from.row - pageRows, lastRow), col: from.col };
		default:
			return null;
	}
}

/** Quotes a field holding a tab, line break or quote, doubling its quotes. */
function quoteField(value: string): string {
	return /[\t\r\n"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function clipboardText(rows: readonly (readonly string[])[]): string {
	return rows.map((row) => row.map(quoteField).join('\t')).join('\n');
}

function escapeHtml(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function clipboardHtml(rows: readonly (readonly string[])[]): string {
	const body = rows
		.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
		.join('');
	return `<table style="border-collapse:collapse">${body}</table>`;
}
