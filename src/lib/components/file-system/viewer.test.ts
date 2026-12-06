// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { describe, expect, it, vi } from 'vitest';
import { knownFileUrl, resolveFileUrl, viewerKindForFile } from './viewer.js';

describe('viewerKindForFile', () => {
	it('opens PDF, Word, PowerPoint, Excel, and images in the built-in viewer, like upstream', () => {
		expect(viewerKindForFile({ kind: 'file', path: 'a/b.pdf' })).toBe('pdf');
		expect(viewerKindForFile({ kind: 'file', path: 'x', contentType: 'application/pdf' })).toBe('pdf');
		expect(viewerKindForFile({ kind: 'file', path: 'Deck.PPTX' })).toBe('pptx');
		expect(viewerKindForFile({ kind: 'file', path: 'letter.docx' })).toBe('docx');
		expect(viewerKindForFile({ kind: 'file', path: 'sheet.xlsx' })).toBe('xlsx');
		expect(viewerKindForFile({ kind: 'file', path: 'pic.jpeg' })).toBe('image');
		expect(viewerKindForFile({ kind: 'file', path: 'blob', contentType: 'image/heic' })).toBe('image');
		expect(viewerKindForFile({ kind: 'file', path: 'a', name: 'named.png' })).toBe('image');
	});

	it('adds CSV/TSV and plain-text viewers as port additions', () => {
		expect(viewerKindForFile({ kind: 'file', path: 'data.csv' })).toBe('csv');
		expect(viewerKindForFile({ kind: 'file', path: 'data.tsv' })).toBe('csv');
		expect(viewerKindForFile({ kind: 'file', path: 'notes.txt' })).toBe('text');
		expect(viewerKindForFile({ kind: 'file', path: 'README.md' })).toBe('text');
		expect(viewerKindForFile({ kind: 'file', path: 'main.py' })).toBe('text');
	});

	it('leaves other files to open in a new tab', () => {
		expect(viewerKindForFile({ kind: 'file', path: 'archive.zip' })).toBeNull();
		expect(viewerKindForFile({ kind: 'file', path: 'legacy.doc' })).toBeNull();
		expect(viewerKindForFile({ kind: 'file', path: 'Makefile' })).toBeNull();
	});
});

describe('resolveFileUrl', () => {
	const file = { kind: 'file' as const, path: 'docs/a.pdf' };

	it('prefers the file url, then the cache, without calling getFileUrl', async () => {
		const cache = new Map([['docs/a.pdf', '/cached.pdf']]);
		let calls = 0;
		const getFileUrl = () => {
			calls += 1;
			return '/fresh.pdf';
		};
		expect(knownFileUrl({ ...file, url: '/direct.pdf' }, cache)).toBe('/direct.pdf');
		expect(knownFileUrl(file, cache)).toBe('/cached.pdf');
		expect(await resolveFileUrl(file, getFileUrl, cache)).toBe('/cached.pdf');
		expect(calls).toBe(0);
	});

	it('without refresh, resolves through getFileUrl once and reuses the cached result', async () => {
		// The reuse path is for a preview that is still mounted with this URL.
		const cache = new Map<string, string>();
		let calls = 0;
		const getFileUrl = async () => {
			calls += 1;
			return '/signed.pdf';
		};
		expect(await resolveFileUrl(file, getFileUrl, cache)).toBe('/signed.pdf');
		expect(await resolveFileUrl(file, getFileUrl, cache)).toBe('/signed.pdf');
		expect(calls).toBe(1);
		expect(cache.get('docs/a.pdf')).toBe('/signed.pdf');
	});

	it('with refresh, asks getFileUrl again even when cached and replaces the cache entry', async () => {
		// Presigned URLs expire, so a fresh open presigns again (port divergence).
		const cache = new Map([['docs/a.pdf', '/expired.pdf']]);
		let calls = 0;
		const getFileUrl = async () => {
			calls += 1;
			return `/signed-${calls}.pdf`;
		};
		expect(await resolveFileUrl(file, getFileUrl, cache, { refresh: true })).toBe('/signed-1.pdf');
		expect(cache.get('docs/a.pdf')).toBe('/signed-1.pdf');
		expect(await resolveFileUrl(file, getFileUrl, cache, { refresh: true })).toBe('/signed-2.pdf');
		expect(cache.get('docs/a.pdf')).toBe('/signed-2.pdf');
		expect(calls).toBe(2);
	});

	it("with refresh, still returns the file's own url without asking getFileUrl", async () => {
		const cache = new Map<string, string>();
		const getFileUrl = vi.fn(() => '/fresh.pdf');
		expect(
			await resolveFileUrl({ ...file, url: '/direct.pdf' }, getFileUrl, cache, { refresh: true })
		).toBe('/direct.pdf');
		expect(getFileUrl).not.toHaveBeenCalled();
	});

	it('a failed refresh drops the cached url instead of keeping a stale one', async () => {
		const cache = new Map([['docs/a.pdf', '/expired.pdf']]);
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const denied = new Error('denied');
		await expect(
			resolveFileUrl(file, () => Promise.reject(denied), cache, { refresh: true })
		).rejects.toBe(denied);
		expect(cache.has('docs/a.pdf')).toBe(false);
		error.mockRestore();
	});

	it('a refresh that resolves to no url drops the cached url', async () => {
		const cache = new Map([['docs/a.pdf', '/expired.pdf']]);
		expect(await resolveFileUrl(file, () => '', cache, { refresh: true })).toBeNull();
		expect(cache.has('docs/a.pdf')).toBe(false);
	});

	it('returns null when nothing resolves', async () => {
		const cache = new Map<string, string>();
		expect(knownFileUrl(file, cache)).toBeNull();
		expect(await resolveFileUrl(file, undefined, cache)).toBeNull();
		expect(cache.size).toBe(0);
	});

	it('logs a failed getFileUrl with the path and rejects instead of returning null', async () => {
		const cache = new Map<string, string>();
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const denied = new Error('denied');
		await expect(resolveFileUrl(file, () => Promise.reject(denied), cache)).rejects.toBe(denied);
		await expect(
			resolveFileUrl(file, () => {
				throw denied;
			}, cache)
		).rejects.toBe(denied);
		expect(error).toHaveBeenCalledTimes(2);
		expect(String(error.mock.calls[0][0])).toContain('docs/a.pdf');
		expect(cache.size).toBe(0);
		error.mockRestore();
	});
});
