// @vitest-environment jsdom
// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Export tests. The minimal builder is DOM-free; the patching export needs
// DOMParser and XMLSerializer, so this file runs under jsdom.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
	acceptAllChanges,
	addComment,
	caretAt,
	deleteBackward,
	insertImage,
	insertParagraphBreak,
	insertTable,
	insertTableColumn,
	insertText,
	listChanges,
	listComments,
	rangeOf,
	rejectAllChanges,
	resizeImage,
	applyBorderPreset,
	setAlignment,
	setLineSpacing,
	setLink,
	setParagraphStyle,
	setRunStyle,
	toggleList,
	type EditorState,
	type TrackOptions
} from './commands.js';
import {
	blocksToDocumentXml,
	buildDocxParts,
	DOCX_MIME_TYPE,
	escapeXml,
	exportDocxBytes,
	exportDocxPackage,
	type DocxEditorBlock
} from './export.js';
import {
	listParagraphs,
	paragraphText,
	W_NS,
	type ImageInline,
	type ParagraphNode,
	type TableNode,
	type TextInline
} from './model.js';
import { openDocxPackage, type DocxPackage } from './package.js';

const PARAGRAPH: DocxEditorBlock = {
	type: 'paragraph',
	runs: [{ text: 'Hello from the DOCX fixture' }]
};

describe('escapeXml', () => {
	it('escapes the five XML special characters', () => {
		expect(escapeXml(`a&b<c>d"e'f`)).toBe('a&amp;b&lt;c&gt;d&quot;e&apos;f');
	});

	it('passes plain text through unchanged', () => {
		expect(escapeXml('plain text 123')).toBe('plain text 123');
	});
});

describe('blocksToDocumentXml', () => {
	it('emits a paragraph with a single run', () => {
		const xml = blocksToDocumentXml([PARAGRAPH]);

		expect(xml).toContain('<w:p>');
		expect(xml).toContain('<w:t xml:space="preserve">Hello from the DOCX fixture</w:t>');
	});

	it('marks bold and italic runs', () => {
		const xml = blocksToDocumentXml([
			{
				type: 'paragraph',
				runs: [
					{ text: 'bold', bold: true },
					{ text: 'italic', italic: true },
					{ text: 'both', bold: true, italic: true },
					{ text: 'plain' }
				]
			}
		]);

		expect(xml).toContain('<w:b/>');
		expect(xml).toContain('<w:i/>');
		expect(xml).toContain('plain');
	});

	it('maps headings to Word heading styles', () => {
		const xml = blocksToDocumentXml([
			{ type: 'heading1', runs: [{ text: 'H1' }] },
			{ type: 'heading2', runs: [{ text: 'H2' }] },
			{ type: 'heading3', runs: [{ text: 'H3' }] }
		]);

		expect(xml).toContain('<w:pStyle w:val="Heading1"/>');
		expect(xml).toContain('<w:pStyle w:val="Heading2"/>');
		expect(xml).toContain('<w:pStyle w:val="Heading3"/>');
	});

	it('marks list items with numbering properties', () => {
		const xml = blocksToDocumentXml([
			{ type: 'bullet', runs: [{ text: 'bullet item' }] },
			{ type: 'number', runs: [{ text: 'numbered item' }] }
		]);

		expect(xml).toContain('<w:numPr>');
		expect(xml).toContain('bullet item');
		expect(xml).toContain('numbered item');
	});

	it('escapes run text', () => {
		const xml = blocksToDocumentXml([{ type: 'paragraph', runs: [{ text: 'a&b<c>' }] }]);

		expect(xml).toContain('a&amp;b&lt;c&gt;');
	});

	it('emits an empty paragraph when given no blocks', () => {
		const xml = blocksToDocumentXml([]);

		expect(xml).toContain('<w:body>');
		expect(xml).toContain('<w:p>');
	});
});

describe('buildDocxParts', () => {
	it('includes every part a minimal .docx needs', () => {
		const parts = buildDocxParts(blocksToDocumentXml([PARAGRAPH]));

		expect(Object.keys(parts).sort()).toEqual(
			[
				'[Content_Types].xml',
				'_rels/.rels',
				'docProps/app.xml',
				'docProps/core.xml',
				'word/_rels/document.xml.rels',
				'word/document.xml',
				'word/numbering.xml',
				'word/styles.xml'
			].sort()
		);
		expect(parts['word/document.xml']).toContain('Hello from the DOCX fixture');
	});
});

describe('exportDocxBytes', () => {
	it('produces a zip archive with the document MIME type', () => {
		expect(DOCX_MIME_TYPE).toBe(
			'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
		);
	});

	it('produces bytes starting with the zip magic that reopen as a valid .docx', async () => {
		const bytes = await exportDocxBytes([PARAGRAPH]);

		expect(bytes[0]).toBe(0x50);
		expect(bytes[1]).toBe(0x4b);
		const zip = await JSZip.loadAsync(bytes);
		const documentXml = await zip.file('word/document.xml')?.async('string');

		expect(documentXml).toContain('Hello from the DOCX fixture');
	});

	it('round-trips formatting through the exported package', async () => {
		const bytes = await exportDocxBytes([
			{ type: 'heading1', runs: [{ text: 'Title', bold: true }] },
			{ type: 'bullet', runs: [{ text: 'item', italic: true }] }
		]);
		const zip = await JSZip.loadAsync(bytes);
		const documentXml = (await zip.file('word/document.xml')?.async('string')) ?? '';

		expect(documentXml).toContain('<w:pStyle w:val="Heading1"/>');
		expect(documentXml).toContain('<w:b/>');
		expect(documentXml).toContain('<w:i/>');
		expect(documentXml).toContain('<w:numPr>');
	});
});

// ---------------------------------------------------------------------------
// Patching export: edits are written into the original package.

const RICH = readFileSync('tests/fixtures/rich.docx');

async function readParts(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
	const zip = await JSZip.loadAsync(bytes);
	const parts = new Map<string, Uint8Array>();
	for (const [name, entry] of Object.entries(zip.files)) {
		if (!entry.dir) parts.set(name, await entry.async('uint8array'));
	}
	return parts;
}

async function partText(bytes: Uint8Array, path: string): Promise<string> {
	return (await (await JSZip.loadAsync(bytes)).file(path)?.async('string')) ?? '';
}

/** Names of parts whose content differs (or that exist on one side only). */
async function changedParts(before: Uint8Array, after: Uint8Array): Promise<string[]> {
	const a = await readParts(before);
	const b = await readParts(after);
	const names = new Set([...a.keys(), ...b.keys()]);
	return [...names]
		.filter((name) => {
			const x = a.get(name);
			const y = b.get(name);
			return !x || !y || Buffer.compare(Buffer.from(x), Buffer.from(y)) !== 0;
		})
		.sort();
}

/** The body's child elements of a document.xml, serialized one by one. */
function bodyChildren(xml: string): string[] {
	const doc = new DOMParser().parseFromString(xml, 'application/xml');
	const body = doc.getElementsByTagNameNS(W_NS, 'body')[0];
	const serializer = new XMLSerializer();
	return Array.from(body.children).map((child) => serializer.serializeToString(child));
}

const paragraphAt = (pkg: DocxPackage, index: number) => pkg.blocks[index] as ParagraphNode;
const state = (pkg: DocxPackage, selection: EditorState['selection']): EditorState => ({
	blocks: pkg.blocks,
	selection
});

function tracking(): TrackOptions {
	let next = 100;
	return { author: 'Avery', date: '2026-02-01T10:00:00Z', nextId: () => String((next += 1)) };
}

describe('exportDocxPackage', () => {
	it('writes every part back unchanged when nothing was edited', async () => {
		const pkg = await openDocxPackage(RICH);
		const out = await exportDocxPackage(pkg, pkg.blocks);
		expect([...(await readParts(out)).keys()]).toEqual([...(await readParts(RICH)).keys()]);
		expect(await changedParts(RICH, out)).toEqual([]);
	});

	it('changes only word/document.xml for a text edit and keeps other body elements verbatim', async () => {
		const pkg = await openDocxPackage(RICH);
		const target = paragraphAt(pkg, 2);
		const edited = insertText(state(pkg, caretAt(target.id, 0)), 'Overall, ');
		const out = await exportDocxPackage(pkg, edited.blocks);
		expect(await changedParts(RICH, out)).toEqual(['word/document.xml']);

		const before = bodyChildren(pkg.documentXml);
		const after = bodyChildren(await partText(out, 'word/document.xml'));
		expect(after).toHaveLength(before.length);
		after.forEach((element, index) => {
			if (index !== 2) expect(element).toBe(before[index]);
		});

		const reopened = await openDocxPackage(out);
		expect(paragraphText(paragraphAt(reopened, 2))).toMatch(/^Overall, Revenue grew twelve percent/);
	});

	it('starts with the original XML declaration', async () => {
		const pkg = await openDocxPackage(RICH);
		const edited = insertText(state(pkg, caretAt(paragraphAt(pkg, 0).id, 0)), 'Draft ');
		const xml = await partText(await exportDocxPackage(pkg, edited.blocks), 'word/document.xml');
		expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')).toBe(true);
	});

	it('keeps the elements it does not model inside edited paragraphs', async () => {
		const pkg = await openDocxPackage(RICH);
		let edited = state(pkg, null);
		for (const index of [1, 2, 3]) {
			const target = paragraphAt(pkg, index);
			edited = insertText({ ...edited, selection: caretAt(target.id, 0) }, 'X');
		}
		const out = await exportDocxPackage(pkg, edited.blocks);
		const xml = await partText(out, 'word/document.xml');
		const children = bodyChildren(xml);
		// Paragraph identity attributes, the bookmark and the paragraph properties
		// (checked in the whole part: a lone child loses the root's xmlns:w14).
		expect(xml).toContain(
			'<w:p w14:paraId="0A000002" w14:textId="77777777"><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:bookmarkStart w:id="0" w:name="_Toc1"/>'
		);
		expect(children[1]).toContain('<w:bookmarkEnd w:id="0"/>');
		expect(children[1]).toContain('<w:pStyle w:val="Heading1"/>');
		// Spacing, justification, the footnote reference and its run style.
		expect(children[2]).toContain('<w:spacing w:after="120" w:line="276" w:lineRule="auto"/>');
		expect(children[2]).toContain('<w:jc w:val="both"/>');
		expect(children[2]).toContain('<w:rStyle w:val="FootnoteReference"/>');
		expect(children[2]).toContain('<w:footnoteReference w:id="1"/>');
		expect(children[2]).toContain('<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>');
		expect(children[2]).toContain('<w:szCs w:val="28"/>');
		// Existing tracked changes, the comment range and the hyperlink.
		expect(children[3]).toContain(
			'<w:del w:id="10" w:author="Jordan Lee" w:date="2026-01-16T09:00:00Z">'
		);
		expect(children[3]).toContain('<w:delText>promptly</w:delText>');
		expect(children[3]).toContain(
			'<w:ins w:id="11" w:author="Jordan Lee" w:date="2026-01-16T09:00:00Z">'
		);
		expect(children[3]).toContain('<w:commentRangeStart w:id="0"/>');
		expect(children[3]).toContain('<w:commentRangeEnd w:id="0"/>');
		expect(children[3]).toContain('<w:commentReference w:id="0"/>');
		expect(xml).toContain(
			'<w:hyperlink r:id="rId8" w:history="1"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t>our site</w:t></w:r></w:hyperlink>'
		);
		// Untouched blocks: the content control and the section properties.
		expect(xml).toContain('<w:sdt><w:sdtPr><w:alias w:val="Signature"/>');
		expect(xml).toContain('<w:headerReference w:type="default" r:id="rId9"/>');
		expect(xml).toContain('<w:footerReference w:type="default" r:id="rId10"/>');

		const reopened = await openDocxPackage(out);
		expect(listChanges(reopened.blocks).map((change) => [change.kind, change.id, change.text])).toEqual([
			['deletion', '10', 'promptly'],
			['insertion', '11', 'within 30 days']
		]);
		expect(paragraphText(paragraphAt(reopened, 3))).toContain('our site');
	});

	it('writes new tracked changes as w:ins and w:del with author and date', async () => {
		const pkg = await openDocxPackage(RICH);
		const title = paragraphAt(pkg, 0);
		const track = tracking();
		let edited = insertText(state(pkg, caretAt(title.id, 9)), ' Sales', { track });
		edited = deleteBackward({ ...edited, selection: caretAt(title.id, 22) }, { track });
		const out = await exportDocxPackage(pkg, edited.blocks);
		const first = bodyChildren(await partText(out, 'word/document.xml'))[0];
		expect(first).toContain('<w:ins w:id="101" w:author="Avery" w:date="2026-02-01T10:00:00Z">');
		expect(first).toContain('<w:t xml:space="preserve"> Sales</w:t>');
		expect(first).toContain('<w:del w:id="102" w:author="Avery" w:date="2026-02-01T10:00:00Z">');
		expect(first).toContain('<w:delText>t</w:delText>');

		const reopened = await openDocxPackage(out);
		const changes = listChanges([reopened.blocks[0]]);
		expect(changes.map((change) => [change.kind, change.id, change.author, change.text])).toEqual([
			['insertion', '101', 'Avery', 'Sales'],
			['deletion', '102', 'Avery', 't']
		]);
	});

	it('writes tracked paragraph marks in w:pPr/w:rPr and reads them back', async () => {
		const pkg = await openDocxPackage(await minimalPackage('Hello world'));
		const first = paragraphAt(pkg, 0);
		const edited = insertParagraphBreak(state(pkg, caretAt(first.id, 5)), { track: tracking() });
		const out = await exportDocxPackage(pkg, edited.blocks);
		const children = bodyChildren(await partText(out, 'word/document.xml'));
		expect(children[0]).toContain(
			'<w:pPr><w:rPr><w:ins w:id="101" w:author="Avery" w:date="2026-02-01T10:00:00Z"/></w:rPr></w:pPr>'
		);
		expect(children[1]).not.toContain('<w:ins');
		const reopened = await openDocxPackage(out);
		expect(paragraphAt(reopened, 0).mark).toMatchObject({ kind: 'insertion', id: '101', author: 'Avery' });
		const rejected = rejectAllChanges(state(reopened, null));
		expect(rejected.blocks.filter((block) => block.type === 'paragraph').map((block) => paragraphText(block as ParagraphNode))).toEqual([
			'Hello world'
		]);
		// Accepting drops the mark from the paragraph properties again.
		const accepted = acceptAllChanges(state(reopened, null));
		const xml = bodyChildren(await partText(await exportDocxPackage(reopened, accepted.blocks), 'word/document.xml'));
		expect(xml[0]).not.toContain('<w:ins');
	});

	it('never puts a simple field inside w:del, which may hold only run content', async () => {
		const field = 'A</w:t></w:r><w:fldSimple w:instr=" PAGE "><w:r><w:t>3</w:t></w:r></w:fldSimple><w:r><w:t>B';
		const pkg = await openDocxPackage(await minimalPackage(field));
		const first = paragraphAt(pkg, 0);
		const edited = deleteBackward(state(pkg, rangeOf(first.id, 0, first.id, 3)), { track: tracking() });
		const out = await exportDocxPackage(pkg, edited.blocks);
		const xml = bodyChildren(await partText(out, 'word/document.xml'))[0];
		expect(xml).toContain('<w:fldSimple');
		expect(xml).not.toMatch(/<w:del\b[^>]*>(?:(?!<\/w:del>).)*<w:fldSimple/);
		const reopened = await openDocxPackage(out);
		expect(listChanges(reopened.blocks).map((change) => change.text)).toEqual(['A', 'B']);
	});

	it('writes font family, size, color, highlight and flags, and reads them back', async () => {
		const pkg = await openDocxPackage(RICH);
		const title = paragraphAt(pkg, 0);
		const revenue = paragraphAt(pkg, 2);
		let edited = setRunStyle(state(pkg, rangeOf(title.id, 0, title.id, 9)), {
			fontFamily: 'Georgia',
			fontSizePt: 18,
			color: '#1f3763',
			highlight: 'green',
			bold: true
		});
		// Clear the highlight and color of "twelve percent"; Arial and bold stay.
		edited = setRunStyle({ ...edited, selection: rangeOf(revenue.id, 13, revenue.id, 27) }, {
			highlight: null,
			color: null
		});
		const out = await exportDocxPackage(pkg, edited.blocks);
		const children = bodyChildren(await partText(out, 'word/document.xml'));
		expect(children[0]).toContain('w:ascii="Georgia"');
		expect(children[0]).toContain('<w:sz w:val="36"/>');
		expect(children[0]).toContain('<w:color w:val="1F3763"/>');
		expect(children[0]).toContain('<w:highlight w:val="green"/>');
		expect(children[2]).not.toContain('w:highlight');
		expect(children[2]).not.toContain('C00000');
		expect(children[2]).toContain('<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>');

		const reopened = await openDocxPackage(out);
		const titleRuns = paragraphAt(reopened, 0).inlines as TextInline[];
		expect(titleRuns[0].text).toBe('Quarterly');
		expect(titleRuns[0].style).toEqual({
			fontFamily: 'Georgia',
			fontSizePt: 18,
			color: '#1f3763',
			highlight: 'green',
			bold: true
		});
		const twelve = (paragraphAt(reopened, 2).inlines as TextInline[]).find((inline) =>
			inline.text.startsWith('twelve')
		);
		expect(twelve?.style).toEqual({ fontFamily: 'Arial', bold: true, fontSizePt: 14 });
	});

	it('writes paragraph style, alignment, line spacing and list changes', async () => {
		const pkg = await openDocxPackage(RICH);
		const closing = paragraphAt(pkg, 10);
		let edited = state(pkg, caretAt(closing.id, 0));
		edited = setParagraphStyle(edited, 'Heading2');
		edited = setAlignment(edited, 'center');
		edited = setLineSpacing(edited, 1.5);
		edited = toggleList(edited, 'bullet', { bulletNumId: pkg.numbering.bulletNumId });
		const out = await exportDocxPackage(pkg, edited.blocks);
		expect(await changedParts(RICH, out)).toEqual(['word/document.xml']);
		const reopened = await openDocxPackage(out);
		expect(paragraphAt(reopened, 10).props).toEqual({
			styleId: 'Heading2',
			align: 'center',
			lineSpacing: 1.5,
			list: { kind: 'bullet', numId: '1', ilvl: 0 }
		});
	});

	it('adds an inserted image to word/media with a relationship and a content type', async () => {
		const pkg = await openDocxPackage(RICH);
		const title = paragraphAt(pkg, 0);
		const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
		const edited = insertImage(state(pkg, caretAt(title.id, 9)), {
			key: 'new-image',
			bytes: jpeg,
			contentType: 'image/jpeg',
			extension: 'jpeg',
			src: 'data:image/jpeg;base64,AA==',
			widthEmu: 952500,
			heightEmu: 476250,
			name: 'logo.jpeg'
		});
		const out = await exportDocxPackage(pkg, edited.blocks);
		const changed = await changedParts(RICH, out);
		expect(changed).toContain('[Content_Types].xml');
		expect(changed).toContain('word/_rels/document.xml.rels');
		expect(changed).toContain('word/document.xml');
		const media = changed.filter((name) => name.startsWith('word/media/'));
		expect(media).toHaveLength(1);
		expect(changed).toHaveLength(4);
		expect((await readParts(out)).get(media[0])).toEqual(jpeg);

		const types = await partText(out, '[Content_Types].xml');
		expect(types).toContain('<Default Extension="jpeg" ContentType="image/jpeg"/>');
		const rels = await partText(out, 'word/_rels/document.xml.rels');
		const relId = /Id="(rId\d+)"[^>]*Target="media\/[^"]+\.jpeg"/.exec(rels)?.[1];
		expect(relId).toBeTruthy();
		expect(['rId1', 'rId7', 'rId12']).not.toContain(relId);
		const xml = await partText(out, 'word/document.xml');
		expect(xml).toContain(`r:embed="${relId}"`);
		const ids = [...xml.matchAll(/<wp:docPr id="(\d+)"/g)].map((match) => match[1]);
		expect(ids).toHaveLength(2);
		expect(new Set(ids).size).toBe(2);

		const reopened = await openDocxPackage(out);
		const image = paragraphAt(reopened, 0).inlines.find(
			(inline): inline is ImageInline => inline.type === 'image'
		);
		expect(image?.image.src.startsWith('data:image/jpeg;base64,')).toBe(true);
		expect([image?.image.widthEmu, image?.image.heightEmu]).toEqual([952500, 476250]);
	});

	it('writes a resized image extent', async () => {
		const pkg = await openDocxPackage(RICH);
		const picture = paragraphAt(pkg, 7).inlines[0] as ImageInline;
		const edited = resizeImage(state(pkg, null), picture.image.key, 571500, 285750);
		const out = await exportDocxPackage(pkg, edited.blocks);
		expect(await changedParts(RICH, out)).toEqual(['word/document.xml']);
		const xml = await partText(out, 'word/document.xml');
		expect(xml).toContain('<wp:extent cx="571500" cy="285750"/>');
		expect(xml).toContain('<a:ext cx="571500" cy="285750"/>');
		expect(xml).toContain('descr="Revenue chart"');
	});

	it("keeps an edited cell's own width when the grid did not change", async () => {
		const pkg = await openDocxPackage(RICH);
		const cell = (pkg.blocks[6] as TableNode).rows[1].cells[0];
		const tcW = cell.tcPr?.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'tcW')[0];
		expect(tcW).toBeDefined();
		// A preferred width other than the grid's, as Word often saves.
		tcW!.setAttributeNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'w:w', '3333');
		const edited = insertText(state(pkg, caretAt((cell.blocks[0] as ParagraphNode).id, 0)), 'Far ');
		const xml = await partText(await exportDocxPackage(pkg, edited.blocks), 'word/document.xml');
		expect(xml).toContain('Far ');
		expect(xml).toContain('<w:tcW w:w="3333"');
	});

	it('serializes an inserted table and edits to an existing one', async () => {
		const pkg = await openDocxPackage(RICH);
		const title = paragraphAt(pkg, 0);
		let edited = insertTable(state(pkg, caretAt(title.id, 0)), 2, 2, { widthTwips: 9000 });
		edited = insertText(edited, 'Cell A1');
		const existing = pkg.blocks[6] as TableNode;
		const north = existing.rows[1].cells[0].blocks[0] as ParagraphNode;
		edited = insertTableColumn({ ...edited, selection: caretAt(north.id, 0) }, 'right');
		const out = await exportDocxPackage(pkg, edited.blocks);
		const xml = await partText(out, 'word/document.xml');
		expect(xml).toContain('<w:gridCol w:w="4500"/><w:gridCol w:w="4500"/>');
		expect(xml).toContain('<w:tblBorders>');

		const reopened = await openDocxPackage(out);
		const inserted = reopened.blocks[1] as TableNode;
		expect(inserted.type).toBe('table');
		expect(inserted.rows).toHaveLength(2);
		expect(inserted.rows[0].cells).toHaveLength(2);
		expect(paragraphText(inserted.rows[0].cells[0].blocks[0] as ParagraphNode)).toBe('Cell A1');
		const table = reopened.blocks[7] as TableNode;
		expect(table.grid).toHaveLength(4);
		expect(table.rows[2].cells.map((cell) => cell.gridSpan)).toEqual([3, 1]);
		expect(table.rows[0].trPr).toBeDefined();
		expect(listParagraphs(reopened.blocks).length).toBe(listParagraphs(edited.blocks).length);
	});


	it('gives each new numbered list its own numbering, never the file’s list', async () => {
		const pkg = await openDocxPackage(RICH);
		const firstStep = pkg.blocks.find((block) => block.type === 'paragraph' && paragraphText(block) === 'First step') as ParagraphNode;
		const title = paragraphAt(pkg, 0);
		const revenue = paragraphAt(pkg, 2);
		let edited = toggleList(state(pkg, caretAt(title.id, 0)), 'number');
		edited = toggleList({ ...edited, selection: caretAt(revenue.id, 0) }, 'number');
		const reopened = await openDocxPackage(await exportDocxPackage(pkg, edited.blocks));
		const numIds = [paragraphAt(reopened, 0), paragraphAt(reopened, 2)].map((paragraph) => paragraph.props.list?.numId);
		expect(numIds[0]).toBeTruthy();
		expect(numIds[1]).toBeTruthy();
		expect(numIds[0]).not.toBe(numIds[1]);
		expect(numIds).not.toContain(firstStep.props.list?.numId);
		const numbering = await reopened.zip.file('word/numbering.xml')!.async('string');
		// Each new list has its own abstract definition, so Word numbers it from 1.
		const abstractOf = (numId: string) => new RegExp(`<w:num w:numId="${numId}"[^>]*><w:abstractNumId w:val="(\\d+)"`).exec(numbering)?.[1];
		expect(abstractOf(numIds[0]!)).not.toBe(abstractOf(numIds[1]!));
	});

	it('adds numbering definitions for a new list when the document has none', async () => {
		const pkg = await openDocxPackage(await minimalPackage('Step one'));
		const first = paragraphAt(pkg, 0);
		const edited = toggleList(state(pkg, caretAt(first.id, 0)), 'number');
		const out = await exportDocxPackage(pkg, edited.blocks);

		expect(await partText(out, '[Content_Types].xml')).toContain(
			'<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>'
		);
		expect(await partText(out, 'word/_rels/document.xml.rels')).toContain('Target="numbering.xml"');
		expect(await partText(out, 'word/numbering.xml')).toContain('<w:numFmt w:val="decimal"/>');
		const reopened = await openDocxPackage(out);
		expect(paragraphAt(reopened, 0).props.list?.kind).toBe('number');
		expect(paragraphAt(reopened, 0).props.list?.numId).toBeTruthy();
	});

	it('defines a heading style the document lacks, so Word shows it as a heading', async () => {
		const normal = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>';
		const bytes = await minimalPackage('Overview', normal);
		const pkg = await openDocxPackage(bytes);
		expect(pkg.styles.byId.has('Heading1')).toBe(false);
		const first = paragraphAt(pkg, 0);
		const edited = setParagraphStyle(state(pkg, caretAt(first.id, 0)), 'Heading1');
		const out = await exportDocxPackage(pkg, edited.blocks);

		expect(await changedParts(bytes, out)).toEqual(['word/document.xml', 'word/styles.xml']);
		const styles = await partText(out, 'word/styles.xml');
		// The document's own styles stay as they were.
		expect(styles).toContain(normal);
		expect(styles).toContain(
			'<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="0"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri Light" w:hAnsi="Calibri Light" w:cs="Calibri Light"/><w:b/><w:color w:val="2F5496"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>'
		);
		const reopened = await openDocxPackage(out);
		expect(reopened.styles.byId.get('Heading1')?.headingLevel).toBe(1);
		expect(reopened.styles.byId.get('Heading1')?.runStyle).toMatchObject({
			fontFamily: 'Calibri Light',
			fontSizePt: 16,
			bold: true,
			color: '#2f5496'
		});
		expect(paragraphAt(reopened, 0).props.styleId).toBe('Heading1');
	});

	it('leaves styles.xml alone when the document defines the style', async () => {
		const pkg = await openDocxPackage(RICH);
		const revenue = paragraphAt(pkg, 2);
		const edited = setParagraphStyle(state(pkg, caretAt(revenue.id, 0)), 'Heading2');
		const out = await exportDocxPackage(pkg, edited.blocks);
		expect(await changedParts(RICH, out)).toEqual(['word/document.xml']);
	});

	it('creates the styles part when the document has none', async () => {
		const pkg = await openDocxPackage(await minimalPackage('Overview'));
		const first = paragraphAt(pkg, 0);
		const edited = setParagraphStyle(state(pkg, caretAt(first.id, 0)), 'Heading2');
		const out = await exportDocxPackage(pkg, edited.blocks);

		expect(await partText(out, '[Content_Types].xml')).toContain(
			'<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
		);
		expect(await partText(out, 'word/_rels/document.xml.rels')).toContain('Target="styles.xml"');
		const reopened = await openDocxPackage(out);
		expect(reopened.styles.defaultStyleId).toBe('Normal');
		expect(reopened.styles.byId.get('Heading2')?.headingLevel).toBe(2);
	});

	it('does not reuse a styles.xml the document does not reference', async () => {
		// sample.docx carries word/styles.xml without a relationship, so Word ignores it.
		const sample = readFileSync('tests/fixtures/sample.docx');
		const pkg = await openDocxPackage(sample);
		const first = paragraphAt(pkg, 0);
		const edited = setParagraphStyle(state(pkg, caretAt(first.id, 0)), 'Heading1');
		const out = await exportDocxPackage(pkg, edited.blocks);

		expect(await changedParts(sample, out)).toEqual([
			'[Content_Types].xml',
			'word/_rels/document.xml.rels',
			'word/document.xml',
			'word/styles1.xml'
		]);
		const reopened = await openDocxPackage(out);
		expect(reopened.styles.byId.get('Heading1')?.headingLevel).toBe(1);
	});
});

/** A package with one paragraph and, when given, a styles part holding `styles`. */
async function minimalPackage(text: string, styles?: string): Promise<Uint8Array> {
	const zip = new JSZip();
	const stylesOverride = styles
		? '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
		: '';
	zip.file(
		'[Content_Types].xml',
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>${stylesOverride}</Types>`
	);
	zip.file(
		'_rels/.rels',
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
	);
	zip.file(
		'word/document.xml',
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="${W_NS}"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p><w:sectPr/></w:body></w:document>`
	);
	if (styles) {
		zip.file(
			'word/_rels/document.xml.rels',
			'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'
		);
		zip.file(
			'word/styles.xml',
			`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="${W_NS}">${styles}</w:styles>`
		);
	}
	return await zip.generateAsync({ type: 'uint8array' });
}

describe('exportDocxPackage: links', () => {
	it('writes a new link as w:hyperlink with an external relationship', async () => {
		const bytes = await minimalPackage('Read the guide now');
		const pkg = await openDocxPackage(bytes);
		const first = paragraphAt(pkg, 0);
		const edited = setLink(state(pkg, rangeOf(first.id, 9, first.id, 14)), 'https://example.com/guide?a=1&b=2');
		const out = await exportDocxPackage(pkg, edited.blocks);

		const xml = await partText(out, 'word/document.xml');
		const relId = /<w:hyperlink [^>]*r:id="(rId\d+)"[^>]*>.*?guide.*?<\/w:hyperlink>/.exec(xml)?.[1];
		expect(relId).toBeDefined();
		const rels = await partText(out, 'word/_rels/document.xml.rels');
		expect(rels).toMatch(
			new RegExp(
				`<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/guide\\?a=1&amp;b=2" TargetMode="External"/>`
			)
		);

		const reopened = await openDocxPackage(out);
		const link = (paragraphAt(reopened, 0).inlines as TextInline[]).find((inline) => inline.link);
		expect([link?.text, link?.link?.href]).toEqual(['guide', 'https://example.com/guide?a=1&b=2']);
	});

	it('keeps an untouched link verbatim and rewrites an edited one', async () => {
		const pkg = await openDocxPackage(RICH);
		const ref = listParagraphs(pkg.blocks).find((entry) => entry.paragraph.inlines.some((inline) => inline.link));
		expect(ref).toBeDefined();
		const paragraph = ref!.paragraph;
		let offset = 0;
		for (const inline of paragraph.inlines) {
			if (inline.link) break;
			offset += inline.type === 'text' ? inline.text.length : inline.type === 'opaque' ? inline.length : 1;
		}
		const edited = setLink(state(pkg, caretAt(paragraph.id, offset + 1)), 'https://changed.example');
		const out = await exportDocxPackage(pkg, edited.blocks);
		const reopened = await openDocxPackage(out);
		const hrefs = listParagraphs(reopened.blocks).flatMap((entry) =>
			entry.paragraph.inlines.filter((inline) => inline.link).map((inline) => inline.link?.href)
		);
		expect(new Set(hrefs)).toEqual(new Set(['https://changed.example']));
	});
});

describe('exportDocxPackage: borders', () => {
	it('writes paragraph borders as w:pBdr and removes them again', async () => {
		const pkg = await openDocxPackage(await minimalPackage('Signature'));
		const first = paragraphAt(pkg, 0);
		const edited = applyBorderPreset(state(pkg, caretAt(first.id, 0)), 'bottom');
		const out = await exportDocxPackage(pkg, edited.blocks);
		expect(await partText(out, 'word/document.xml')).toMatch(
			/<w:pPr><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="auto"\/><\/w:pBdr><\/w:pPr>/
		);

		const reopened = await openDocxPackage(out);
		expect(paragraphAt(reopened, 0).props.borders).toEqual({ bottom: true });
		const cleared = applyBorderPreset(state(reopened, caretAt(paragraphAt(reopened, 0).id, 0)), 'none');
		const xml = await partText(await exportDocxPackage(reopened, cleared.blocks), 'word/document.xml');
		expect(xml).not.toContain('pBdr');
	});

	it('writes table borders as w:tblBorders and diagonals as w:tcBorders', async () => {
		const pkg = await openDocxPackage(await minimalPackage('Grid'));
		const first = paragraphAt(pkg, 0);
		let edited = insertTable(state(pkg, caretAt(first.id, 4)), 2, 2, { widthTwips: 6000 });
		edited = applyBorderPreset(edited, 'none');
		edited = applyBorderPreset(edited, 'outside');
		edited = applyBorderPreset(edited, 'diagonal-up');
		const xml = await partText(await exportDocxPackage(pkg, edited.blocks), 'word/document.xml');
		const tblBorders = /<w:tblBorders>(.*?)<\/w:tblBorders>/.exec(xml)?.[1] ?? '';
		expect(tblBorders.match(/<w:(\w+) w:val="(\w+)"/g)).toEqual([
			'<w:top w:val="single"',
			'<w:left w:val="single"',
			'<w:bottom w:val="single"',
			'<w:right w:val="single"',
			'<w:insideH w:val="nil"',
			'<w:insideV w:val="nil"'
		]);
		expect(xml).toMatch(/<w:tcBorders><w:tr2bl w:val="single"[^>]*\/><\/w:tcBorders>/);

		const reopened = await openDocxPackage(await exportDocxPackage(pkg, edited.blocks));
		const table = reopened.blocks.find((block) => block.type === 'table') as TableNode;
		expect(table.borders).toEqual({ top: true, left: true, bottom: true, right: true, insideH: false, insideV: false });
		expect(table.rows[0].cells[0].borders).toEqual({ tr2bl: true });
	});
});

describe('exportDocxPackage: columns and comments', () => {
	it('keeps section columns and comments through an edit', async () => {
		const annotated = readFileSync('tests/fixtures/annotated.docx');
		const pkg = await openDocxPackage(annotated);
		const ref = listParagraphs(pkg.blocks).find((entry) => paragraphText(entry.paragraph).includes('written notice'))!;
		const edited = insertText(state(pkg, caretAt(ref.paragraph.id, 0)), 'Edited: ');
		const out = await exportDocxPackage(pkg, edited.blocks);
		expect(await changedParts(annotated, out)).toEqual(['word/document.xml']);
		const xml = await partText(out, 'word/document.xml');
		for (const id of ['0', '1', '2']) {
			expect(xml).toContain(`<w:commentRangeStart w:id="${id}"/>`);
			expect(xml).toContain(`<w:commentReference w:id="${id}"/>`);
		}
		const reopened = await openDocxPackage(out);
		expect(reopened.comments.map((comment) => comment.text)).toEqual(pkg.comments.map((comment) => comment.text));
	});

	it('keeps a two-column section break on an edited paragraph', async () => {
		const pkg = await openDocxPackage(await minimalPackage('Columns'));
		const first = paragraphAt(pkg, 0);
		const pPr = new DOMParser().parseFromString(
			`<w:pPr xmlns:w="${W_NS}"><w:sectPr><w:cols w:num="2" w:space="360"/></w:sectPr></w:pPr>`,
			'application/xml'
		).documentElement;
		const blocks = [{ ...first, pPr, baseProps: first.props }];
		const edited = insertText({ blocks, selection: caretAt(first.id, 0) }, 'Two ');
		const xml = await partText(await exportDocxPackage(pkg, edited.blocks), 'word/document.xml');
		expect(xml).toContain('<w:sectPr><w:cols w:num="2" w:space="360"/></w:sectPr>');
	});
});

describe('exportDocxPackage: editing comments', () => {
	const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml';
	const W15 = 'http://schemas.microsoft.com/office/word/2012/wordml';

	it('writes a new comment into new comments and commentsExtended parts', async () => {
		const bytes = await minimalPackage('Pay within thirty days');
		const pkg = await openDocxPackage(bytes);
		const first = paragraphAt(pkg, 0);
		const edited = addComment(state(pkg, rangeOf(first.id, 4, first.id, 10)), '0');
		const comment = {
			id: '0',
			author: 'Avery Chen',
			initials: 'AC',
			date: '2026-02-01T10:00:00Z',
			text: 'Net 30?\nConfirm with finance & legal.',
			resolved: false
		};
		const out = await exportDocxPackage(pkg, edited.blocks, [comment]);
		expect(await changedParts(bytes, out)).toEqual([
			'[Content_Types].xml',
			'word/_rels/document.xml.rels',
			'word/comments.xml',
			'word/commentsExtended.xml',
			'word/document.xml'
		]);

		const comments = await partText(out, 'word/comments.xml');
		expect(comments).toMatch(/^<\?xml version="1.0" encoding="UTF-8" standalone="yes"\?>/);
		expect(comments).toContain(`<w:comments xmlns:w="${W_NS}" xmlns:w14="${W14}">`);
		const paraIds = [...comments.matchAll(/w14:paraId="([0-9A-F]{8})"/g)].map((match) => match[1]);
		expect(paraIds).toHaveLength(2);
		expect(Number.parseInt(paraIds[1], 16)).toBeLessThan(0x80000000);
		expect(comments).toContain(
			'<w:comment w:id="0" w:author="Avery Chen" w:date="2026-02-01T10:00:00Z" w:initials="AC">' +
				`<w:p w14:paraId="${paraIds[0]}" w14:textId="77777777"><w:r><w:annotationRef/></w:r><w:r><w:t xml:space="preserve">Net 30?</w:t></w:r></w:p>` +
				`<w:p w14:paraId="${paraIds[1]}" w14:textId="77777777"><w:r><w:t xml:space="preserve">Confirm with finance &amp; legal.</w:t></w:r></w:p>` +
				'</w:comment>'
		);
		expect(await partText(out, 'word/commentsExtended.xml')).toContain(
			`<w15:commentsEx xmlns:w15="${W15}"><w15:commentEx w15:paraId="${paraIds[1]}" w15:done="0"/></w15:commentsEx>`
		);
		const rels = await partText(out, 'word/_rels/document.xml.rels');
		expect(rels).toMatch(/Type="http:\/\/schemas.openxmlformats.org\/officeDocument\/2006\/relationships\/comments" Target="comments.xml"/);
		expect(rels).toMatch(/Type="http:\/\/schemas.microsoft.com\/office\/2011\/relationships\/commentsExtended" Target="commentsExtended.xml"/);
		const types = await partText(out, '[Content_Types].xml');
		expect(types).toContain(
			'<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>'
		);
		expect(types).toContain(
			'<Override PartName="/word/commentsExtended.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml"/>'
		);
		const xml = await partText(out, 'word/document.xml');
		expect(xml).toContain('<w:commentRangeStart w:id="0"/><w:r><w:t>within</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>');

		const reopened = await openDocxPackage(out);
		expect(reopened.comments).toEqual([{ ...comment, paraId: paraIds[1] }]);
		expect(listComments(reopened.blocks, reopened.comments)[0].anchorText).toBe('within');
	});

	it('resolves and reopens comments in commentsExtended without touching the document', async () => {
		const annotated = readFileSync('tests/fixtures/annotated.docx');
		const pkg = await openDocxPackage(annotated);
		const comments = pkg.comments.map((comment) => ({ ...comment, resolved: comment.id === '0' }));
		const out = await exportDocxPackage(pkg, pkg.blocks, comments);
		expect(await changedParts(annotated, out)).toEqual(['word/commentsExtended.xml']);
		const extended = await partText(out, 'word/commentsExtended.xml');
		expect(extended).toContain('<w15:commentEx w15:paraId="10000001" w15:done="1"/>');
		expect(extended).toContain('<w15:commentEx w15:paraId="10000002" w15:paraIdParent="10000001" w15:done="0"/>');
		expect(extended).toContain('<w15:commentEx w15:paraId="10000003" w15:done="0"/>');
		const reopened = await openDocxPackage(out);
		expect(reopened.comments.map((comment) => [comment.resolved, comment.parentId])).toEqual([
			[true, undefined],
			[false, '0'],
			[false, undefined]
		]);
	});

	it('gives a comment a paragraph id when resolving it needs one', async () => {
		const pkg = await openDocxPackage(RICH);
		const out = await exportDocxPackage(pkg, pkg.blocks, [{ ...pkg.comments[0], resolved: true }]);
		expect(await changedParts(RICH, out)).toEqual([
			'[Content_Types].xml',
			'word/_rels/document.xml.rels',
			'word/comments.xml',
			'word/commentsExtended.xml'
		]);
		const paraId = /<w:p w14:paraId="([0-9A-F]{8})"/.exec(await partText(out, 'word/comments.xml'))?.[1];
		expect(paraId).toBeTruthy();
		expect(await partText(out, 'word/commentsExtended.xml')).toContain(
			`<w15:commentEx w15:paraId="${paraId}" w15:done="1"/>`
		);
		expect((await openDocxPackage(out)).comments[0].resolved).toBe(true);
	});

	it('leaves the comment parts alone when no comment changed', async () => {
		const pkg = await openDocxPackage(RICH);
		expect(await changedParts(RICH, await exportDocxPackage(pkg, pkg.blocks, pkg.comments))).toEqual([]);
	});
});

describe('exportDocxPackage: XML-illegal characters', () => {
	// Word's plain-text clipboard carries U+000B (line break) and U+000C (page break).
	const RAW = 'A\u000BB\u000CC\u0001D￿E\uD800F';

	it('writes \\v and \\f as breaks and drops characters XML 1.0 forbids, in the body and in comments', async () => {
		const bytes = await minimalPackage('Pay within thirty days');
		const pkg = await openDocxPackage(bytes);
		const first = paragraphAt(pkg, 0);
		const commented = addComment(state(pkg, rangeOf(first.id, 4, first.id, 10)), '0');
		// Put the raw text straight into the model, bypassing input cleaning.
		const blocks = commented.blocks.map((block, index) =>
			index === 0
				? { ...(block as ParagraphNode), inlines: [...(block as ParagraphNode).inlines, { type: 'text', text: RAW, style: {} } as TextInline] }
				: block
		);
		const comment = { id: '0', author: 'Avery Chen', text: RAW, resolved: false };
		const out = await exportDocxPackage(pkg, blocks, [comment]);

		const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
		const body = parse(await partText(out, 'word/document.xml'));
		expect(body.getElementsByTagName('parsererror')).toHaveLength(0);
		const breaks = Array.from(body.getElementsByTagNameNS(W_NS, 'br'));
		expect(breaks.map((br) => br.getAttributeNS(W_NS, 'type'))).toEqual([null, 'page']);
		const text = Array.from(body.getElementsByTagNameNS(W_NS, 't'))
			.map((t) => t.textContent)
			.join('');
		expect(text).toContain('A');
		expect(text).toContain('CDEF');

		const comments = parse(await partText(out, 'word/comments.xml'));
		expect(comments.getElementsByTagName('parsererror')).toHaveLength(0);
		const lines = Array.from(comments.getElementsByTagNameNS(W_NS, 'p')).map((p) => p.textContent);
		expect(lines).toEqual(['A', 'B', 'CDEF']);
	});

	it('drops forbidden characters from the minimal builder', () => {
		const xml = blocksToDocumentXml([{ type: 'paragraph', runs: [{ text: RAW }] }]);
		const doc = new DOMParser().parseFromString(xml, 'application/xml');
		expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
	});
});
