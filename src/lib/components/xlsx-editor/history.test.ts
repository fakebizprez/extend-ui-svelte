// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	HISTORY_LIMIT,
	emptyHistory,
	recordEdit,
	redoEdit,
	undoEdit,
	type HistoryEntry
} from './history.js';

type Entry = HistoryEntry<string, string>;

function entry(value: string, extra: Partial<Entry> = {}): Entry {
	return {
		sheet: 'Sheet1',
		changes: [{ sheet: 'Sheet1', row: 0, col: 0, before: `${value}-before`, after: value }],
		selectionBefore: 'A1',
		selectionAfter: 'A1',
		...extra
	};
}

describe('editor undo history', () => {
	it('moves entries between the undo and redo stacks', () => {
		let history = recordEdit(recordEdit(emptyHistory<string, string>(), entry('one')), entry('two'));
		expect(history.undo.map((item) => item.changes[0]?.after)).toEqual(['one', 'two']);

		const undone = undoEdit(history);
		expect(undone?.entry.changes[0]?.after).toBe('two');
		history = undone!.history;
		expect(history.undo).toHaveLength(1);
		expect(history.redo).toHaveLength(1);

		const redone = redoEdit(history);
		expect(redone?.entry.changes[0]?.after).toBe('two');
		expect(redone?.history.undo).toHaveLength(2);
		expect(redone?.history.redo).toHaveLength(0);

		expect(undoEdit(emptyHistory())).toBeNull();
		expect(redoEdit(emptyHistory())).toBeNull();
	});

	it('drops the redo stack when a new edit is recorded, and ignores empty edits', () => {
		const undone = undoEdit(recordEdit(emptyHistory<string, string>(), entry('one')))!.history;
		expect(undone.redo).toHaveLength(1);
		expect(recordEdit(undone, entry('two', { changes: [] }))).toBe(undone);
		const next = recordEdit(undone, entry('two'));
		expect(next.redo).toHaveLength(0);
		expect(next.undo).toHaveLength(1);
	});

	it(`keeps the last ${HISTORY_LIMIT} edits, like upstream`, () => {
		let history = emptyHistory<string, string>();
		for (let index = 0; index < HISTORY_LIMIT + 5; index += 1) {
			history = recordEdit(history, entry(String(index)));
		}
		expect(history.undo).toHaveLength(HISTORY_LIMIT);
		expect(history.undo[0]?.changes[0]?.after).toBe('5');
	});

	it('merges consecutive edits of one group into a single step', () => {
		let history = recordEdit(emptyHistory<string, string>(), entry('red', { group: 'fill-1' }));
		history = recordEdit(history, {
			...entry('green', { group: 'fill-1', selectionAfter: 'B2' }),
			changes: [
				{ sheet: 'Sheet1', row: 0, col: 0, before: 'red', after: 'green' },
				{ sheet: 'Sheet1', row: 0, col: 1, before: 'none', after: 'green' }
			]
		});
		expect(history.undo).toHaveLength(1);
		const [merged] = history.undo;
		expect(merged?.changes).toEqual([
			{ sheet: 'Sheet1', row: 0, col: 0, before: 'red-before', after: 'green' },
			{ sheet: 'Sheet1', row: 0, col: 1, before: 'none', after: 'green' }
		]);
		expect(merged?.selectionAfter).toBe('B2');

		history = recordEdit(history, entry('blue', { group: 'fill-2' }));
		history = recordEdit(history, entry('text'));
		expect(history.undo).toHaveLength(3);
	});

	it('records workbook-level changes without cell changes, and grouped steps keep the outer snapshots', () => {
		let history = emptyHistory<string, string, number>();
		const step = (before: number, after: number, group?: string) => ({
			sheet: 'Sheet1',
			changes: [],
			selectionBefore: 'A1',
			selectionAfter: 'A1',
			group,
			workbook: { before, after }
		});
		history = recordEdit(history, step(1, 2, 'resize'));
		history = recordEdit(history, step(2, 3, 'resize'));
		expect(history.undo).toHaveLength(1);
		expect(history.undo[0]?.workbook).toEqual({ before: 1, after: 3 });
		expect(undoEdit(history)?.entry.workbook?.before).toBe(1);
	});
});
