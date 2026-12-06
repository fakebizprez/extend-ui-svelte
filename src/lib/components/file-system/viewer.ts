// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Which built-in viewer opens a file, ported from
// apps/v4/components/extend/file-system.tsx (framework-free).

import { fileTypeFilterGroup, mimeTypeForFile } from './filters.js';
import { pathName } from './tree.js';
import type { FileSystemFileItem } from './types.js';

/** Upstream kinds plus the port's `csv` and `text` viewers. */
export type FileSystemViewerKind = 'csv' | 'docx' | 'image' | 'pdf' | 'pptx' | 'text' | 'xlsx';

export function viewerKindForFile(file: FileSystemFileItem): FileSystemViewerKind | null {
	if (file.contentType?.startsWith('image/')) return 'image';
	if (file.contentType === 'application/pdf') return 'pdf';
	if (
		file.contentType ===
		'application/vnd.openxmlformats-officedocument.presentationml.presentation'
	) {
		return 'pptx';
	}

	const name = (file.name ?? pathName(file.path)).toLowerCase();
	if (name.endsWith('.pdf')) return 'pdf';
	if (name.endsWith('.docx')) return 'docx';
	if (name.endsWith('.pptx')) return 'pptx';
	if (name.endsWith('.xlsx')) return 'xlsx';
	if (/\.(avif|gif|jpe?g|png|svg|webp)$/.test(name)) return 'image';

	// Port additions: CSV/TSV through CsvTsvViewer, text and code as plain text.
	const mime = mimeTypeForFile({ name, contentType: file.contentType });
	if (mime === 'text/csv' || mime === 'text/tab-separated-values') return 'csv';
	const group = fileTypeFilterGroup(mime);
	if (group === 'Text' || group === 'Code') return 'text';
	return null;
}

/** Resolves a file's URL: `string` (public or presigned) or a promise of one. */
export type FileSystemGetFileUrl = (file: FileSystemFileItem) => string | Promise<string>;

/** The URL known without asking `getFileUrl`: the file's own, then the cache. */
export function knownFileUrl(
	file: FileSystemFileItem,
	cache: ReadonlyMap<string, string>
): string | null {
	return file.url ?? cache.get(file.path) ?? null;
}

/** Options for {@link resolveFileUrl}. */
export interface ResolveFileUrlOptions {
	/**
	 * Ask `getFileUrl` even when the cache holds a URL, and replace the cached
	 * one. FileSystem refreshes on a fresh open (no preview mounted in its
	 * pool, or `onFileOpen` handles the open) because presigned URLs expire.
	 * A file's own `url` is still returned as is.
	 */
	refresh?: boolean;
}

/**
 * The file's URL. Without `refresh`, `getFileUrl` is asked only when no URL
 * is known, so a preview that is still mounted keeps its URL; with it, the
 * cache is skipped. A resolved URL is cached by path; a refresh that fails or
 * resolves to nothing drops the cached one. `null` means no URL exists. A
 * `getFileUrl` failure is logged with the path and rethrown, so callers can
 * show it rather than mistake it for a missing URL.
 *
 * Port divergence: upstream caches presigned URLs for the component's
 * lifetime and never refreshes them.
 */
export async function resolveFileUrl(
	file: FileSystemFileItem,
	getFileUrl: FileSystemGetFileUrl | undefined,
	cache: Map<string, string>,
	{ refresh = false }: ResolveFileUrlOptions = {}
): Promise<string | null> {
	const known = knownFileUrl(file, cache);
	if (!getFileUrl || file.url || (known && !refresh)) return known;
	try {
		const url = await getFileUrl(file);
		if (url) cache.set(file.path, url);
		else cache.delete(file.path);
		return url || null;
	} catch (error) {
		cache.delete(file.path);
		console.error(`[FileSystem] getFileUrl failed for "${file.path}"`, error);
		throw error;
	}
}
