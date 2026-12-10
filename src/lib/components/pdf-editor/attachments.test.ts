// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, decodePDFRawStream } from 'pdf-lib';
import { readAttachmentContent, readAttachments } from '../../engines/pdf/document-info.js';
import { applyAttachmentEdits, formatBytes, listAttachments, type PdfEditorAttachmentFile } from './attachments.js';

// outline.pdf embeds notes.txt ("Reviewed by legal.\n"); see tests/fixtures/generate-pdf-outline.mjs.
const outlinePdf = () => new Uint8Array(readFileSync(join(process.cwd(), 'tests', 'fixtures', 'outline.pdf')));
const text = (value: string) => new TextEncoder().encode(value);

/** The name tree's files and their contents. */
async function embedded(bytes: Uint8Array): Promise<Record<string, string>> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const names = doc.catalog
		.lookupMaybe(PDFName.of('Names'), PDFDict)
		?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict)
		?.lookupMaybe(PDFName.of('Names'), PDFArray);
	const files: Record<string, string> = {};
	for (let i = 0; i < (names?.size() ?? 0); i += 2) {
		const key = names!.lookup(i) as PDFString | PDFHexString;
		const spec = names!.lookup(i + 1, PDFDict);
		const stream = spec.lookup(PDFName.of('EF'), PDFDict).lookup(PDFName.of('F')) as PDFRawStream;
		files[key.decodeText()] = new TextDecoder().decode(decodePDFRawStream(stream).decode());
	}
	return files;
}

/** The attachments PDF.js reads from `bytes`, as the editor lists them, with their contents. */
async function reopened(bytes: Uint8Array): Promise<{ id: string; name: string; text: string }[]> {
	const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
	const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
	try {
		const pdf = await task.promise;
		const items: { id: string; name: string; text: string }[] = [];
		// One at a time: PDF.js's fake worker in Node does not answer overlapping content reads.
		for (const { id, name } of await readAttachments(pdf)) {
			items.push({ id, name, text: new TextDecoder().decode(await readAttachmentContent(pdf, id)) });
		}
		return items;
	} finally {
		await task.destroy();
	}
}

const textFile = (id: string, name: string, value: string): PdfEditorAttachmentFile => ({
	id,
	name,
	description: '',
	mimeType: 'text/plain',
	data: text(value)
});

describe('listAttachments', () => {
	it("lists the file's attachments without removed ones, then the added ones", () => {
		const source = [
			{ id: 'a.txt', name: 'a.txt', description: '', size: 1 },
			{ id: 'b.txt', name: 'b.txt', description: 'B', size: 2 }
		];
		const added = { id: 'added-1', name: 'c.csv', description: '', mimeType: 'text/csv', data: text('x,y') };
		expect(listAttachments(source, { added: [added], removed: ['a.txt'] })).toEqual([
			source[1],
			{ id: 'added-1', name: 'c.csv', description: '', mimeType: 'text/csv', size: 3 }
		]);
	});
});

describe('formatBytes', () => {
	it('formats sizes in B, KB and MB like upstream', () => {
		expect(formatBytes(512)).toBe('512 B');
		expect(formatBytes(1536)).toBe('1.5 KB');
		expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
	});
});

describe('applyAttachmentEdits', () => {
	it('returns the bytes unchanged without edits', async () => {
		const bytes = outlinePdf();
		expect(await applyAttachmentEdits(bytes, { added: [], removed: [] })).toBe(bytes);
	});

	it('embeds added files next to the existing ones', async () => {
		const saved = await applyAttachmentEdits(outlinePdf(), {
			added: [{ id: 'added-1', name: 'data.csv', description: 'Numbers', mimeType: 'text/csv', data: text('a,b\n1,2\n') }],
			removed: []
		});
		expect(await embedded(saved)).toEqual({ 'notes.txt': 'Reviewed by legal.\n', 'data.csv': 'a,b\n1,2\n' });
	});

	it('adds files to a branched name tree where readers find them', async () => {
		// Move outline.pdf's one entry into a leaf under /Kids, as large trees store them.
		const doc = await PDFDocument.load(outlinePdf(), { updateMetadata: false });
		const tree = doc.catalog.lookup(PDFName.of('Names'), PDFDict).lookup(PDFName.of('EmbeddedFiles'), PDFDict);
		const leaf = doc.context.obj({ Names: tree.get(PDFName.of('Names'))!, Limits: ['notes.txt', 'notes.txt'] });
		tree.delete(PDFName.of('Names'));
		tree.set(PDFName.of('Kids'), doc.context.obj([doc.context.register(leaf)]));
		const saved = await applyAttachmentEdits(await doc.save(), {
			added: [{ id: 'added-1', name: 'data.csv', description: '', mimeType: 'text/csv', data: text('a,b\n') }],
			removed: []
		});
		expect(await embedded(saved)).toEqual({ 'notes.txt': 'Reviewed by legal.\n', 'data.csv': 'a,b\n' });
	});

	it('drops a removed file from the name tree, its data and the FileAttachment annotations that point to it', async () => {
		// Point a FileAttachment annotation on page 1 at notes.txt's file specification.
		const doc = await PDFDocument.load(outlinePdf());
		const names = doc.catalog.lookup(PDFName.of('Names'), PDFDict).lookup(PDFName.of('EmbeddedFiles'), PDFDict).lookup(PDFName.of('Names'), PDFArray);
		const annotation = doc.context.register(
			doc.context.obj({ Type: 'Annot', Subtype: 'FileAttachment', Rect: [10, 10, 30, 30], FS: names.get(1) })
		);
		doc.getPage(0).node.addAnnot(annotation);
		const withAnnotation = await doc.save();

		const saved = await applyAttachmentEdits(withAnnotation, { added: [], removed: ['notes.txt'] });
		expect(await embedded(saved)).toEqual({});
		const after = await PDFDocument.load(saved);
		const remaining = after.context
			.enumerateIndirectObjects()
			.map(([, object]) => (object instanceof PDFRawStream || object instanceof PDFDict ? object : null))
			.filter((object) => {
				const dict = object instanceof PDFRawStream ? object.dict : object;
				const type = dict?.get(PDFName.of('Type'));
				return type === PDFName.of('EmbeddedFile') || type === PDFName.of('Filespec') || dict?.get(PDFName.of('Subtype')) === PDFName.of('FileAttachment');
			});
		expect(remaining).toEqual([]);
		expect(after.getPage(0).node.Annots()?.size() ?? 0).toBe(0);
	});

	it('keeps two added files with the same name apart', async () => {
		const saved = await applyAttachmentEdits(outlinePdf(), {
			added: [textFile('added-1', 'report.txt', 'one'), textFile('added-2', 'report.txt', 'two')],
			removed: []
		});
		const items = await reopened(saved);
		expect(items.map(({ name, text }) => [name, text]).sort()).toEqual([
			['notes.txt', 'Reviewed by legal.\n'],
			['report.txt', 'one'],
			['report.txt', 'two']
		]);
		expect(new Set(items.map((item) => item.id)).size).toBe(3);
	});

	it("keeps an added file apart from the file's attachment with the same name", async () => {
		const saved = await applyAttachmentEdits(outlinePdf(), { added: [textFile('added-1', 'notes.txt', 'mine')], removed: [] });
		const items = await reopened(saved);
		expect(items.map(({ name, text }) => [name, text]).sort()).toEqual([
			['notes.txt', 'Reviewed by legal.\n'],
			['notes.txt', 'mine']
		]);
		expect(items[0]!.id).not.toBe(items[1]!.id);
	});

	it('removes only the chosen one of two same-named files after a reload', async () => {
		const first = await applyAttachmentEdits(outlinePdf(), {
			added: [textFile('added-1', 'report.txt', 'one'), textFile('added-2', 'report.txt', 'two')],
			removed: []
		});
		const two = (await reopened(first)).find((item) => item.text === 'two')!;
		const saved = await applyAttachmentEdits(first, { added: [], removed: [two.id] });
		expect((await reopened(saved)).map(({ name, text }) => [name, text]).sort()).toEqual([
			['notes.txt', 'Reviewed by legal.\n'],
			['report.txt', 'one']
		]);
	});

	it('gives names without an extension their own keys too', async () => {
		const saved = await applyAttachmentEdits(outlinePdf(), {
			added: [textFile('added-1', 'README', 'a'), textFile('added-2', 'README', 'b')],
			removed: []
		});
		expect(Object.keys(await embedded(saved)).sort()).toEqual(['README', 'README (2)', 'notes.txt']);
	});
});
