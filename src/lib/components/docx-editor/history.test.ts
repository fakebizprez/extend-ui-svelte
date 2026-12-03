// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import { canRedo, canUndo, createHistory, pushHistory, redo, undo } from './history.js';

describe('history', () => {
	it('starts with nothing to undo or redo', () => {
		const history = createHistory('a');
		expect(history.present).toBe('a');
		expect(canUndo(history)).toBe(false);
		expect(canRedo(history)).toBe(false);
	});

	it('undoes and redoes pushed states in order', () => {
		let history = createHistory('a');
		history = pushHistory(history, 'b');
		history = pushHistory(history, 'c');
		history = undo(history);
		expect(history.present).toBe('b');
		history = undo(history);
		expect(history.present).toBe('a');
		expect(canUndo(history)).toBe(false);
		history = redo(history);
		history = redo(history);
		expect(history.present).toBe('c');
		expect(canRedo(history)).toBe(false);
	});

	it('drops the redo branch when a new state is pushed', () => {
		let history = pushHistory(pushHistory(createHistory('a'), 'b'), 'c');
		history = undo(history);
		history = pushHistory(history, 'd');
		expect(canRedo(history)).toBe(false);
		expect(undo(history).present).toBe('b');
	});

	it('coalesces pushes with the same key that come close together', () => {
		let history = createHistory('');
		history = pushHistory(history, 'h', { key: 'typing:p1', now: 1000 });
		history = pushHistory(history, 'he', { key: 'typing:p1', now: 1200 });
		history = pushHistory(history, 'hey', { key: 'typing:p1', now: 1400 });
		expect(undo(history).present).toBe('');
		// A pause or a different key starts a new step.
		history = pushHistory(history, 'hey!', { key: 'typing:p1', now: 5000 });
		expect(undo(history).present).toBe('hey');
		history = pushHistory(history, 'hey!?', { key: 'typing:p2', now: 5100 });
		expect(undo(history).present).toBe('hey!');
	});

	it('does not coalesce after an undo', () => {
		let history = pushHistory(createHistory(''), 'a', { key: 'typing', now: 0 });
		history = pushHistory(history, 'ab', { key: 'typing', now: 10 });
		history = undo(history);
		history = pushHistory(history, 'x', { key: 'typing', now: 20 });
		expect(history.past).toEqual(['']);
	});

	it('keeps at most `limit` undo steps', () => {
		let history = createHistory(0, { limit: 3 });
		for (let value = 1; value <= 10; value += 1) history = pushHistory(history, value);
		expect(history.past).toEqual([7, 8, 9]);
	});

	it('replaces the present without a new step when asked', () => {
		let history = pushHistory(createHistory('a'), 'b');
		history = pushHistory(history, 'b2', { replace: true });
		expect(history.present).toBe('b2');
		expect(undo(history).present).toBe('a');
	});
});
