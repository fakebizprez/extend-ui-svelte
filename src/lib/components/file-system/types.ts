// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).

/**
 * Flat file/folder manifest types for the file-system browser.
 * Prop and field names match the upstream React component.
 */

/** The four Finder-style views: icon grid, list (tree), Miller columns, gallery. */
export type FileSystemView = 'icons' | 'list' | 'columns' | 'gallery';

export type FileSystemLoadChildrenArgs = {
	path: string;
	cursor: string | null;
};

export type FileSystemLoadChildrenResult = {
	items: FileSystemItem[];
	nextCursor?: string | null;
};

export type FileSystemFolderItem = {
	kind: 'folder';
	/** Folder prefix, e.g. `"invoices/2026/"`. A trailing slash is added when missing. */
	path: string;
	name?: string;
	parentPath?: string;
	/** Set when children exist but are not in `items` yet; enables lazy loading. */
	hasChildren?: boolean;
	createdAt?: string;
	updatedAt?: string;
};

export type FileSystemFileItem = {
	kind: 'file';
	/** Display/canonical path, e.g. `"invoices/2026/jan.pdf"`. */
	path: string;
	/** Original object key (S3/R2). Defaults to `path`. */
	key?: string;
	name?: string;
	parentPath?: string;
	contentType?: string;
	size?: number;
	createdAt?: string;
	updatedAt?: string;
	etag?: string;
	/** Optional if already public/presigned. Otherwise resolved via `getFileUrl`. */
	url?: string;
	/** Externally generated thumbnail. The component never renders documents itself. */
	previewImageUrl?: string | null;
	/**
	 * Externally generated page thumbnails (first entry is the cover). When a
	 * file has more than one page, large thumbnails show a hover pager.
	 */
	previewImageUrls?: string[] | null;
	/**
	 * Total page count when it exceeds `previewImageUrls.length`; the pager
	 * loads the remaining pages on demand via `loadPreviewImageUrl`.
	 */
	previewPageCount?: number;
	/** Thumbnail aspect ratio (width / height). Defaults to a portrait page. */
	previewAspectRatio?: number;
	metadata?: Record<string, string>;
};

export type FileSystemItem = FileSystemFolderItem | FileSystemFileItem;

/** Normalized folder entry: derived fields are always filled in. */
export type FolderEntry = FileSystemFolderItem & {
	name: string;
	parentPath: string;
};

/** Normalized file entry: derived fields are always filled in. */
export type FileEntry = FileSystemFileItem & {
	key: string;
	name: string;
	parentPath: string;
};

export type FileSystemEntry = FolderEntry | FileEntry;
