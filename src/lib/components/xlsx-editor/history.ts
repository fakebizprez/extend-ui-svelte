// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Undo/redo stacks for the editor, following upstream react-xlsx's edit
// history: each entry holds the state before and after of every cell one edit
// changed, plus the selection before and after, and the stacks keep the last
// HISTORY_LIMIT entries. Workbook-level changes (merges, sheets, column
// widths) ride along as a before/after snapshot of type W. Pure: stacks are replaced, never mutated.

/** Upstream react-xlsx keeps 100 undo steps. */
export const HISTORY_LIMIT = 100;

export interface CellChange<T> {
	sheet: string;
	row: number;
	col: number;
	before: T;
	after: T;
}

export interface HistoryEntry<T, S, W = never> {
	/** The sheet to show when the entry is undone or redone. */
	sheet: string;
	changes: readonly CellChange<T>[];
	selectionBefore: S;
	selectionAfter: S;
	/** Consecutive entries of one group merge into one step, e.g. one color-picker drag. */
	group?: string;
	/** Workbook-level state before and after the edit. */
	workbook?: { before: W; after: W };
}

export interface EditHistory<T, S, W = never> {
	undo: readonly HistoryEntry<T, S, W>[];
	redo: readonly HistoryEntry<T, S, W>[];
}

export function emptyHistory<T, S, W = never>(): EditHistory<T, S, W> {
	return { undo: [], redo: [] };
}

function cellKey(change: CellChange<unknown>): string {
	return `${change.sheet}\u0000${change.row}:${change.col}`;
}

/** Each cell keeps its state from before the first entry and after the last. */
function mergeEntries<T, S, W>(
	first: HistoryEntry<T, S, W>,
	next: HistoryEntry<T, S, W>
): HistoryEntry<T, S, W> {
	const byCell = new Map<string, CellChange<T>>();
	for (const change of first.changes) byCell.set(cellKey(change), change);
	for (const change of next.changes) {
		const earlier = byCell.get(cellKey(change));
		byCell.set(cellKey(change), earlier ? { ...change, before: earlier.before } : change);
	}
	const workbook =
		first.workbook || next.workbook
			? {
					before: (first.workbook ?? next.workbook)!.before,
					after: (next.workbook ?? first.workbook)!.after
				}
			: undefined;
	return { ...first, changes: [...byCell.values()], selectionAfter: next.selectionAfter, workbook };
}

/** Records an edit as the newest undo step; a new edit drops the redo stack. */
export function recordEdit<T, S, W>(
	history: EditHistory<T, S, W>,
	entry: HistoryEntry<T, S, W>
): EditHistory<T, S, W> {
	if (entry.changes.length === 0 && !entry.workbook) return history;
	const last = history.undo.at(-1);
	if (entry.group !== undefined && last?.group === entry.group) {
		return { undo: [...history.undo.slice(0, -1), mergeEntries(last, entry)], redo: [] };
	}
	const undo = [...history.undo, entry];
	return { undo: undo.slice(Math.max(0, undo.length - HISTORY_LIMIT)), redo: [] };
}

/** The newest undo step, moved to the redo stack; null when there is none. */
export function undoEdit<T, S, W>(
	history: EditHistory<T, S, W>
): { history: EditHistory<T, S, W>; entry: HistoryEntry<T, S, W> } | null {
	const entry = history.undo.at(-1);
	if (!entry) return null;
	return { history: { undo: history.undo.slice(0, -1), redo: [...history.redo, entry] }, entry };
}

/** The newest redo step, moved back to the undo stack; null when there is none. */
export function redoEdit<T, S, W>(
	history: EditHistory<T, S, W>
): { history: EditHistory<T, S, W>; entry: HistoryEntry<T, S, W> } | null {
	const entry = history.redo.at(-1);
	if (!entry) return null;
	return { history: { undo: [...history.undo, entry], redo: history.redo.slice(0, -1) }, entry };
}
