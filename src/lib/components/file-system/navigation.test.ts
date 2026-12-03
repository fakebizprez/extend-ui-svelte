// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	columnPathsFor,
	columnsKeyTarget,
	createHistory,
	createTypeAhead,
	goBackHistory,
	goForwardHistory,
	gridColumnCount,
	gridNeighborIndex,
	headerLayoutForWidth,
	isTypeAheadKey,
	navigateHistory,
	scrollOffsetToReveal,
	typeAheadMatch
} from './navigation.js';
import { buildFileSystemIndex } from './tree.js';
import type { FileSystemEntry, FileSystemItem } from './types.js';

describe('history', () => {
	it('pushes new folders, drops the forward stack, and ignores repeats', () => {
		let history = createHistory('invoices');
		expect(history).toEqual({ index: 0, stack: ['invoices/'] });
		history = navigateHistory(history, 'invoices/2026/');
		history = navigateHistory(history, 'invoices/2026/');
		expect(history).toEqual({ index: 1, stack: ['invoices/', 'invoices/2026/'] });

		history = goBackHistory(history);
		expect(history.index).toBe(0);
		expect(goBackHistory(history).index).toBe(0);

		history = navigateHistory(history, 'reports/');
		expect(history).toEqual({ index: 1, stack: ['invoices/', 'reports/'] });
		expect(goForwardHistory(history).index).toBe(1);
		expect(goForwardHistory(goBackHistory(history)).index).toBe(1);
	});
});

describe('icon grid navigation', () => {
	it('derives the auto-fill column count from the viewport width', () => {
		expect(gridColumnCount(0)).toBe(1);
		// 12px padding per side, 104px minimum tiles, 4px gaps.
		expect(gridColumnCount(24 + 104)).toBe(1);
		expect(gridColumnCount(24 + 104 * 3 + 4 * 2)).toBe(3);
		expect(gridColumnCount(24 + 104 * 3 + 4 * 2 - 1)).toBe(2);
	});

	it('moves left/right by one and up/down by a row, landing on the nearest tile', () => {
		// 7 entries in 3 columns: rows [0 1 2] [3 4 5] [6]
		expect(gridNeighborIndex(-1, 'ArrowDown', 3, 7)).toBe(0);
		expect(gridNeighborIndex(1, 'ArrowRight', 3, 7)).toBe(2);
		expect(gridNeighborIndex(0, 'ArrowLeft', 3, 7)).toBeNull();
		expect(gridNeighborIndex(6, 'ArrowRight', 3, 7)).toBeNull();
		expect(gridNeighborIndex(1, 'ArrowDown', 3, 7)).toBe(4);
		expect(gridNeighborIndex(5, 'ArrowDown', 3, 7)).toBe(6);
		expect(gridNeighborIndex(6, 'ArrowDown', 3, 7)).toBeNull();
		expect(gridNeighborIndex(6, 'ArrowUp', 3, 7)).toBe(3);
		expect(gridNeighborIndex(1, 'ArrowUp', 3, 7)).toBeNull();
		expect(gridNeighborIndex(0, 'Home', 3, 7)).toBeNull();
		expect(gridNeighborIndex(0, 'ArrowDown', 3, 0)).toBeNull();
	});
});

describe('scrollOffsetToReveal', () => {
	it('scrolls the minimum distance to show an item, or returns null when visible', () => {
		const base = { itemSize: 28, itemStride: 29, leadingPx: 6, viewportSize: 100 };
		expect(scrollOffsetToReveal({ ...base, index: 0, scrollStart: 0 })).toBeNull();
		expect(scrollOffsetToReveal({ ...base, index: 10, scrollStart: 0 })).toBe(6 + 290 + 28 - 100);
		expect(scrollOffsetToReveal({ ...base, index: 1, scrollStart: 200 })).toBe(35);
		expect(scrollOffsetToReveal({ ...base, index: -1, scrollStart: 0 })).toBeNull();
	});
});

describe('columns navigation', () => {
	const items: FileSystemItem[] = [
		{ kind: 'file', path: 'invoices/2026/jan.pdf' },
		{ kind: 'file', path: 'invoices/2026/feb.pdf' },
		{ kind: 'file', path: 'invoices/notes.txt' },
		{ kind: 'file', path: 'readme.txt' }
	];
	const index = buildFileSystemIndex(items);
	const entry = (path: string) => (index.files.get(path) ?? index.folders.get(path)) as FileSystemEntry;

	it('opens one column per folder on the selection trail', () => {
		expect(columnPathsFor('', null)).toEqual(['']);
		expect(columnPathsFor('', entry('invoices/2026/'))).toEqual(['', 'invoices/', 'invoices/2026/']);
		expect(columnPathsFor('', entry('invoices/2026/jan.pdf'))).toEqual(['', 'invoices/', 'invoices/2026/']);
		expect(columnPathsFor('invoices/', entry('invoices/2026/'))).toEqual(['invoices/', 'invoices/2026/']);
		// A selection outside the current folder shows the current folder only.
		expect(columnPathsFor('invoices/', entry('readme.txt'))).toEqual(['invoices/']);
	});

	it('moves up/down among siblings, left to the parent, and right into a folder', () => {
		expect(columnsKeyTarget(index, '', null, 'ArrowDown')?.path).toBe('invoices/');
		expect(columnsKeyTarget(index, '', entry('invoices/'), 'ArrowDown')?.path).toBe('readme.txt');
		expect(columnsKeyTarget(index, '', entry('readme.txt'), 'ArrowDown')).toBeNull();
		expect(columnsKeyTarget(index, '', entry('invoices/'), 'ArrowRight')?.path).toBe('invoices/2026/');
		expect(columnsKeyTarget(index, '', entry('readme.txt'), 'ArrowRight')).toBeNull();
		expect(columnsKeyTarget(index, '', entry('invoices/2026/'), 'ArrowLeft')?.path).toBe('invoices/');
		expect(columnsKeyTarget(index, '', entry('invoices/'), 'ArrowLeft')).toBeNull();
	});
});

describe('type-ahead', () => {
	const entries = ['reports', 'readme.txt', 'receipt.pdf', 'zeta.csv'].map(
		(name) => ({ kind: 'file', name, path: name }) as FileSystemEntry
	);

	it('accepts single letters and digits without modifiers', () => {
		expect(isTypeAheadKey({ key: 'a' })).toBe(true);
		expect(isTypeAheadKey({ key: '7' })).toBe(true);
		expect(isTypeAheadKey({ key: ' ' })).toBe(false);
		expect(isTypeAheadKey({ key: 'Enter' })).toBe(false);
		expect(isTypeAheadKey({ key: 'f', metaKey: true })).toBe(false);
	});

	it('a single letter advances past the current entry; a longer buffer refines in place', () => {
		expect(typeAheadMatch(entries, 'r', 3)?.name).toBe('reports');
		expect(typeAheadMatch(entries, 'r', 0)?.name).toBe('readme.txt');
		expect(typeAheadMatch(entries, 're', 0)?.name).toBe('reports');
		expect(typeAheadMatch(entries, 'rea', 0)?.name).toBe('readme.txt');
		expect(typeAheadMatch(entries, 'q', 0)).toBeNull();
		expect(typeAheadMatch([], 'q', -1)).toBeNull();
	});

	describe('createTypeAhead', () => {
		beforeEach(() => vi.useFakeTimers());
		afterEach(() => vi.useRealTimers());

		it('builds a buffer that resets after 700ms idle', () => {
			const typeAhead = createTypeAhead();
			expect(typeAhead.next('r', entries, 3)?.name).toBe('reports');
			expect(typeAhead.next('e', entries, 0)?.name).toBe('reports');
			expect(typeAhead.next('a', entries, 0)?.name).toBe('readme.txt');
			vi.advanceTimersByTime(800);
			expect(typeAhead.next('r', entries, 1)?.name).toBe('receipt.pdf');
			typeAhead.dispose();
		});
	});
});

describe('headerLayoutForWidth', () => {
	it('keeps the full toolbar from 560px, compact below, minimal under 360px', () => {
		expect(headerLayoutForWidth(800)).toBe('full');
		expect(headerLayoutForWidth(560)).toBe('full');
		expect(headerLayoutForWidth(559)).toBe('compact');
		expect(headerLayoutForWidth(360)).toBe('compact');
		expect(headerLayoutForWidth(359)).toBe('minimal');
	});

	it('keeps the full layout before the first measure (width 0)', () => {
		expect(headerLayoutForWidth(0)).toBe('full');
	});
});
