// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import { readAttachmentContent, readAttachments, readEncrypted, resolveOutline, type PdfDocumentInfoSource } from './document-info';

const page2 = { num: 12, gen: 0 };

function fakeDoc(): PdfDocumentInfoSource {
	return {
		getDestination: async (id) => (id === 'intro' ? [{ num: 5, gen: 0 }, { name: 'Fit' }] : null),
		getPageIndex: async (ref: { num: number }) => (ref.num === 5 ? 0 : 1),
		getAttachments: async () =>
			new Map([
				['a', { filename: 'notes.txt', description: 'Reviewer notes', content: new Uint8Array([1, 2, 3]) }],
				['b', { filename: 'lazy.csv' }]
			]),
		getAttachmentContent: async (id) => (id === 'b' ? new Uint8Array([9]) : null)
	} as PdfDocumentInfoSource;
}

describe('resolveOutline', () => {
	it('resolves named and explicit destinations, tops and nested items', async () => {
		const outline = await resolveOutline(fakeDoc(), [
			{ title: 'Intro', dest: 'intro', url: null, items: [] },
			{
				title: 'Chapter',
				dest: [page2, { name: 'XYZ' }, 0, 500, null],
				url: null,
				items: [{ title: 'Section', dest: [page2, { name: 'FitH' }, 300], url: null, items: [] }]
			},
			{ title: 'Site', dest: null, url: 'https://example.com', items: [] },
			{ title: 'Broken', dest: 'missing', url: null, items: [] }
		]);
		expect(outline).toEqual([
			{ title: 'Intro', pageNumber: 1, top: null, url: null, items: [] },
			{
				title: 'Chapter',
				pageNumber: 2,
				top: 500,
				url: null,
				items: [{ title: 'Section', pageNumber: 2, top: 300, url: null, items: [] }]
			},
			{ title: 'Site', pageNumber: null, top: null, url: 'https://example.com', items: [] },
			{ title: 'Broken', pageNumber: null, top: null, url: null, items: [] }
		]);
		expect(await resolveOutline(fakeDoc(), null)).toEqual([]);
	});
});

describe('attachments', () => {
	it('lists embedded files and reads their bytes, loading lazy content', async () => {
		expect(await readAttachments(fakeDoc())).toEqual([
			{ id: 'a', name: 'notes.txt', description: 'Reviewer notes', size: 3 },
			{ id: 'b', name: 'lazy.csv', description: '', size: null }
		]);
		expect(await readAttachmentContent(fakeDoc(), 'a')).toEqual(new Uint8Array([1, 2, 3]));
		expect(await readAttachmentContent(fakeDoc(), 'b')).toEqual(new Uint8Array([9]));
		await expect(readAttachmentContent(fakeDoc(), 'zzz')).rejects.toThrow();
	});
});

describe('readEncrypted', () => {
	it("is true when PDF.js reports the document's encryption filter", async () => {
		const withInfo = (info: unknown) => ({ ...fakeDoc(), getMetadata: async () => ({ info }) });
		expect(await readEncrypted(withInfo({ EncryptFilterName: 'Standard' }))).toBe(true);
		expect(await readEncrypted(withInfo({ EncryptFilterName: null }))).toBe(false);
		expect(await readEncrypted(withInfo({}))).toBe(false);
	});
});
