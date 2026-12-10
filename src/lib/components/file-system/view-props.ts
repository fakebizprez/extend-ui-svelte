// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Props every file-system view receives from FileSystem (upstream's
// FileSystemViewProps in apps/v4/components/extend/file-system.tsx).

import type { Snippet } from 'svelte';
import type { FileSystemIndex } from './tree.js';
import type { FileSystemEntry, FileSystemFileItem } from './types.js';

export interface FileSystemViewProps {
	currentPath: string;
	/** The open folder's children after search, filters, and sort. */
	entries: FileSystemEntry[];
	/** The whole index after search, filters, and sort. */
	index: FileSystemIndex;
	selectedPath: string | null;
	selectedEntry: FileSystemEntry | null;
	onSelect: (entry: FileSystemEntry | null) => void;
	/** Double-click or Enter: folders navigate in, files open. */
	onOpen: (entry: FileSystemEntry) => void;
	renderFilePreview?: Snippet<[FileSystemFileItem]>;
	loadPreviewImageUrl?: (file: FileSystemFileItem, pageIndex: number) => Promise<string | null>;
	/** `"path#pageIndex"` → thumbnail URL, shared by every pager. */
	pageUrlCache: Map<string, string>;
	/** Folders whose `loadChildren` request is in flight. */
	loadingFolders: ReadonlySet<string>;
	/** Inline rename (port addition): the entry being renamed, if any. */
	renamingPath: string | null;
	onRenameStart: (entry: FileSystemEntry) => void;
	onRenameCommit: (entry: FileSystemEntry, name: string) => void;
	onRenameCancel: () => void;
}
