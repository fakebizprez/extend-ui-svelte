// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { appendBlankPage, appendPdfPages, extractPdfPages, pagesFileName } from './page-assembly.js';

async function pdfOf(widths: number[]): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	for (const width of widths) doc.addPage([width, 500]);
	return await doc.save();
}

async function widths(bytes: Uint8Array): Promise<number[]> {
	return (await PDFDocument.load(bytes)).getPages().map((page) => Math.round(page.getWidth()));
}

describe('page assembly', () => {
	it('adds a blank page of the given size at the end of the source', async () => {
		const grown = await appendBlankPage(await pdfOf([100, 200]), { width: 300, height: 400 });
		expect(grown.added).toBe(1);
		expect(await widths(grown.bytes)).toEqual([100, 200, 300]);
	});

	it('adds every page of another PDF at the end of the source', async () => {
		const grown = await appendPdfPages(await pdfOf([100]), await pdfOf([250, 260]));
		expect(grown.added).toBe(2);
		expect(await widths(grown.bytes)).toEqual([100, 250, 260]);
	});

	it('extracts the chosen pages in order', async () => {
		expect(await widths(await extractPdfPages(await pdfOf([100, 200, 300]), [0, 2]))).toEqual([100, 300]);
	});

	it('names the extracted file after the document', () => {
		expect(pagesFileName('report.pdf')).toBe('report-pages.pdf');
		expect(pagesFileName('scan.PDF')).toBe('scan-pages.pdf');
	});
});
