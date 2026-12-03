// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Sort keys, comparators, and toolbar/header transitions, ported from
// apps/v4/components/extend/file-system.tsx (framework-free).

import { entryKindLabel } from './format.js';
import type { FileSystemIndex } from './tree.js';
import type { FileSystemEntry } from './types.js';

export type FileSystemSortKey = 'createdAt' | 'kind' | 'name' | 'size' | 'updatedAt';

export type FileSystemSortDirection = 'asc' | 'desc';

export type FileSystemSortState = {
	direction: FileSystemSortDirection;
	key: FileSystemSortKey;
};

export type FileSystemSortOption = {
	defaultDirection: FileSystemSortDirection;
	key: FileSystemSortKey;
	label: string;
	/** Shorter label so the toolbar trigger stays narrow. */
	triggerLabel: string;
};

export const SORT_OPTIONS: FileSystemSortOption[] = [
	{ defaultDirection: 'asc', key: 'name', label: 'Name', triggerLabel: 'Name' },
	{ defaultDirection: 'asc', key: 'kind', label: 'Kind', triggerLabel: 'Kind' },
	{ defaultDirection: 'desc', key: 'createdAt', label: 'Date created', triggerLabel: 'Created' },
	{ defaultDirection: 'desc', key: 'updatedAt', label: 'Date modified', triggerLabel: 'Modified' },
	{ defaultDirection: 'desc', key: 'size', label: 'Size', triggerLabel: 'Size' }
];

export const DEFAULT_SORT: FileSystemSortState = { direction: 'asc', key: 'name' };

export function defaultSortDirection(key: FileSystemSortKey): FileSystemSortDirection {
	return SORT_OPTIONS.find((option) => option.key === key)?.defaultDirection ?? 'asc';
}

/** Natural, case-insensitive name order (`item2` before `item10`). */
export function compareEntryNames(left: { name: string }, right: { name: string }): number {
	return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' });
}

function entrySortTimestamp(entry: FileSystemEntry, key: 'createdAt' | 'updatedAt'): number {
	const value = entry[key];
	const time = value ? Date.parse(value) : Number.NaN;
	return Number.isNaN(time) ? 0 : time;
}

/**
 * Primary key per the active sort; ties (and missing metadata) fall back to
 * the name order so results stay stable. The name tiebreak ignores the
 * direction, like Finder.
 */
export function compareEntriesBySort(
	left: FileSystemEntry,
	right: FileSystemEntry,
	sort: FileSystemSortState
): number {
	let result = 0;
	if (sort.key === 'name') {
		result = compareEntryNames(left, right);
	} else if (sort.key === 'kind') {
		result = entryKindLabel(left).localeCompare(entryKindLabel(right), undefined, {
			sensitivity: 'base'
		});
	} else if (sort.key === 'size') {
		// Folders have no byte size; group them at the small end.
		const leftSize = left.kind === 'file' ? (left.size ?? 0) : -1;
		const rightSize = right.kind === 'file' ? (right.size ?? 0) : -1;
		result = leftSize - rightSize;
	} else {
		result = entrySortTimestamp(left, sort.key) - entrySortTimestamp(right, sort.key);
	}

	if (result === 0) return compareEntryNames(left, right);
	if (sort.direction === 'asc') return result < 0 ? -1 : 1;
	return result < 0 ? 1 : -1;
}

/** A sorted copy, folders and files mixed (icon, column, and gallery views). */
export function sortEntries(
	entries: readonly FileSystemEntry[],
	sort: FileSystemSortState
): FileSystemEntry[] {
	return [...entries].sort((left, right) => compareEntriesBySort(left, right, sort));
}

/** The index with every folder's children sorted (folders and files mixed). */
export function sortIndex(index: FileSystemIndex, sort: FileSystemSortState): FileSystemIndex {
	const children = new Map<string, FileSystemEntry[]>();
	for (const [path, entries] of index.children) children.set(path, sortEntries(entries, sort));
	return { ...index, children };
}

/** A sorted copy with folders first per level (the list view tree's convention). */
export function listOrder(
	entries: readonly FileSystemEntry[],
	sort: FileSystemSortState
): FileSystemEntry[] {
	return [...entries].sort((left, right) => {
		if (left.kind !== right.kind) return left.kind === 'folder' ? -1 : 1;
		return compareEntriesBySort(left, right, sort);
	});
}

/** Toolbar sort select: a new key starts in its default direction. */
export function applySortKey(
	previous: FileSystemSortState,
	key: FileSystemSortKey
): FileSystemSortState {
	return previous.key === key ? previous : { direction: defaultSortDirection(key), key };
}

/** List-view column headers flip the active column, like Finder. */
export function toggleSortColumn(
	previous: FileSystemSortState,
	key: FileSystemSortKey
): FileSystemSortState {
	if (previous.key !== key) return { direction: defaultSortDirection(key), key };
	return { direction: previous.direction === 'asc' ? 'desc' : 'asc', key };
}
