// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	applySortKey,
	compareEntriesBySort,
	DEFAULT_SORT,
	defaultSortDirection,
	listOrder,
	SORT_OPTIONS,
	sortEntries,
	sortIndex,
	toggleSortColumn
} from './sort.js';
import { buildFileSystemIndex } from './tree.js';
import type { FileSystemEntry } from './types.js';

function file(name: string, extra: Partial<FileSystemEntry> = {}): FileSystemEntry {
	return { kind: 'file', path: name, key: name, name, parentPath: '', ...extra } as FileSystemEntry;
}

function folder(name: string, extra: Partial<FileSystemEntry> = {}): FileSystemEntry {
	return { kind: 'folder', path: `${name}/`, name, parentPath: '', ...extra } as FileSystemEntry;
}

const names = (entries: FileSystemEntry[]) => entries.map((entry) => entry.name);

describe('SORT_OPTIONS', () => {
	it('matches the upstream keys, labels, trigger labels, and default directions', () => {
		expect(SORT_OPTIONS).toEqual([
			{ defaultDirection: 'asc', key: 'name', label: 'Name', triggerLabel: 'Name' },
			{ defaultDirection: 'asc', key: 'kind', label: 'Kind', triggerLabel: 'Kind' },
			{ defaultDirection: 'desc', key: 'createdAt', label: 'Date created', triggerLabel: 'Created' },
			{ defaultDirection: 'desc', key: 'updatedAt', label: 'Date modified', triggerLabel: 'Modified' },
			{ defaultDirection: 'desc', key: 'size', label: 'Size', triggerLabel: 'Size' }
		]);
		expect(DEFAULT_SORT).toEqual({ direction: 'asc', key: 'name' });
		expect(defaultSortDirection('size')).toBe('desc');
		expect(defaultSortDirection('kind')).toBe('asc');
	});
});

describe('compareEntriesBySort', () => {
	it('sorts names naturally and case-insensitively, mixing folders and files', () => {
		const entries = [file('item10.pdf'), folder('Beta'), file('item2.pdf'), file('alpha.txt')];
		expect(names(sortEntries(entries, DEFAULT_SORT))).toEqual([
			'alpha.txt',
			'Beta',
			'item2.pdf',
			'item10.pdf'
		]);
	});

	it('sorts by kind label, with folders under "Folder"', () => {
		const entries = [file('b.pdf'), folder('docs'), file('a.png'), file('c.csv')];
		// CSV Document < Folder < PDF Document < PNG Image
		expect(names(sortEntries(entries, { key: 'kind', direction: 'asc' }))).toEqual([
			'c.csv',
			'docs',
			'b.pdf',
			'a.png'
		]);
	});

	it('puts folders at the small end of a size sort', () => {
		const entries = [file('big', { size: 900 }), folder('dir'), file('small', { size: 10 })];
		expect(names(sortEntries(entries, { key: 'size', direction: 'asc' }))).toEqual([
			'dir',
			'small',
			'big'
		]);
		expect(names(sortEntries(entries, { key: 'size', direction: 'desc' }))).toEqual([
			'big',
			'small',
			'dir'
		]);
	});

	it('sorts dates, treating missing or invalid dates as the epoch', () => {
		const entries = [
			file('old', { updatedAt: '2025-01-01T00:00:00Z' }),
			file('none'),
			file('new', { updatedAt: '2026-01-01T00:00:00Z' }),
			file('bad', { updatedAt: 'not a date' })
		];
		expect(names(sortEntries(entries, { key: 'updatedAt', direction: 'desc' }))).toEqual([
			'new',
			'old',
			'bad',
			'none'
		]);
	});

	it('breaks ties by name ascending regardless of the direction, like Finder', () => {
		const a = file('a', { size: 5 });
		const b = file('b', { size: 5 });
		expect(compareEntriesBySort(a, b, { key: 'size', direction: 'desc' })).toBeLessThan(0);
		expect(compareEntriesBySort(b, a, { key: 'size', direction: 'asc' })).toBeGreaterThan(0);
	});

	it('does not mutate the input array', () => {
		const entries = [file('b'), file('a')];
		sortEntries(entries, DEFAULT_SORT);
		expect(names(entries)).toEqual(['b', 'a']);
	});
});

describe('listOrder', () => {
	it('keeps folders first per level, like the list view tree', () => {
		const entries = [file('a.txt'), folder('zeta'), file('b.txt'), folder('alpha')];
		expect(names(listOrder(entries, DEFAULT_SORT))).toEqual(['alpha', 'zeta', 'a.txt', 'b.txt']);
		expect(names(listOrder(entries, { key: 'name', direction: 'desc' }))).toEqual([
			'zeta',
			'alpha',
			'b.txt',
			'a.txt'
		]);
	});
});

describe('sort state transitions', () => {
	it('applySortKey picks the key with its default direction and keeps a repeated key', () => {
		expect(applySortKey(DEFAULT_SORT, 'size')).toEqual({ key: 'size', direction: 'desc' });
		const descName = { key: 'name', direction: 'desc' } as const;
		expect(applySortKey(descName, 'name')).toBe(descName);
	});

	it('toggleSortColumn flips the direction of the active column, like Finder headers', () => {
		expect(toggleSortColumn(DEFAULT_SORT, 'name')).toEqual({ key: 'name', direction: 'desc' });
		expect(toggleSortColumn({ key: 'name', direction: 'desc' }, 'name')).toEqual({
			key: 'name',
			direction: 'asc'
		});
		expect(toggleSortColumn(DEFAULT_SORT, 'updatedAt')).toEqual({
			key: 'updatedAt',
			direction: 'desc'
		});
	});
});

describe('sortIndex', () => {
	it('sorts every folder level with folders and files mixed, like upstream', () => {
		const index = buildFileSystemIndex([
			{ kind: 'file', path: 'b.txt', size: 5 },
			{ kind: 'folder', path: 'c/' },
			{ kind: 'file', path: 'a.txt', size: 50 },
			{ kind: 'file', path: 'c/z.txt', size: 1 },
			{ kind: 'file', path: 'c/y.txt', size: 9 }
		]);
		const byName = sortIndex(index, DEFAULT_SORT);
		expect(names(byName.children.get('') ?? [])).toEqual(['a.txt', 'b.txt', 'c']);
		const bySize = sortIndex(index, { key: 'size', direction: 'desc' });
		expect(names(bySize.children.get('') ?? [])).toEqual(['a.txt', 'b.txt', 'c']);
		expect(names(bySize.children.get('c/') ?? [])).toEqual(['y.txt', 'z.txt']);
		expect(bySize.files).toBe(index.files);
	});
});
