// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Editing commands: pure functions from one editor state to the next.
//
// Upstream's toolbar calls @extend-ai/react-docx controller methods (toggleBold,
// setFontFamily, insertTable, undo, ...). Those are React-only, so this module
// reimplements them on the model in ./model.ts. A command returns a new state;
// blocks it does not touch stay the same objects. Positions are
// { blockId, offset } with offsets counted per inlineLength (text per
// character, images and visible atoms as one, invisible markers as zero).

import type { DocxTrackedChange } from '../../engines/docx/index.js';
import type { DocxEditorComment } from './package.js';
import {
	canTrackChange,
	createId,
	findParagraph,
	getBlock,
	inlineLength,
	listParagraphs,
	paragraphLength,
	paragraphText,
	CELL_DIAGONAL_SIDES,
	PARAGRAPH_BORDER_SIDES,
	replaceBlock,
	RUN_STYLE_KEYS,
	stripXmlIllegal,
	TABLE_BORDER_SIDES,
	type BorderSet,
	type BorderSide,
	updateContainer,
	W_NS,
	wAttr,
	type Alignment,
	type BlockNode,
	type ChangeMark,
	type ImageData,
	type ImageInline,
	type Inline,
	type LinkMark,
	type ListProps,
	type OpaqueInline,
	type ParagraphNode,
	type ParagraphProps,
	type ParagraphRef,
	type RunStyle,
	type TableCell,
	type TableNode,
	type TableRow,
	type TextInline
} from './model.js';

export interface Position {
	blockId: string;
	offset: number;
}

export interface EditorSelection {
	anchor: Position;
	focus: Position;
}

export interface EditorState {
	blocks: BlockNode[];
	selection: EditorSelection | null;
}

/** Suggesting mode: edits become tracked changes by `author`. */
export interface TrackOptions {
	author: string;
	/** ISO date stamped on new changes. */
	date: string;
	/** Allocates a fresh w:id. */
	nextId: () => string;
}

/** A run style change: a value sets the property, null clears it. */
export type StylePatch = { [K in keyof RunStyle]?: RunStyle[K] | null };

export interface CommandOptions {
	track?: TrackOptions | null;
	/** Formatting picked on a collapsed caret, applied to the next typed text. */
	storedStyle?: StylePatch | null;
	/** Run formatting a paragraph's style gives its text (docDefaults + style chain). */
	baseStyle?: (paragraph: ParagraphNode) => RunStyle;
	/** Paragraph styles that are headings: Enter at their end starts a body paragraph. */
	headingStyleIds?: ReadonlySet<string>;
}

export type RunFlag = 'bold' | 'italic' | 'underline' | 'strike';

/** Toolbar view of the selection: flags are on only when on for all selected text. */
export interface SelectionRunStyle {
	bold: boolean;
	italic: boolean;
	underline: boolean;
	strike: boolean;
	verticalAlign?: 'superscript' | 'subscript' | 'baseline';
	fontFamily?: string;
	fontSizePt?: number;
	color?: string;
	highlight?: string;
}

// ---------------------------------------------------------------------------
// Construction helpers

export function caretAt(blockId: string, offset: number): EditorSelection {
	return { anchor: { blockId, offset }, focus: { blockId, offset } };
}

export function rangeOf(
	anchorId: string,
	anchorOffset: number,
	focusId: string,
	focusOffset: number
): EditorSelection {
	return {
		anchor: { blockId: anchorId, offset: anchorOffset },
		focus: { blockId: focusId, offset: focusOffset }
	};
}

export function isCollapsed(selection: EditorSelection): boolean {
	return (
		selection.anchor.blockId === selection.focus.blockId &&
		selection.anchor.offset === selection.focus.offset
	);
}

export function textRun(text: string, style: RunStyle = {}, extra: Partial<TextInline> = {}): TextInline {
	return { type: 'text', text, style, ...extra };
}

export function createParagraph(content: string | Inline[] = '', props: ParagraphProps = {}): ParagraphNode {
	return {
		type: 'paragraph',
		id: createId('p'),
		props: { ...props },
		inlines: typeof content === 'string' ? (content ? [textRun(content)] : []) : content
	};
}

/** An empty paragraph with the formatting of `like` (for new table cells and rows). */
function emptyParagraphLike(like: BlockNode | undefined): ParagraphNode {
	if (like?.type !== 'paragraph') return createParagraph();
	return {
		type: 'paragraph',
		id: createId('p'),
		props: { ...like.props },
		...(like.pPr ? { pPr: like.pPr, baseProps: like.baseProps } : {}),
		inlines: []
	};
}

// ---------------------------------------------------------------------------
// Inline helpers

function sameStyle(a: RunStyle, b: RunStyle): boolean {
	return RUN_STYLE_KEYS.every((key) => a[key] === b[key]);
}

function sameChange(a: ChangeMark | undefined, b: ChangeMark | undefined): boolean {
	if (!a || !b) return a === b;
	return a.kind === b.kind && a.id === b.id && a.author === b.author;
}

function canMerge(a: Inline, b: Inline): boolean {
	return (
		a.type === 'text' &&
		b.type === 'text' &&
		a.rPr === b.rPr &&
		sameStyle(a.style, b.style) &&
		sameStyle(a.baseStyle ?? {}, b.baseStyle ?? {}) &&
		sameChange(a.change, b.change) &&
		a.link?.key === b.link?.key
	);
}

/** Drops empty text and merges neighbours with identical formatting. */
export function normalizeInlines(inlines: readonly Inline[]): Inline[] {
	const out: Inline[] = [];
	for (const inline of inlines) {
		if (inline.type === 'text' && inline.text === '') continue;
		const last = out[out.length - 1];
		if (last && canMerge(last, inline)) {
			out[out.length - 1] = { ...(last as TextInline), text: (last as TextInline).text + (inline as TextInline).text };
		} else {
			out.push(inline);
		}
	}
	return out;
}

/** Splits inlines at an offset; invisible markers at the offset stay on the left. */
export function splitInlines(inlines: readonly Inline[], offset: number): [Inline[], Inline[]] {
	const left: Inline[] = [];
	const right: Inline[] = [];
	let position = 0;
	for (const inline of inlines) {
		const length = inlineLength(inline);
		if (position + length <= offset) {
			left.push(inline);
		} else if (inline.type === 'text' && position < offset) {
			left.push({ ...inline, text: inline.text.slice(0, offset - position) });
			right.push({ ...inline, text: inline.text.slice(offset - position) });
		} else {
			right.push(inline);
		}
		position += length;
	}
	return [left, right];
}

/** Applies `map` to the inlines between two offsets (null removes one). */
function mapRange(
	inlines: readonly Inline[],
	start: number,
	end: number,
	map: (inline: Inline) => Inline | null
): { left: Inline[]; middle: Inline[]; right: Inline[] } {
	const [left, rest] = splitInlines(inlines, start);
	const [middle, right] = splitInlines(rest, end - start);
	const mapped: Inline[] = [];
	for (const inline of middle) {
		// Markers that sit exactly at the start belong to the left side.
		const next = map(inline);
		if (next) mapped.push(next);
	}
	return { left, middle: mapped, right };
}

function applyPatch(style: RunStyle, patch: StylePatch): RunStyle {
	const next: RunStyle = { ...style };
	for (const key of RUN_STYLE_KEYS) {
		if (!(key in patch)) continue;
		const value = patch[key];
		if (value === null || value === undefined) delete next[key];
		else (next as Record<string, unknown>)[key] = value;
	}
	return next;
}

/** The visible inlines just before and after an offset (markers skipped). */
function neighbours(inlines: readonly Inline[], offset: number): { before?: Inline; after?: Inline } {
	let position = 0;
	let before: Inline | undefined;
	let after: Inline | undefined;
	for (const inline of inlines) {
		const length = inlineLength(inline);
		if (length === 0) continue;
		const end = position + length;
		// `before` holds the character at offset - 1, `after` the one at offset.
		if (position < offset && offset <= end) before = inline;
		if (!after && position <= offset && offset < end) after = inline;
		position = end;
	}
	return { before, after };
}

function isDeletedAt(paragraph: ParagraphNode, offset: number): boolean {
	let position = 0;
	for (const inline of paragraph.inlines) {
		const length = inlineLength(inline);
		if (offset >= position && offset < position + length) return inline.change?.kind === 'deletion';
		position += length;
	}
	return false;
}

function withParagraph(paragraph: ParagraphNode, inlines: Inline[]): ParagraphNode {
	return { ...paragraph, inlines: normalizeInlines(inlines) };
}

/** A paragraph without its tracked paragraph mark. */
function withoutMark(paragraph: ParagraphNode): ParagraphNode {
	const { mark: _mark, ...rest } = paragraph;
	return rest;
}

function hasSectionBreak(pPr: Element | undefined): boolean {
	return !!pPr && Array.from(pPr.children).some((child) => child.localName === 'sectPr' && child.namespaceURI === W_NS);
}

/**
 * Joins two paragraphs by removing the first one's paragraph mark. The result
 * keeps the first paragraph's identity and formatting, and takes the second's
 * mark: its tracked change and the section break it ends.
 */
function joinParagraphs(first: ParagraphNode, second: ParagraphNode): ParagraphNode {
	const joined: ParagraphNode = {
		...withoutMark(first),
		...(second.mark ? { mark: second.mark } : {}),
		...(hasSectionBreak(second.pPr) && !hasSectionBreak(first.pPr) ? { pPr: second.pPr, baseProps: second.baseProps } : {})
	};
	return withParagraph(joined, [...first.inlines, ...second.inlines]);
}

/**
 * Joins every paragraph whose id is in `ids` with the paragraph after it in
 * the same container (tables included). A paragraph with nothing to join
 * (last in its container, or before a table) just loses its mark. Untouched
 * containers stay the same objects.
 */
function joinMarked(list: readonly BlockNode[], ids: ReadonlySet<string>): BlockNode[] {
	let changed = false;
	let pending = false;
	const out: BlockNode[] = [];
	const settle = () => {
		if (!pending) return;
		out[out.length - 1] = withoutMark(out[out.length - 1] as ParagraphNode);
		changed = true;
		pending = false;
	};
	for (const block of list) {
		if (block.type === 'paragraph') {
			if (pending) {
				out[out.length - 1] = joinParagraphs(out[out.length - 1] as ParagraphNode, block);
				changed = true;
			} else {
				out.push(block);
			}
			pending = ids.has(block.id);
			continue;
		}
		settle();
		if (block.type === 'table') {
			let tableChanged = false;
			const rows = block.rows.map((row) => {
				let rowChanged = false;
				const cells = row.cells.map((cell) => {
					const blocks = joinMarked(cell.blocks, ids);
					if (blocks === cell.blocks) return cell;
					rowChanged = true;
					return { ...cell, blocks };
				});
				if (!rowChanged) return row;
				tableChanged = true;
				return { ...row, cells };
			});
			if (tableChanged) {
				out.push({ ...block, rows });
				changed = true;
				continue;
			}
		}
		out.push(block);
	}
	settle();
	return changed ? out : (list as BlockNode[]);
}

// ---------------------------------------------------------------------------
// Selection resolution

interface Point {
	ref: ParagraphRef;
	offset: number;
}

interface Resolved {
	refs: ParagraphRef[];
	start: Point;
	end: Point;
	collapsed: boolean;
}

function resolve(state: EditorState): Resolved | null {
	const { selection } = state;
	if (!selection) return null;
	const refs = listParagraphs(state.blocks);
	const byId = new Map(refs.map((ref) => [ref.paragraph.id, ref]));
	const anchorRef = byId.get(selection.anchor.blockId);
	const focusRef = byId.get(selection.focus.blockId);
	if (!anchorRef || !focusRef) return null;
	const clamp = (ref: ParagraphRef, offset: number) =>
		Math.max(0, Math.min(offset, paragraphLength(ref.paragraph)));
	const anchor = { ref: anchorRef, offset: clamp(anchorRef, selection.anchor.offset) };
	const focus = { ref: focusRef, offset: clamp(focusRef, selection.focus.offset) };
	const forward =
		anchor.ref.index < focus.ref.index ||
		(anchor.ref.index === focus.ref.index && anchor.offset <= focus.offset);
	const [start, end] = forward ? [anchor, focus] : [focus, anchor];
	return { refs, start, end, collapsed: start.ref === end.ref && start.offset === end.offset };
}

/** Paragraphs a resolved range touches, with the offsets covered in each. */
function rangeParts(resolved: Resolved): { ref: ParagraphRef; from: number; to: number }[] {
	const parts = [];
	for (let index = resolved.start.ref.index; index <= resolved.end.ref.index; index += 1) {
		const ref = resolved.refs[index];
		parts.push({
			ref,
			from: index === resolved.start.ref.index ? resolved.start.offset : 0,
			to: index === resolved.end.ref.index ? resolved.end.offset : paragraphLength(ref.paragraph)
		});
	}
	return parts;
}

/** Keeps a selection inside the document after content was removed. */
export function clampSelection(
	blocks: readonly BlockNode[],
	selection: EditorSelection | null
): EditorSelection | null {
	if (!selection) return null;
	const refs = listParagraphs(blocks);
	const fix = (position: Position): Position | null => {
		const ref = refs.find((candidate) => candidate.paragraph.id === position.blockId);
		if (!ref) return null;
		return { blockId: position.blockId, offset: Math.min(position.offset, paragraphLength(ref.paragraph)) };
	};
	const anchor = fix(selection.anchor);
	const focus = fix(selection.focus);
	if (anchor && focus) return { anchor, focus };
	const first = refs[0];
	return first ? caretAt(first.paragraph.id, 0) : null;
}

// ---------------------------------------------------------------------------
// Deleting

function deletionMark(track: TrackOptions): ChangeMark {
	return { kind: 'deletion', id: track.nextId(), author: track.author, date: track.date };
}

const FIELD_MARKERS = new Set(['fldChar', 'instrText', 'delInstrText']);

function isFieldMarker(inline: Inline): boolean {
	return inline.type === 'opaque' && inline.element.namespaceURI === W_NS && FIELD_MARKERS.has(inline.element.localName);
}

function fieldCharType(inline: Inline): string | null {
	return inline.type === 'opaque' && inline.element.localName === 'fldChar' && inline.element.namespaceURI === W_NS
		? wAttr(inline.element, 'fldCharType')
		: null;
}

/** Complex fields (fldChar begin ... separate ... end) that open and close within `inlines`. */
function complexFields(inlines: readonly Inline[]): { begin: number; end: number; result: number | null }[] {
	const open: { begin: number; result: number | null }[] = [];
	const out: { begin: number; end: number; result: number | null }[] = [];
	inlines.forEach((inline, index) => {
		const type = fieldCharType(inline);
		if (type === 'begin') open.push({ begin: index, result: null });
		else if (type === 'separate' && open.length) open[open.length - 1].result = 0;
		else if (type === 'end') {
			const field = open.pop();
			if (field) out.push({ ...field, end: index });
		} else {
			const length = inlineLength(inline);
			if (length) for (const field of open) if (field.result !== null) field.result += length;
		}
	});
	return out;
}

/**
 * After an untracked delete, removes the markers of every complex field whose
 * result the delete emptied, so Word does not regenerate the deleted result.
 * Fields are matched by their begin marker, which the delete keeps; other
 * markers (bookmarks, comment ranges) stay.
 */
function dropEmptiedFields(before: readonly Inline[], after: Inline[]): Inline[] {
	const hadResult = new Set<Inline>();
	for (const field of complexFields(before)) if (field.result) hadResult.add(before[field.begin]);
	if (hadResult.size === 0) return after;
	const drop = new Set<number>();
	for (const field of complexFields(after)) {
		if (field.result !== 0 || !hadResult.has(after[field.begin])) continue;
		for (let index = field.begin; index <= field.end; index += 1) if (isFieldMarker(after[index])) drop.add(index);
	}
	return drop.size ? after.filter((_, index) => !drop.has(index)) : after;
}

/** Marks a range deleted (tracked) or removes it, keeping invisible markers. */
function deleteInParagraph(
	paragraph: ParagraphNode,
	from: number,
	to: number,
	track: TrackOptions | null | undefined
): ParagraphNode {
	if (from >= to) return paragraph;
	if (!track) {
		const { left, middle, right } = mapRange(paragraph.inlines, from, to, (inline) =>
			inlineLength(inline) === 0 ? inline : null
		);
		return withParagraph(paragraph, dropEmptiedFields(paragraph.inlines, [...left, ...middle, ...right]));
	}
	// Content w:del cannot hold (paragraph-level w:fldSimple and the like) stays
	// in place and splits the deletion in two, each with its own w:id.
	const marks: ChangeMark[] = [];
	let mark: ChangeMark | null = null;
	const { left, middle, right } = mapRange(paragraph.inlines, from, to, (inline) => {
		if (inlineLength(inline) === 0) return inline;
		if (!canTrackChange(inline)) {
			mark = null;
			return inline;
		}
		if (inline.change?.kind === 'insertion') return null;
		if (inline.change?.kind === 'deletion') return inline;
		if (!mark) marks.push((mark = deletionMark(track)));
		return { ...inline, change: mark };
	});
	// A deletion next to one by the same author joins it, so a run of Backspace
	// presses reads as one change.
	const joins = (inline: Inline | undefined) =>
		inline?.change?.kind === 'deletion' && inline.change.author === track.author ? inline.change : undefined;
	const replace = new Map<ChangeMark, ChangeMark>();
	const before = joins(left[left.length - 1]);
	const after = joins(right[0]);
	if (marks.length && before) replace.set(marks[0], before);
	if (marks.length && after && !replace.has(marks[marks.length - 1])) replace.set(marks[marks.length - 1], after);
	if (replace.size) {
		for (let index = 0; index < middle.length; index += 1) {
			const change = middle[index].change;
			const joined = change && replace.get(change);
			if (joined) middle[index] = { ...middle[index], change: joined };
		}
	}
	return withParagraph(paragraph, [...left, ...middle, ...right]);
}

/** Deletes a resolved range; returns the new blocks and the caret. */
function deleteResolved(
	blocks: BlockNode[],
	resolved: Resolved,
	track: TrackOptions | null | undefined
): { blocks: BlockNode[]; caret: Position } {
	const { start, end } = resolved;
	const caret = { blockId: start.ref.paragraph.id, offset: start.offset };
	if (resolved.collapsed) return { blocks, caret };
	if (start.ref === end.ref) {
		const paragraph = deleteInParagraph(start.ref.paragraph, start.offset, end.offset, track);
		return { blocks: replaceBlock(blocks, start.ref.path, [paragraph]), caret };
	}
	const startContainer = start.ref.path.slice(0, -1).join('.');
	const endContainer = end.ref.path.slice(0, -1).join('.');
	if (!track && startContainer === endContainer) {
		// Same container: join the start of the first paragraph with the end of
		// the last, dropping whatever lies between (tables included).
		// Invisible markers in the removed range (bookmarks, comment ranges,
		// field characters) move into the joined paragraph.
		const [head, rest] = splitInlines(start.ref.paragraph.inlines, start.offset);
		const [removed, tail] = splitInlines(end.ref.paragraph.inlines, end.offset);
		const between = resolved.refs.slice(start.ref.index + 1, end.ref.index).flatMap((ref) => ref.paragraph.inlines);
		const markers = [...rest, ...between, ...removed].filter((inline) => inlineLength(inline) === 0);
		const before = resolved.refs.slice(start.ref.index, end.ref.index + 1).flatMap((ref) => ref.paragraph.inlines);
		const merged = withParagraph(start.ref.paragraph, dropEmptiedFields(before, [...head, ...markers, ...tail]));
		const from = start.ref.path[start.ref.path.length - 1];
		const to = end.ref.path[end.ref.path.length - 1];
		const next = updateContainer(blocks, start.ref.path.slice(0, -1), (list) => {
			list.splice(from, to - from + 1, merged);
			return list;
		});
		return { blocks: next, caret };
	}
	// Across containers, or tracked: clear each paragraph's part. Tracked, the
	// paragraph marks inside the range are deleted too (an inserted one goes at
	// once), so accepting the deletion joins the paragraphs.
	let next = blocks;
	const join = new Set<string>();
	const parts = rangeParts(resolved);
	parts.forEach((part, index) => {
		let paragraph = deleteInParagraph(part.ref.paragraph, part.from, part.to, track);
		if (track && index < parts.length - 1 && siblingParagraph(blocks, part.ref, 1)) {
			if (paragraph.mark?.kind === 'insertion') join.add(paragraph.id);
			else if (!paragraph.mark) paragraph = { ...paragraph, mark: deletionMark(track) };
		}
		if (paragraph !== part.ref.paragraph) next = replaceBlock(next, part.ref.path, [paragraph]);
	});
	return { blocks: join.size ? joinMarked(next, join) : next, caret };
}

/** Deletes the selected range, if any. */
export function deleteSelection(state: EditorState, options: CommandOptions = {}): EditorState {
	const resolved = resolve(state);
	if (!resolved || resolved.collapsed) return state;
	const { blocks, caret } = deleteResolved(state.blocks, resolved, options.track);
	return { blocks, selection: caretAt(caret.blockId, caret.offset) };
}

function wordStart(text: string, offset: number): number {
	let index = offset;
	while (index > 0 && /\s/.test(text[index - 1])) index -= 1;
	while (index > 0 && !/\s/.test(text[index - 1])) index -= 1;
	return index;
}

function wordEnd(text: string, offset: number): number {
	let index = offset;
	while (index < text.length && /\s/.test(text[index])) index += 1;
	while (index < text.length && !/\s/.test(text[index])) index += 1;
	return index;
}

function siblingParagraph(blocks: readonly BlockNode[], ref: ParagraphRef, step: -1 | 1): ParagraphRef | null {
	const path = [...ref.path];
	path[path.length - 1] += step;
	const block = getBlock(blocks, path);
	return block?.type === 'paragraph' ? { paragraph: block, path, index: ref.index + step } : null;
}

/** Backspace: deletes the selection, or the character (or word) before the caret. */
export function deleteBackward(
	state: EditorState,
	options: CommandOptions = {},
	unit: 'character' | 'word' = 'character'
): EditorState {
	const resolved = resolve(state);
	if (!resolved) return state;
	if (!resolved.collapsed) {
		return deleteSelection(state, options);
	}
	const { ref } = resolved.start;
	const paragraph = ref.paragraph;
	let offset = resolved.start.offset;
	if (options.track) while (offset > 0 && isDeletedAt(paragraph, offset - 1)) offset -= 1;
	if (offset === 0) {
		if (paragraph.props.list) {
			const { list: _list, ...props } = paragraph.props;
			return {
				blocks: replaceBlock(state.blocks, ref.path, [{ ...paragraph, props }]),
				selection: caretAt(paragraph.id, 0)
			};
		}
		const previous = siblingParagraph(state.blocks, ref, -1);
		if (!previous) return state;
		const previousLength = paragraphLength(previous.paragraph);
		// Tracked, Backspace deletes the paragraph mark before the caret; one
		// inserted while tracking (a tracked Enter) is removed at once.
		const mark = previous.paragraph.mark;
		if (options.track && mark?.kind !== 'insertion') {
			const blocks = mark
				? state.blocks
				: replaceBlock(state.blocks, previous.path, [{ ...previous.paragraph, mark: deletionMark(options.track) }]);
			return { blocks, selection: caretAt(previous.paragraph.id, previousLength) };
		}
		const merged = joinParagraphs(previous.paragraph, paragraph);
		const index = previous.path[previous.path.length - 1];
		const blocks = updateContainer(state.blocks, previous.path.slice(0, -1), (list) => {
			list.splice(index, 2, merged);
			return list;
		});
		return { blocks, selection: caretAt(previous.paragraph.id, previousLength) };
	}
	const text = paragraphText(paragraph);
	let from = unit === 'word' ? wordStart(text, offset) : offset - 1;
	if (unit === 'character' && from > 0 && /[\uDC00-\uDFFF]/.test(text[from]) && /[\uD800-\uDBFF]/.test(text[from - 1])) {
		from -= 1;
	}
	const next = deleteInParagraph(paragraph, from, offset, options.track);
	return { blocks: replaceBlock(state.blocks, ref.path, [next]), selection: caretAt(paragraph.id, from) };
}

/** Delete: deletes the selection, or the character (or word) after the caret. */
export function deleteForward(
	state: EditorState,
	options: CommandOptions = {},
	unit: 'character' | 'word' = 'character'
): EditorState {
	const resolved = resolve(state);
	if (!resolved) return state;
	if (!resolved.collapsed) return deleteSelection(state, options);
	const { ref } = resolved.start;
	const paragraph = ref.paragraph;
	const length = paragraphLength(paragraph);
	let offset = resolved.start.offset;
	if (options.track) while (offset < length && isDeletedAt(paragraph, offset)) offset += 1;
	if (offset >= length) {
		const following = siblingParagraph(state.blocks, ref, 1);
		if (!following) return { ...state, selection: caretAt(paragraph.id, offset) };
		if (options.track && paragraph.mark?.kind !== 'insertion') {
			const blocks = paragraph.mark
				? state.blocks
				: replaceBlock(state.blocks, ref.path, [{ ...paragraph, mark: deletionMark(options.track) }]);
			return { blocks, selection: caretAt(following.paragraph.id, 0) };
		}
		const merged = joinParagraphs(paragraph, following.paragraph);
		const index = ref.path[ref.path.length - 1];
		const blocks = updateContainer(state.blocks, ref.path.slice(0, -1), (list) => {
			list.splice(index, 2, merged);
			return list;
		});
		return { blocks, selection: caretAt(paragraph.id, offset) };
	}
	const text = paragraphText(paragraph);
	let to = unit === 'word' ? wordEnd(text, offset) : offset + 1;
	if (unit === 'character' && /[\uD800-\uDBFF]/.test(text[offset] ?? '') && to < length) to += 1;
	const next = deleteInParagraph(paragraph, offset, to, options.track);
	return {
		blocks: replaceBlock(state.blocks, ref.path, [next]),
		selection: caretAt(paragraph.id, options.track ? to : offset)
	};
}

// ---------------------------------------------------------------------------
// Inserting

function insertionMark(
	track: TrackOptions,
	before: Inline | undefined,
	after: Inline | undefined
): ChangeMark {
	for (const neighbour of [before, after]) {
		const change = neighbour?.change;
		if (change?.kind === 'insertion' && change.author === track.author) return change;
	}
	return { kind: 'insertion', id: track.nextId(), author: track.author, date: track.date };
}

/** Inserts inline content at an offset of a paragraph. */
function insertAt(
	paragraph: ParagraphNode,
	offset: number,
	build: (around: { before?: Inline; after?: Inline }) => Inline
): ParagraphNode {
	const [left, right] = splitInlines(paragraph.inlines, offset);
	const around = neighbours(paragraph.inlines, offset);
	return withParagraph(paragraph, [...left, build(around), ...right]);
}

/**
 * Types text at the selection (replacing a range). "\n" becomes a line break
 * inside the paragraph; use pasteText for multi-paragraph text.
 */
export function insertText(state: EditorState, input: string, options: CommandOptions = {}): EditorState {
	// Word's plain-text clipboard writes line breaks as \v; XML-illegal characters would break the export.
	const text = stripXmlIllegal(input).replace(/\v/g, '\n');
	if (!text) return state;
	const cleared = deleteSelection(state, options);
	const resolved = resolve(cleared);
	if (!resolved) return state;
	const { ref, offset } = resolved.start;
	const paragraph = insertAt(ref.paragraph, offset, ({ before, after }) => {
		const template =
			before?.type === 'text' ? before : after?.type === 'text' ? after : undefined;
		const style = applyPatch(template ? template.style : {}, options.storedStyle ?? {});
		const link = before?.link && after?.link && before.link.key === after.link.key ? before.link : undefined;
		const change = options.track ? insertionMark(options.track, before, after) : undefined;
		return {
			type: 'text',
			text,
			style,
			...(template?.rPr ? { rPr: template.rPr, baseStyle: template.baseStyle } : {}),
			...(link ? { link } : {}),
			...(change ? { change } : {})
		};
	});
	return {
		blocks: replaceBlock(cleared.blocks, ref.path, [paragraph]),
		selection: caretAt(paragraph.id, offset + text.length)
	};
}

/** Shift+Enter: a line break (w:br) inside the paragraph. */
export function insertLineBreak(state: EditorState, options: CommandOptions = {}): EditorState {
	return insertText(state, '\n', options);
}

/** A copy of a w:pPr without its section break (which belongs to the last part of a split). */
function withoutSectionBreak(pPr: Element | undefined): Element | undefined {
	if (!pPr) return pPr;
	const sectPr = Array.from(pPr.children).find(
		(child) => child.localName === 'sectPr' && child.namespaceURI === W_NS
	);
	if (!sectPr) return pPr;
	const copy = pPr.cloneNode(true) as Element;
	for (const child of Array.from(copy.children)) {
		if (child.localName === 'sectPr' && child.namespaceURI === W_NS) child.remove();
	}
	return copy;
}

/** Enter: splits the paragraph at the caret (an empty list item leaves the list). */
export function insertParagraphBreak(state: EditorState, options: CommandOptions = {}): EditorState {
	const cleared = deleteSelection(state, options);
	const resolved = resolve(cleared);
	if (!resolved) return state;
	const { ref, offset } = resolved.start;
	const paragraph = ref.paragraph;
	const length = paragraphLength(paragraph);
	if (paragraph.props.list && length === 0) {
		const { list: _list, ...props } = paragraph.props;
		return {
			blocks: replaceBlock(cleared.blocks, ref.path, [{ ...paragraph, props }]),
			selection: caretAt(paragraph.id, 0)
		};
	}
	const [left, right] = splitInlines(paragraph.inlines, offset);
	// The new paragraph mark ends the first part; the original one (and any
	// tracked change on it) ends the second. Tracked, the new mark is an insertion.
	const { before, after } = neighbours(paragraph.inlines, offset);
	const mark = options.track ? insertionMark(options.track, before, after) : undefined;
	const first: ParagraphNode = {
		...withoutMark(paragraph),
		inlines: normalizeInlines(left),
		...(paragraph.pPr ? { pPr: withoutSectionBreak(paragraph.pPr) } : {}),
		...(mark ? { mark } : {})
	};
	const props = { ...paragraph.props };
	if (offset >= length && props.styleId && options.headingStyleIds?.has(props.styleId)) delete props.styleId;
	const second: ParagraphNode = {
		type: 'paragraph',
		id: createId('p'),
		props,
		...(paragraph.pPr ? { pPr: paragraph.pPr, baseProps: paragraph.baseProps } : {}),
		inlines: normalizeInlines(right),
		...(paragraph.mark ? { mark: paragraph.mark } : {})
	};
	return {
		blocks: replaceBlock(cleared.blocks, ref.path, [first, second]),
		selection: caretAt(second.id, 0)
	};
}

/** Pastes plain text: one paragraph per line. */
export function pasteText(state: EditorState, text: string, options: CommandOptions = {}): EditorState {
	const lines = text.replace(/\r\n?/g, '\n').split('\n');
	let next = insertText(deleteSelection(state, options), lines[0], options);
	for (const line of lines.slice(1)) {
		next = insertText(insertParagraphBreak(next, options), line, options);
	}
	return next;
}

/** Inserts an image at the caret, as one atomic character. */
export function insertImage(state: EditorState, image: ImageData, options: CommandOptions = {}): EditorState {
	const cleared = deleteSelection(state, options);
	const resolved = resolve(cleared);
	if (!resolved) return state;
	const { ref, offset } = resolved.start;
	const paragraph = insertAt(ref.paragraph, offset, ({ before, after }) => {
		const change = options.track ? insertionMark(options.track, before, after) : undefined;
		const inline: ImageInline = { type: 'image', image, style: {}, ...(change ? { change } : {}) };
		return inline;
	});
	return {
		blocks: replaceBlock(cleared.blocks, ref.path, [paragraph]),
		selection: caretAt(paragraph.id, offset + 1)
	};
}

/** Changes the displayed size of an image (by ImageData.key). */
export function resizeImage(state: EditorState, key: string, widthEmu: number, heightEmu: number): EditorState {
	let blocks = state.blocks;
	for (const ref of listParagraphs(state.blocks)) {
		if (!ref.paragraph.inlines.some((inline) => inline.type === 'image' && inline.image.key === key)) continue;
		const inlines = ref.paragraph.inlines.map((inline) =>
			inline.type === 'image' && inline.image.key === key
				? { ...inline, image: { ...inline.image, widthEmu: Math.round(widthEmu), heightEmu: Math.round(heightEmu) } }
				: inline
		);
		blocks = replaceBlock(blocks, ref.path, [{ ...ref.paragraph, inlines }]);
	}
	return blocks === state.blocks ? state : { ...state, blocks };
}

// ---------------------------------------------------------------------------
// Run formatting

function selectedInlines(state: EditorState): { inline: Inline; paragraph: ParagraphNode }[] {
	const resolved = resolve(state);
	if (!resolved) return [];
	const out: { inline: Inline; paragraph: ParagraphNode }[] = [];
	if (resolved.collapsed) {
		const { before, after } = neighbours(resolved.start.ref.paragraph.inlines, resolved.start.offset);
		const inline = before ?? after;
		if (inline) out.push({ inline, paragraph: resolved.start.ref.paragraph });
		return out;
	}
	for (const part of rangeParts(resolved)) {
		const { middle } = mapRange(part.ref.paragraph.inlines, part.from, part.to, (inline) => inline);
		for (const inline of middle) {
			if (inlineLength(inline) > 0) out.push({ inline, paragraph: part.ref.paragraph });
		}
	}
	return out;
}

/** What the toolbar shows for the selection. */
export function getSelectionRunStyle(
	state: EditorState,
	baseStyle?: (paragraph: ParagraphNode) => RunStyle
): SelectionRunStyle {
	const entries = selectedInlines(state).filter(({ inline }) => inline.type === 'text');
	const effective = entries.map(({ inline, paragraph }) => ({
		...(baseStyle?.(paragraph) ?? {}),
		...inline.style
	}));
	if (effective.length === 0) {
		const resolved = resolve(state);
		const base = resolved ? (baseStyle?.(resolved.start.ref.paragraph) ?? {}) : {};
		effective.push(base);
	}
	const flag = (key: RunFlag) => effective.every((style) => style[key] === true);
	const common = <K extends 'fontFamily' | 'fontSizePt' | 'color' | 'highlight' | 'verticalAlign'>(key: K) => {
		const value = effective[0][key];
		return effective.every((style) => style[key] === value) ? value : undefined;
	};
	const result: SelectionRunStyle = {
		bold: flag('bold'),
		italic: flag('italic'),
		underline: flag('underline'),
		strike: flag('strike')
	};
	for (const key of ['fontFamily', 'fontSizePt', 'color', 'highlight', 'verticalAlign'] as const) {
		const value = common(key);
		if (value !== undefined) (result as unknown as Record<string, unknown>)[key] = value;
	}
	return result;
}

/** Restyles the selected text (not images or atoms); a collapsed caret changes nothing. */
function restyle(state: EditorState, update: (style: RunStyle, paragraph: ParagraphNode) => RunStyle): EditorState {
	const resolved = resolve(state);
	if (!resolved || resolved.collapsed) return state;
	let blocks = state.blocks;
	for (const part of rangeParts(resolved)) {
		const { left, middle, right } = mapRange(part.ref.paragraph.inlines, part.from, part.to, (inline) =>
			inline.type === 'text' ? { ...inline, style: update(inline.style, part.ref.paragraph) } : inline
		);
		blocks = replaceBlock(blocks, part.ref.path, [withParagraph(part.ref.paragraph, [...left, ...middle, ...right])]);
	}
	return { ...state, blocks };
}

/** Bold, italic, underline or strikethrough on or off for the selection. */
export function toggleRunFlag(state: EditorState, flag: RunFlag, options: CommandOptions = {}): EditorState {
	const turnOn = !getSelectionRunStyle(state, options.baseStyle)[flag];
	return restyle(state, (style, paragraph) => {
		const inherited = options.baseStyle?.(paragraph)[flag] ?? false;
		const next = { ...style };
		if (turnOn === inherited) delete next[flag];
		else next[flag] = turnOn;
		return next;
	});
}

/** Superscript or subscript on, or off when the whole selection already has it. */
export function toggleVerticalAlign(state: EditorState, value: 'superscript' | 'subscript'): EditorState {
	const allSet = getSelectionRunStyle(state).verticalAlign === value;
	return restyle(state, (style) => {
		const next = { ...style };
		if (allSet) delete next.verticalAlign;
		else next.verticalAlign = value;
		return next;
	});
}

/** Sets or clears run properties (font family, size, color, highlight, ...) on the selection. */
export function setRunStyle(state: EditorState, patch: StylePatch): EditorState {
	return restyle(state, (style) => applyPatch(style, patch));
}

// ---------------------------------------------------------------------------
// Links

const LINK_SCHEMES = /^(https?:|mailto:|tel:)/i;

/** A link target the editor writes: http(s), mailto or tel; bare hosts get https://. */
export function normalizeLinkHref(href: string): string | undefined {
	const value = href.trim();
	if (!value) return undefined;
	if (LINK_SCHEMES.test(value)) return value;
	// Any other scheme (javascript:, data:, file:, ...) is refused.
	if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return undefined;
	return `https://${value}`;
}

/** The link the caret touches, or the one the whole selection shares. */
function linkAtSelection(state: EditorState): LinkMark | undefined {
	const entries = selectedInlines(state);
	const first = entries[0]?.inline.link;
	return first && entries.every(({ inline }) => inline.link?.key === first.key) ? first : undefined;
}

/** Address of the link under the selection, for the link editor. */
export function getSelectedLink(state: EditorState): string | undefined {
	return linkAtSelection(state)?.href;
}

/**
 * Upstream's setLink: links the selected text, or with a collapsed caret
 * edits the link it touches (or inserts the address as linked text). An
 * undefined href removes the link. Unsafe addresses change nothing.
 */
export function setLink(state: EditorState, href: string | undefined, options: CommandOptions = {}): EditorState {
	const target = href === undefined ? undefined : normalizeLinkHref(href);
	if (href !== undefined && !target) return state;
	const resolved = resolve(state);
	if (!resolved) return state;
	// A new mark has no source element, so the exporter writes a fresh w:hyperlink.
	const mark: LinkMark | undefined = target ? { key: createId('lnk'), href: target } : undefined;
	const relink = (inline: Inline): Inline => {
		const { link: _link, ...rest } = inline;
		return (mark ? { ...rest, link: mark } : rest) as Inline;
	};
	const { ref, offset } = resolved.start;
	if (resolved.collapsed) {
		const current = linkAtSelection(state);
		if (current) {
			const inlines = ref.paragraph.inlines.map((inline) => (inline.link?.key === current.key ? relink(inline) : inline));
			return { ...state, blocks: replaceBlock(state.blocks, ref.path, [withParagraph(ref.paragraph, inlines)]) };
		}
		if (!target) return state;
		const inserted = insertText(state, target, options);
		const id = ref.paragraph.id;
		return { ...setLink({ ...inserted, selection: rangeOf(id, offset, id, offset + target.length) }, target), selection: inserted.selection };
	}
	let blocks = state.blocks;
	for (const part of rangeParts(resolved)) {
		const { left, middle, right } = mapRange(part.ref.paragraph.inlines, part.from, part.to, relink);
		blocks = replaceBlock(blocks, part.ref.path, [withParagraph(part.ref.paragraph, [...left, ...middle, ...right])]);
	}
	return { ...state, blocks };
}

// ---------------------------------------------------------------------------
// Paragraph formatting

function selectedParagraphRefs(state: EditorState): ParagraphRef[] {
	const resolved = resolve(state);
	if (!resolved) return [];
	return resolved.refs.slice(resolved.start.ref.index, resolved.end.ref.index + 1);
}

function updateParagraphProps(state: EditorState, update: (props: ParagraphProps) => ParagraphProps): EditorState {
	let blocks = state.blocks;
	for (const ref of selectedParagraphRefs(state)) {
		blocks = replaceBlock(blocks, ref.path, [{ ...ref.paragraph, props: update({ ...ref.paragraph.props }) }]);
	}
	return blocks === state.blocks ? state : { ...state, blocks };
}

/** Applies a paragraph style; undefined returns to the default style. */
export function setParagraphStyle(state: EditorState, styleId: string | undefined): EditorState {
	return updateParagraphProps(state, (props) => {
		if (styleId) props.styleId = styleId;
		else delete props.styleId;
		return props;
	});
}

export function setAlignment(state: EditorState, align: Alignment): EditorState {
	return updateParagraphProps(state, (props) => {
		if (align === 'left') delete props.align;
		else props.align = align;
		return props;
	});
}

export function setLineSpacing(state: EditorState, multiple: number): EditorState {
	return updateParagraphProps(state, (props) => ({ ...props, lineSpacing: multiple }));
}

/**
 * Bulleted or numbered list on, or off when every selected paragraph already is one.
 * Bullets use `bulletNumId`. A numbered list continues the numbered paragraph
 * right above (same paragraph style), else starts a list of its own that counts
 * from 1, unless `numberNumId` names the list to join.
 */
export function toggleList(
	state: EditorState,
	kind: ListProps['kind'],
	numbering: { bulletNumId?: string; numberNumId?: string } = {}
): EditorState {
	const refs = selectedParagraphRefs(state);
	const allSet = refs.length > 0 && refs.every((ref) => ref.paragraph.props.list?.kind === kind);
	const numId = kind === 'bullet' ? numbering.bulletNumId : numbering.numberNumId;
	let identity: Pick<ListProps, 'numId' | 'listKey'> = numId ? { numId } : {};
	if (kind === 'number' && !numId && !allSet && refs.length > 0) {
		const first = refs[0];
		const above = siblingParagraph(state.blocks, first, -1)?.paragraph;
		const continued =
			above?.props.list?.kind === 'number' && above.props.styleId === first.paragraph.props.styleId
				? above.props.list
				: undefined;
		identity = continued
			? {
					...(continued.numId ? { numId: continued.numId } : {}),
					...(continued.listKey ? { listKey: continued.listKey } : {})
				}
			: { listKey: createId('list') };
	}
	return updateParagraphProps(state, (props) => {
		if (allSet) {
			delete props.list;
		} else {
			props.list = { kind, ...identity, ilvl: props.list?.ilvl ?? 0 };
		}
		return props;
	});
}

// ---------------------------------------------------------------------------
// Tables

export interface TableContext {
	tablePath: number[];
	table: TableNode;
	rowIndex: number;
	cellIndex: number;
	/** Grid column where the caret's cell starts. */
	column: number;
}

/** The innermost table around the caret, if any. */
export function tableContext(state: EditorState): TableContext | null {
	if (!state.selection) return null;
	const ref = findParagraph(state.blocks, state.selection.focus.blockId);
	if (!ref || ref.path.length < 4) return null;
	const path = ref.path;
	const tablePath = path.slice(0, -3);
	const table = getBlock(state.blocks, tablePath);
	if (table?.type !== 'table') return null;
	const rowIndex = path[path.length - 3];
	const cellIndex = path[path.length - 2];
	const cells = table.rows[rowIndex]?.cells ?? [];
	const column = cells.slice(0, cellIndex).reduce((sum, cell) => sum + cell.gridSpan, 0);
	return { tablePath, table, rowIndex, cellIndex, column };
}

function newCell(like: TableCell | undefined, gridSpan = 1): TableCell {
	return {
		id: createId('c'),
		...(like?.tcPr ? { tcPr: like.tcPr } : {}),
		gridSpan,
		blocks: [emptyParagraphLike(like?.blocks[0])]
	};
}

function firstParagraphId(blocks: readonly BlockNode[]): string | undefined {
	return listParagraphs(blocks)[0]?.paragraph.id;
}

/** Inserts a rows x cols table after the caret's paragraph and puts the caret in its first cell. */
export function insertTable(
	state: EditorState,
	rows: number,
	cols: number,
	options: { widthTwips?: number } = {}
): EditorState {
	const width = Math.floor((options.widthTwips ?? 9360) / cols);
	const table: TableNode = {
		type: 'table',
		id: createId('t'),
		grid: Array.from({ length: cols }, () => width),
		rows: Array.from({ length: rows }, () => ({
			id: createId('r'),
			cells: Array.from({ length: cols }, () => newCell(undefined))
		}))
	};
	const resolved = resolve(state);
	const ref = resolved?.end.ref;
	const containerPath = ref ? ref.path.slice(0, -1) : [];
	const index = ref ? ref.path[ref.path.length - 1] : state.blocks.length - 1;
	const blocks = updateContainer(state.blocks, containerPath, (list) => {
		const following = list[index + 1];
		const insert: BlockNode[] = [table];
		if (following?.type !== 'paragraph') insert.push(createParagraph());
		list.splice(index + 1, 0, ...insert);
		return list;
	});
	const caret = firstParagraphId(table.rows[0].cells[0].blocks);
	return { blocks, selection: caret ? caretAt(caret, 0) : state.selection };
}

function replaceTable(state: EditorState, context: TableContext, table: TableNode | null, caretId?: string): EditorState {
	if (!table) return deleteTable(state);
	const blocks = replaceBlock(state.blocks, context.tablePath, [table]);
	const keep = state.selection && findParagraph(blocks, state.selection.focus.blockId);
	return {
		blocks,
		selection: keep ? state.selection : caretId ? caretAt(caretId, 0) : clampSelection(blocks, state.selection)
	};
}

/** Copy of a row's w:trPr without the repeat-header flag. */
function rowPropertiesLike(row: TableRow): Element | undefined {
	if (!row.trPr) return undefined;
	const copy = row.trPr.cloneNode(true) as Element;
	for (const child of Array.from(copy.children)) {
		if (child.localName === 'tblHeader' && child.namespaceURI === W_NS) child.remove();
	}
	return copy;
}

/** The cell of a row that starts at grid column `column`, if any. */
function cellStartingAt(row: TableRow | undefined, column: number): TableCell | undefined {
	let start = 0;
	for (const cell of row?.cells ?? []) {
		if (start === column) return cell;
		if (start > column) return undefined;
		start += cell.gridSpan;
	}
	return undefined;
}

/**
 * Repairs vertical merges after rows were removed: a "continue" with nothing
 * above to continue starts the merge instead, and a merge start with nothing
 * continuing it below is a plain cell.
 */
function repairVerticalMerges(rows: TableRow[]): TableRow[] {
	const out = [...rows];
	for (let r = 0; r < out.length; r += 1) {
		let start = 0;
		let changed = false;
		const cells = out[r].cells.map((cell): TableCell => {
			const column = start;
			start += cell.gridSpan;
			if (!cell.vMerge) return cell;
			const above = cell.vMerge === 'continue' ? cellStartingAt(out[r - 1], column) : undefined;
			if (above?.vMerge) return cell;
			const continued = cellStartingAt(out[r + 1], column)?.vMerge === 'continue';
			const vMerge = continued ? ('restart' as const) : undefined;
			if (vMerge === cell.vMerge) return cell;
			changed = true;
			const { vMerge: _vMerge, ...rest } = cell;
			return vMerge ? { ...rest, vMerge } : rest;
		});
		if (changed) out[r] = { ...out[r], cells };
	}
	return out;
}

export function insertTableRow(state: EditorState, where: 'above' | 'below'): EditorState {
	const context = tableContext(state);
	if (!context) return state;
	const like = context.table.rows[context.rowIndex];
	const trPr = rowPropertiesLike(like);
	// A row inserted inside a vertical merge continues it: the cell below the
	// new row at the same column must continue a merge.
	const belowRow = context.table.rows[where === 'above' ? context.rowIndex : context.rowIndex + 1];
	let column = 0;
	const row: TableRow = {
		id: createId('r'),
		...(trPr ? { trPr } : {}),
		cells: like.cells.map((cell) => {
			const created = newCell(cell, cell.gridSpan);
			const inside = cell.vMerge && cellStartingAt(belowRow, column)?.vMerge === 'continue';
			column += cell.gridSpan;
			return inside ? { ...created, vMerge: 'continue' as const } : created;
		})
	};
	const rows = [...context.table.rows];
	rows.splice(where === 'above' ? context.rowIndex : context.rowIndex + 1, 0, row);
	return replaceTable(state, context, { ...context.table, rows });
}

export function deleteTableRow(state: EditorState): EditorState {
	const context = tableContext(state);
	if (!context) return state;
	const rows = repairVerticalMerges(context.table.rows.filter((_, index) => index !== context.rowIndex));
	if (rows.length === 0) return deleteTable(state);
	const target = rows[Math.min(context.rowIndex, rows.length - 1)];
	const cell = target.cells[Math.min(context.cellIndex, target.cells.length - 1)];
	return replaceTable(state, context, { ...context.table, rows }, firstParagraphId(cell.blocks));
}

export function insertTableColumn(state: EditorState, side: 'left' | 'right'): EditorState {
	const context = tableContext(state);
	if (!context) return state;
	const current = context.table.rows[context.rowIndex].cells[context.cellIndex];
	const at = side === 'left' ? context.column : context.column + current.gridSpan;
	const rows = context.table.rows.map((row) => {
		const cells: TableCell[] = [];
		let start = 0;
		let inserted = false;
		for (const cell of row.cells) {
			if (!inserted && start < at && at < start + cell.gridSpan) {
				cells.push({ ...cell, gridSpan: cell.gridSpan + 1 });
				inserted = true;
			} else {
				if (!inserted && start >= at) {
					cells.push(newCell(cell));
					inserted = true;
				}
				cells.push(cell);
			}
			start += cell.gridSpan;
		}
		if (!inserted) cells.push(newCell(row.cells[row.cells.length - 1]));
		return { ...row, cells };
	});
	const grid = [...context.table.grid];
	grid.splice(at, 0, grid[at - 1] ?? grid[at] ?? 1440);
	return replaceTable(state, context, { ...context.table, grid, rows });
}

export function deleteTableColumn(state: EditorState): EditorState {
	const context = tableContext(state);
	if (!context) return state;
	const at = context.column;
	const rows = context.table.rows
		.map((row) => {
			const cells: TableCell[] = [];
			let start = 0;
			for (const cell of row.cells) {
				const covers = start <= at && at < start + cell.gridSpan;
				if (!covers) cells.push(cell);
				else if (cell.gridSpan > 1) cells.push({ ...cell, gridSpan: cell.gridSpan - 1 });
				start += cell.gridSpan;
			}
			return { ...row, cells };
		})
		.filter((row) => row.cells.length > 0);
	const grid = context.table.grid.filter((_, index) => index !== at);
	if (rows.length === 0 || grid.length === 0) return deleteTable(state);
	const row = rows[Math.min(context.rowIndex, rows.length - 1)];
	const cell = row.cells[Math.min(context.cellIndex, row.cells.length - 1)];
	return replaceTable(state, context, { ...context.table, grid, rows }, firstParagraphId(cell.blocks));
}

/** Removes the table around the caret; the caret goes to the paragraph after (or before) it. */
export function deleteTable(state: EditorState): EditorState {
	const context = tableContext(state);
	if (!context) return state;
	const containerPath = context.tablePath.slice(0, -1);
	const index = context.tablePath[context.tablePath.length - 1];
	let caret: string | undefined;
	const blocks = updateContainer(state.blocks, containerPath, (list) => {
		list.splice(index, 1);
		if (list.length === 0) list.push(createParagraph());
		const near = list[index] ?? list[index - 1];
		caret = near?.type === 'paragraph' ? near.id : firstParagraphId(list);
		return list;
	});
	return { blocks, selection: caret ? caretAt(caret, 0) : null };
}

// ---------------------------------------------------------------------------
// Tracked changes

/** Changes in document order, grouped by w:id (shape shared with the DOCX viewer). */
export function listChanges(blocks: readonly BlockNode[]): DocxTrackedChange[] {
	const byId = new Map<string, DocxTrackedChange>();
	for (const ref of listParagraphs(blocks)) {
		// A tracked paragraph mark (null here) reads as a pilcrow after the paragraph's text.
		const items: (Inline | null)[] = ref.paragraph.mark ? [...ref.paragraph.inlines, null] : ref.paragraph.inlines;
		for (const inline of items) {
			const change = inline ? inline.change : ref.paragraph.mark;
			if (!change) continue;
			const key = `${change.kind}:${change.id}`;
			let entry = byId.get(key);
			if (!entry) {
				entry = {
					id: change.id,
					kind: change.kind,
					author: change.author,
					...(change.date ? { date: change.date } : {}),
					text: '',
					order: byId.size
				};
				byId.set(key, entry);
			}
			if (!inline) entry.text += '¶';
			else if (inline.type === 'text') entry.text += inline.text;
			else if (inline.type === 'image') entry.text += ' [image] ';
		}
	}
	return [...byId.values()].map((entry) => ({ ...entry, text: entry.text.replace(/\s+/g, ' ').trim() }));
}

function resolveChanges(state: EditorState, accept: boolean, id?: string): EditorState {
	let blocks = state.blocks;
	const selected = (change: ChangeMark | undefined) => !!change && (id === undefined || change.id === id);
	// Paragraphs whose mark goes away: they join the paragraph after them.
	const join = new Set<string>();
	for (const ref of listParagraphs(state.blocks)) {
		const { mark } = ref.paragraph;
		const markMatches = selected(mark);
		const matches = markMatches || ref.paragraph.inlines.some((inline) => selected(inline.change));
		if (!matches) continue;
		const inlines: Inline[] = [];
		for (const inline of ref.paragraph.inlines) {
			const change = inline.change;
			if (!change || (id !== undefined && change.id !== id)) {
				inlines.push(inline);
				continue;
			}
			const keep = accept ? change.kind === 'insertion' : change.kind === 'deletion';
			if (keep) {
				const { change: _change, ...rest } = inline;
				inlines.push(rest as Inline);
			}
		}
		let paragraph = withParagraph(ref.paragraph, inlines);
		if (markMatches) {
			const keep = accept ? mark!.kind === 'insertion' : mark!.kind === 'deletion';
			if (keep) paragraph = withoutMark(paragraph);
			else join.add(paragraph.id);
		}
		blocks = replaceBlock(blocks, ref.path, [paragraph]);
	}
	if (join.size) blocks = joinMarked(blocks, join);
	if (blocks === state.blocks) return state;
	return { blocks, selection: clampSelection(blocks, state.selection) };
}

export function acceptChange(state: EditorState, id: string): EditorState {
	return resolveChanges(state, true, id);
}

export function rejectChange(state: EditorState, id: string): EditorState {
	return resolveChanges(state, false, id);
}

export function acceptAllChanges(state: EditorState): EditorState {
	return resolveChanges(state, true);
}

export function rejectAllChanges(state: EditorState): EditorState {
	return resolveChanges(state, false);
}

// ---------------------------------------------------------------------------
// Comments

/** A comment with the text it is anchored to in the current document. */
export interface CommentEntry extends DocxEditorComment {
	/** Text between commentRangeStart and commentRangeEnd; empty for a point comment. */
	anchorText: string;
	/** The anchored range, for selecting it; absent when the anchor was deleted. */
	range?: EditorSelection;
}

/** Comments in document order of their anchors; comments whose anchor is gone come last. */
export function listComments(
	blocks: readonly BlockNode[],
	comments: readonly DocxEditorComment[]
): CommentEntry[] {
	const marker = (inline: Inline, name: string) =>
		inline.type === 'opaque' && inline.element.localName === name && inline.element.namespaceURI === W_NS
			? (wAttr(inline.element, 'id') ?? undefined)
			: undefined;
	const open = new Map<string, { start: Position; text: string }>();
	const found = new Map<string, { anchorText: string; range: EditorSelection; order: number }>();
	for (const ref of listParagraphs(blocks)) {
		let offset = 0;
		for (const entry of open.values()) if (entry.text) entry.text += ' ';
		for (const inline of ref.paragraph.inlines) {
			const here = { blockId: ref.paragraph.id, offset };
			const startId = marker(inline, 'commentRangeStart');
			const endId = marker(inline, 'commentRangeEnd') ?? marker(inline, 'commentReference');
			if (startId !== undefined && !found.has(startId)) open.set(startId, { start: here, text: '' });
			if (endId !== undefined && open.has(endId)) {
				const entry = open.get(endId)!;
				open.delete(endId);
				found.set(endId, { anchorText: entry.text.trim(), range: { anchor: entry.start, focus: here }, order: found.size });
			} else if (endId !== undefined && !found.has(endId)) {
				found.set(endId, { anchorText: '', range: { anchor: here, focus: here }, order: found.size });
			}
			if (inline.type === 'text') for (const entry of open.values()) entry.text += inline.text;
			offset += inlineLength(inline);
		}
	}
	const rank = (id: string) => found.get(id)?.order ?? Number.MAX_SAFE_INTEGER;
	return comments
		.map((comment) => {
			const anchor = found.get(comment.id);
			return anchor ? { ...comment, anchorText: anchor.anchorText, range: anchor.range } : { ...comment, anchorText: '' };
		})
		.sort((a, b) => rank(a.id) - rank(b.id));
}

let markerDocument: XMLDocument | undefined;

/** A comment marker (commentRangeStart, commentRangeEnd or commentReference) for comment `id`. */
function commentMarker(name: string, level: OpaqueInline['level'], id: string): OpaqueInline {
	markerDocument ??= document.implementation.createDocument(W_NS, 'w:document', null);
	const element = markerDocument.createElementNS(W_NS, `w:${name}`);
	element.setAttributeNS(W_NS, 'w:id', id);
	return { type: 'opaque', element, level, label: '', length: 0, style: {} };
}

/** Inserts zero-length inlines at an offset of a paragraph. */
function insertMarkers(paragraph: ParagraphNode, offset: number, markers: Inline[]): ParagraphNode {
	const [left, right] = splitInlines(paragraph.inlines, offset);
	return withParagraph(paragraph, [...left, ...markers, ...right]);
}

/**
 * Anchors a new comment (w:id `id`) to the selected range, like upstream's
 * createComment: commentRangeStart and commentRangeEnd around the range and a
 * commentReference run after it. The text is unchanged. A collapsed selection
 * changes nothing.
 */
export function addComment(state: EditorState, id: string): EditorState {
	const resolved = resolve(state);
	if (!resolved || resolved.collapsed) return state;
	const { start, end } = resolved;
	const ended = insertMarkers(end.ref.paragraph, end.offset, [
		commentMarker('commentRangeEnd', 'paragraph', id),
		commentMarker('commentReference', 'run', id)
	]);
	let blocks = replaceBlock(state.blocks, end.ref.path, [ended]);
	const startSource = start.ref === end.ref ? ended : start.ref.paragraph;
	blocks = replaceBlock(blocks, start.ref.path, [
		insertMarkers(startSource, start.offset, [commentMarker('commentRangeStart', 'paragraph', id)])
	]);
	return { blocks, selection: state.selection };
}

// ---------------------------------------------------------------------------
// Borders

/** Upstream's border menu entries (DocxBorderPreset). */
export type BorderPreset =
	| 'bottom'
	| 'top'
	| 'left'
	| 'right'
	| 'none'
	| 'all'
	| 'outside'
	| 'inside'
	| 'inside-horizontal'
	| 'inside-vertical'
	| 'diagonal-down'
	| 'diagonal-up'
	| 'horizontal-line';

/** Paragraph borders outside tables; table and caret-cell borders inside one. */
export type BorderContext = 'paragraph' | 'table';

const PRESET_SIDES: Record<Exclude<BorderPreset, 'none' | 'all' | 'horizontal-line'>, BorderSide[]> = {
	bottom: ['bottom'],
	top: ['top'],
	left: ['left'],
	right: ['right'],
	outside: ['top', 'left', 'bottom', 'right'],
	inside: ['insideH', 'insideV'],
	'inside-horizontal': ['insideH'],
	'inside-vertical': ['insideV'],
	'diagonal-down': ['tl2br'],
	'diagonal-up': ['tr2bl']
};

const TABLE_ONLY_PRESETS = new Set<BorderPreset>([
	'inside',
	'inside-horizontal',
	'inside-vertical',
	'diagonal-down',
	'diagonal-up'
]);

export function borderContext(state: EditorState): BorderContext {
	return tableContext(state) ? 'table' : 'paragraph';
}

/** Every side a context can draw: "No Border" clears these, "All Borders" sets the non-diagonal ones. */
function contextSides(context: BorderContext): readonly BorderSide[] {
	return context === 'table' ? [...TABLE_BORDER_SIDES, ...CELL_DIAGONAL_SIDES] : PARAGRAPH_BORDER_SIDES;
}

function presetSides(preset: BorderPreset, context: BorderContext): readonly BorderSide[] {
	if (preset === 'none') return contextSides(context);
	if (preset === 'all') return context === 'table' ? TABLE_BORDER_SIDES : PARAGRAPH_BORDER_SIDES;
	if (preset === 'horizontal-line') return [];
	return PRESET_SIDES[preset];
}

/** Borders at the caret: the focus paragraph's, or the table's plus the caret cell's diagonals. */
function bordersAtCaret(state: EditorState): BorderSet {
	const context = tableContext(state);
	if (context) {
		const cell = context.table.rows[context.rowIndex].cells[context.cellIndex];
		return { ...context.table.borders, ...cell.borders };
	}
	const ref = state.selection ? findParagraph(state.blocks, state.selection.focus.blockId) : null;
	return ref?.paragraph.props.borders ?? {};
}

/** Which border menu entries are checked for the caret. */
export function activeBorderPresets(state: EditorState): Record<BorderPreset, boolean> {
	const context = borderContext(state);
	const borders = bordersAtCaret(state);
	const active = {} as Record<BorderPreset, boolean>;
	for (const preset of [...Object.keys(PRESET_SIDES), 'none', 'all', 'horizontal-line'] as BorderPreset[]) {
		const sides = presetSides(preset, context);
		if (preset === 'horizontal-line' || (context === 'paragraph' && TABLE_ONLY_PRESETS.has(preset))) {
			active[preset] = false;
		} else if (preset === 'none') {
			active[preset] = sides.every((side) => borders[side] !== true);
		} else {
			active[preset] = sides.every((side) => borders[side] === true);
		}
	}
	return active;
}

function withBorders(borders: BorderSet | undefined, patch: BorderSet): BorderSet | undefined {
	const next = { ...borders, ...patch };
	return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Applies a border menu entry. Single sides and inside lines toggle; All and
 * Outside set; None clears. Outside a table they apply to the selected
 * paragraphs; inside one, to the table, with diagonals on the caret's cell.
 * Horizontal Line inserts an empty bottom-bordered paragraph after the caret's.
 */
export function applyBorderPreset(state: EditorState, preset: BorderPreset): EditorState {
	const context = borderContext(state);
	if (context === 'paragraph' && TABLE_ONLY_PRESETS.has(preset)) return state;
	if (preset === 'horizontal-line') {
		const ref = state.selection ? findParagraph(state.blocks, state.selection.focus.blockId) : null;
		if (!ref) return state;
		const line = createParagraph('', { borders: { bottom: true } });
		return { ...state, blocks: replaceBlock(state.blocks, ref.path, [ref.paragraph, line]) };
	}
	const sides = presetSides(preset, context);
	const current = bordersAtCaret(state);
	const value =
		preset === 'none' ? false : preset === 'all' || preset === 'outside' ? true : !sides.every((side) => current[side] === true);
	const patch: BorderSet = Object.fromEntries(sides.map((side) => [side, value]));
	if (context === 'paragraph') {
		return updateParagraphProps(state, (props) => {
			const borders = withBorders(props.borders, patch);
			if (borders) props.borders = borders;
			return props;
		});
	}
	const table = tableContext(state)!;
	const tablePatch: BorderSet = {};
	const cellPatch: BorderSet = {};
	for (const side of sides) {
		((CELL_DIAGONAL_SIDES as readonly BorderSide[]).includes(side) ? cellPatch : tablePatch)[side] = value;
	}
	const rows = Object.keys(cellPatch).length
		? table.table.rows.map((row, r) =>
				r !== table.rowIndex
					? row
					: {
							...row,
							cells: row.cells.map((cell, c) =>
								c !== table.cellIndex ? cell : { ...cell, borders: withBorders(cell.borders, cellPatch) }
							)
						}
			)
		: table.table.rows;
	const borders = Object.keys(tablePatch).length ? withBorders(table.table.borders, tablePatch) : table.table.borders;
	return replaceTable(state, table, { ...table.table, rows, ...(borders ? { borders } : {}) });
}
