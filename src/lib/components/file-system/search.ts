// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Toolbar search and filter visibility, ported from
// apps/v4/components/extend/file-system.tsx (framework-free).

import { pathParent, type FileSystemIndex } from './tree.js';
import type { FileEntry, FileSystemEntry } from './types.js';

/**
 * Mirrors the list view tree's query normalization so every view filters
 * alike: trimmed, backslashes to slashes, lowercased.
 */
export function normalizeSearchQuery(value: string): string {
	const trimmed = value.trim();
	if (!trimmed) return '';
	return trimmed.replaceAll('\\', '/').toLowerCase();
}

export interface VisiblePathsOptions {
	index: FileSystemIndex;
	/** The open folder; matching is scoped to it and relative to it. */
	currentPath: string;
	/** A normalized query (see `normalizeSearchQuery`). */
	query: string;
	fileFilter: ((file: FileEntry) => boolean) | null;
}

/**
 * Paths that stay visible while searching or filtering, or `null` when
 * neither is active: every file under the open folder whose relative path
 * contains the query (hide-non-matches) and that passes the filters, plus
 * the folders leading to it. Folder names match the query only when no
 * filter is active; with filters a folder is only as visible as its files.
 */
export function computeVisiblePaths({
	index,
	currentPath,
	query,
	fileFilter
}: VisiblePathsOptions): Set<string> | null {
	const isSearching = query.length > 0;
	if (!isSearching && !fileFilter) return null;

	const visible = new Set<string>();
	const markVisible = (start: string) => {
		let path = start;
		while (path && path !== currentPath && !visible.has(path)) {
			visible.add(path);
			path = pathParent(path);
		}
	};
	const inScope = (path: string) =>
		path !== currentPath && (!currentPath || path.startsWith(currentPath));
	const matchesQuery = (path: string) =>
		!isSearching || path.slice(currentPath.length).toLowerCase().includes(query);

	for (const [path, file] of index.files) {
		if (!inScope(path) || !matchesQuery(path)) continue;
		if (fileFilter && !fileFilter(file)) continue;
		markVisible(path);
	}
	if (!fileFilter) {
		for (const path of index.folders.keys()) {
			if (inScope(path) && matchesQuery(path)) markVisible(path);
		}
	}
	return visible;
}

/** The index with only visible children; parents without any are dropped. */
export function filterIndex(index: FileSystemIndex, visible: Set<string> | null): FileSystemIndex {
	if (!visible) return index;
	const children = new Map<string, FileSystemEntry[]>();
	for (const [parentPath, entries] of index.children) {
		const kept = entries.filter((entry) => visible.has(entry.path));
		if (kept.length) children.set(parentPath, kept);
	}
	return { ...index, children };
}

export type HighlightSegment = { text: string; match: boolean };

/**
 * Splits a name around the first case-insensitive occurrence of the query
 * (or of its last path segment, for queries like `2026/fe`), for the list
 * view's match highlighting.
 */
export function highlightMatch(name: string, query: string): HighlightSegment[] {
	const needle = query.split('/').filter(Boolean).pop() ?? '';
	const at = needle ? name.toLowerCase().indexOf(needle) : -1;
	if (at === -1) return [{ text: name, match: false }];
	const segments: HighlightSegment[] = [];
	if (at > 0) segments.push({ text: name.slice(0, at), match: false });
	segments.push({ text: name.slice(at, at + needle.length), match: true });
	if (at + needle.length < name.length) {
		segments.push({ text: name.slice(at + needle.length), match: false });
	}
	return segments;
}
