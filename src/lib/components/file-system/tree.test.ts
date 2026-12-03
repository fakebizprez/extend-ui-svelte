// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	buildFileSystemIndex,
	flattenVisibleEntries,
	folderHasChildren,
	normalizeFolderPath,
	pathName,
	pathParent,
	renameEntries
} from './tree.js';
import type { FileSystemEntry, FileSystemItem } from './types.js';

const ITEMS: FileSystemItem[] = [
	{ kind: 'file', path: 'invoices/2026/jan.pdf', contentType: 'application/pdf' },
	{ kind: 'folder', path: 'invoices/2026/', name: 'Archive 2026' },
	{ kind: 'file', path: 'readme.txt' }
];

describe('normalizeFolderPath', () => {
	it('adds a missing trailing slash', () => {
		expect(normalizeFolderPath('invoices/2026')).toBe('invoices/2026/');
	});

	it('keeps an existing trailing slash', () => {
		expect(normalizeFolderPath('invoices/')).toBe('invoices/');
	});

	it('maps empty and root paths to the root prefix', () => {
		expect(normalizeFolderPath('')).toBe('');
		expect(normalizeFolderPath('/')).toBe('');
	});
});

describe('pathName', () => {
	it('returns the last segment of a file path', () => {
		expect(pathName('invoices/2026/jan.pdf')).toBe('jan.pdf');
	});

	it('returns the last segment of a folder path', () => {
		expect(pathName('invoices/2026/')).toBe('2026');
	});

	it('returns a bare name unchanged', () => {
		expect(pathName('readme.txt')).toBe('readme.txt');
	});
});

describe('pathParent', () => {
	it('returns the parent prefix of a nested file', () => {
		expect(pathParent('invoices/2026/jan.pdf')).toBe('invoices/2026/');
	});

	it('returns the parent prefix of a nested folder', () => {
		expect(pathParent('invoices/2026/')).toBe('invoices/');
	});

	it('returns the root prefix for top-level entries', () => {
		expect(pathParent('readme.txt')).toBe('');
		expect(pathParent('invoices/')).toBe('');
	});
});

describe('buildFileSystemIndex', () => {
	it('infers missing folder prefixes from file paths', () => {
		const index = buildFileSystemIndex(ITEMS);

		expect(index.folders.has('invoices/')).toBe(true);
		expect(index.folders.get('invoices/')?.name).toBe('invoices');
		expect(index.folders.get('invoices/2026/')?.name).toBe('Archive 2026');
	});

	it('groups children by parent prefix with folders first, then alphabetical', () => {
		const index = buildFileSystemIndex(ITEMS);
		const root = index.children.get('') ?? [];

		expect(root.map((entry) => entry.name)).toEqual(['invoices', 'readme.txt']);
		expect(root[0]?.kind).toBe('folder');
	});

	it('keys files by path and defaults the key to the path', () => {
		const index = buildFileSystemIndex(ITEMS);
		const file = index.files.get('invoices/2026/jan.pdf');

		expect(file?.name).toBe('jan.pdf');
		expect(file?.key).toBe('invoices/2026/jan.pdf');
		expect(file?.parentPath).toBe('invoices/2026/');
	});

	it('respects an explicit key, name, and parentPath', () => {
		const index = buildFileSystemIndex([
			{
				kind: 'file',
				path: 'a.pdf',
				key: 'object-store-key',
				name: 'Display.pdf',
				parentPath: 'custom/'
			}
		]);
		const file = index.files.get('a.pdf');

		expect(file?.key).toBe('object-store-key');
		expect(file?.name).toBe('Display.pdf');
		expect(file?.parentPath).toBe('custom/');
	});
});

describe('flattenVisibleEntries', () => {
	it('returns only root entries when nothing is expanded', () => {
		const index = buildFileSystemIndex(ITEMS);
		const visible = flattenVisibleEntries(index, new Set());

		expect(visible.map((row) => row.entry.path)).toEqual(['invoices/', 'readme.txt']);
		expect(visible.map((row) => row.depth)).toEqual([0, 0]);
	});

	it('includes descendants of expanded folders with depth', () => {
		const index = buildFileSystemIndex(ITEMS);
		const visible = flattenVisibleEntries(index, new Set(['invoices/']));

		expect(visible.map((row) => row.entry.path)).toEqual([
			'invoices/',
			'invoices/2026/',
			'readme.txt'
		]);
		expect(visible.map((row) => row.depth)).toEqual([0, 1, 0]);
	});
});

describe('folder modified dates', () => {
	it('folders without updatedAt inherit their newest descendant date, like upstream', () => {
		const index = buildFileSystemIndex([
			{ kind: 'file', path: 'a/b/old.txt', updatedAt: '2026-01-01T00:00:00Z' },
			{ kind: 'file', path: 'a/b/new.txt', createdAt: '2026-03-01T00:00:00Z' },
			{ kind: 'file', path: 'a/top.txt', updatedAt: '2026-02-01T00:00:00Z' },
			{ kind: 'folder', path: 'c/', updatedAt: '2025-05-05T00:00:00Z' },
			{ kind: 'file', path: 'c/later.txt', updatedAt: '2026-05-05T00:00:00Z' }
		]);

		expect(index.folders.get('a/b/')?.updatedAt).toBe('2026-03-01T00:00:00Z');
		expect(index.folders.get('a/')?.updatedAt).toBe('2026-03-01T00:00:00Z');
		// An explicit folder date wins.
		expect(index.folders.get('c/')?.updatedAt).toBe('2025-05-05T00:00:00Z');
	});
});

describe('flattenVisibleEntries options', () => {
	it('starts at a root folder and orders each level with the given function', () => {
		const index = buildFileSystemIndex([
			{ kind: 'file', path: 'docs/a.txt' },
			{ kind: 'file', path: 'docs/b.txt' },
			{ kind: 'file', path: 'docs/sub/c.txt' }
		]);
		const reversed = (entries: readonly FileSystemEntry[]) => [...entries].reverse();
		const rows = flattenVisibleEntries(index, new Set(['docs/sub/']), {
			rootPath: 'docs/',
			order: reversed
		});

		expect(rows.map((row) => [row.entry.path, row.depth])).toEqual([
			['docs/b.txt', 0],
			['docs/a.txt', 0],
			['docs/sub/', 0],
			['docs/sub/c.txt', 1]
		]);
	});

	it('reports whether a folder has children, counting hasChildren for lazy folders', () => {
		const index = buildFileSystemIndex([
			{ kind: 'folder', path: 'lazy/', hasChildren: true },
			{ kind: 'folder', path: 'empty/' },
			{ kind: 'file', path: 'full/x.txt' }
		]);
		expect(folderHasChildren(index, index.folders.get('lazy/')!)).toBe(true);
		expect(folderHasChildren(index, index.folders.get('empty/')!)).toBe(false);
		expect(folderHasChildren(index, index.folders.get('full/')!)).toBe(true);
	});
});

describe('renameEntries', () => {
	it('returns the same index when nothing is renamed', () => {
		const index = buildFileSystemIndex(ITEMS);
		expect(renameEntries(index, new Map())).toBe(index);
	});

	it('overrides names in every lookup without touching paths', () => {
		const index = buildFileSystemIndex(ITEMS);
		const renamed = renameEntries(
			index,
			new Map([
				['readme.txt', 'notes.txt'],
				['invoices/2026/', 'Current']
			])
		);
		expect(renamed.files.get('readme.txt')?.name).toBe('notes.txt');
		expect(renamed.folders.get('invoices/2026/')?.name).toBe('Current');
		expect(renamed.children.get('')?.find((entry) => entry.path === 'readme.txt')?.name).toBe(
			'notes.txt'
		);
		expect(
			renamed.children.get('invoices/')?.find((entry) => entry.path === 'invoices/2026/')?.name
		).toBe('Current');
		// The source index is left as built.
		expect(index.files.get('readme.txt')?.name).toBe('readme.txt');
	});
});
