// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { appendBlankPage, appendPdfPages, extractPdfPages, pagesFileName } from './page-assembly.js';
import { PDF_EDITOR_PERMISSIONS, protectPdf, unlockPdf } from './security.js';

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

	it('decrypts an encrypted PDF that opens without a password and allows copying before appending it, and refuses others', async () => {
		const appended = await protectPdf(await pdfOf([250]), {
			ownerPassword: 'boss',
			permissions: PDF_EDITOR_PERMISSIONS.copyContents
		});
		const grown = await appendPdfPages(await pdfOf([100]), appended);
		expect(await widths(grown.bytes)).toEqual([100, 250]);
		expect((await unlockPdf(grown.bytes, '')).security).toBeNull();
		const noCopy = await protectPdf(await pdfOf([250]), { ownerPassword: 'boss', permissions: 0 });
		await expect(appendPdfPages(await pdfOf([100]), noCopy)).rejects.toThrow('does not allow copying');
		const locked = await protectPdf(await pdfOf([250]), { userPassword: 'open', permissions: 0 });
		await expect(appendPdfPages(await pdfOf([100]), locked)).rejects.toThrow('Cannot append a password-protected PDF.');
	});

	it('keeps the reason when the other PDF cannot be read or its encryption is not supported', async () => {
		await expect(appendPdfPages(await pdfOf([100]), new TextEncoder().encode('not a pdf'))).rejects.not.toThrow(
			'password-protected'
		);
		const unsupported = await PDFDocument.load(await pdfOf([250]));
		unsupported.context.trailerInfo.Encrypt = unsupported.context.obj({ Filter: 'Adobe.PubSec', V: 4, R: 4 });
		await expect(appendPdfPages(await pdfOf([100]), await unsupported.save())).rejects.toThrow(
			'This encryption is not supported.'
		);
	});

	it('extracts the chosen pages in order', async () => {
		expect(await widths(await extractPdfPages(await pdfOf([100, 200, 300]), [0, 2]))).toEqual([100, 300]);
	});

	it('names the extracted file after the document', () => {
		expect(pagesFileName('report.pdf')).toBe('report-pages.pdf');
		expect(pagesFileName('scan.PDF')).toBe('scan-pages.pdf');
	});
});
