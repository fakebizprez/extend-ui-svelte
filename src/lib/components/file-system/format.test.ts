// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	entryKindLabel,
	fileExtension,
	fileKindLabel,
	formatByteSize,
	formatTimestamp
} from './format.js';
import type { FileEntry, FolderEntry } from './types.js';

function file(name: string, contentType?: string): FileEntry {
	return { kind: 'file', path: name, key: name, name, parentPath: '', contentType };
}

describe('fileExtension', () => {
	it('returns the lowercased extension or an empty string', () => {
		expect(fileExtension('Report.PDF')).toBe('pdf');
		expect(fileExtension('Makefile')).toBe('');
		expect(fileExtension('archive.tar.gz')).toBe('gz');
	});
});

describe('fileKindLabel', () => {
	it('labels by extension like Finder kinds', () => {
		expect(fileKindLabel(file('a.pdf'))).toBe('PDF Document');
		expect(fileKindLabel(file('a.xlsx'))).toBe('Excel Workbook');
		expect(fileKindLabel(file('a.pptx'))).toBe('PowerPoint Presentation');
		expect(fileKindLabel(file('a.docx'))).toBe('Word Document');
	});

	it('falls back to Image, the content type, then Document', () => {
		expect(fileKindLabel(file('photo.heic', 'image/heic'))).toBe('Image');
		expect(fileKindLabel(file('blob.bin', 'application/x-thing'))).toBe('application/x-thing');
		expect(fileKindLabel(file('blob'))).toBe('Document');
	});

	it('labels folders as Folder', () => {
		const folder: FolderEntry = { kind: 'folder', path: 'a/', name: 'a', parentPath: '' };
		expect(entryKindLabel(folder)).toBe('Folder');
		expect(entryKindLabel(file('a.csv'))).toBe('CSV Document');
	});
});

describe('formatByteSize', () => {
	it('formats decimal units like upstream', () => {
		expect(formatByteSize(undefined)).toBeNull();
		expect(formatByteSize(0)).toBe('0 bytes');
		expect(formatByteSize(999)).toBe('999 bytes');
		expect(formatByteSize(1000)).toBe('1 KB');
		expect(formatByteSize(1500)).toBe('1.5 KB');
		expect(formatByteSize(39248)).toBe('39.2 KB');
		expect(formatByteSize(2215244)).toBe('2.22 MB');
		expect(formatByteSize(842419)).toBe('842 KB');
		expect(formatByteSize(5_000_000_000_000_000)).toBe('5000 TB');
	});
});

describe('formatTimestamp', () => {
	it('formats a date and time, and rejects empty or invalid values', () => {
		expect(formatTimestamp(undefined)).toBeNull();
		expect(formatTimestamp('nope')).toBeNull();
		const value = formatTimestamp('2026-03-24T21:43:00Z');
		expect(value).toMatch(/^Mar 2[45], 2026 at \d{1,2}:\d{2}\s?(AM|PM)$/);
	});
});
