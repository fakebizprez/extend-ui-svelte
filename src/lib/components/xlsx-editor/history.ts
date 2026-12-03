// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Undo/redo stacks for the editor, following upstream react-xlsx's edit
// history: each entry holds the state before and after of every cell one edit
// changed, plus the selection before and after, and the stacks keep the last
// HISTORY_LIMIT entries. Pure: stacks are replaced, never mutated.

/** Upstream react-xlsx keeps 100 undo steps. */
export const HISTORY_LIMIT = 100;

export interface CellChange<T> {
	sheet: string;
	row: number;
	col: number;
	before: T;
	after: T;
}

export interface HistoryEntry<T, S> {
	/** The sheet to show when the entry is undone or redone. */
	sheet: string;
	changes: readonly CellChange<T>[];
	selectionBefore: S;
	selectionAfter: S;
	/** Consecutive entries of one group merge into one step, e.g. one color-picker drag. */
	group?: string;
}

export interface EditHistory<T, S> {
	undo: readonly HistoryEntry<T, S>[];
	redo: readonly HistoryEntry<T, S>[];
}

export function emptyHistory<T, S>(): EditHistory<T, S> {
	return { undo: [], redo: [] };
}

function cellKey(change: CellChange<unknown>): string {
	return `${change.sheet}\u0000${change.row}:${change.col}`;
}

/** Each cell keeps its state from before the first entry and after the last. */
function mergeEntries<T, S>(first: HistoryEntry<T, S>, next: HistoryEntry<T, S>): HistoryEntry<T, S> {
	const byCell = new Map<string, CellChange<T>>();
	for (const change of first.changes) byCell.set(cellKey(change), change);
	for (const change of next.changes) {
		const earlier = byCell.get(cellKey(change));
		byCell.set(cellKey(change), earlier ? { ...change, before: earlier.before } : change);
	}
	return { ...first, changes: [...byCell.values()], selectionAfter: next.selectionAfter };
}

/** Records an edit as the newest undo step; a new edit drops the redo stack. */
export function recordEdit<T, S>(
	history: EditHistory<T, S>,
	entry: HistoryEntry<T, S>
): EditHistory<T, S> {
	if (entry.changes.length === 0) return history;
	const last = history.undo.at(-1);
	if (entry.group !== undefined && last?.group === entry.group) {
		return { undo: [...history.undo.slice(0, -1), mergeEntries(last, entry)], redo: [] };
	}
	const undo = [...history.undo, entry];
	return { undo: undo.slice(Math.max(0, undo.length - HISTORY_LIMIT)), redo: [] };
}

/** The newest undo step, moved to the redo stack; null when there is none. */
export function undoEdit<T, S>(
	history: EditHistory<T, S>
): { history: EditHistory<T, S>; entry: HistoryEntry<T, S> } | null {
	const entry = history.undo.at(-1);
	if (!entry) return null;
	return { history: { undo: history.undo.slice(0, -1), redo: [...history.redo, entry] }, entry };
}

/** The newest redo step, moved back to the undo stack; null when there is none. */
export function redoEdit<T, S>(
	history: EditHistory<T, S>
): { history: EditHistory<T, S>; entry: HistoryEntry<T, S> } | null {
	const entry = history.redo.at(-1);
	if (!entry) return null;
	return { history: { undo: [...history.undo, entry], redo: history.redo.slice(0, -1) }, entry };
}
