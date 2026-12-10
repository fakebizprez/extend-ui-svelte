// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Framework-free undo/redo stack. Upstream uses EmbedPDF's history plugin;
// this port snapshots the whole (immutable) editor document instead, so one
// stack covers page edits, annotations, form values and redaction marks.

export interface History<T> {
	past: T[];
	present: T;
	future: T[];
}

/** Default number of undo steps kept. */
export const HISTORY_LIMIT = 100;

export function createHistory<T>(present: T): History<T> {
	return { past: [], present, future: [] };
}

/** Make `next` the present state; the redo branch is dropped. Pushing the present is a no-op. */
export function pushHistory<T>(history: History<T>, next: T, limit = HISTORY_LIMIT): History<T> {
	if (Object.is(next, history.present)) return history;
	const past = [...history.past, history.present];
	return { past: past.slice(Math.max(0, past.length - limit)), present: next, future: [] };
}

/**
 * Replace the present without a new undo step, e.g. while typing into one
 * form field. The redo branch is dropped.
 */
export function replacePresent<T>(history: History<T>, next: T): History<T> {
	if (Object.is(next, history.present)) return history;
	return { past: history.past, present: next, future: [] };
}

export function undoHistory<T>(history: History<T>): History<T> {
	if (history.past.length === 0) return history;
	const previous = history.past[history.past.length - 1] as T;
	return {
		past: history.past.slice(0, -1),
		present: previous,
		future: [history.present, ...history.future]
	};
}

export function redoHistory<T>(history: History<T>): History<T> {
	if (history.future.length === 0) return history;
	const [next, ...future] = history.future as [T, ...T[]];
	return { past: [...history.past, history.present], present: next, future };
}

export function canUndo<T>(history: History<T>): boolean {
	return history.past.length > 0;
}

export function canRedo<T>(history: History<T>): boolean {
	return history.future.length > 0;
}

/** Apply `transform` to every stored state, e.g. to drop data that can no longer be restored. */
export function mapHistory<T>(history: History<T>, transform: (state: T) => T): History<T> {
	return {
		past: history.past.map(transform),
		present: transform(history.present),
		future: history.future.map(transform)
	};
}

/**
 * Drop stored steps that no longer change anything (`same` as their
 * neighbour), e.g. after mapHistory made them equal. The present stays.
 */
export function compactHistory<T>(history: History<T>, same: (a: T, b: T) => boolean): History<T> {
	const past: T[] = [];
	history.past.forEach((state, index) => {
		const next = index + 1 < history.past.length ? history.past[index + 1]! : history.present;
		if (!same(state, next)) past.push(state);
	});
	const future: T[] = [];
	let previous = history.present;
	for (const state of history.future) {
		if (!same(previous, state)) future.push(state);
		previous = state;
	}
	return { past, present: history.present, future };
}
