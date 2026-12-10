// MIT License — Svelte 5 port of Extend UI bounding-box-citations. Upstream: extend-hq/ui (MIT).
// Selection model for the array grids. Upstream's HumanReviewArrayValueGrid
// uses glide-data-grid with its defaults: rangeSelect "rect" (one rectangle
// around an anchor cell: click, shift-click, drag, shift+arrows), rowSelect and
// columnSelect "multi" (row markers and column headers, Cmd/Ctrl toggles,
// shift extends), and exclusive blending (cells, rows, and columns never mix).
// These pure functions reproduce that behavior for the DOM grid.
import type { GridItem } from './review.js';

/** A cell rectangle, like glide's Rectangle: `x`/`y` are the column/row of its top-left cell. */
export interface GridRange {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface ArrayGridSelection {
	/** Anchor (focused) cell: keyboard moves and shift-extends start here. */
	cell: GridItem | null;
	/** Selected cell rectangle around the anchor; null while rows or columns are selected. */
	range: GridRange | null;
	/** Whole rows picked with the row markers, ascending. */
	rows: number[];
	/** Whole columns picked with the column headers, ascending. */
	columns: number[];
	/** Last row picked with a marker: shift-click extends from it (glide lastSelectedRowRef). */
	rowAnchor: number | null;
	/** Last column picked with a header: shift-click extends from it. */
	columnAnchor: number | null;
}

export interface GridBounds {
	columnCount: number;
	rowCount: number;
}

export interface GridPickModifiers {
	/** Shift: extend from the last picked row or column. */
	shift?: boolean;
	/** Cmd on macOS, Ctrl elsewhere: toggle rows or columns additively. */
	multi?: boolean;
}

export const EMPTY_GRID_SELECTION: ArrayGridSelection = Object.freeze({
	cell: null,
	range: null,
	rows: [],
	columns: [],
	rowAnchor: null,
	columnAnchor: null
}) as ArrayGridSelection;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const ascending = (values: Iterable<number>) => [...new Set(values)].sort((a, b) => a - b);
const span = (from: number, to: number) =>
	Array.from({ length: Math.abs(to - from) + 1 }, (_, offset) => Math.min(from, to) + offset);

/** A click on a cell: that cell alone. */
export function selectGridCell(cell: GridItem): ArrayGridSelection {
	return {
		...EMPTY_GRID_SELECTION,
		cell: [cell[0], cell[1]],
		range: { x: cell[0], y: cell[1], width: 1, height: 1 }
	};
}

/** Shift-click or drag: the rectangle from the anchor to `cell`. Without an anchor, a plain click. */
export function extendGridSelection(selection: ArrayGridSelection, cell: GridItem): ArrayGridSelection {
	if (!selection.cell) return selectGridCell(cell);
	const [col, row] = selection.cell;
	const left = Math.min(col, cell[0]);
	const top = Math.min(row, cell[1]);
	return {
		...EMPTY_GRID_SELECTION,
		cell: selection.cell,
		range: {
			x: left,
			y: top,
			width: Math.max(col, cell[0]) - left + 1,
			height: Math.max(row, cell[1]) - top + 1
		}
	};
}

/** Arrow keys: move the anchor by `delta` and select it alone (the first cell when nothing is selected). */
export function moveGridSelection(
	selection: ArrayGridSelection,
	delta: [number, number],
	bounds: GridBounds
): ArrayGridSelection {
	if (!bounds.columnCount || !bounds.rowCount) return selection;
	if (!selection.cell) return selectGridCell([0, 0]);
	return selectGridCell([
		clamp(selection.cell[0] + delta[0], 0, bounds.columnCount - 1),
		clamp(selection.cell[1] + delta[1], 0, bounds.rowCount - 1)
	]);
}

/**
 * Shift+arrows (glide adjustSelection): the edge across from the anchor moves
 * one cell, so the range grows away from the anchor and shrinks back toward it.
 */
export function growGridSelection(
	selection: ArrayGridSelection,
	delta: [-1 | 0 | 1, -1 | 0 | 1],
	bounds: GridBounds
): ArrayGridSelection {
	if (!selection.cell) return moveGridSelection(selection, [0, 0], bounds);
	const [col, row] = selection.cell;
	const range = selection.range ?? { x: col, y: row, width: 1, height: 1 };
	let left = range.x;
	let right = range.x + range.width;
	let top = range.y;
	let bottom = range.y + range.height;
	const [dx, dy] = delta;
	if (dy === 1) {
		if (top < row) top++;
		else bottom = Math.min(bounds.rowCount, bottom + 1);
	} else if (dy === -1) {
		if (bottom > row + 1) bottom--;
		else top = Math.max(0, top - 1);
	}
	if (dx === 1) {
		if (left < col) left++;
		else right = Math.min(bounds.columnCount, right + 1);
	} else if (dx === -1) {
		if (right > col + 1) right--;
		else left = Math.max(0, left - 1);
	}
	return {
		...EMPTY_GRID_SELECTION,
		cell: selection.cell,
		range: { x: left, y: top, width: right - left, height: bottom - top }
	};
}

/** Cmd/Ctrl+A: every cell, keeping the anchor. */
export function selectAllGridCells(selection: ArrayGridSelection, bounds: GridBounds): ArrayGridSelection {
	if (!bounds.columnCount || !bounds.rowCount) return selection;
	return {
		...EMPTY_GRID_SELECTION,
		cell: selection.cell ?? [0, 0],
		range: { x: 0, y: 0, width: bounds.columnCount, height: bounds.rowCount }
	};
}

function withRows(rows: number[], rowAnchor: number | null): ArrayGridSelection {
	return { ...EMPTY_GRID_SELECTION, rows: ascending(rows), rowAnchor };
}

function withColumns(columns: number[], columnAnchor: number | null): ArrayGridSelection {
	return { ...EMPTY_GRID_SELECTION, columns: ascending(columns), columnAnchor };
}

/**
 * A row marker click. Shift extends from the last picked row (adding to the
 * rows with Cmd/Ctrl), Cmd/Ctrl toggles the row, and a plain click selects it
 * alone or clears it when it is the only selected row.
 */
export function selectGridRow(
	selection: ArrayGridSelection,
	row: number,
	{ shift = false, multi = false }: GridPickModifiers
): ArrayGridSelection {
	const { rows, rowAnchor } = selection;
	if (shift && rowAnchor !== null && rows.includes(rowAnchor)) {
		const slice = span(rowAnchor, row);
		return withRows(multi ? [...rows, ...slice] : slice, rowAnchor);
	}
	if (multi) {
		return rows.includes(row)
			? withRows(
					rows.filter((value) => value !== row),
					rowAnchor
				)
			: withRows([...rows, row], row);
	}
	if (rows.includes(row) && rows.length === 1) return withRows([], rowAnchor);
	return withRows([row], row);
}

/**
 * A column header click. Shift extends from the last picked column, Cmd/Ctrl
 * toggles the column, and a plain click selects it alone or deselects it.
 */
export function selectGridColumn(
	selection: ArrayGridSelection,
	column: number,
	{ shift = false, multi = false }: GridPickModifiers
): ArrayGridSelection {
	const { columns, columnAnchor } = selection;
	if (shift && columnAnchor !== null && columns.includes(columnAnchor)) {
		const slice = span(columnAnchor, column);
		return withColumns(multi ? [...columns, ...slice] : slice, columnAnchor);
	}
	if (columns.includes(column)) {
		return withColumns(
			columns.filter((value) => value !== column),
			column
		);
	}
	return withColumns(multi ? [...columns, column] : [column], column);
}

/** The corner marker: every row, or none when every row is already selected. */
export function toggleAllGridRows(selection: ArrayGridSelection, rowCount: number): ArrayGridSelection {
	if (selection.rows.length === rowCount) return EMPTY_GRID_SELECTION;
	return withRows(
		Array.from({ length: rowCount }, (_, row) => row),
		null
	);
}

/** Shift+Space: toggle the anchor cell's row. The anchor stays for further keyboard moves. */
export function toggleAnchorRow(selection: ArrayGridSelection): ArrayGridSelection {
	if (!selection.cell) return selection;
	const row = selection.cell[1];
	const rows = selection.rows.includes(row)
		? selection.rows.filter((value) => value !== row)
		: [...selection.rows, row];
	return { ...withRows(rows, row), cell: selection.cell };
}

/** Ctrl+Space: toggle the anchor cell's column. */
export function toggleAnchorColumn(selection: ArrayGridSelection): ArrayGridSelection {
	if (!selection.cell) return selection;
	const column = selection.cell[0];
	const columns = selection.columns.includes(column)
		? selection.columns.filter((value) => value !== column)
		: [...selection.columns, column];
	return { ...withColumns(columns, column), cell: selection.cell };
}

/** True when nothing is selected (an anchor alone is focus, not selection). */
export function isGridSelectionEmpty(selection: ArrayGridSelection): boolean {
	return !selection.range && !selection.rows.length && !selection.columns.length;
}

/** True when the cell is inside the selected rectangle (what upstream mirrors on the paired grid). */
export function isGridCellInRange(selection: ArrayGridSelection | null, column: number, row: number): boolean {
	const range = selection?.range;
	return Boolean(
		range &&
			column >= range.x &&
			column < range.x + range.width &&
			row >= range.y &&
			row < range.y + range.height
	);
}

export function isGridCellSelected(selection: ArrayGridSelection | null, column: number, row: number): boolean {
	if (!selection) return false;
	return (
		isGridCellInRange(selection, column, row) ||
		selection.rows.includes(row) ||
		selection.columns.includes(column)
	);
}

/** Every selected cell inside `bounds`: the anchor first, then in reading order. */
export function getSelectedGridCells(selection: ArrayGridSelection, bounds: GridBounds): GridItem[] {
	const cells: GridItem[] = [];
	for (let row = 0; row < bounds.rowCount; row++) {
		for (let column = 0; column < bounds.columnCount; column++) {
			if (isGridCellSelected(selection, column, row)) cells.push([column, row]);
		}
	}
	const anchor = selection.cell;
	const anchorIndex = anchor
		? cells.findIndex(([column, row]) => column === anchor[0] && row === anchor[1])
		: -1;
	if (anchorIndex > 0) cells.unshift(...cells.splice(anchorIndex, 1));
	return cells;
}

export function gridSelectionsEqual(left: ArrayGridSelection | null, right: ArrayGridSelection | null): boolean {
	if (left === right) return true;
	if (!left || !right) return false;
	const sameList = (a: number[], b: number[]) => a.length === b.length && a.every((value, index) => value === b[index]);
	return (
		left.cell?.[0] === right.cell?.[0] &&
		left.cell?.[1] === right.cell?.[1] &&
		left.range?.x === right.range?.x &&
		left.range?.y === right.range?.y &&
		left.range?.width === right.range?.width &&
		left.range?.height === right.range?.height &&
		sameList(left.rows, right.rows) &&
		sameList(left.columns, right.columns) &&
		left.rowAnchor === right.rowAnchor &&
		left.columnAnchor === right.columnAnchor
	);
}

// Clipboard text in glide's format: tab-separated rows, a value quoted when it
// holds a tab, newline, or quote (glide's copyToClipboard / unquote).
const quoteTsv = (text: string) => (/[\t\n\r"]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

export function gridCellsToTsv(cells: string[][]): string {
	return cells.map((row) => row.map(quoteTsv).join('\t')).join('\n');
}

export function parseGridTsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let value = '';
	let quoted = false;
	for (let index = 0; index < text.length; index++) {
		const char = text[index];
		if (quoted) {
			if (char === '"' && text[index + 1] === '"') {
				value += '"';
				index++;
			} else if (char === '"') quoted = false;
			else value += char;
		} else if (char === '"' && value === '') quoted = true;
		else if (char === '\t') {
			row.push(value);
			value = '';
		} else if (char === '\n' || char === '\r') {
			if (char === '\r' && text[index + 1] === '\n') index++;
			rows.push([...row, value]);
			row = [];
			value = '';
		} else value += char;
	}
	if (value !== '' || row.length) rows.push([...row, value]);
	return rows;
}
