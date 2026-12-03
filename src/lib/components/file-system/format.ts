// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Kind labels, byte sizes, and timestamps, ported from
// apps/v4/components/extend/file-system.tsx (framework-free).

import type { FileEntry, FileSystemEntry } from './types.js';

export function fileExtension(name: string): string {
	const dotIndex = name.lastIndexOf('.');
	return dotIndex === -1 ? '' : name.slice(dotIndex + 1).toLowerCase();
}

/** Finder-style kind per extension. */
export const FILE_KIND_LABELS: Record<string, string> = {
	css: 'CSS Stylesheet',
	csv: 'CSV Document',
	doc: 'Word Document',
	docx: 'Word Document',
	gif: 'GIF Image',
	go: 'Go Source',
	jpeg: 'JPEG Image',
	jpg: 'JPEG Image',
	js: 'JavaScript Source',
	json: 'JSON Document',
	jsx: 'JavaScript Source',
	md: 'Markdown Document',
	mdx: 'MDX Document',
	pdf: 'PDF Document',
	png: 'PNG Image',
	ppt: 'PowerPoint Presentation',
	pptx: 'PowerPoint Presentation',
	py: 'Python Script',
	rs: 'Rust Source',
	sh: 'Shell Script',
	sql: 'SQL Script',
	svg: 'SVG Image',
	ts: 'TypeScript Source',
	tsv: 'TSV Document',
	tsx: 'TypeScript Source',
	txt: 'Plain Text',
	webp: 'WebP Image',
	xls: 'Excel Workbook',
	xlsx: 'Excel Workbook',
	yaml: 'YAML Document',
	yml: 'YAML Document',
	zip: 'ZIP Archive'
};

export function fileKindLabel(file: Pick<FileEntry, 'name' | 'contentType'>): string {
	const byExtension = FILE_KIND_LABELS[fileExtension(file.name)];
	if (byExtension) return byExtension;
	if (file.contentType?.startsWith('image/')) return 'Image';
	return file.contentType ?? 'Document';
}

/** Folders sort under the "Folder" kind among the file kinds, like Finder. */
export function entryKindLabel(entry: FileSystemEntry): string {
	return entry.kind === 'folder' ? 'Folder' : fileKindLabel(entry);
}

/** Decimal units (1 KB = 1000 bytes), like Finder and upstream. */
export function formatByteSize(size: number | undefined): string | null {
	if (size === undefined) return null;
	if (size < 1000) return `${size} bytes`;

	const units = ['KB', 'MB', 'GB', 'TB'];
	let value = size;
	for (const unit of units) {
		value /= 1000;
		if (value < 1000 || unit === 'TB') {
			const digits =
				value >= 100 ? `${Math.round(value)}` : value.toFixed(value >= 10 ? 1 : 2).replace(/\.?0+$/, '');
			return `${digits} ${unit}`;
		}
	}
	return null;
}

export function formatTimestamp(value: string | undefined): string | null {
	if (!value) return null;
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return null;

	const day = date.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
	const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
	return `${day} at ${time}`;
}
