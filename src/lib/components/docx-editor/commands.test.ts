// @vitest-environment jsdom
// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Editing commands are pure functions of the editor state.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
	acceptAllChanges,
	addComment,
	acceptChange,
	activeBorderPresets,
	applyBorderPreset,
	borderContext,
	caretAt,
	createParagraph,
	deleteBackward,
	deleteForward,
	deleteTable,
	deleteTableColumn,
	deleteTableRow,
	getSelectedLink,
	getSelectionRunStyle,
	insertImage,
	insertLineBreak,
	insertParagraphBreak,
	insertTable,
	insertTableColumn,
	insertTableRow,
	insertText,
	pasteText,
	listChanges,
	listComments,
	rangeOf,
	rejectAllChanges,
	rejectChange,
	resizeImage,
	setAlignment,
	setLineSpacing,
	setLink,
	setParagraphStyle,
	setRunStyle,
	tableContext,
	textRun,
	toggleList,
	toggleRunFlag,
	toggleVerticalAlign,
	type EditorState,
	type TrackOptions
} from './commands.js';
import {
	listParagraphs,
	paragraphText,
	W_NS,
	type ImageData,
	type ImageInline,
	type OpaqueInline,
	type ParagraphNode,
	type TableNode,
	type TextInline
} from './model.js';
import { openDocxPackage, type DocxPackage } from './package.js';

const p = (state: EditorState, index: number) => state.blocks[index] as ParagraphNode;
const text = (state: EditorState, index: number) => paragraphText(p(state, index));
const runs = (paragraph: ParagraphNode) =>
	paragraph.inlines.filter((inline): inline is TextInline => inline.type === 'text');

function doc(...paragraphs: ParagraphNode[]): EditorState {
	return { blocks: paragraphs, selection: null };
}

function track(author = 'Avery'): TrackOptions {
	let next = 100;
	return { author, date: '2026-02-01T10:00:00Z', nextId: () => String((next += 1)) };
}

describe('typing and deleting', () => {
	it('inserts text at the caret and moves the caret after it', () => {
		const first = createParagraph('Hello world');
		let state: EditorState = { ...doc(first), selection: caretAt(first.id, 5) };
		state = insertText(state, ',');
		expect(text(state, 0)).toBe('Hello, world');
		expect(state.selection).toEqual(caretAt(first.id, 6));
	});

	it('turns pasted \\v into a line break and drops characters XML 1.0 forbids', () => {
		const first = createParagraph('');
		const typed = insertText({ ...doc(first), selection: caretAt(first.id, 0) }, 'A\u000BB\u000CC\u0001D\uFFFFE\uD800F');
		expect(text(typed, 0)).toBe('A\nB\u000CCDEF');
		const pasted = pasteText({ ...doc(first), selection: caretAt(first.id, 0) }, 'x\u0002\ny');
		expect([text(pasted, 0), text(pasted, 1)]).toEqual(['x', 'y']);
	});

	it('typed text takes the formatting of the text before the caret', () => {
		const first = createParagraph([textRun('Bold', { bold: true }), textRun(' plain')]);
		const state = insertText({ ...doc(first), selection: caretAt(first.id, 4) }, '!');
		expect(runs(p(state, 0)).map((run) => [run.text, run.style.bold])).toEqual([
			['Bold!', true],
			[' plain', undefined]
		]);
	});

	it('replaces a selected range, also across paragraphs', () => {
		const a = createParagraph('One two');
		const b = createParagraph('three four');
		const state = insertText({ ...doc(a, b), selection: rangeOf(a.id, 4, b.id, 6) }, 'X');
		expect(state.blocks).toHaveLength(1);
		expect(text(state, 0)).toBe('One Xfour');
		expect(state.selection).toEqual(caretAt(a.id, 5));
	});

	it('splits paragraphs on Enter and merges them on Backspace', () => {
		const a = createParagraph('Hello world', { styleId: 'Quote' });
		let state = insertParagraphBreak({ ...doc(a), selection: caretAt(a.id, 5) });
		expect(state.blocks).toHaveLength(2);
		expect([text(state, 0), text(state, 1)]).toEqual(['Hello', ' world']);
		expect(p(state, 1).props.styleId).toBe('Quote');
		expect(state.selection).toEqual(caretAt(p(state, 1).id, 0));
		state = deleteBackward(state);
		expect(state.blocks).toHaveLength(1);
		expect(text(state, 0)).toBe('Hello world');
		expect(state.selection).toEqual(caretAt(a.id, 5));
	});

	it('starts a body paragraph after a heading, like Word', () => {
		const a = createParagraph('Title', { styleId: 'Heading1' });
		const state = insertParagraphBreak(
			{ ...doc(a), selection: caretAt(a.id, 5) },
			{ headingStyleIds: new Set(['Heading1']) }
		);
		expect(p(state, 1).props.styleId).toBeUndefined();
	});

	it('deletes one character either side, and words with the word unit', () => {
		const a = createParagraph('Hello big world');
		let state = deleteForward({ ...doc(a), selection: caretAt(a.id, 0) });
		expect(text(state, 0)).toBe('ello big world');
		state = deleteBackward({ ...state, selection: caretAt(a.id, 14) }, {}, 'word');
		expect(text(state, 0)).toBe('ello big ');
	});

	it('inserts line breaks inside the paragraph', () => {
		const a = createParagraph('ab');
		const state = insertLineBreak({ ...doc(a), selection: caretAt(a.id, 1) });
		expect(text(state, 0)).toBe('a\nb');
	});

	it('leaves the other blocks as the same objects', () => {
		const a = createParagraph('One');
		const b = createParagraph('Two');
		const state = insertText({ ...doc(a, b), selection: caretAt(b.id, 3) }, '!');
		expect(state.blocks[0]).toBe(a);
		expect(state.blocks[1]).not.toBe(b);
	});
});

describe('deleting fields and markers', () => {
	const xml = document.implementation.createDocument(W_NS, 'w:document', null);
	function marker(name: string, attrs: Record<string, string> = {}, level: 'run' | 'paragraph' = 'run'): OpaqueInline {
		const element = xml.createElementNS(W_NS, `w:${name}`);
		for (const [key, value] of Object.entries(attrs)) element.setAttributeNS(W_NS, `w:${key}`, value);
		return { type: 'opaque', element, level, label: '', length: 0, style: {} };
	}
	const fld = (type: 'begin' | 'separate' | 'end') => marker('fldChar', { fldCharType: type });
	const instr = () => marker('instrText');
	const names = (paragraph: ParagraphNode) =>
		paragraph.inlines.map((inline) =>
			inline.type === 'opaque'
				? `${inline.element.localName}${inline.element.getAttributeNS(W_NS, 'fldCharType') ? `:${inline.element.getAttributeNS(W_NS, 'fldCharType')}` : ''}`
				: inline.type === 'text'
					? inline.text
					: inline.type
		);

	it('removes a field with its result when the whole result is deleted, keeping other markers', () => {
		const a = createParagraph([
			textRun('See page '),
			fld('begin'),
			instr(),
			fld('separate'),
			textRun('5'),
			fld('end'),
			marker('bookmarkStart', { id: '1' }, 'paragraph'),
			textRun(' now')
		]);
		const state = deleteBackward({ ...doc(a), selection: rangeOf(a.id, 4, a.id, 10) });
		expect(names(p(state, 0))).toEqual(['See ', 'bookmarkStart', ' now']);
		// Deleting exactly the result also removes the field.
		const exact = deleteBackward({ ...doc(a), selection: rangeOf(a.id, 9, a.id, 10) });
		expect(names(p(exact, 0))).toEqual(['See page ', 'bookmarkStart', ' now']);
		// A partly deleted result keeps the field.
		const partial = deleteBackward({ ...doc(a), selection: rangeOf(a.id, 4, a.id, 9) });
		expect(names(p(partial, 0))).toEqual(['See ', 'fldChar:begin', 'instrText', 'fldChar:separate', '5', 'fldChar:end', 'bookmarkStart', ' now']);
	});

	it('keeps comment and bookmark markers of removed paragraphs when joining across paragraphs', () => {
		const a = createParagraph([textRun('Alpha'), fld('begin'), instr(), fld('separate'), textRun('Res'), fld('end'), textRun('Tail')]);
		const b = createParagraph([marker('commentRangeStart', { id: '7' }, 'paragraph'), textRun('Mid'), marker('bookmarkStart', { id: '2' }, 'paragraph')]);
		const c = createParagraph([textRun('Ga'), marker('commentRangeEnd', { id: '7' }, 'paragraph'), marker('commentReference', { id: '7' }), textRun('mma')]);
		const state = deleteBackward({ ...doc(a, b, c), selection: rangeOf(a.id, 2, c.id, 2) });
		expect(state.blocks).toHaveLength(1);
		expect(names(p(state, 0))).toEqual(['Al', 'commentRangeStart', 'bookmarkStart', 'commentRangeEnd', 'commentReference', 'mma']);
	});

	it('never leaves a field begin without its end when joining across paragraphs', () => {
		const a = createParagraph([textRun('Ab'), fld('begin'), instr(), fld('separate'), textRun('Res')]);
		const c = createParagraph([textRun('More'), fld('end'), textRun('Z')]);
		const state = deleteBackward({ ...doc(a, c), selection: rangeOf(a.id, 1, c.id, 2) });
		expect(names(p(state, 0))).toEqual(['A', 'fldChar:begin', 'instrText', 'fldChar:separate', 're', 'fldChar:end', 'Z']);
		// When the deletion takes the rest of the result, the field goes too.
		const all = deleteBackward({ ...doc(a, c), selection: rangeOf(a.id, 1, c.id, 4) });
		expect(names(p(all, 0))).toEqual(['AZ']);
	});
});

describe('run formatting', () => {
	it('toggles bold over a range, splitting runs at its ends', () => {
		const a = createParagraph('Hello world');
		let state = toggleRunFlag({ ...doc(a), selection: rangeOf(a.id, 0, a.id, 5) }, 'bold');
		expect(runs(p(state, 0)).map((run) => [run.text, run.style.bold])).toEqual([
			['Hello', true],
			[' world', undefined]
		]);
		state = toggleRunFlag(state, 'bold');
		expect(runs(p(state, 0))).toHaveLength(1);
		expect(runs(p(state, 0))[0].style.bold).toBeUndefined();
	});

	it('turns off bold inherited from the paragraph style with an explicit false', () => {
		const a = createParagraph('Heading', { styleId: 'Heading1' });
		const base = () => ({ bold: true });
		const state = toggleRunFlag({ ...doc(a), selection: rangeOf(a.id, 0, a.id, 7) }, 'bold', { baseStyle: base });
		expect(runs(p(state, 0))[0].style.bold).toBe(false);
		expect(getSelectionRunStyle(state, base).bold).toBe(false);
	});

	it('sets font family, size, color and highlight, and reads them back', () => {
		const a = createParagraph('Hello world');
		let state: EditorState = { ...doc(a), selection: rangeOf(a.id, 6, a.id, 11) };
		state = setRunStyle(state, { fontFamily: 'Georgia', fontSizePt: 18 });
		state = setRunStyle(state, { color: '#ff0000', highlight: 'yellow' });
		expect(runs(p(state, 0))[1].style).toEqual({
			fontFamily: 'Georgia',
			fontSizePt: 18,
			color: '#ff0000',
			highlight: 'yellow'
		});
		expect(getSelectionRunStyle(state)).toMatchObject({ fontFamily: 'Georgia', fontSizePt: 18 });
		state = setRunStyle(state, { highlight: null });
		expect(runs(p(state, 0))[1].style.highlight).toBeUndefined();
		// A mixed range reports no single font.
		expect(
			getSelectionRunStyle({ ...state, selection: rangeOf(a.id, 0, a.id, 11) }).fontFamily
		).toBeUndefined();
	});

	it('toggles superscript and subscript exclusively', () => {
		const a = createParagraph('x2');
		let state: EditorState = { ...doc(a), selection: rangeOf(a.id, 1, a.id, 2) };
		state = toggleVerticalAlign(state, 'superscript');
		expect(runs(p(state, 0))[1].style.verticalAlign).toBe('superscript');
		state = toggleVerticalAlign(state, 'subscript');
		expect(runs(p(state, 0))[1].style.verticalAlign).toBe('subscript');
		state = toggleVerticalAlign(state, 'subscript');
		expect(runs(p(state, 0))).toHaveLength(1);
	});

	it('with a collapsed caret, formatting applies to the next typed text', () => {
		const a = createParagraph('ab');
		const state = { ...doc(a), selection: caretAt(a.id, 1) };
		const typed = insertText(state, 'X', { storedStyle: { bold: true, fontSizePt: 20 } });
		expect(runs(p(typed, 0)).map((run) => [run.text, run.style])).toEqual([
			['a', {}],
			['X', { bold: true, fontSizePt: 20 }],
			['b', {}]
		]);
	});
});

describe('paragraph formatting', () => {
	it('sets the style, alignment and line spacing of every selected paragraph', () => {
		const a = createParagraph('One');
		const b = createParagraph('Two');
		let state: EditorState = { ...doc(a, b), selection: rangeOf(a.id, 1, b.id, 1) };
		state = setParagraphStyle(state, 'Heading2');
		state = setAlignment(state, 'center');
		state = setLineSpacing(state, 1.5);
		for (const index of [0, 1]) {
			expect(p(state, index).props).toEqual({ styleId: 'Heading2', align: 'center', lineSpacing: 1.5 });
		}
		state = setParagraphStyle(state, undefined);
		state = setAlignment(state, 'left');
		expect(p(state, 0).props).toEqual({ lineSpacing: 1.5 });
	});

	it('toggles bulleted and numbered lists', () => {
		const a = createParagraph('Item');
		const numbering = { bulletNumId: '7' };
		let state = toggleList({ ...doc(a), selection: caretAt(a.id, 0) }, 'bullet', numbering);
		expect(p(state, 0).props.list).toEqual({ kind: 'bullet', numId: '7', ilvl: 0 });
		state = toggleList(state, 'number', numbering);
		expect(p(state, 0).props.list).toMatchObject({ kind: 'number', ilvl: 0 });
		expect(p(state, 0).props.list?.numId).toBeUndefined();
		state = toggleList(state, 'number', numbering);
		expect(p(state, 0).props.list).toBeUndefined();
	});

	it('starts each new numbered list on its own, continuing only the list right above', () => {
		const a = createParagraph('One');
		const b = createParagraph('Two');
		const gap = createParagraph('Text');
		const c = createParagraph('Three');
		let state = toggleList({ ...doc(a, b, gap, c), selection: caretAt(a.id, 0) }, 'number');
		state = toggleList({ ...state, selection: caretAt(b.id, 0) }, 'number');
		state = toggleList({ ...state, selection: caretAt(c.id, 0) }, 'number');
		const key = (index: number) => p(state, index).props.list?.listKey;
		expect(key(0)).toBeTruthy();
		expect(key(1)).toBe(key(0));
		expect(key(3)).toBeTruthy();
		expect(key(3)).not.toBe(key(0));
	});

	it('Enter on an empty list item ends the list', () => {
		const a = createParagraph('', { list: { kind: 'bullet', numId: '1', ilvl: 0 } });
		const state = insertParagraphBreak({ ...doc(a), selection: caretAt(a.id, 0) });
		expect(state.blocks).toHaveLength(1);
		expect(p(state, 0).props.list).toBeUndefined();
	});
});

describe('tables', () => {
	function withTable(rows = 2, cols = 3) {
		const a = createParagraph('Before');
		return insertTable({ ...doc(a), selection: caretAt(a.id, 6) }, rows, cols, { widthTwips: 9000 });
	}
	const table = (state: EditorState) => state.blocks.find((block) => block.type === 'table') as TableNode;
	const cellText = (state: EditorState) =>
		table(state).rows.map((row) => row.cells.map((cell) => paragraphText(cell.blocks[0] as ParagraphNode)));

	it('inserts a table after the caret paragraph, followed by a paragraph, caret in the first cell', () => {
		const state = withTable();
		expect(state.blocks.map((block) => block.type)).toEqual(['paragraph', 'table', 'paragraph']);
		expect(table(state).grid).toEqual([3000, 3000, 3000]);
		expect(cellText(state)).toEqual([
			['', '', ''],
			['', '', '']
		]);
		expect(state.selection?.focus.blockId).toBe(table(state).rows[0].cells[0].blocks[0].id);
	});

	it('edits cells like any paragraph', () => {
		let state = withTable();
		state = insertText(state, 'Name');
		expect(cellText(state)[0][0]).toBe('Name');
		expect(tableContext(state)).toMatchObject({ rowIndex: 0, cellIndex: 0, column: 0 });
	});

	it('adds and removes rows above and below', () => {
		let state = insertText(withTable(), 'A');
		state = insertTableRow(state, 'below');
		state = insertTableRow(state, 'above');
		expect(table(state).rows).toHaveLength(4);
		expect(cellText(state).map((row) => row[0])).toEqual(['', 'A', '', '']);
		expect(tableContext(state)?.rowIndex).toBe(1);
		state = deleteTableRow(state);
		expect(table(state).rows).toHaveLength(3);
		expect(cellText(state).map((row) => row[0])).toEqual(['', '', '']);
	});

	it('adds and removes columns left and right, keeping the grid in step', () => {
		let state = insertText(withTable(), 'A');
		state = insertTableColumn(state, 'right');
		state = insertTableColumn(state, 'left');
		expect(table(state).grid).toHaveLength(5);
		expect(cellText(state)[0]).toEqual(['', 'A', '', '', '']);
		state = deleteTableColumn(state);
		expect(table(state).grid).toHaveLength(4);
		expect(cellText(state)[0]).toEqual(['', '', '', '']);
	});

	it('widens a merged cell instead of splitting it', async () => {
		const rich = await openDocxPackage(readFileSync('tests/fixtures/rich.docx'));
		const merged = (rich.blocks[6] as TableNode).rows[1].cells[0].blocks[0];
		let state: EditorState = { blocks: rich.blocks, selection: caretAt(merged.id, 0) };
		state = insertTableColumn(state, 'right');
		const t = state.blocks[6] as TableNode;
		expect(t.grid).toHaveLength(4);
		// "Total" spans columns 0-1, so inserting after column 0 widens it.
		expect(t.rows[2].cells.map((cell) => cell.gridSpan)).toEqual([3, 1]);
		expect(t.rows[1].cells).toHaveLength(4);
	});

	/** A 4x2 table whose first column merges rows `from`..`to` vertically. */
	function mergedTable(from: number, to: number): EditorState {
		const rows = Array.from({ length: 4 }, (_, r) => ({
			id: `r${r}`,
			cells: [0, 1].map((c) => ({
				id: `c${r}${c}`,
				gridSpan: 1,
				...(c === 0 && r === from ? { vMerge: 'restart' as const } : {}),
				...(c === 0 && r > from && r <= to ? { vMerge: 'continue' as const } : {}),
				blocks: [createParagraph(`${r}${c}`)]
			}))
		}));
		const t: TableNode = { type: 'table', id: 'tm', grid: [1000, 1000], rows };
		return { blocks: [t], selection: null };
	}
	const inRow = (state: EditorState, r: number): EditorState => ({
		...state,
		selection: caretAt(table(state).rows[r].cells[1].blocks[0].id, 0)
	});
	const merges = (state: EditorState) => table(state).rows.map((row) => row.cells[0].vMerge);

	it('deleting the row that starts a vertical merge hands the start to the next row', () => {
		expect(merges(deleteTableRow(inRow(mergedTable(0, 2), 0)))).toEqual(['restart', 'continue', undefined]);
		// A two-row merge that loses its first row is no merge at all.
		expect(merges(deleteTableRow(inRow(mergedTable(0, 1), 0)))).toEqual([undefined, undefined, undefined]);
		expect(merges(deleteTableRow(inRow(mergedTable(1, 2), 1)))).toEqual([undefined, undefined, undefined]);
		// Deleting a continuing row keeps the merge (or ends it when one row is left).
		expect(merges(deleteTableRow(inRow(mergedTable(0, 2), 1)))).toEqual(['restart', 'continue', undefined]);
		expect(merges(deleteTableRow(inRow(mergedTable(0, 1), 1)))).toEqual([undefined, undefined, undefined]);
	});

	it('a row inserted inside a vertical merge continues it', () => {
		const below0 = insertTableRow(inRow(mergedTable(0, 1), 0), 'below');
		expect(merges(below0)).toEqual(['restart', 'continue', 'continue', undefined, undefined]);
		const above1 = insertTableRow(inRow(mergedTable(0, 1), 1), 'above');
		expect(merges(above1)).toEqual(['restart', 'continue', 'continue', undefined, undefined]);
		// At the edges of the merge the new row stands alone.
		const below1 = insertTableRow(inRow(mergedTable(0, 1), 1), 'below');
		expect(merges(below1)).toEqual(['restart', 'continue', undefined, undefined, undefined]);
		const above0 = insertTableRow(inRow(mergedTable(0, 1), 0), 'above');
		expect(merges(above0)).toEqual([undefined, 'restart', 'continue', undefined, undefined]);
	});

	it('deletes the whole table and puts the caret after it', () => {
		const state = deleteTable(withTable());
		expect(state.blocks.map((block) => block.type)).toEqual(['paragraph', 'paragraph']);
		expect(state.selection?.focus.blockId).toBe(state.blocks[1].id);
	});
});

describe('images', () => {
	const image: ImageData = {
		key: 'new-image',
		bytes: new Uint8Array([1, 2, 3]),
		contentType: 'image/png',
		extension: 'png',
		src: 'data:image/png;base64,AQID',
		widthEmu: 100 * 9525,
		heightEmu: 50 * 9525
	};

	it('inserts an image at the caret as one atomic character', () => {
		const a = createParagraph('ab');
		const state = insertImage({ ...doc(a), selection: caretAt(a.id, 1) }, image);
		expect(p(state, 0).inlines.map((inline) => inline.type)).toEqual(['text', 'image', 'text']);
		expect(state.selection).toEqual(caretAt(a.id, 2));
	});

	it('resizes an image by key', () => {
		const a = createParagraph('');
		let state = insertImage({ ...doc(a), selection: caretAt(a.id, 0) }, image);
		state = resizeImage(state, 'new-image', 200 * 9525, 100 * 9525);
		const inline = p(state, 0).inlines[0] as ImageInline;
		expect([inline.image.widthEmu, inline.image.heightEmu]).toEqual([200 * 9525, 100 * 9525]);
	});
});

describe('tracked changes', () => {
	it('records typed text as an insertion with author and date, merging a typing burst', () => {
		const a = createParagraph('Hello');
		const options = { track: track() };
		let state = insertText({ ...doc(a), selection: caretAt(a.id, 5) }, ' wor', options);
		state = insertText(state, 'ld', options);
		const inserted = runs(p(state, 0))[1];
		expect(inserted.text).toBe(' world');
		expect(inserted.change).toEqual({
			kind: 'insertion',
			id: '101',
			author: 'Avery',
			date: '2026-02-01T10:00:00Z'
		});
	});

	it('marks deleted text instead of removing it, and removes own insertions', () => {
		const a = createParagraph('Hello world');
		const options = { track: track() };
		let state = deleteBackward({ ...doc(a), selection: rangeOf(a.id, 0, a.id, 6) }, options);
		expect(text(state, 0)).toBe('Hello world');
		expect(runs(p(state, 0))[0]).toMatchObject({ text: 'Hello ', change: { kind: 'deletion', author: 'Avery' } });
		expect(state.selection).toEqual(caretAt(a.id, 0));
		// Backspace skips over text that is already deleted.
		state = insertText({ ...state, selection: caretAt(a.id, 11) }, '!', options);
		state = deleteBackward(state, options);
		expect(text(state, 0)).toBe('Hello world');
		state = deleteBackward(state, options);
		expect(runs(p(state, 0)).at(-1)).toMatchObject({ text: 'd', change: { kind: 'deletion' } });
	});

	it('does not merge paragraphs while tracking', () => {
		const a = createParagraph('One');
		const b = createParagraph('Two');
		const state = deleteBackward({ ...doc(a, b), selection: caretAt(b.id, 0) }, { track: track() });
		expect(state.blocks).toHaveLength(2);
		expect(state.selection).toEqual(caretAt(a.id, 3));
	});

	it('lists changes in document order and accepts or rejects them one at a time', async () => {
		const rich = await openDocxPackage(readFileSync('tests/fixtures/rich.docx'));
		let state: EditorState = { blocks: rich.blocks, selection: null };
		const changes = listChanges(state.blocks);
		expect(changes.map((change) => [change.kind, change.id, change.author, change.text])).toEqual([
			['deletion', '10', 'Jordan Lee', 'promptly'],
			['insertion', '11', 'Jordan Lee', 'within 30 days']
		]);
		state = acceptChange(state, '10');
		expect(text(state, 3)).toMatch(/^Fees are due within 30 days per/);
		state = rejectChange(state, '11');
		expect(text(state, 3)).toMatch(/^Fees are due {2}per/);
		expect(listChanges(state.blocks)).toEqual([]);
	});

	it('accepts or rejects every change at once', async () => {
		const rich = await openDocxPackage(readFileSync('tests/fixtures/rich.docx'));
		const state: EditorState = { blocks: rich.blocks, selection: null };
		expect(paragraphText(acceptAllChanges(state).blocks[3] as ParagraphNode)).toMatch(
			/^Fees are due within 30 days/
		);
		expect(paragraphText(rejectAllChanges(state).blocks[3] as ParagraphNode)).toMatch(
			/^Fees are due promptly per/
		);
		// Paragraphs without changes stay the same objects.
		expect(acceptAllChanges(state).blocks[0]).toBe(state.blocks[0]);
	});

	it('records an inserted image as an insertion', () => {
		const a = createParagraph('');
		const state = insertImage(
			{ ...doc(a), selection: caretAt(a.id, 0) },
			{ key: 'k', src: '', widthEmu: 1, heightEmu: 1 },
			{ track: track() }
		);
		expect(p(state, 0).inlines[0].change?.kind).toBe('insertion');
		expect(listParagraphs(state.blocks)).toHaveLength(1);
	});
});

describe('tracked paragraph marks', () => {
	const texts = (state: EditorState) => state.blocks.map((block) => paragraphText(block as ParagraphNode));

	it('records Enter as an inserted paragraph mark; reject joins the paragraphs again, accept keeps them', () => {
		const a = createParagraph('Hello world');
		const state = insertParagraphBreak({ ...doc(a), selection: caretAt(a.id, 5) }, { track: track() });
		expect(texts(state)).toEqual(['Hello', ' world']);
		expect(p(state, 0).mark).toMatchObject({ kind: 'insertion', author: 'Avery' });
		expect(p(state, 1).mark).toBeUndefined();
		expect(listChanges(state.blocks).map((change) => [change.kind, change.text])).toEqual([['insertion', '¶']]);
		const rejected = rejectAllChanges(state);
		expect(texts(rejected)).toEqual(['Hello world']);
		expect(p(rejected, 0).mark).toBeUndefined();
		const accepted = acceptChange(state, p(state, 0).mark!.id);
		expect(texts(accepted)).toEqual(['Hello', ' world']);
		expect(listChanges(accepted.blocks)).toEqual([]);
	});

	it('pasting lines while tracking marks every new paragraph mark', () => {
		const a = createParagraph('');
		const state = pasteText({ ...doc(a), selection: caretAt(a.id, 0) }, 'x\ny\nz', { track: track() });
		expect(texts(state)).toEqual(['x', 'y', 'z']);
		expect(state.blocks.map((block) => (block as ParagraphNode).mark?.kind)).toEqual(['insertion', 'insertion', undefined]);
		expect(texts(rejectAllChanges(state))).toEqual(['']);
	});

	it('Backspace right after a tracked Enter removes the inserted mark', () => {
		const a = createParagraph('Hello world');
		const options = { track: track() };
		let state = insertParagraphBreak({ ...doc(a), selection: caretAt(a.id, 5) }, options);
		state = deleteBackward(state, options);
		expect(texts(state)).toEqual(['Hello world']);
		expect(listChanges(state.blocks)).toEqual([]);
		expect(state.selection).toEqual(caretAt(a.id, 5));
	});

	it('a tracked deletion across paragraphs deletes their marks, so accepting it joins them', () => {
		const a = createParagraph('One');
		const b = createParagraph('Two');
		const c = createParagraph('Three');
		// Deleting the whole of "Two" with its paragraph mark.
		const state = deleteBackward({ ...doc(a, b, c), selection: rangeOf(b.id, 0, c.id, 0) }, { track: track() });
		expect(texts(state)).toEqual(['One', 'Two', 'Three']);
		expect(state.blocks.map((block) => (block as ParagraphNode).mark?.kind)).toEqual([undefined, 'deletion', undefined]);
		expect(texts(acceptAllChanges(state))).toEqual(['One', 'Three']);
		expect(texts(rejectAllChanges(state))).toEqual(['One', 'Two', 'Three']);
		// Backspace at the start of a paragraph deletes the mark before it.
		const back = deleteBackward({ ...doc(a, b), selection: caretAt(b.id, 0) }, { track: track() });
		expect(p(back, 0).mark?.kind).toBe('deletion');
		expect(texts(acceptAllChanges(back))).toEqual(['OneTwo']);
	});
});

describe('selection mapping over a parsed document', () => {
	let rich: DocxPackage;
	beforeAll(async () => {
		rich = await openDocxPackage(readFileSync('tests/fixtures/rich.docx'));
	});

	it('reads the style under the caret, including fonts set in the file', () => {
		const paragraph = rich.blocks[2] as ParagraphNode;
		const state: EditorState = { blocks: rich.blocks, selection: rangeOf(paragraph.id, 13, paragraph.id, 27) };
		expect(getSelectionRunStyle(state)).toMatchObject({
			fontFamily: 'Arial',
			fontSizePt: 14,
			bold: true,
			color: '#c00000',
			highlight: 'yellow'
		});
	});
});

describe('links', () => {
	it('links the selected text and reads the link back', () => {
		const a = createParagraph('See the report here');
		const state = setLink({ ...doc(a), selection: rangeOf(a.id, 8, a.id, 14) }, 'https://example.com/r');
		const linked = runs(p(state, 0)).filter((run) => run.link);
		expect(linked.map((run) => run.text)).toEqual(['report']);
		expect(linked[0].link?.href).toBe('https://example.com/r');
		expect(getSelectedLink({ ...state, selection: caretAt(a.id, 10) })).toBe('https://example.com/r');
		expect(getSelectedLink({ ...state, selection: caretAt(a.id, 2) })).toBeUndefined();
	});

	it('edits and removes the whole link under a collapsed caret', () => {
		const a = createParagraph('See the report here');
		let state = setLink({ ...doc(a), selection: rangeOf(a.id, 8, a.id, 14) }, 'https://one.example');
		state = setLink({ ...state, selection: caretAt(a.id, 10) }, 'https://two.example');
		expect(runs(p(state, 0)).filter((run) => run.link).map((run) => [run.text, run.link?.href])).toEqual([
			['report', 'https://two.example']
		]);
		state = setLink({ ...state, selection: caretAt(a.id, 10) }, undefined);
		expect(runs(p(state, 0)).some((run) => run.link)).toBe(false);
		expect(text(state, 0)).toBe('See the report here');
	});

	it('inserts the address as linked text at a caret outside any link', () => {
		const a = createParagraph('Visit ');
		const state = setLink({ ...doc(a), selection: caretAt(a.id, 6) }, 'https://example.com');
		expect(text(state, 0)).toBe('Visit https://example.com');
		expect(runs(p(state, 0)).at(-1)?.link?.href).toBe('https://example.com');
	});

	it('only accepts web, mail and phone links, adding https:// to bare hosts', () => {
		const a = createParagraph('Click me');
		const range = { ...doc(a), selection: rangeOf(a.id, 0, a.id, 5) };
		expect(setLink(range, 'javascript:alert(1)')).toBe(range);
		expect(runs(p(setLink(range, 'example.com'), 0))[0].link?.href).toBe('https://example.com');
		expect(runs(p(setLink(range, 'mailto:a@b.co'), 0))[0].link?.href).toBe('mailto:a@b.co');
	});
});

describe('borders', () => {
	const borders = (state: EditorState, index: number) => p(state, index).props.borders;

	it('toggles one side of the caret paragraph and reports it active', () => {
		const a = createParagraph('Total');
		let state: EditorState = { ...doc(a), selection: caretAt(a.id, 2) };
		expect(borderContext(state)).toBe('paragraph');
		state = applyBorderPreset(state, 'bottom');
		expect(borders(state, 0)).toEqual({ bottom: true });
		expect(activeBorderPresets(state)).toMatchObject({ bottom: true, top: false, none: false, all: false });
		state = applyBorderPreset(state, 'bottom');
		expect(borders(state, 0)?.bottom).toBe(false);
	});

	it('sets all or outside borders and clears them with none', () => {
		const a = createParagraph('Boxed');
		let state = applyBorderPreset({ ...doc(a), selection: caretAt(a.id, 0) }, 'outside');
		expect(borders(state, 0)).toEqual({ top: true, left: true, bottom: true, right: true });
		expect(activeBorderPresets(state)).toMatchObject({ all: true, outside: true, none: false });
		state = applyBorderPreset(state, 'none');
		expect(activeBorderPresets(state)).toMatchObject({ none: true, all: false, bottom: false });
	});

	it('ignores table-only presets outside a table', () => {
		const a = createParagraph('Plain');
		const state: EditorState = { ...doc(a), selection: caretAt(a.id, 0) };
		expect(applyBorderPreset(state, 'inside')).toBe(state);
		expect(applyBorderPreset(state, 'diagonal-down')).toBe(state);
	});

	it('applies sides and inside borders to the table, diagonals to the caret cell', () => {
		const a = createParagraph('Before');
		let state = insertTable({ ...doc(a), selection: caretAt(a.id, 6) }, 2, 2, { widthTwips: 9000 });
		expect(borderContext(state)).toBe('table');
		state = applyBorderPreset(state, 'inside');
		const table = () => state.blocks.find((block) => block.type === 'table') as TableNode;
		expect(table().borders).toMatchObject({ insideH: true, insideV: true });
		expect(activeBorderPresets(state)).toMatchObject({ inside: true, 'inside-horizontal': true, all: false });
		state = applyBorderPreset(state, 'all');
		expect(activeBorderPresets(state).all).toBe(true);
		state = applyBorderPreset(state, 'diagonal-down');
		expect(table().rows[0].cells[0].borders).toEqual({ tl2br: true });
		expect(table().rows[0].cells[1].borders).toBeUndefined();
		state = applyBorderPreset(state, 'none');
		expect(activeBorderPresets(state)).toMatchObject({ none: true, all: false, 'diagonal-down': false });
	});

	it('inserts a horizontal line as a bottom-bordered paragraph after the caret paragraph', () => {
		const a = createParagraph('Above');
		const b = createParagraph('Below');
		const state = applyBorderPreset({ ...doc(a, b), selection: caretAt(a.id, 5) }, 'horizontal-line');
		expect(state.blocks.map((block) => paragraphText(block as ParagraphNode))).toEqual(['Above', '', 'Below']);
		expect(borders(state, 1)).toEqual({ bottom: true });
	});
});

describe('addComment', () => {
	const markers = (paragraph: ParagraphNode) =>
		paragraph.inlines.flatMap((inline) =>
			inline.type === 'opaque' ? [`${inline.element.localName}:${inline.level}:${inline.element.getAttributeNS(W_NS, 'id')}`] : []
		);

	it('anchors a comment to the selected range, across paragraphs and in any direction', () => {
		const a = createParagraph('Pay within thirty days');
		const b = createParagraph('or else');
		const selection = rangeOf(b.id, 2, a.id, 4);
		const state = addComment({ ...doc(a, b), selection }, '7');
		expect([text(state, 0), text(state, 1)]).toEqual(['Pay within thirty days', 'or else']);
		expect(markers(p(state, 0))).toEqual(['commentRangeStart:paragraph:7']);
		expect(markers(p(state, 1))).toEqual(['commentRangeEnd:paragraph:7', 'commentReference:run:7']);
		expect(state.selection).toEqual(selection);
		const [entry] = listComments(state.blocks, [{ id: '7', author: 'Avery', text: 'Too vague', resolved: false }]);
		expect(entry.anchorText).toBe('within thirty days or');
		expect(entry.range).toEqual(rangeOf(a.id, 4, b.id, 2));
	});

	it('anchors inside one paragraph and leaves a collapsed selection alone', () => {
		const a = createParagraph('Net 30 days');
		const state = addComment({ ...doc(a), selection: rangeOf(a.id, 0, a.id, 6) }, '3');
		expect(markers(p(state, 0))).toEqual(['commentRangeStart:paragraph:3', 'commentRangeEnd:paragraph:3', 'commentReference:run:3']);
		expect(listComments(state.blocks, [{ id: '3', author: '', text: 'x', resolved: false }])[0].anchorText).toBe('Net 30');
		const caret = { ...doc(a), selection: caretAt(a.id, 2) };
		expect(addComment(caret, '4')).toBe(caret);
	});
});
