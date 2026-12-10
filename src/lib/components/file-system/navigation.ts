// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Back/forward history, per-view keyboard targets, type-ahead, and scroll
// math, ported from apps/v4/components/extend/file-system.tsx
// (framework-free).

import { normalizeFolderPath, type FileSystemIndex } from './tree.js';
import type { FileSystemEntry } from './types.js';

// History.

export type FileSystemHistory = { index: number; stack: string[] };

export function createHistory(path: string): FileSystemHistory {
	return { index: 0, stack: [normalizeFolderPath(path)] };
}

/** Pushes a folder, dropping the forward stack; re-opening the current folder is a no-op. */
export function navigateHistory(history: FileSystemHistory, folderPath: string): FileSystemHistory {
	const path = normalizeFolderPath(folderPath);
	if (history.stack[history.index] === path) return history;
	const stack = [...history.stack.slice(0, history.index + 1), path];
	return { index: stack.length - 1, stack };
}

export function goBackHistory(history: FileSystemHistory): FileSystemHistory {
	return { ...history, index: Math.max(0, history.index - 1) };
}

export function goForwardHistory(history: FileSystemHistory): FileSystemHistory {
	return { ...history, index: Math.min(history.stack.length - 1, history.index + 1) };
}

// Icon grid geometry (px at the default 16px root font size), like upstream.
export const ICON_GRID_PADDING = 12;
export const ICON_MIN_TILE_WIDTH = 104;
export const ICON_TILE_GAP_X = 4;
export const ICON_TILE_HEIGHT = 102;
export const ICON_ROW_GAP = 12;
export const ICON_ROW_STRIDE = ICON_TILE_HEIGHT + ICON_ROW_GAP;

/** The column count `repeat(auto-fill, minmax(6.5rem, 1fr))` produces at this viewport width. */
export function gridColumnCount(viewportWidth: number): number {
	const available = viewportWidth - ICON_GRID_PADDING * 2;
	return Math.max(
		1,
		Math.floor((available + ICON_TILE_GAP_X) / (ICON_MIN_TILE_WIDTH + ICON_TILE_GAP_X))
	);
}

/**
 * Arrow-key target in the icon grid: left/right step by one; up/down move a
 * row and land on the nearest tile in it (the last one when the next row is
 * shorter), matching upstream's geometry-based search. Nothing selected
 * starts at the first tile.
 */
export function gridNeighborIndex(
	current: number,
	key: string,
	columnCount: number,
	count: number
): number | null {
	if (count === 0) return null;
	if (current < 0) return 0;
	const columns = Math.max(1, columnCount);
	const row = Math.floor(current / columns);
	const column = current % columns;
	let next: number | null = null;
	if (key === 'ArrowLeft') next = current - 1;
	else if (key === 'ArrowRight') next = current + 1;
	else if (key === 'ArrowUp') next = row === 0 ? null : (row - 1) * columns + column;
	else if (key === 'ArrowDown') {
		const nextRowStart = (row + 1) * columns;
		next = nextRowStart >= count ? null : Math.min(nextRowStart + column, count - 1);
	}
	if (next === null || next < 0 || next >= count) return null;
	return next;
}

/**
 * Scroll offset that brings item `index` into a fixed-stride viewport, or
 * `null` when it is already fully visible. Virtualized views need this
 * because off-window items have no DOM node to scroll into view.
 */
export function scrollOffsetToReveal({
	index,
	itemSize,
	itemStride,
	leadingPx = 0,
	scrollStart,
	viewportSize
}: {
	index: number;
	itemSize: number;
	itemStride: number;
	leadingPx?: number;
	scrollStart: number;
	viewportSize: number;
}): number | null {
	if (index < 0) return null;
	const start = leadingPx + index * itemStride;
	const end = start + itemSize;
	if (start < scrollStart) return start;
	if (end > scrollStart + viewportSize) return end - viewportSize;
	return null;
}

// Responsive toolbar.

export type FileSystemHeaderLayout = 'full' | 'compact' | 'minimal';

/** Below this width the view tabs become a "View" select and Sort drops its label. */
export const IPAD_MIN_WIDTH = 768;

/**
 * Toolbar layout for the component's width: below 560px search collapses
 * into a button and the view tabs into a select; below 360px the folder name
 * drops too. Width 0 (not measured yet) keeps the full layout.
 */
export function headerLayoutForWidth(width: number): FileSystemHeaderLayout {
	if (width <= 0) return 'full';
	if (width < 360) return 'minimal';
	return width < 560 ? 'compact' : 'full';
}

// Columns (Miller) view.

/** One column per folder from the open folder down to the selection's folder. */
export function columnPathsFor(currentPath: string, selected: FileSystemEntry | null): string[] {
	const paths = [currentPath];
	if (!selected || !selected.path.startsWith(currentPath)) return paths;
	const targetFolder = selected.kind === 'folder' ? selected.path : selected.parentPath;
	let walked = currentPath;
	for (const segment of targetFolder.slice(currentPath.length).split('/')) {
		if (!segment) continue;
		walked = `${walked}${segment}/`;
		paths.push(walked);
	}
	return paths;
}

/**
 * Arrow-key target in the columns view: up/down among siblings, left to the
 * parent folder (never above the open folder), right into a folder's first
 * child. Without a selection in the open folder, any arrow picks its first entry.
 */
export function columnsKeyTarget(
	index: FileSystemIndex,
	currentPath: string,
	selected: FileSystemEntry | null,
	key: string
): FileSystemEntry | null {
	if (!selected || !selected.path.startsWith(currentPath)) {
		return index.children.get(currentPath)?.[0] ?? null;
	}
	if (key === 'ArrowUp' || key === 'ArrowDown') {
		const siblings = index.children.get(selected.parentPath) ?? [];
		const at = siblings.findIndex((sibling) => sibling.path === selected.path);
		return siblings[at + (key === 'ArrowUp' ? -1 : 1)] ?? null;
	}
	if (key === 'ArrowLeft') {
		if (selected.parentPath === currentPath) return null;
		return index.folders.get(selected.parentPath) ?? null;
	}
	if (key === 'ArrowRight' && selected.kind === 'folder') {
		return index.children.get(selected.path)?.[0] ?? null;
	}
	return null;
}

// Finder-style type-ahead shared by every view.

/** Type-ahead buffers reset after this idle period, like Finder. */
export const TYPE_AHEAD_RESET_MS = 700;

/** Letters and digits only, without modifiers, so shortcuts stay untouched. */
export function isTypeAheadKey(event: {
	key: string;
	altKey?: boolean;
	ctrlKey?: boolean;
	metaKey?: boolean;
}): boolean {
	return (
		event.key.length === 1 &&
		/^[\p{L}\p{N}]$/u.test(event.key) &&
		!event.altKey &&
		!event.ctrlKey &&
		!event.metaKey
	);
}

/**
 * The next entry whose name starts with `buffer`. A single letter advances
 * past the current entry (so repeating it cycles); a longer buffer refines
 * the match in place.
 */
export function typeAheadMatch(
	entries: readonly FileSystemEntry[],
	buffer: string,
	currentIndex: number
): FileSystemEntry | null {
	if (entries.length === 0 || !buffer) return null;
	const start = currentIndex < 0 ? 0 : currentIndex + (buffer.length === 1 ? 1 : 0);
	for (let step = 0; step < entries.length; step += 1) {
		const entry = entries[(start + step) % entries.length];
		if (entry.name.toLowerCase().startsWith(buffer)) return entry;
	}
	return null;
}

export interface TypeAhead {
	/** Appends a key to the buffer and returns the matching entry, if any. */
	next(key: string, entries: readonly FileSystemEntry[], currentIndex: number): FileSystemEntry | null;
	dispose(): void;
}

export function createTypeAhead(resetMs = TYPE_AHEAD_RESET_MS): TypeAhead {
	let buffer = '';
	let timer: ReturnType<typeof setTimeout> | undefined;
	return {
		next(key, entries, currentIndex) {
			clearTimeout(timer);
			timer = setTimeout(() => (buffer = ''), resetMs);
			buffer += key.toLowerCase();
			return typeAheadMatch(entries, buffer, currentIndex);
		},
		dispose() {
			clearTimeout(timer);
		}
	};
}
