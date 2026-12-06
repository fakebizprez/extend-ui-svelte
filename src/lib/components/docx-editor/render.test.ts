// @vitest-environment jsdom
// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// The DOM renderer and the DOM <-> model position mapping.
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applyBorderPreset, caretAt, createParagraph, insertTable, insertText, rangeOf, textRun } from './commands.js';
import { createBaseStyle } from './formatting.js';
import type { BlockNode, ParagraphNode, TableNode } from './model.js';
import { openDocxPackage, type DocxPackage } from './package.js';
import {
	DocumentRenderer,
	domPointToPosition,
	positionToDomPoint,
	readDomSelection,
	writeDomSelection,
	type RenderOptions
} from './render.js';

let pkg: DocxPackage;
let root: HTMLElement;

beforeAll(async () => {
	pkg = await openDocxPackage(readFileSync('tests/fixtures/rich.docx'));
});

beforeEach(() => {
	document.body.innerHTML = '';
	root = document.createElement('div');
	root.setAttribute('contenteditable', 'true');
	document.body.append(root);
});

function options(overrides: Partial<RenderOptions> = {}): RenderOptions {
	return { baseStyle: createBaseStyle(pkg.styles), showChanges: true, ...overrides };
}

function render(blocks: BlockNode[], overrides: Partial<RenderOptions> = {}): DocumentRenderer {
	const renderer = new DocumentRenderer(root, options(overrides));
	renderer.render(blocks);
	return renderer;
}

const paragraphEl = (id: string) =>
	root.querySelector<HTMLElement>(`[data-block-id="${id}"][data-kind="paragraph"]`)!;

describe('DocumentRenderer', () => {
	it('renders paragraphs as spans that carry their model offsets', () => {
		const first = createParagraph([textRun('Hello '), textRun('world', { bold: true })]);
		render([first]);
		const spans = paragraphEl(first.id).querySelectorAll<HTMLElement>('[data-start]');
		expect([...spans].map((span) => [span.textContent, span.dataset.start, span.dataset.len])).toEqual([
			['Hello ', '0', '6'],
			['world', '6', '5']
		]);
		expect(spans[1].style.fontWeight).toBe('700');
	});

	it('applies fonts, sizes, colors, highlight and vertical alignment', () => {
		render(pkg.blocks);
		const revenue = pkg.blocks[2] as ParagraphNode;
		const twelve = [...paragraphEl(revenue.id).querySelectorAll<HTMLElement>('[data-start]')].find(
			(span) => span.textContent === 'twelve percent'
		)!;
		expect(twelve.style.fontFamily).toContain('Arial');
		expect(twelve.style.fontSize).toBe('14pt');
		expect(twelve.style.color).toBe('rgb(192, 0, 0)');
		expect(twelve.style.backgroundColor).toBe('rgb(255, 245, 157)');
		expect(paragraphEl(revenue.id).style.textAlign).toBe('justify');

		const closing = pkg.blocks[10] as ParagraphNode;
		const spans = paragraphEl(closing.id).querySelectorAll<HTMLElement>('[data-start]');
		expect(spans[0].style.textDecorationLine).toContain('underline');
		expect(spans[0].style.textDecorationLine).toContain('line-through');
		expect(spans[0].style.fontStyle).toBe('italic');
		expect(spans[1].style.verticalAlign).toBe('sub');
	});

	it('renders images, tables, opaque blocks and markers from the file', () => {
		render(pkg.blocks);
		const img = root.querySelector('img')!;
		expect(img.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
		expect(img.style.width).toBe('120px');
		expect(img.closest('[data-atom]')?.getAttribute('contenteditable')).toBe('false');

		const table = root.querySelector('table')!;
		expect(table.querySelectorAll('col')).toHaveLength(3);
		expect(table.querySelectorAll('tr')).toHaveLength(3);
		expect(table.querySelector('tr:last-child td')?.getAttribute('colspan')).toBe('2');
		expect(table.querySelector('td [data-kind="paragraph"]')?.textContent).toBe('Region');

		const opaque = root.querySelector<HTMLElement>('[data-kind="opaque"]')!;
		expect(opaque.textContent).toContain('Signed by: ________');
		expect(opaque.getAttribute('contenteditable')).toBe('false');

		// The footnote reference is a visible atom; bookmarks render nothing.
		const footnote = root.querySelector('[data-opaque="footnoteReference"]');
		expect(footnote?.textContent).toBe('1');
		expect(paragraphEl(pkg.blocks[1].id).textContent).toBe('Summary');
	});

	it('numbers list paragraphs and marks bullets', () => {
		const items = [
			createParagraph('one', { list: { kind: 'number', numId: '2', ilvl: 0 } }),
			createParagraph('two', { list: { kind: 'number', numId: '2', ilvl: 0 } }),
			createParagraph('dot', { list: { kind: 'bullet', numId: '1', ilvl: 0 } })
		];
		render(items);
		expect(items.map((item) => paragraphEl(item.id).dataset.marker)).toEqual(['1.', '2.', '•']);
	});

	it('marks tracked changes and hides deletions when markup is off', () => {
		const fees = pkg.blocks[3] as ParagraphNode;
		render(pkg.blocks);
		const deleted = paragraphEl(fees.id).querySelector<HTMLElement>('[data-change="deletion"]')!;
		expect(deleted.textContent).toBe('promptly');
		expect(deleted.title).toContain('Jordan Lee');
		expect(paragraphEl(fees.id).querySelector('[data-change="insertion"]')?.textContent).toBe(
			'within 30 days'
		);

		root.innerHTML = '';
		render(pkg.blocks, { showChanges: false });
		expect(paragraphEl(fees.id).querySelector<HTMLElement>('[data-change="deletion"]')?.hidden).toBe(
			true
		);
	});

	it('marks a tracked paragraph mark on its paragraph while markup is on', () => {
		const a = createParagraph('Hello');
		const marked: ParagraphNode = { ...a, mark: { kind: 'insertion', id: '5', author: 'Avery' } };
		render([marked]);
		expect(paragraphEl(a.id).dataset.markChange).toBe('insertion');
		expect(paragraphEl(a.id).title).toContain('Avery');
		root.innerHTML = '';
		render([marked], { showChanges: false });
		expect(paragraphEl(a.id).dataset.markChange).toBeUndefined();
	});

	it('keeps the elements of unchanged blocks and replaces edited ones', () => {
		const a = createParagraph('Alpha');
		const b = createParagraph('Beta');
		const renderer = render([a, b]);
		const aEl = paragraphEl(a.id);
		const bEl = paragraphEl(b.id);
		const next = insertText({ blocks: [a, b], selection: caretAt(b.id, 4) }, '!');
		renderer.render(next.blocks);
		expect(paragraphEl(a.id)).toBe(aEl);
		expect(paragraphEl(b.id)).not.toBe(bEl);
		expect(paragraphEl(b.id).textContent).toBe('Beta!');
		expect(root.children).toHaveLength(2);
	});

	it('gives an empty paragraph a line to put the caret on', () => {
		const empty = createParagraph();
		render([empty]);
		expect(paragraphEl(empty.id).querySelector('br')).not.toBeNull();
		expect(positionToDomPoint(root, { blockId: empty.id, offset: 0 })).toEqual({
			node: paragraphEl(empty.id),
			offset: 0
		});
	});
});

describe('position mapping', () => {
	it('maps text points to paragraph offsets and back', () => {
		const first = createParagraph([textRun('Hello '), textRun('world', { bold: true })]);
		render([first]);
		const world = paragraphEl(first.id).querySelectorAll('[data-start]')[1].firstChild!;
		expect(domPointToPosition(root, world, 2)).toEqual({ blockId: first.id, offset: 8 });
		expect(positionToDomPoint(root, { blockId: first.id, offset: 8 })).toEqual({ node: world, offset: 2 });
		// At a run boundary the caret stays at the end of the earlier run.
		const hello = paragraphEl(first.id).querySelector('[data-start]')!.firstChild!;
		expect(positionToDomPoint(root, { blockId: first.id, offset: 6 })).toEqual({ node: hello, offset: 6 });
	});

	it('maps element points (child indexes) and points around atoms', () => {
		render(pkg.blocks);
		const picture = pkg.blocks[7] as ParagraphNode;
		const p = paragraphEl(picture.id);
		expect(domPointToPosition(root, p, 0)).toEqual({ blockId: picture.id, offset: 0 });
		expect(domPointToPosition(root, p, 1)).toEqual({ blockId: picture.id, offset: 1 });
		expect(positionToDomPoint(root, { blockId: picture.id, offset: 1 })).toEqual({ node: p, offset: 1 });
		const img = p.querySelector('img')!;
		expect(domPointToPosition(root, img, 0)).toEqual({ blockId: picture.id, offset: 0 });
	});

	it('maps points between blocks to the nearest paragraph', () => {
		const a = createParagraph('Alpha');
		const b = createParagraph('Beta');
		render([a, b]);
		expect(domPointToPosition(root, root, 1)).toEqual({ blockId: b.id, offset: 0 });
		expect(domPointToPosition(root, root, 2)).toEqual({ blockId: b.id, offset: 4 });
	});

	it('reads and writes the DOM selection as a model selection', () => {
		const a = createParagraph('Alpha');
		const b = createParagraph('Beta');
		render([a, b]);
		const selection = document.getSelection()!;
		writeDomSelection(root, selection, rangeOf(a.id, 1, b.id, 3));
		expect(selection.anchorNode).toBe(paragraphEl(a.id).querySelector('[data-start]')!.firstChild);
		expect(selection.anchorOffset).toBe(1);
		expect(readDomSelection(root, selection)).toEqual(rangeOf(a.id, 1, b.id, 3));
	});
});

describe('DocumentRenderer: borders', () => {
	it('draws paragraph borders on the sides that have one', () => {
		const a = createParagraph('Total');
		const state = applyBorderPreset({ blocks: [a], selection: caretAt(a.id, 0) }, 'bottom');
		render(state.blocks);
		const el = paragraphEl(a.id);
		expect(el.style.borderBottom).toContain('solid');
		expect(el.style.borderTop).toBe('');
	});

	it('draws a cell that continues a vertical merge nothing above it starts', () => {
		const cell = (id: string, vMerge?: 'restart' | 'continue') => ({
			id,
			gridSpan: 1,
			...(vMerge ? { vMerge } : {}),
			blocks: [createParagraph(id)]
		});
		const table: TableNode = {
			type: 'table',
			id: 'orphan',
			grid: [1000, 1000],
			rows: [
				{ id: 'r0', cells: [cell('a0'), cell('b0')] },
				{ id: 'r1', cells: [cell('a1', 'continue'), cell('b1')] },
				{ id: 'r2', cells: [cell('a2', 'restart'), cell('b2')] },
				{ id: 'r3', cells: [cell('a3', 'continue'), cell('b3')] }
			]
		};
		render([table]);
		const rows = [...root.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.dataset.cellId));
		expect(rows).toEqual([['a0', 'b0'], ['a1', 'b1'], ['a2', 'b2'], ['b3']]);
		expect(root.querySelector<HTMLTableCellElement>('td[data-cell-id="a2"]')!.rowSpan).toBe(2);
	});

	it('draws table borders per cell edge and diagonal lines', () => {
		const a = createParagraph('Before');
		let state = insertTable({ blocks: [a], selection: caretAt(a.id, 6) }, 2, 2, { widthTwips: 6000 });
		state = applyBorderPreset(applyBorderPreset(state, 'none'), 'outside');
		state = applyBorderPreset(state, 'diagonal-down');
		render(state.blocks);
		const table = state.blocks.find((block) => block.type === 'table') as TableNode;
		const cell = (r: number, c: number) =>
			root.querySelector<HTMLElement>(`td[data-cell-id="${table.rows[r].cells[c].id}"]`)!;
		expect(cell(0, 0).style.borderTop).toContain('solid');
		expect(cell(0, 0).style.borderRightStyle).toBe('none');
		expect(cell(1, 1).style.borderBottom).toContain('solid');
		expect(cell(0, 0).style.backgroundImage).toContain('linear-gradient');
	});
});
