// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// pdf-lib helpers behind the pages panel's Insert blank page, Append PDF and
// Extract selected pages. Inserted and appended pages are added to the END of
// the source PDF, so every existing source page keeps its number and the
// annotations, marks and fields stored against it stay valid; the editor then
// places the new pages in its page order. pdf-lib loads lazily (client only).
import { IncorrectPasswordError, PDF_EDITOR_PERMISSIONS, unlockPdf } from './security.js';

export interface GrownSource {
	bytes: Uint8Array;
	/** How many pages were added after the existing source pages. */
	added: number;
}

const LOAD_OPTIONS = { ignoreEncryption: true, updateMetadata: false };

/** Add one blank page of `size` (PDF points) after the source's last page. */
export async function appendBlankPage(source: Uint8Array, size: { width: number; height: number }): Promise<GrownSource> {
	const { PDFDocument } = await import('pdf-lib');
	const pdf = await PDFDocument.load(source, LOAD_OPTIONS);
	pdf.addPage([size.width, size.height]);
	return { bytes: await pdf.save(), added: 1 };
}

/**
 * Add every page of `other` after the source's last page, like upstream's Append PDF.
 * An encrypted `other` is decrypted first (it opens without a password and allows
 * copying) or refused, since copying its encrypted streams as they are would make
 * unreadable pages.
 */
export async function appendPdfPages(source: Uint8Array, other: Uint8Array): Promise<GrownSource> {
	const { PDFDocument } = await import('pdf-lib');
	// Only a password failure means protected; unreadable files and unsupported encryption keep their reason.
	const plain = await unlockPdf(other, '').catch((failure: unknown) => {
		if (failure instanceof IncorrectPasswordError) throw new Error('Cannot append a password-protected PDF.', { cause: failure });
		throw failure;
	});
	if (plain.security && !(plain.security.permissions & PDF_EDITOR_PERMISSIONS.copyContents)) {
		throw new Error('Cannot append a PDF that does not allow copying its pages.');
	}
	const [pdf, appended] = await Promise.all([
		PDFDocument.load(source, LOAD_OPTIONS),
		PDFDocument.load(plain.bytes, LOAD_OPTIONS)
	]);
	const copied = await pdf.copyPages(appended, appended.getPageIndices());
	for (const page of copied) pdf.addPage(page);
	return { bytes: await pdf.save(), added: copied.length };
}

/** A new PDF holding the pages at `indices` (0-based) of `bytes`, in that order. */
export async function extractPdfPages(bytes: Uint8Array, indices: number[]): Promise<Uint8Array> {
	const { PDFDocument } = await import('pdf-lib');
	const [pdf, output] = await Promise.all([PDFDocument.load(bytes, LOAD_OPTIONS), PDFDocument.create()]);
	for (const page of await output.copyPages(pdf, indices)) output.addPage(page);
	return await output.save();
}

/** Upstream's extract file name: the document name with "-pages". */
export function pagesFileName(fileName: string): string {
	return `${fileName.replace(/\.pdf$/i, '')}-pages.pdf`;
}
