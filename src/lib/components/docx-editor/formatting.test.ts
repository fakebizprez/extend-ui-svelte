// @vitest-environment jsdom
// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createParagraph } from './commands.js';
import {
	createBaseStyle,
	FALLBACK_PARAGRAPH_STYLES,
	headingLevelOf,
	headingStyleIds,
	paragraphStyleOptions
} from './formatting.js';
import { openDocxPackage, readStyles, type DocxPackage } from './package.js';

let pkg: DocxPackage;

beforeAll(async () => {
	pkg = await openDocxPackage(readFileSync('tests/fixtures/rich.docx'));
});

describe('paragraph styles', () => {
	it("lists the document's gallery styles, default first, then headings in order", () => {
		expect(paragraphStyleOptions(pkg.styles).map((option) => [option.id, option.label])).toEqual([
			['Normal', 'Body'],
			['Heading1', 'Heading 1'],
			['Heading2', 'Heading 2'],
			['Title', 'Title'],
			['ListParagraph', 'List Paragraph']
		]);
	});

	it('falls back to Body and Heading 1-3 when the document has no styles', () => {
		expect(paragraphStyleOptions(readStyles(null, {}))).toEqual(FALLBACK_PARAGRAPH_STYLES);
	});

	it('knows heading levels from the document and the fallback list', () => {
		expect(headingLevelOf(pkg.styles, 'Heading2')).toBe(2);
		expect(headingLevelOf(readStyles(null, {}), 'Heading3')).toBe(3);
		expect(headingLevelOf(pkg.styles, 'Normal')).toBeUndefined();
		expect(headingStyleIds(pkg.styles).has('Heading1')).toBe(true);
		expect(headingStyleIds(pkg.styles).has('Normal')).toBe(false);
	});
});

describe('createBaseStyle', () => {
	it('merges docDefaults with the style chain, theme fonts resolved', () => {
		const base = createBaseStyle(pkg.styles);
		expect(base(createParagraph('x'))).toEqual({ fontFamily: 'Calibri', fontSizePt: 11 });
		expect(base(createParagraph('x', { styleId: 'Heading1' }))).toEqual({
			fontFamily: 'Calibri Light',
			fontSizePt: 16,
			color: '#2f5496'
		});
	});

	it('uses upstream heading previews for heading styles the document lacks', () => {
		const base = createBaseStyle(readStyles(null, {}));
		expect(base(createParagraph('x', { styleId: 'Heading1' }))).toEqual({
			fontFamily: 'Calibri Light',
			fontSizePt: 16,
			bold: true,
			color: '#2f5496'
		});
	});
});
