// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Renders the editor model (./model.ts) into the contenteditable surface and
// maps DOM points to model positions and back.
//
// Upstream renders through @extend-ai/react-docx (React-only). Here each block
// becomes plain DOM: a paragraph is a <p data-block-id> whose visible inlines
// are <span data-start data-len> carrying their model offsets, so a DOM point
// maps to { blockId, offset } without walking text. Images and visible fields
// are contenteditable="false" atoms; invisible markers (bookmarks, comment
// ranges) render nothing. Elements are cached per block object: the model is
// immutable, so an unchanged block keeps its element and only edited blocks
// are rebuilt. Browser-only (jsdom in tests).

import type { EditorSelection, Position } from './commands.js';
import { HIGHLIGHT_PREVIEW_COLORS } from './formatting.js';
import {
	EMU_PER_PX,
	inlineLength,
	listParagraphs,
	PARAGRAPH_BORDER_SIDES,
	type BlockNode,
	type Inline,
	type OpaqueBlock,
	type ParagraphNode,
	type RunStyle,
	type TableCell,
	type TableNode,
	wAttr
} from './model.js';

export interface RenderOptions {
	/** Run formatting a paragraph's style gives its text (see formatting.ts). */
	baseStyle: (paragraph: ParagraphNode) => RunStyle;
	/** Mark tracked changes up; when false, deletions are hidden (final view). */
	showChanges: boolean;
	/** Heading level of a paragraph style, for spacing. */
	headingLevel?: (styleId: string | undefined) => number | undefined;
}

const TWIPS_PER_PX = 15;
const BULLETS = ['•', '◦', '▪'];

function cssFontFamily(family: string): string {
	return `"${family.replace(/"/g, '')}", sans-serif`;
}

/** Writes the effective run formatting onto an element's inline style. */
function applyRunStyle(element: HTMLElement, style: RunStyle, extraLines: string[] = []): void {
	const css = element.style;
	if (style.fontFamily) css.fontFamily = cssFontFamily(style.fontFamily);
	if (style.fontSizePt) css.fontSize = `${style.fontSizePt}pt`;
	if (style.bold !== undefined) css.fontWeight = style.bold ? '700' : '400';
	if (style.italic !== undefined) css.fontStyle = style.italic ? 'italic' : 'normal';
	if (style.color) css.color = style.color;
	if (style.highlight) css.backgroundColor = HIGHLIGHT_PREVIEW_COLORS[style.highlight] ?? style.highlight;
	const lines = [...extraLines];
	if (style.underline) lines.push('underline');
	if (style.strike) lines.push('line-through');
	if (lines.length > 0) css.textDecorationLine = [...new Set(lines)].join(' ');
	if (style.verticalAlign === 'superscript' || style.verticalAlign === 'subscript') {
		css.verticalAlign = style.verticalAlign === 'superscript' ? 'super' : 'sub';
		css.fontSize = style.fontSizePt ? `${Math.round(style.fontSizePt * 0.65 * 10) / 10}pt` : 'smaller';
	}
}

function changeTitle(kind: 'insertion' | 'deletion', author: string, date?: string): string {
	const verb = kind === 'insertion' ? 'Inserted' : 'Deleted';
	const when = date ? ` on ${date.slice(0, 10)}` : '';
	return `${verb} by ${author || 'Unknown author'}${when}`;
}

const BORDER_LINE = '1px solid';

/**
 * Explicit table borders on a cell's edges (outer sides on the table's edge,
 * inside lines elsewhere) and its diagonals; edges the file leaves to the
 * table style keep the stylesheet's default grid.
 */
function cellBorders(
	td: HTMLElement,
	table: TableNode,
	cell: TableCell,
	edge: Record<'top' | 'bottom' | 'left' | 'right', boolean>
): void {
	const borders = table.borders ?? {};
	for (const side of ['top', 'bottom', 'left', 'right'] as const) {
		const value = edge[side] ? borders[side] : borders[side === 'top' || side === 'bottom' ? 'insideH' : 'insideV'];
		if (value) td.style.setProperty(`border-${side}`, BORDER_LINE);
		else if (value === false) td.style.setProperty(`border-${side}-style`, 'none');
	}
	const lines: string[] = [];
	const diagonal = (direction: string) =>
		`linear-gradient(${direction}, transparent calc(50% - 0.5px), currentColor 50%, transparent calc(50% + 0.5px))`;
	if (cell.borders?.tl2br) lines.push(diagonal('to top right'));
	if (cell.borders?.tr2bl) lines.push(diagonal('to bottom right'));
	if (lines.length > 0) td.style.backgroundImage = lines.join(', ');
}

export class DocumentRenderer {
	readonly root: HTMLElement;
	#options: RenderOptions;
	#cache = new WeakMap<object, HTMLElement>();

	constructor(root: HTMLElement, options: RenderOptions) {
		this.root = root;
		this.#options = options;
	}

	/** New options rebuild every block on the next render. */
	setOptions(options: RenderOptions): void {
		if (options === this.#options) return;
		this.#options = options;
		this.#cache = new WeakMap();
	}

	/** Forgets a block's element (after the browser changed it, e.g. a cancelled IME composition). */
	invalidate(block: object): void {
		this.#cache.delete(block);
	}

	render(blocks: readonly BlockNode[]): void {
		reconcile(
			this.root,
			blocks.map((block) => this.#block(block))
		);
		this.#updateListMarkers(blocks);
	}

	#block(block: BlockNode): HTMLElement {
		const cached = this.#cache.get(block);
		if (cached) return cached;
		const element =
			block.type === 'paragraph'
				? this.#paragraph(block)
				: block.type === 'table'
					? this.#table(block)
					: this.#opaque(block);
		this.#cache.set(block, element);
		return element;
	}

	#paragraph(paragraph: ParagraphNode): HTMLElement {
		const doc = this.root.ownerDocument;
		const p = doc.createElement('p');
		p.dataset.blockId = paragraph.id;
		p.dataset.kind = 'paragraph';
		const { props } = paragraph;
		const base = this.#options.baseStyle(paragraph);
		applyRunStyle(p, base);
		if (props.align) p.style.textAlign = props.align;
		if (props.lineSpacing) p.style.lineHeight = String(Math.round(props.lineSpacing * 1.15 * 100) / 100);
		const level = this.#options.headingLevel?.(props.styleId);
		if (level) p.dataset.heading = String(level);
		if (props.styleId) p.dataset.style = props.styleId;
		for (const side of PARAGRAPH_BORDER_SIDES) {
			if (props.borders?.[side]) p.style.setProperty(`border-${side}`, BORDER_LINE);
		}
		// A tracked paragraph mark shows as a pilcrow (drawn by the editor's CSS).
		if (paragraph.mark && this.#options.showChanges) {
			p.dataset.markChange = paragraph.mark.kind;
			p.title = `Paragraph mark. ${changeTitle(paragraph.mark.kind, paragraph.mark.author, paragraph.mark.date)}`;
		}
		if (props.list) {
			p.dataset.list = props.list.kind;
			p.style.paddingLeft = `${1.75 * (props.list.ilvl + 1)}em`;
		}
		let offset = 0;
		let lastText = '';
		for (const inline of paragraph.inlines) {
			const length = inlineLength(inline);
			if (length > 0) {
				p.append(this.#inline(inline, offset, length));
				lastText = inline.type === 'text' ? inline.text : '';
			}
			offset += length;
		}
		// An empty paragraph, or one ending in a line break, needs a filler to
		// give the caret a line.
		if (offset === 0 || lastText.endsWith('\n')) {
			const filler = doc.createElement('br');
			filler.dataset.filler = '';
			p.append(filler);
		}
		return p;
	}

	#inline(inline: Inline, start: number, length: number): HTMLElement {
		const doc = this.root.ownerDocument;
		const span = doc.createElement('span');
		span.dataset.start = String(start);
		span.dataset.len = String(length);
		const { change } = inline;
		const lines: string[] = [];
		if (change) {
			span.dataset.change = change.kind;
			span.dataset.changeId = change.id;
			span.title = changeTitle(change.kind, change.author, change.date);
			if (this.#options.showChanges) lines.push(change.kind === 'insertion' ? 'underline' : 'line-through');
			else if (change.kind === 'deletion') span.hidden = true;
		}
		if (inline.link) {
			span.dataset.link = '';
			if (inline.link.href) span.title = span.title ? `${span.title} — ${inline.link.href}` : inline.link.href;
		}
		applyRunStyle(span, inline.style, lines);
		if (inline.type === 'text') {
			span.textContent = inline.text;
			return span;
		}
		span.setAttribute('contenteditable', 'false');
		if (inline.type === 'image') {
			const { image } = inline;
			span.dataset.atom = 'image';
			span.dataset.imageKey = image.key;
			const width = Math.max(1, Math.round(image.widthEmu / EMU_PER_PX));
			const height = Math.max(1, Math.round(image.heightEmu / EMU_PER_PX));
			if (image.src) {
				const img = doc.createElement('img');
				img.src = image.src;
				img.alt = image.description || image.name || 'Image';
				img.draggable = false;
				img.style.width = `${width}px`;
				img.style.height = `${height}px`;
				span.append(img);
			} else {
				span.dataset.placeholder = '';
				span.style.width = `${width}px`;
				span.style.height = `${height}px`;
				span.textContent = image.description || image.name || 'Image';
			}
			return span;
		}
		span.dataset.atom = 'opaque';
		span.dataset.opaque = inline.element.localName;
		// "page" or "column", so the page rail can start a new page after a page break.
		if (inline.element.localName === 'br') span.dataset.break = wAttr(inline.element, 'type') ?? '';
		span.textContent = inline.label;
		span.title = span.title || `${inline.element.localName} (kept as is)`;
		return span;
	}

	#table(table: TableNode): HTMLElement {
		const doc = this.root.ownerDocument;
		const element = doc.createElement('table');
		element.dataset.blockId = table.id;
		element.dataset.kind = 'table';
		const colgroup = doc.createElement('colgroup');
		for (const width of table.grid) {
			const col = doc.createElement('col');
			col.style.width = `${Math.round(width / TWIPS_PER_PX)}px`;
			colgroup.append(col);
		}
		element.append(colgroup);
		const body = doc.createElement('tbody');
		// Row spans from vertical merges: a "restart" cell spans the rows below
		// whose cell at the same grid column continues the merge.
		const starts = table.rows.map((row) => {
			let column = 0;
			return row.cells.map((cell) => {
				const at = column;
				column += cell.gridSpan;
				return at;
			});
		});
		const columns = Math.max(table.grid.length, ...table.rows.map((row) => row.cells.reduce((sum, cell) => sum + cell.gridSpan, 0)));
		table.rows.forEach((row, rowIndex) => {
			const tr = doc.createElement('tr');
			row.cells.forEach((cell, cellIndex) => {
				// A "continue" is covered by the cell above only when that cell is part of a merge.
				if (cell.vMerge === 'continue' && rowIndex > 0) {
					const index = starts[rowIndex - 1].indexOf(starts[rowIndex][cellIndex]);
					if (index >= 0 && table.rows[rowIndex - 1].cells[index].vMerge) return;
				}
				const td = doc.createElement('td');
				td.dataset.cellId = cell.id;
				if (cell.gridSpan > 1) td.colSpan = cell.gridSpan;
				if (cell.vMerge) {
					let span = 1;
					for (let below = rowIndex + 1; below < table.rows.length; below += 1) {
						const index = starts[below].indexOf(starts[rowIndex][cellIndex]);
						if (index < 0 || table.rows[below].cells[index].vMerge !== 'continue') break;
						span += 1;
					}
					if (span > 1) td.rowSpan = span;
				}
				cellBorders(td, table, cell, {
					top: rowIndex === 0,
					bottom: rowIndex + td.rowSpan >= table.rows.length,
					left: starts[rowIndex][cellIndex] === 0,
					right: starts[rowIndex][cellIndex] + cell.gridSpan >= columns
				});
				for (const block of cell.blocks) td.append(this.#block(block));
				tr.append(td);
			});
			body.append(tr);
		});
		element.append(body);
		return element;
	}

	#opaque(block: OpaqueBlock): HTMLElement {
		const element = this.root.ownerDocument.createElement('div');
		element.dataset.blockId = block.id;
		element.dataset.kind = 'opaque';
		element.setAttribute('contenteditable', 'false');
		element.textContent = block.label;
		element.title = 'Kept as is; this content cannot be edited here.';
		if (!block.label) element.hidden = true;
		return element;
	}

	/** List markers depend on earlier paragraphs, so they are refreshed on every render. */
	#updateListMarkers(blocks: readonly BlockNode[]): void {
		const counters = new Map<string, number[]>();
		for (const ref of listParagraphs(blocks)) {
			const element = this.#cache.get(ref.paragraph);
			const list = ref.paragraph.props.list;
			if (!element) continue;
			if (!list) {
				if (element.dataset.marker !== undefined) delete element.dataset.marker;
				continue;
			}
			const key = list.numId ?? list.listKey ?? `new-${list.kind}`;
			const levels = counters.get(key) ?? [];
			levels[list.ilvl] = (levels[list.ilvl] ?? 0) + 1;
			levels.length = list.ilvl + 1;
			counters.set(key, levels);
			const marker = list.kind === 'bullet' ? BULLETS[list.ilvl % 3] : numberMarker(levels[list.ilvl], list.ilvl);
			if (element.dataset.marker !== marker) element.dataset.marker = marker;
		}
	}
}

function numberMarker(value: number, level: number): string {
	if (level % 3 === 1) return `${String.fromCharCode(96 + (((value - 1) % 26) + 1))}.`;
	if (level % 3 === 2) return `${toRoman(value)}.`;
	return `${value}.`;
}

function toRoman(value: number): string {
	const numerals: [number, string][] = [
		[10, 'x'],
		[9, 'ix'],
		[5, 'v'],
		[4, 'iv'],
		[1, 'i']
	];
	let rest = value;
	let out = '';
	for (const [amount, numeral] of numerals) {
		while (rest >= amount) {
			out += numeral;
			rest -= amount;
		}
	}
	return out;
}

/** Makes `parent`'s children exactly `elements`, moving as few nodes as possible. */
function reconcile(parent: HTMLElement, elements: HTMLElement[]): void {
	let cursor: ChildNode | null = parent.firstChild;
	for (const element of elements) {
		if (element === cursor) {
			cursor = cursor.nextSibling;
			continue;
		}
		parent.insertBefore(element, cursor);
	}
	while (cursor) {
		const next: ChildNode | null = cursor.nextSibling;
		cursor.remove();
		cursor = next;
	}
}

// ---------------------------------------------------------------------------
// Position mapping

function elementOf(node: Node): Element | null {
	return node.nodeType === 1 ? (node as Element) : node.parentElement;
}

function spanStart(span: Element): number {
	return Number((span as HTMLElement).dataset.start) || 0;
}

function spanLength(span: Element): number {
	return Number((span as HTMLElement).dataset.len) || 0;
}

function spansOf(paragraph: Element): HTMLElement[] {
	return Array.from(paragraph.children).filter((child): child is HTMLElement => child.hasAttribute('data-start'));
}

function paragraphId(paragraph: Element): string {
	return (paragraph as HTMLElement).dataset.blockId ?? '';
}

/** Offset just after the last span before child index `index`. */
function offsetBeforeChild(paragraph: Element, index: number): number {
	let offset = 0;
	const children = paragraph.childNodes;
	for (let i = 0; i < index && i < children.length; i += 1) {
		const child = children[i];
		if (child.nodeType === 1 && (child as Element).hasAttribute('data-start')) {
			offset = spanStart(child as Element) + spanLength(child as Element);
		}
	}
	return offset;
}

function paragraphsIn(node: Node): Element[] {
	if (node.nodeType !== 1) return [];
	const element = node as Element;
	if (element.matches('[data-kind="paragraph"]')) return [element];
	return Array.from(element.querySelectorAll('[data-kind="paragraph"]'));
}

export function paragraphElement(root: HTMLElement, blockId: string): HTMLElement | null {
	return root.querySelector<HTMLElement>(`[data-kind="paragraph"][data-block-id="${blockId}"]`);
}

/** The model position of a DOM point inside the surface, or null outside it. */
export function domPointToPosition(root: HTMLElement, node: Node, offset: number): Position | null {
	if (!root.contains(node)) return null;
	const element = elementOf(node);
	const paragraph = element?.closest('[data-kind="paragraph"]');
	if (paragraph && root.contains(paragraph)) {
		const blockId = paragraphId(paragraph);
		const span = element?.closest('[data-start]');
		if (span && paragraph.contains(span)) {
			const start = spanStart(span);
			const length = spanLength(span);
			if (span.hasAttribute('data-atom')) {
				return { blockId, offset: start + (node === span && offset > 0 ? length : 0) };
			}
			if (node.nodeType === 3) return { blockId, offset: start + Math.min(offset, length) };
			return { blockId, offset: start + (offset > 0 ? length : 0) };
		}
		if (node === paragraph) return { blockId, offset: offsetBeforeChild(paragraph, offset) };
		// Another node inside the paragraph (the filler <br>): after the spans before it.
		const index = Array.prototype.indexOf.call(paragraph.childNodes, node);
		return { blockId, offset: offsetBeforeChild(paragraph, index < 0 ? paragraph.childNodes.length : index) };
	}
	// Between blocks (root, a table cell, ...): the nearest paragraph.
	const children = node.childNodes;
	for (let index = offset; index < children.length; index += 1) {
		const first = paragraphsIn(children[index])[0];
		if (first) return { blockId: paragraphId(first), offset: 0 };
	}
	for (let index = Math.min(offset, children.length) - 1; index >= 0; index -= 1) {
		const last = paragraphsIn(children[index]).pop();
		if (last) return { blockId: paragraphId(last), offset: offsetBeforeChild(last, last.childNodes.length) };
	}
	return null;
}

/** The DOM point of a model position (text runs win at run boundaries). */
export function positionToDomPoint(root: HTMLElement, position: Position): { node: Node; offset: number } | null {
	const paragraph = paragraphElement(root, position.blockId);
	if (!paragraph) return null;
	const children = Array.from(paragraph.childNodes);
	for (const span of spansOf(paragraph)) {
		const start = spanStart(span);
		const end = start + spanLength(span);
		if (position.offset < start) break;
		if (span.hidden || position.offset > end) continue;
		const index = children.indexOf(span);
		if (span.hasAttribute('data-atom')) {
			if (position.offset === start) return { node: paragraph, offset: index };
			// After the atom: prefer the start of a following text run.
			const next = span.nextElementSibling;
			if (next?.hasAttribute('data-start') && !next.hasAttribute('data-atom') && !(next as HTMLElement).hidden) {
				return { node: next.firstChild ?? next, offset: 0 };
			}
			return { node: paragraph, offset: index + 1 };
		}
		const text = span.firstChild;
		return text ? { node: text, offset: position.offset - start } : { node: span, offset: 0 };
	}
	// Empty paragraph, or the offset sits in hidden text: before the first later span.
	const later = spansOf(paragraph).find((span) => spanStart(span) >= position.offset && !span.hidden);
	const index = later
		? children.indexOf(later)
		: children.filter((child) => !(child.nodeType === 1 && (child as Element).hasAttribute('data-filler'))).length;
	return { node: paragraph, offset: Math.max(0, index) };
}

export function readDomSelection(root: HTMLElement, selection: Selection | null): EditorSelection | null {
	if (!selection || !selection.anchorNode || !selection.focusNode) return null;
	const anchor = domPointToPosition(root, selection.anchorNode, selection.anchorOffset);
	const focus = domPointToPosition(root, selection.focusNode, selection.focusOffset);
	return anchor && focus ? { anchor, focus } : null;
}

export function writeDomSelection(root: HTMLElement, selection: Selection | null, value: EditorSelection): boolean {
	if (!selection) return false;
	const anchor = positionToDomPoint(root, value.anchor);
	const focus = positionToDomPoint(root, value.focus);
	if (!anchor || !focus) return false;
	if (
		selection.anchorNode === anchor.node &&
		selection.anchorOffset === anchor.offset &&
		selection.focusNode === focus.node &&
		selection.focusOffset === focus.offset
	) {
		return true;
	}
	selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
	return true;
}
