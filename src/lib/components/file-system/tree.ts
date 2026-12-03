// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).

import type {
	FileEntry,
	FileSystemEntry,
	FileSystemItem,
	FolderEntry
} from './types.js';

/**
 * Framework-free helpers that turn the flat upstream manifest into a folder
 * hierarchy. Folders are optional in `items`; missing prefixes are inferred
 * from file paths, matching the React component.
 */

export interface FileSystemIndex {
	children: Map<string, FileSystemEntry[]>;
	files: Map<string, FileEntry>;
	folders: Map<string, FolderEntry>;
}

export interface VisibleRow {
	entry: FileSystemEntry;
	depth: number;
}

export function normalizeFolderPath(path: string): string {
	if (!path || path === '/') return '';
	return path.endsWith('/') ? path : `${path}/`;
}

export function pathName(path: string): string {
	const trimmed = path.endsWith('/') ? path.slice(0, -1) : path;
	const separatorIndex = trimmed.lastIndexOf('/');
	return separatorIndex === -1 ? trimmed : trimmed.slice(separatorIndex + 1);
}

export function pathParent(path: string): string {
	const trimmed = path.endsWith('/') ? path.slice(0, -1) : path;
	const separatorIndex = trimmed.lastIndexOf('/');
	return separatorIndex === -1 ? '' : trimmed.slice(0, separatorIndex + 1);
}

/** Every ancestor folder prefix of `folderPath`, root-first, including itself. */
export function ancestorFolderPaths(folderPath: string): string[] {
	const normalized = normalizeFolderPath(folderPath);
	if (!normalized) return [];
	const segments = normalized.split('/').filter(Boolean);
	return segments.map((_, index) => `${segments.slice(0, index + 1).join('/')}/`);
}

function compareEntries(a: FileSystemEntry, b: FileSystemEntry): number {
	if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
	return a.name.localeCompare(b.name);
}

export function buildFileSystemIndex(items: FileSystemItem[]): FileSystemIndex {
	const children = new Map<string, FileSystemEntry[]>();
	const files = new Map<string, FileEntry>();
	const folders = new Map<string, FolderEntry>();

	function childList(parentPath: string): FileSystemEntry[] {
		let list = children.get(parentPath);
		if (!list) {
			list = [];
			children.set(parentPath, list);
		}
		return list;
	}

	function ensureFolder(folderPath: string): FolderEntry {
		const normalized = normalizeFolderPath(folderPath);
		const existing = folders.get(normalized);
		if (existing) return existing;
		const entry: FolderEntry = {
			kind: 'folder',
			path: normalized,
			name: pathName(normalized),
			parentPath: pathParent(normalized)
		};
		folders.set(normalized, entry);
		childList(entry.parentPath).push(entry);
		return entry;
	}

	for (const item of items) {
		if (item.kind === 'folder') {
			const normalized = normalizeFolderPath(item.path);
			const parentPath = item.parentPath ?? pathParent(normalized);
			// Ensure ancestors first so inferred parents always exist.
			for (const ancestor of ancestorFolderPaths(parentPath)) ensureFolder(ancestor);
			const entry: FolderEntry = {
				...item,
				path: normalized,
				name: item.name ?? pathName(normalized),
				parentPath
			};
			const previous = folders.get(normalized);
			if (previous) {
				const siblings = childList(previous.parentPath);
				const at = siblings.indexOf(previous);
				if (at !== -1) siblings.splice(at, 1);
			}
			folders.set(normalized, entry);
			childList(parentPath).push(entry);
		} else {
			const parentPath = item.parentPath ?? pathParent(item.path);
			for (const ancestor of ancestorFolderPaths(parentPath)) ensureFolder(ancestor);
			const entry: FileEntry = {
				...item,
				key: item.key ?? item.path,
				name: item.name ?? pathName(item.path),
				parentPath
			};
			files.set(item.path, entry);
			childList(parentPath).push(entry);
		}
	}

	for (const list of children.values()) list.sort(compareEntries);
	inheritFolderDates(folders, children);
	return { children, files, folders };
}

/**
 * Folders without an explicit modified date inherit their newest child's:
 * object stores carry no folder metadata, yet the list view shows the column
 * and the date sorts compare it. Deepest first, so dates propagate up.
 */
function inheritFolderDates(
	folders: Map<string, FolderEntry>,
	children: Map<string, FileSystemEntry[]>
): void {
	const deepestFirst = [...folders.values()].sort(
		(left, right) => right.path.length - left.path.length
	);
	for (const folder of deepestFirst) {
		if (folder.updatedAt) continue;
		let newestTime = Number.NEGATIVE_INFINITY;
		let newestValue: string | undefined;
		for (const child of children.get(folder.path) ?? []) {
			const value = child.updatedAt ?? child.createdAt;
			const time = value ? Date.parse(value) : Number.NaN;
			if (!Number.isNaN(time) && time > newestTime) {
				newestTime = time;
				newestValue = value;
			}
		}
		if (newestValue) folder.updatedAt = newestValue;
	}
}

/**
 * The index with inline renames (port addition) applied: `renames` maps a
 * path to its new display name. Paths stay put; the source index is left
 * untouched, and an empty map returns it as is.
 */
export function renameEntries(
	index: FileSystemIndex,
	renames: ReadonlyMap<string, string>
): FileSystemIndex {
	if (renames.size === 0) return index;
	const rename = <T extends FileSystemEntry>(entry: T): T => {
		const name = renames.get(entry.path);
		return name === undefined ? entry : { ...entry, name };
	};
	const files = new Map([...index.files].map(([path, file]) => [path, rename(file)]));
	const folders = new Map([...index.folders].map(([path, folder]) => [path, rename(folder)]));
	const children = new Map(
		[...index.children].map(([path, entries]) => [
			path,
			entries.map((entry) =>
				entry.kind === 'file' ? files.get(entry.path)! : folders.get(entry.path)!
			)
		])
	);
	return { children, files, folders };
}

/** Whether a folder has loaded children or announces lazy ones (`hasChildren`). */
export function folderHasChildren(index: FileSystemIndex, folder: FolderEntry): boolean {
	return (index.children.get(folder.path)?.length ?? 0) > 0 || folder.hasChildren === true;
}

export interface FlattenOptions {
	/** Folder whose children form depth 0. Defaults to the root (`""`). */
	rootPath?: string;
	/** Orders each level's entries (e.g. the active sort, folders first). */
	order?: (entries: readonly FileSystemEntry[]) => readonly FileSystemEntry[];
}

export function flattenVisibleEntries(
	index: FileSystemIndex,
	expanded: ReadonlySet<string>,
	options: FlattenOptions = {}
): VisibleRow[] {
	const { rootPath = '', order } = options;
	const rows: VisibleRow[] = [];
	function visit(parentPath: string, depth: number): void {
		const entries = index.children.get(parentPath) ?? [];
		for (const entry of order ? order(entries) : entries) {
			rows.push({ entry, depth });
			if (entry.kind === 'folder' && expanded.has(entry.path)) {
				visit(entry.path, depth + 1);
			}
		}
	}
	visit(rootPath, 0);
	return rows;
}
