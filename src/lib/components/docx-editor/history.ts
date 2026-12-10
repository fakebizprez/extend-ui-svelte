// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Undo/redo stack of immutable editor states. Upstream gets undo from
// @extend-ai/react-docx; here every edit pushes a snapshot, and consecutive
// edits of one kind (typing into one paragraph) coalesce into a single step.

export interface History<T> {
	past: T[];
	present: T;
	future: T[];
	limit: number;
	/** Coalescing key and time of the last push, when it may still merge. */
	lastKey?: string;
	lastTime?: number;
}

export interface PushOptions {
	/** Pushes with the same key within `windowMs` merge into one undo step. */
	key?: string;
	now?: number;
	windowMs?: number;
	/** Replace the present state without adding an undo step. */
	replace?: boolean;
}

/** Edits this close together (ms) with the same key are one undo step. */
export const COALESCE_WINDOW_MS = 1000;
export const DEFAULT_HISTORY_LIMIT = 200;

export function createHistory<T>(present: T, options: { limit?: number } = {}): History<T> {
	return { past: [], present, future: [], limit: options.limit ?? DEFAULT_HISTORY_LIMIT };
}

export function pushHistory<T>(history: History<T>, next: T, options: PushOptions = {}): History<T> {
	if (options.replace) return { ...history, present: next };
	const now = options.now ?? Date.now();
	const windowMs = options.windowMs ?? COALESCE_WINDOW_MS;
	const merge =
		options.key !== undefined &&
		options.key === history.lastKey &&
		history.lastTime !== undefined &&
		now - history.lastTime <= windowMs &&
		history.past.length > 0;
	if (merge) {
		return { ...history, present: next, future: [], lastTime: now };
	}
	const past = [...history.past, history.present];
	if (past.length > history.limit) past.splice(0, past.length - history.limit);
	return {
		past,
		present: next,
		future: [],
		limit: history.limit,
		lastKey: options.key,
		lastTime: options.key !== undefined ? now : undefined
	};
}

export function canUndo<T>(history: History<T>): boolean {
	return history.past.length > 0;
}

export function canRedo<T>(history: History<T>): boolean {
	return history.future.length > 0;
}

export function undo<T>(history: History<T>): History<T> {
	if (!canUndo(history)) return history;
	const past = history.past.slice(0, -1);
	return {
		past,
		present: history.past[history.past.length - 1],
		future: [history.present, ...history.future],
		limit: history.limit
	};
}

export function redo<T>(history: History<T>): History<T> {
	if (!canRedo(history)) return history;
	const [next, ...future] = history.future;
	return {
		past: [...history.past, history.present],
		present: next,
		future,
		limit: history.limit
	};
}
