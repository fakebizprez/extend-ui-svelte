// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Generates a three-page PDF with a bookmark outline (a chapter with a nested
// section that points part-way down page 3) and one embedded file, for the
// PDF editor's Outline and Attachments panels.
// Usage: node tests/fixtures/generate-pdf-outline.mjs
//
// Writes tests/fixtures/outline.pdf.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, StandardFonts } from 'pdf-lib';

const here = dirname(fileURLToPath(import.meta.url));

async function main() {
	const doc = await PDFDocument.create();
	doc.setTitle('Outline sample');
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const pages = ['Introduction', 'Chapter 1', 'Chapter 1 continued'].map((heading) => {
		const page = doc.addPage([612, 792]);
		page.drawText(heading, { x: 72, y: 720, size: 24, font });
		return page;
	});
	pages[2].drawText('Section 1.1 starts here', { x: 72, y: 400, size: 14, font });

	const context = doc.context;
	/**
	 * @param {import('pdf-lib').PDFPage} page
	 * @param {number | null} top
	 */
	const dest = (page, top) =>
		context.obj([page.ref, PDFName.of('XYZ'), PDFNull, top === null ? PDFNull : PDFNumber.of(top), PDFNull]);
	const outlinesRef = context.nextRef();
	const [introRef, chapterRef, sectionRef] = [context.nextRef(), context.nextRef(), context.nextRef()];
	const title = (/** @type {string} */ text) => PDFHexString.fromText(text);
	context.assign(introRef, context.obj({ Title: title('Introduction'), Parent: outlinesRef, Next: chapterRef, Dest: dest(pages[0], null) }));
	context.assign(
		chapterRef,
		context.obj({
			Title: title('Chapter 1'),
			Parent: outlinesRef,
			Prev: introRef,
			First: sectionRef,
			Last: sectionRef,
			Count: 1,
			Dest: dest(pages[1], null)
		})
	);
	context.assign(sectionRef, context.obj({ Title: title('Section 1.1'), Parent: chapterRef, Dest: dest(pages[2], 420) }));
	context.assign(outlinesRef, context.obj({ Type: 'Outlines', First: introRef, Last: chapterRef, Count: 3 }));
	doc.catalog.set(PDFName.of('Outlines'), outlinesRef);

	await doc.attach(new TextEncoder().encode('Reviewed by legal.\n'), 'notes.txt', {
		mimeType: 'text/plain',
		description: 'Reviewer notes'
	});
	writeFileSync(join(here, 'outline.pdf'), await doc.save());
}

await main();
