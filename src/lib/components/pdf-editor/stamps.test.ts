// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
	PDF_EDITOR_DEFAULT_STAMP_MANIFEST_URL,
	addImageStamp,
	addPdfStamp,
	addTextStamp,
	createCustomLibrary,
	libraryFromPdf,
	loadStampManifest,
	removeStamp,
	resolveManifestPdfUrl,
	stampManifestUrls
} from './stamps.js';

async function pdfOf(widths: number[]): Promise<Uint8Array> {
	const pdf = await PDFDocument.create();
	for (const width of widths) pdf.addPage([width, 60]);
	return await pdf.save();
}

async function pageWidths(bytes: Uint8Array): Promise<number[]> {
	return (await PDFDocument.load(bytes)).getPages().map((page) => Math.round(page.getWidth()));
}

// A 2 x 1 red PNG.
const PNG = Uint8Array.from(
	atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwH4QZGBgAPdwF+5S3KhQAAAAASUVORK5CYII='),
	(c) => c.charCodeAt(0)
);

describe('stamp manifests', () => {
	it("loads upstream's default library, plus stampManifests when given", () => {
		const fallback = PDF_EDITOR_DEFAULT_STAMP_MANIFEST_URL.replace('{locale}', 'en');
		expect(stampManifestUrls()).toEqual([fallback]);
		expect(stampManifestUrls(['/stamps/manifest.json'])).toEqual([fallback, '/stamps/manifest.json']);
	});

	it('resolves the PDF next to the manifest unless it is absolute', () => {
		expect(resolveManifestPdfUrl('https://cdn.test/en/manifest.json', 'stamps.pdf')).toBe('https://cdn.test/en/stamps.pdf');
		expect(resolveManifestPdfUrl('https://cdn.test/en/manifest.json', '/x.pdf')).toBe('/x.pdf');
		expect(resolveManifestPdfUrl('/a/manifest.json', 'https://o.test/s.pdf')).toBe('https://o.test/s.pdf');
	});

	it('fetches a manifest and its PDF into a read-only library', async () => {
		const pdf = await pdfOf([150, 120]);
		const fetchMock = vi.fn(async (url: string) =>
			url.endsWith('.json')
				? new Response(
						JSON.stringify({
							id: 'office',
							name: 'Office',
							categories: ['sidebar'],
							pdf: 'office.pdf',
							stamps: [
								{ id: 'paid', pageIndex: 0, name: 'Paid', subject: 'Paid' },
								{ pageIndex: 1, subject: 'Received' }
							]
						})
					)
				: new Response(pdf as BlobPart)
		);
		const library = await loadStampManifest('/stamps/manifest.json', fetchMock as unknown as typeof fetch);
		expect(fetchMock).toHaveBeenLastCalledWith('/stamps/office.pdf');
		expect(library).toMatchObject({ id: 'office', name: 'Office', readonly: true, categories: ['sidebar'] });
		expect(library.stamps.map((stamp) => [stamp.subject, stamp.pageIndex])).toEqual([
			['Paid', 0],
			['Received', 1]
		]);
		expect(library.stamps[1]!.id).toBeTruthy();
		expect(library.sizes).toEqual([
			{ width: 150, height: 60 },
			{ width: 120, height: 60 }
		]);
	});

	it('reports a manifest that cannot be loaded', async () => {
		const fetchMock = vi.fn(async () => new Response('nope', { status: 404, statusText: 'Not Found' }));
		await expect(loadStampManifest('/missing.json', fetchMock as unknown as typeof fetch)).rejects.toThrow(
			'Failed to load stamp manifest: /missing.json'
		);
	});
});

describe('custom stamps', () => {
	it('adds text, image and PDF stamps as pages of the custom library', async () => {
		let library = createCustomLibrary();
		expect(library).toMatchObject({ id: 'custom', name: 'Custom stamps', readonly: false, stamps: [] });
		library = await addTextStamp(library, 'Reviewed', '#b91c1c');
		library = await addImageStamp(library, PNG, 'image/png');
		library = await addPdfStamp(library, await pdfOf([90]));
		expect(library.stamps.map((stamp) => [stamp.subject, stamp.pageIndex])).toEqual([
			['Reviewed', 0],
			['Custom stamp 2', 1],
			['Custom stamp 3', 2]
		]);
		const widths = await pageWidths(library.pdf);
		expect(widths).toHaveLength(3);
		expect(widths[0]).toBeGreaterThan(60);
		expect(widths.slice(1)).toEqual([2, 90]);
	});

	it('crops a PDF stamp to an area given in top-left page space', async () => {
		const library = await addPdfStamp(createCustomLibrary(), await pdfOf([200]), { x: 10, y: 5, width: 50, height: 20 });
		const page = (await PDFDocument.load(library.pdf)).getPage(0);
		expect(page.getMediaBox()).toEqual({ x: 10, y: 35, width: 50, height: 20 });
		expect(library.sizes).toEqual([{ width: 50, height: 20 }]);
	});

	it('removes a stamp and renumbers the pages after it', async () => {
		let library = await libraryFromPdf('Office', await pdfOf([100, 110, 120]));
		library = await removeStamp(library, library.stamps[1]!.id);
		expect(library.stamps.map((stamp) => [stamp.subject, stamp.pageIndex])).toEqual([
			['Office 1', 0],
			['Office 3', 1]
		]);
		expect(await pageWidths(library.pdf)).toEqual([100, 120]);
	});

	it("imports every page of a PDF as a stamp, like upstream's import", async () => {
		const library = await libraryFromPdf('Office', await pdfOf([100, 110]));
		expect(library).toMatchObject({ name: 'Office', readonly: false, categories: ['sidebar'] });
		expect(library.stamps.map((stamp) => stamp.id)).toEqual(['page-1', 'page-2']);
	});
});
