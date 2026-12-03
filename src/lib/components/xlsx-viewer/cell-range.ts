// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
// Rectangular cell ranges for the viewer's range selection, and the
// clipboard text a copied range becomes: tab-separated text (what
// spreadsheets paste) and an HTML table, as upstream react-xlsx copies.
// Pure.
import type { GridPosition } from './grid-navigation.js';

/** Zero-based inclusive range with `start` top-left and `end` bottom-right. */
export interface CellRange {
	start: GridPosition;
	end: GridPosition;
}

export function normalizeRange(a: GridPosition, b: GridPosition): CellRange {
	return {
		start: { row: Math.min(a.row, b.row), col: Math.min(a.col, b.col) },
		end: { row: Math.max(a.row, b.row), col: Math.max(a.col, b.col) }
	};
}

export function rangeContains(range: CellRange, row: number, col: number): boolean {
	return row >= range.start.row && row <= range.end.row && col >= range.start.col && col <= range.end.col;
}

export function rangeSize(range: CellRange): { rows: number; cols: number } {
	return { rows: range.end.row - range.start.row + 1, cols: range.end.col - range.start.col + 1 };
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
