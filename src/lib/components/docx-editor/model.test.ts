// @vitest-environment jsdom
// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// The editor model is read straight from the package's OOXML (DOMParser needs jsdom).
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
	findParagraph,
	listParagraphs,
	paragraphLength,
	paragraphText,
	type ImageInline,
	type OpaqueBlock,
	type OpaqueInline,
	type ParagraphNode,
	type TableNode,
	type TextInline
} from './model.js';
import { listComments } from './commands.js';
import { openDocxPackage, readColumns, sectionColumnsAt, type DocxPackage } from './package.js';

let pkg: DocxPackage;

beforeAll(async () => {
	pkg = await openDocxPackage(readFileSync('tests/fixtures/rich.docx'));
});

const paragraph = (index: number) => pkg.blocks[index] as ParagraphNode;
const texts = (p: ParagraphNode) =>
	p.inlines.filter((inline): inline is TextInline => inline.type === 'text');

describe('openDocxPackage', () => {
	it('reads the body into paragraphs, tables and opaque blocks in order', () => {
		expect(pkg.blocks.map((block) => block.type)).toEqual([
			'paragraph',
			'paragraph',
			'paragraph',
			'paragraph',
			'paragraph',
			'paragraph',
			'table',
			'paragraph',
			'opaque',
			'paragraph',
			'paragraph'
		]);
		expect(paragraphText(paragraph(0))).toBe('Quarterly Report');
		expect(paragraph(0).props.styleId).toBe('Title');
		expect(paragraph(1).props.styleId).toBe('Heading1');
		// The final section properties are kept aside, untouched.
		expect(pkg.sectPr?.localName).toBe('sectPr');
	});

	it('reads fonts, sizes, colors, highlights and toggles from run properties', () => {
		const runs = texts(paragraph(2));
		expect(runs.map((run) => run.text)).toEqual([
			'Revenue grew ',
			'twelve percent',
			' this quarter',
			'.'
		]);
		expect(runs[1].style).toEqual({
			fontFamily: 'Arial',
			bold: true,
			color: '#c00000',
			fontSizePt: 14,
			highlight: 'yellow'
		});
		const closing = texts(paragraph(10));
		expect(closing[0].style).toEqual({ italic: true, underline: true, strike: true });
		expect(closing[1].style).toEqual({ verticalAlign: 'subscript' });
	});

	it('reads paragraph alignment, line spacing and lists', () => {
		expect(paragraph(2).props.align).toBe('justify');
		expect(paragraph(2).props.lineSpacing).toBeCloseTo(1.15);
		expect(paragraph(4).props.list).toEqual({ kind: 'bullet', numId: '1', ilvl: 0 });
		expect(paragraph(5).props.list).toEqual({ kind: 'number', numId: '2', ilvl: 0 });
	});

	it('reads existing tracked changes with id, author and date', () => {
		const runs = texts(paragraph(3));
		const deleted = runs.find((run) => run.text === 'promptly');
		const inserted = runs.find((run) => run.text === 'within 30 days');
		expect(deleted?.change).toEqual({
			kind: 'deletion',
			id: '10',
			author: 'Jordan Lee',
			date: '2026-01-16T09:00:00Z'
		});
		expect(inserted?.change).toMatchObject({ kind: 'insertion', id: '11', author: 'Jordan Lee' });
		expect(pkg.maxChangeId).toBe(11);
	});

	it('keeps hyperlinks, comment ranges, bookmarks and footnote references', () => {
		const p = paragraph(3);
		const link = texts(p).find((run) => run.text === 'our site');
		expect(link?.link?.href).toBe('https://example.com/report');
		const opaque = p.inlines.filter((inline): inline is OpaqueInline => inline.type === 'opaque');
		expect(opaque.map((inline) => inline.element.localName)).toEqual([
			'commentRangeStart',
			'commentRangeEnd',
			'commentReference'
		]);
		// Invisible markers take no room in the text.
		expect(opaque.every((inline) => inline.length === 0)).toBe(true);
		const footnote = paragraph(2).inlines.find((inline) => inline.type === 'opaque') as OpaqueInline;
		expect(footnote.element.localName).toBe('footnoteReference');
		expect(footnote.length).toBe(1);
		expect(paragraph(1).inlines[0]).toMatchObject({ type: 'opaque', length: 0 });
	});

	it('reads tables with their grid, rows and merged cells', () => {
		const table = pkg.blocks[6] as TableNode;
		expect(table.grid).toEqual([3005, 3005, 3006]);
		expect(table.rows).toHaveLength(3);
		expect(table.rows[0].cells.map((cell) => paragraphText(cell.blocks[0] as ParagraphNode))).toEqual(
			['Region', 'Q1', 'Q2']
		);
		expect(table.rows[2].cells.map((cell) => cell.gridSpan)).toEqual([2, 1]);
	});

	it('reads inline images with their size and a displayable source', () => {
		const image = paragraph(7).inlines[0] as ImageInline;
		expect(image.type).toBe('image');
		expect(image.image.relId).toBe('rId7');
		expect(image.image.widthEmu).toBe(120 * 9525);
		expect(image.image.heightEmu).toBe(60 * 9525);
		expect(image.image.src).toMatch(/^data:image\/png;base64,iVBOR/);
	});

	it('keeps blocks it does not model as opaque blocks with a readable label', () => {
		const sdt = pkg.blocks[8] as OpaqueBlock;
		expect(sdt.element.localName).toBe('sdt');
		expect(sdt.label).toContain('Signed by');
		const pageBreak = paragraph(9).inlines[0] as OpaqueInline;
		expect(pageBreak.label).toBe('Page break');
	});

	it('reads paragraph styles, defaults and theme fonts from styles.xml', () => {
		expect(pkg.styles.defaultStyleId).toBe('Normal');
		expect(pkg.styles.defaults).toMatchObject({ fontFamily: 'Calibri', fontSizePt: 11 });
		const ids = pkg.styles.paragraphStyles.map((style) => style.id);
		expect(ids).toEqual(expect.arrayContaining(['Normal', 'Heading1', 'Heading2', 'Title']));
		const heading = pkg.styles.byId.get('Heading1');
		expect(heading?.name).toBe('Heading 1');
		expect(heading?.headingLevel).toBe(1);
		expect(heading?.runStyle).toMatchObject({
			fontFamily: 'Calibri Light',
			fontSizePt: 16,
			color: '#2f5496'
		});
	});

	it('reads the page size and margins from the section properties', () => {
		expect(pkg.layout.widthPx).toBe(816);
		expect(pkg.layout.margins).toEqual({ top: 96, right: 96, bottom: 96, left: 96 });
	});

	it('rejects bytes that are not a DOCX package', async () => {
		await expect(openDocxPackage(new Uint8Array([1, 2, 3]))).rejects.toThrow();
	});
});

describe('model helpers', () => {
	it('lists paragraphs in document order, including table cells', () => {
		const all = listParagraphs(pkg.blocks).map((ref) => paragraphText(ref.paragraph));
		expect(all.slice(6, 9)).toEqual(['Region', 'Q1', 'Q2']);
		const ref = findParagraph(pkg.blocks, (pkg.blocks[6] as TableNode).rows[1].cells[2].blocks[0].id);
		expect(ref?.path).toEqual([6, 1, 2, 0]);
	});

	it('measures paragraphs: text counts per character, atomic inlines count one', () => {
		// "Revenue grew " + "twelve percent" + " this quarter" + footnote + "."
		expect(paragraphLength(paragraph(2))).toBe(13 + 14 + 13 + 1 + 1);
		// Deleted text keeps its place until the change is accepted.
		expect(paragraphText(paragraph(3))).toContain('promptly');
		expect(paragraphText(paragraph(3), { hideDeleted: true })).not.toContain('promptly');
	});
});

describe('section columns', () => {
	const sectPr = (xml: string) =>
		new DOMParser().parseFromString(
			`<w:sectPr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${xml}</w:sectPr>`,
			'application/xml'
		).documentElement;

	it('reads the column count and gap of a section', () => {
		expect(readColumns(sectPr('<w:cols w:num="2" w:space="360"/>'))).toEqual({ count: 2, gapPx: 24 });
		expect(readColumns(sectPr('<w:cols w:num="3"/>'))).toEqual({ count: 3, gapPx: 48 });
		expect(readColumns(sectPr('<w:cols w:space="720"/>'))).toBeUndefined();
		expect(readColumns(undefined)).toBeUndefined();
	});

	it('finds the section a block belongs to', () => {
		// rich.docx is one section with a single column.
		expect(sectionColumnsAt(pkg.blocks, 0, pkg.sectPr)).toBeUndefined();
		const first = paragraph(0);
		const twoColumns = new DOMParser().parseFromString(
			`<w:pPr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:sectPr><w:cols w:num="2"/></w:sectPr></w:pPr>`,
			'application/xml'
		).documentElement;
		const blocks = [{ ...first, pPr: twoColumns }, ...pkg.blocks.slice(1)];
		expect(sectionColumnsAt(blocks, 0, pkg.sectPr)).toEqual({ count: 2, gapPx: 48 });
		expect(sectionColumnsAt(blocks, 1, pkg.sectPr)).toBeUndefined();
	});
});

describe('comments', () => {
	let annotated: DocxPackage;
	beforeAll(async () => {
		annotated = await openDocxPackage(readFileSync('tests/fixtures/annotated.docx'));
	});

	it('reads the comments part, with replies and resolved state from commentsExtended', () => {
		expect(annotated.comments).toEqual([
			{
				id: '0',
				author: 'Avery Chen',
				initials: 'AC',
				date: '2026-01-15T10:00:00Z',
				text: 'Confirm net 30 with finance.',
				paraId: '10000001',
				resolved: false
			},
			{
				id: '1',
				author: 'Jordan Lee',
				initials: 'JL',
				date: '2026-01-16T09:30:00Z',
				text: 'Finance approved net 30.',
				paraId: '10000002',
				parentId: '0',
				resolved: false
			},
			{
				id: '2',
				author: 'Avery Chen',
				initials: 'AC',
				date: '2026-01-17T14:15:00Z',
				text: 'Typo fixed.',
				paraId: '10000003',
				resolved: true
			}
		]);
		// No commentsExtended part: nothing is resolved.
		expect(pkg.comments).toHaveLength(1);
		expect(pkg.comments[0].resolved).toBe(false);
	});

	it('lists comments in document order with the text and range they anchor to', () => {
		const comments = listComments(annotated.blocks, annotated.comments);
		expect(comments.map((comment) => comment.id)).toEqual(['0', '1', '2']);
		const last = comments[2];
		expect(last.anchorText).toBe('written notice');
		const ref = findParagraph(annotated.blocks, last.range!.anchor.blockId)!;
		expect(paragraphText(ref.paragraph).slice(last.range!.anchor.offset, last.range!.focus.offset)).toBe('written notice');
		expect(comments[0].anchorText).toContain('payment terms');
	});
});
