// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import { computeVisiblePaths, filterIndex, highlightMatch, normalizeSearchQuery } from './search.js';
import { buildFileSystemIndex } from './tree.js';
import type { FileEntry, FileSystemItem } from './types.js';

const ITEMS: FileSystemItem[] = [
	{ kind: 'file', path: 'invoices/2026/jan.pdf' },
	{ kind: 'file', path: 'invoices/2026/feb.pdf' },
	{ kind: 'file', path: 'invoices/notes.txt' },
	{ kind: 'folder', path: 'reports/' },
	{ kind: 'file', path: 'readme.txt' }
];

describe('normalizeSearchQuery', () => {
	it('trims, maps backslashes to slashes, and lowercases like the tree search', () => {
		expect(normalizeSearchQuery('  ')).toBe('');
		expect(normalizeSearchQuery(' Invoices\\2026 ')).toBe('invoices/2026');
	});
});

describe('computeVisiblePaths', () => {
	const index = buildFileSystemIndex(ITEMS);

	it('is null when neither a query nor a filter is active', () => {
		expect(computeVisiblePaths({ index, currentPath: '', query: '', fileFilter: null })).toBeNull();
	});

	it('keeps matching files plus every ancestor folder up to the current folder', () => {
		const visible = computeVisiblePaths({ index, currentPath: '', query: 'jan', fileFilter: null });
		expect([...(visible ?? [])].sort()).toEqual([
			'invoices/',
			'invoices/2026/',
			'invoices/2026/jan.pdf'
		]);
	});

	it('matches the path relative to the current folder, not its own prefix', () => {
		// "invoices" is part of the current folder, so it matches nothing inside it.
		expect(
			[...(computeVisiblePaths({ index, currentPath: 'invoices/', query: 'invoices', fileFilter: null }) ?? [])]
		).toEqual([]);
		expect(
			[...(computeVisiblePaths({ index, currentPath: 'invoices/', query: '2026/f', fileFilter: null }) ?? [])].sort()
		).toEqual(['invoices/2026/', 'invoices/2026/feb.pdf']);
	});

	it('lets folder names match while no filter is active', () => {
		const visible = computeVisiblePaths({ index, currentPath: '', query: 'report', fileFilter: null });
		expect([...(visible ?? [])]).toEqual(['reports/']);
	});

	it('with filters, folders are only as visible as the files inside them', () => {
		const onlyPdf = (file: FileEntry) => file.name.endsWith('.pdf');
		const visible = computeVisiblePaths({ index, currentPath: '', query: '', fileFilter: onlyPdf });
		expect([...(visible ?? [])].sort()).toEqual([
			'invoices/',
			'invoices/2026/',
			'invoices/2026/feb.pdf',
			'invoices/2026/jan.pdf'
		]);
		const both = computeVisiblePaths({ index, currentPath: '', query: 'report', fileFilter: onlyPdf });
		expect([...(both ?? [])]).toEqual([]);
	});
});

describe('filterIndex', () => {
	it('keeps only visible children and drops empty parents', () => {
		const index = buildFileSystemIndex(ITEMS);
		const visible = computeVisiblePaths({ index, currentPath: '', query: 'feb', fileFilter: null });
		const filtered = filterIndex(index, visible);
		expect(filtered.children.get('')?.map((entry) => entry.path)).toEqual(['invoices/']);
		expect(filtered.children.get('invoices/')?.map((entry) => entry.path)).toEqual(['invoices/2026/']);
		expect(filtered.children.has('reports/')).toBe(false);
		expect(filtered.files).toBe(index.files);
		expect(filterIndex(index, null)).toBe(index);
	});
});

describe('highlightMatch', () => {
	it('splits the name around the first case-insensitive match', () => {
		expect(highlightMatch('Quarterly Report.pdf', 'report')).toEqual([
			{ text: 'Quarterly ', match: false },
			{ text: 'Report', match: true },
			{ text: '.pdf', match: false }
		]);
	});

	it('matches the last path segment of a query with slashes', () => {
		expect(highlightMatch('feb.pdf', '2026/fe')).toEqual([
			{ text: 'fe', match: true },
			{ text: 'b.pdf', match: false }
		]);
	});

	it('returns the plain name when nothing matches', () => {
		expect(highlightMatch('jan.pdf', 'zzz')).toEqual([{ text: 'jan.pdf', match: false }]);
		expect(highlightMatch('jan.pdf', '')).toEqual([{ text: 'jan.pdf', match: false }]);
	});
});
