// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	canRedo,
	canUndo,
	compactHistory,
	createHistory,
	mapHistory,
	pushHistory,
	redoHistory,
	replacePresent,
	undoHistory
} from './history.js';

describe('editor history', () => {
	it('starts with nothing to undo or redo', () => {
		const history = createHistory({ n: 0 });
		expect(history.present).toEqual({ n: 0 });
		expect(canUndo(history)).toBe(false);
		expect(canRedo(history)).toBe(false);
	});

	it('undoes and redoes pushed states in order', () => {
		let history = createHistory(0);
		history = pushHistory(history, 1);
		history = pushHistory(history, 2);
		expect(history.present).toBe(2);
		history = undoHistory(history);
		expect(history.present).toBe(1);
		history = undoHistory(history);
		expect(history.present).toBe(0);
		expect(canUndo(history)).toBe(false);
		history = redoHistory(history);
		history = redoHistory(history);
		expect(history.present).toBe(2);
		expect(canRedo(history)).toBe(false);
	});

	it('drops the redo branch when a new state is pushed', () => {
		let history = pushHistory(pushHistory(createHistory('a'), 'b'), 'c');
		history = undoHistory(history);
		history = pushHistory(history, 'd');
		expect(history.present).toBe('d');
		expect(canRedo(history)).toBe(false);
		expect(undoHistory(history).present).toBe('b');
	});

	it('ignores a push of the current state and undo/redo at the ends', () => {
		const state = { n: 1 };
		const history = createHistory(state);
		expect(pushHistory(history, state)).toBe(history);
		expect(undoHistory(history)).toBe(history);
		expect(redoHistory(history)).toBe(history);
	});

	it('keeps at most `limit` undo steps', () => {
		let history = createHistory(0);
		for (let n = 1; n <= 5; n += 1) history = pushHistory(history, n, 3);
		expect(history.past).toEqual([2, 3, 4]);
	});

	it('maps every stored state, past, present and future', () => {
		let history = pushHistory(pushHistory(createHistory(1), 2), 3);
		history = undoHistory(history);
		const doubled = mapHistory(history, (n) => n * 2);
		expect(doubled.past).toEqual([2]);
		expect(doubled.present).toBe(4);
		expect(doubled.future).toEqual([6]);
	});

	it('replaces the present without adding a step, dropping the redo branch', () => {
		let history = pushHistory(pushHistory(createHistory('a'), 'b'), 'c');
		history = undoHistory(history);
		const replaced = replacePresent(history, 'B');
		expect(replaced.past).toEqual(['a']);
		expect(replaced.present).toBe('B');
		expect(replaced.future).toEqual([]);
		expect(replacePresent(replaced, 'B')).toBe(replaced);
	});

	it('drops steps that no longer change anything, keeping the present', () => {
		let history = createHistory('a');
		for (const next of ['b', 'c', 'd', 'e']) history = pushHistory(history, next);
		history = undoHistory(undoHistory(history));
		// past a b, present c, future d e: make b match c and d match c.
		const mapped = mapHistory(history, (value) => (value === 'b' || value === 'd' ? 'c' : value));
		const compact = compactHistory(mapped, (x, y) => x === y);
		expect(compact.past).toEqual(['a']);
		expect(compact.present).toBe('c');
		expect(compact.future).toEqual(['e']);
		expect(compactHistory(compact, (x, y) => x === y)).toEqual(compact);
	});
});
