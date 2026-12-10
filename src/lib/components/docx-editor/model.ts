// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// The editor's document model, read straight from word/document.xml.
//
// Upstream edits through @extend-ai/react-docx (React-only). Here the body is
// parsed with DOMParser into immutable blocks (paragraphs, tables, and opaque
// blocks for anything the editor does not model). Every node keeps the XML it
// came from: untouched nodes are written back verbatim on export, and edited
// nodes keep their unknown properties (pPr, rPr, tcPr, ...) and opaque
// children. Commands never mutate a node; they build a new one, so object
// identity tells the exporter (isPristine) and the renderer what changed.

export const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const WP_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
export const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
export const XML_NS = 'http://www.w3.org/XML/1998/namespace';

/** EMUs per CSS pixel at 96 dpi. */
export const EMU_PER_PX = 9525;

/** Run formatting the toolbar reads and writes; `undefined` inherits from the style. */
export interface RunStyle {
	bold?: boolean;
	italic?: boolean;
	underline?: boolean;
	strike?: boolean;
	verticalAlign?: 'superscript' | 'subscript' | 'baseline';
	fontFamily?: string;
	fontSizePt?: number;
	/** Lowercase #rrggbb. */
	color?: string;
	/** A Word highlight name such as "yellow". */
	highlight?: string;
}

export const RUN_STYLE_KEYS = [
	'bold',
	'italic',
	'underline',
	'strike',
	'verticalAlign',
	'fontFamily',
	'fontSizePt',
	'color',
	'highlight'
] as const satisfies readonly (keyof RunStyle)[];

/** A tracked insertion or deletion (w:ins / w:del). */
export interface ChangeMark {
	kind: 'insertion' | 'deletion';
	/** The w:id written back on export. */
	id: string;
	author: string;
	/** ISO date, when known. */
	date?: string;
}

/** A hyperlink run group (w:hyperlink). */
export interface LinkMark {
	/** Identity: runs with the same key share one w:hyperlink. */
	key: string;
	/** The original w:hyperlink, cloned (without children) on export; absent for links made in the editor. */
	element?: Element;
	href?: string;
	anchor?: string;
}

/** An image: either one already in the package or one inserted in the editor. */
export interface ImageData {
	/** Stable identity for rendering and resizing. */
	key: string;
	/** Relationship id of an image already in the package. */
	relId?: string;
	/** The original w:drawing, patched on export when the size changes. */
	drawing?: Element;
	/** Bytes, MIME type and file extension of a newly inserted image. */
	bytes?: Uint8Array;
	contentType?: string;
	extension?: string;
	/** Displayable URL (data: URL). Empty when the format cannot be shown. */
	src: string;
	widthEmu: number;
	heightEmu: number;
	name?: string;
	description?: string;
}

interface InlineBase {
	style: RunStyle;
	/** The original w:rPr; unknown properties survive edits. */
	rPr?: Element;
	/** `style` as read from `rPr`, so the exporter only rewrites what changed. */
	baseStyle?: RunStyle;
	change?: ChangeMark;
	link?: LinkMark;
}

export interface TextInline extends InlineBase {
	type: 'text';
	/** Text with "\t" for tabs and "\n" for line breaks ("\f", rare, is a page break). */
	text: string;
}

// Characters XML 1.0 forbids, except \v and \f, which export writes as breaks.
const XML_ILLEGAL = /[\u0000-\u0008\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Drops characters XML 1.0 forbids (and unpaired surrogates); keeps \v and \f. */
export function stripXmlIllegal(text: string): string {
	return text.replace(XML_ILLEGAL, '');
}

export interface ImageInline extends InlineBase {
	type: 'image';
	image: ImageData;
}

/** Content the editor keeps but does not edit: fields, references, markers, objects. */
export interface OpaqueInline extends InlineBase {
	type: 'opaque';
	element: Element;
	/** "run": a child of w:r, written inside a run; "paragraph": a child of w:p. */
	level: 'run' | 'paragraph';
	/** Text shown in the editor (empty for invisible markers). */
	label: string;
	/** 0 for invisible markers (bookmarks, comment ranges), 1 for visible atoms. */
	length: 0 | 1;
}

export type Inline = TextInline | ImageInline | OpaqueInline;

export type Alignment = 'left' | 'center' | 'right' | 'justify';

export interface ListProps {
	kind: 'bullet' | 'number';
	/** w:numId; undefined until the exporter allocates a definition. */
	numId?: string;
	/**
	 * Groups the paragraphs of a list made in the editor that has no w:numId yet:
	 * each key gets its own numbering definition on export, so it counts from 1.
	 */
	listKey?: string;
	ilvl: number;
}

/** A border edge: box sides, the lines between table cells, and a cell's diagonals. */
export type BorderSide = 'top' | 'left' | 'bottom' | 'right' | 'insideH' | 'insideV' | 'tl2br' | 'tr2bl';

/** true: a line; false: explicitly none; absent: whatever the style gives. */
export type BorderSet = Partial<Record<BorderSide, boolean>>;

export const PARAGRAPH_BORDER_SIDES = ['top', 'left', 'bottom', 'right'] as const satisfies readonly BorderSide[];
export const TABLE_BORDER_SIDES = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'] as const satisfies readonly BorderSide[];
export const CELL_DIAGONAL_SIDES = ['tl2br', 'tr2bl'] as const satisfies readonly BorderSide[];

/** Paragraph properties the toolbar reads and writes. */
export interface ParagraphProps {
	styleId?: string;
	align?: Alignment;
	list?: ListProps;
	/** Line spacing as a multiple of single spacing (w:spacing/@w:line / 240). */
	lineSpacing?: number;
	/** w:pBdr sides. */
	borders?: BorderSet;
}

export interface ParagraphNode {
	type: 'paragraph';
	id: string;
	props: ParagraphProps;
	baseProps?: ParagraphProps;
	/** The original w:pPr; unknown properties survive edits. */
	pPr?: Element;
	/** A tracked insertion or deletion of the paragraph mark (w:pPr/w:rPr/w:ins or w:del). */
	mark?: ChangeMark;
	inlines: Inline[];
	/** The w:p it was read from (attributes such as w14:paraId survive edits). */
	source?: Element;
}

export interface TableCell {
	id: string;
	tcPr?: Element;
	gridSpan: number;
	vMerge?: 'restart' | 'continue';
	/** Diagonal lines from w:tcBorders. */
	borders?: BorderSet;
	/** `borders` as read, so the exporter only rewrites what changed. */
	baseBorders?: BorderSet;
	blocks: BlockNode[];
	source?: Element;
}

export interface TableRow {
	id: string;
	trPr?: Element;
	/** w:tblPrEx, kept as is. */
	tblPrEx?: Element;
	cells: TableCell[];
	source?: Element;
}

export interface TableNode {
	type: 'table';
	id: string;
	tblPr?: Element;
	/** Grid column widths in twips. */
	grid: number[];
	/** w:tblBorders sides. */
	borders?: BorderSet;
	/** `borders` as read, so the exporter only rewrites what changed. */
	baseBorders?: BorderSet;
	rows: TableRow[];
	source?: Element;
}

/** A block the editor keeps but does not edit (content controls, custom XML, ...). */
export interface OpaqueBlock {
	type: 'opaque';
	id: string;
	element: Element;
	label: string;
}

export type BlockNode = ParagraphNode | TableNode | OpaqueBlock;

export interface ThemeFonts {
	major?: string;
	minor?: string;
}

/** What the parser needs from the rest of the package. */
export interface ParseContext {
	theme?: ThemeFonts;
	/** Target of a relationship of word/document.xml. */
	relTarget?: (relId: string) => string | undefined;
	/** Displayable URL for an image relationship. */
	imageSrc?: (relId: string) => string | undefined;
	/** List kind of a numbering instance level. */
	listKind?: (numId: string, ilvl: number) => 'bullet' | 'number' | undefined;
}

let idCounter = 0;

// Nodes exactly as parsed. The exporter writes these back verbatim; any node a
// command builds is a new object and is serialized from the model instead.
const pristine = new WeakSet<object>();

/** True for a node that is exactly as read from the file. */
export function isPristine(node: object): boolean {
	return pristine.has(node);
}

function markPristine<T extends object>(node: T): T {
	pristine.add(node);
	return node;
}

/** A fresh runtime id, unique within the page. */
export function createId(prefix = 'n'): string {
	idCounter += 1;
	return `${prefix}${idCounter.toString(36)}`;
}

// ---------------------------------------------------------------------------
// XML helpers

/** Element children in the w: namespace (or any namespace when ns is null). */
export function childElements(parent: Element, localName?: string, ns: string | null = W_NS): Element[] {
	const out: Element[] = [];
	for (let node = parent.firstElementChild; node; node = node.nextElementSibling) {
		if (localName !== undefined && node.localName !== localName) continue;
		if (ns !== null && node.namespaceURI !== ns) continue;
		out.push(node);
	}
	return out;
}

export function firstChild(parent: Element | undefined | null, localName: string, ns = W_NS): Element | undefined {
	if (!parent) return undefined;
	for (let node = parent.firstElementChild; node; node = node.nextElementSibling) {
		if (node.localName === localName && node.namespaceURI === ns) return node;
	}
	return undefined;
}

/** A w:-namespaced attribute (w:val, w:id, ...). */
export function wAttr(element: Element | undefined | null, name: string): string | null {
	if (!element) return null;
	return element.getAttributeNS(W_NS, name) ?? element.getAttribute(`w:${name}`);
}

/** OOXML on/off property: present means on unless w:val is 0/false/off. */
export function onOff(element: Element | undefined): boolean | undefined {
	if (!element) return undefined;
	const value = wAttr(element, 'val');
	if (value === null) return true;
	return !(value === '0' || value === 'false' || value === 'off');
}

/** Text of every w:t (and w:delText) descendant, for labels. */
function descendantText(element: Element): string {
	let text = '';
	const walk = (node: Element) => {
		for (let child = node.firstElementChild; child; child = child.nextElementSibling) {
			if (child.namespaceURI === W_NS && (child.localName === 't' || child.localName === 'delText')) {
				text += child.textContent ?? '';
			} else if (child.namespaceURI === W_NS && child.localName === 'tab') {
				text += '\t';
			} else if (child.namespaceURI === W_NS && child.localName === 'p' && text) {
				text += ' ';
				walk(child);
			} else {
				walk(child);
			}
		}
	};
	walk(element);
	return text.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Properties

/** Resolves a theme font reference such as "minorHAnsi". */
function themeFont(value: string | null, theme: ThemeFonts | undefined): string | undefined {
	if (!value || !theme) return undefined;
	return value.startsWith('major') ? theme.major : value.startsWith('minor') ? theme.minor : undefined;
}

/** Reads the toolbar-visible run properties from a w:rPr. */
export function parseRunStyle(rPr: Element | undefined, theme?: ThemeFonts): RunStyle {
	const style: RunStyle = {};
	if (!rPr) return style;
	const fonts = firstChild(rPr, 'rFonts');
	if (fonts) {
		const family =
			wAttr(fonts, 'ascii') ??
			wAttr(fonts, 'hAnsi') ??
			themeFont(wAttr(fonts, 'asciiTheme') ?? wAttr(fonts, 'hAnsiTheme'), theme);
		if (family) style.fontFamily = family;
	}
	const bold = onOff(firstChild(rPr, 'b'));
	if (bold !== undefined) style.bold = bold;
	const italic = onOff(firstChild(rPr, 'i'));
	if (italic !== undefined) style.italic = italic;
	const strike = onOff(firstChild(rPr, 'strike'));
	if (strike !== undefined) style.strike = strike;
	const color = wAttr(firstChild(rPr, 'color'), 'val');
	if (color && /^[0-9a-f]{6}$/i.test(color)) style.color = `#${color.toLowerCase()}`;
	const size = Number(wAttr(firstChild(rPr, 'sz'), 'val'));
	if (Number.isFinite(size) && size > 0) style.fontSizePt = size / 2;
	const highlight = wAttr(firstChild(rPr, 'highlight'), 'val');
	if (highlight && highlight !== 'none') style.highlight = highlight;
	const underline = firstChild(rPr, 'u');
	if (underline) style.underline = (wAttr(underline, 'val') ?? 'single') !== 'none';
	const vertical = wAttr(firstChild(rPr, 'vertAlign'), 'val');
	if (vertical === 'superscript' || vertical === 'subscript' || vertical === 'baseline') {
		style.verticalAlign = vertical;
	}
	return style;
}

/** Reads the given sides of a w:pBdr, w:tblBorders or w:tcBorders (start/end count as left/right). */
export function parseBorders(container: Element | undefined, sides: readonly BorderSide[]): BorderSet | undefined {
	if (!container) return undefined;
	const borders: BorderSet = {};
	for (const child of childElements(container)) {
		const side = (child.localName === 'start' ? 'left' : child.localName === 'end' ? 'right' : child.localName) as BorderSide;
		if (!sides.includes(side)) continue;
		const value = wAttr(child, 'val');
		borders[side] = value !== null && value !== 'none' && value !== 'nil';
	}
	return Object.keys(borders).length > 0 ? borders : undefined;
}

const ALIGNMENTS: Record<string, Alignment> = {
	left: 'left',
	start: 'left',
	center: 'center',
	right: 'right',
	end: 'right',
	both: 'justify',
	distribute: 'justify'
};

/** Reads the toolbar-visible paragraph properties from a w:pPr. */
export function parseParagraphProps(pPr: Element | undefined, context: ParseContext = {}): ParagraphProps {
	const props: ParagraphProps = {};
	if (!pPr) return props;
	const styleId = wAttr(firstChild(pPr, 'pStyle'), 'val');
	if (styleId) props.styleId = styleId;
	const align = ALIGNMENTS[wAttr(firstChild(pPr, 'jc'), 'val') ?? ''];
	if (align) props.align = align;
	const numPr = firstChild(pPr, 'numPr');
	const numId = wAttr(firstChild(numPr, 'numId'), 'val');
	if (numId && numId !== '0') {
		const ilvl = Number(wAttr(firstChild(numPr, 'ilvl'), 'val') ?? 0) || 0;
		props.list = { kind: context.listKind?.(numId, ilvl) ?? 'bullet', numId, ilvl };
	}
	const spacing = firstChild(pPr, 'spacing');
	const line = Number(wAttr(spacing, 'line'));
	const rule = wAttr(spacing, 'lineRule');
	if (spacing && Number.isFinite(line) && line > 0 && (rule === null || rule === 'auto')) {
		props.lineSpacing = Math.round((line / 240) * 100) / 100;
	}
	const borders = parseBorders(firstChild(pPr, 'pBdr'), PARAGRAPH_BORDER_SIDES);
	if (borders) props.borders = borders;
	return props;
}

// ---------------------------------------------------------------------------
// Body parsing

interface Marks {
	change?: ChangeMark;
	link?: LinkMark;
}

const INVISIBLE_PARAGRAPH_CHILDREN = new Set([
	'bookmarkStart',
	'bookmarkEnd',
	'commentRangeStart',
	'commentRangeEnd',
	'proofErr',
	'permStart',
	'permEnd',
	'moveFromRangeStart',
	'moveFromRangeEnd',
	'moveToRangeStart',
	'moveToRangeEnd',
	'customXmlInsRangeStart',
	'customXmlInsRangeEnd',
	'customXmlDelRangeStart',
	'customXmlDelRangeEnd'
]);

const INVISIBLE_RUN_CHILDREN = new Set([
	'commentReference',
	'annotationRef',
	'fldChar',
	'instrText',
	'delInstrText',
	'lastRenderedPageBreak',
	'footnoteRef',
	'endnoteRef'
]);

function parseChangeMark(element: Element, kind: ChangeMark['kind']): ChangeMark {
	const date = wAttr(element, 'date');
	return {
		kind,
		id: wAttr(element, 'id') ?? '',
		author: wAttr(element, 'author') ?? '',
		...(date ? { date } : {})
	};
}

/** Picture inside a w:drawing: relationship id and extent. */
function readDrawing(drawing: Element): { relId: string; cx: number; cy: number; name?: string; description?: string } | null {
	const blip = drawing.getElementsByTagNameNS(A_NS, 'blip')[0];
	const relId = blip?.getAttributeNS(R_NS, 'embed') ?? blip?.getAttribute('r:embed');
	if (!relId) return null;
	const extent = drawing.getElementsByTagNameNS(WP_NS, 'extent')[0];
	const cx = Number(extent?.getAttribute('cx'));
	const cy = Number(extent?.getAttribute('cy'));
	if (!Number.isFinite(cx) || !Number.isFinite(cy) || cx <= 0 || cy <= 0) return null;
	const docPr = drawing.getElementsByTagNameNS(WP_NS, 'docPr')[0];
	return {
		relId,
		cx,
		cy,
		name: docPr?.getAttribute('name') ?? undefined,
		description: docPr?.getAttribute('descr') ?? undefined
	};
}

function runChildLabel(child: Element): { label: string; length: 0 | 1 } {
	const name = child.localName;
	if (child.namespaceURI === W_NS && INVISIBLE_RUN_CHILDREN.has(name)) return { label: '', length: 0 };
	if (name === 'footnoteReference' || name === 'endnoteReference') {
		return { label: wAttr(child, 'id') ?? '*', length: 1 };
	}
	if (name === 'br') {
		return { label: wAttr(child, 'type') === 'column' ? 'Column break' : 'Page break', length: 1 };
	}
	if (name === 'sym') {
		const code = parseInt(wAttr(child, 'char') ?? '', 16);
		return { label: Number.isFinite(code) ? String.fromCharCode(code & 0xfff) : '?', length: 1 };
	}
	if (name === 'drawing') return { label: 'Drawing', length: 1 };
	return { label: descendantText(child) || 'Object', length: 1 };
}

const TEXT_CHARS: Record<string, string> = {
	tab: '\t',
	cr: '\n',
	noBreakHyphen: '‑',
	softHyphen: '­'
};

function parseRun(run: Element, marks: Marks, context: ParseContext, out: Inline[]): void {
	const rPr = firstChild(run, 'rPr');
	const style = parseRunStyle(rPr, context.theme);
	const base = {
		style,
		...(rPr ? { rPr, baseStyle: style } : {}),
		...(marks.change ? { change: marks.change } : {}),
		...(marks.link ? { link: marks.link } : {})
	};
	let text = '';
	const flush = () => {
		if (text) out.push({ type: 'text', text, ...base });
		text = '';
	};
	for (let child = run.firstElementChild; child; child = child.nextElementSibling) {
		const name = child.localName;
		const isW = child.namespaceURI === W_NS;
		if (isW && name === 'rPr') continue;
		if (isW && (name === 't' || name === 'delText')) {
			text += child.textContent ?? '';
			continue;
		}
		if (isW && name in TEXT_CHARS) {
			text += TEXT_CHARS[name];
			continue;
		}
		if (isW && name === 'br') {
			const type = wAttr(child, 'type');
			if (!type || type === 'textWrapping') {
				text += '\n';
				continue;
			}
		}
		if (isW && name === 'lastRenderedPageBreak') continue;
		if (isW && name === 'drawing') {
			const picture = readDrawing(child);
			if (picture) {
				flush();
				out.push({
					type: 'image',
					image: {
						key: createId('img'),
						relId: picture.relId,
						drawing: child,
						src: context.imageSrc?.(picture.relId) ?? '',
						widthEmu: picture.cx,
						heightEmu: picture.cy,
						name: picture.name,
						description: picture.description
					},
					...base
				});
				continue;
			}
		}
		flush();
		const { label, length } = runChildLabel(child);
		out.push({ type: 'opaque', element: child, level: 'run', label, length, ...base });
	}
	flush();
}

function parseInlines(parent: Element, marks: Marks, context: ParseContext, out: Inline[]): void {
	for (let child = parent.firstElementChild; child; child = child.nextElementSibling) {
		const name = child.localName;
		const isW = child.namespaceURI === W_NS;
		if (isW && name === 'pPr') continue;
		if (isW && name === 'r') {
			parseRun(child, marks, context, out);
		} else if (isW && (name === 'ins' || name === 'del') && !marks.change) {
			parseInlines(child, { ...marks, change: parseChangeMark(child, name === 'ins' ? 'insertion' : 'deletion') }, context, out);
		} else if (isW && name === 'hyperlink' && !marks.link) {
			const relId = child.getAttributeNS(R_NS, 'id') ?? child.getAttribute('r:id');
			const anchor = wAttr(child, 'anchor') ?? undefined;
			const link: LinkMark = {
				key: createId('lnk'),
				element: child,
				...(relId ? { href: context.relTarget?.(relId) } : {}),
				...(anchor ? { anchor } : {})
			};
			parseInlines(child, { ...marks, link }, context, out);
		} else {
			const invisible = isW && INVISIBLE_PARAGRAPH_CHILDREN.has(name);
			const label = invisible ? '' : descendantText(child) || 'Object';
			out.push({
				type: 'opaque',
				element: child,
				level: 'paragraph',
				label,
				length: invisible ? 0 : 1,
				style: {},
				...(marks.change ? { change: marks.change } : {}),
				...(marks.link ? { link: marks.link } : {})
			});
		}
	}
}

export function parseParagraph(p: Element, context: ParseContext): ParagraphNode {
	const pPr = firstChild(p, 'pPr');
	const props = parseParagraphProps(pPr, context);
	const inlines: Inline[] = [];
	parseInlines(p, {}, context, inlines);
	const markRPr = firstChild(pPr, 'rPr');
	const inserted = firstChild(markRPr, 'ins');
	const deleted = firstChild(markRPr, 'del');
	const mark = inserted ? parseChangeMark(inserted, 'insertion') : deleted ? parseChangeMark(deleted, 'deletion') : undefined;
	return markPristine<ParagraphNode>({
		type: 'paragraph',
		id: createId('p'),
		props,
		...(pPr ? { pPr, baseProps: props } : {}),
		...(mark ? { mark } : {}),
		inlines,
		source: p
	});
}

function parseTable(tbl: Element, context: ParseContext): TableNode | null {
	let tblPr: Element | undefined;
	let grid: number[] = [];
	const rows: TableRow[] = [];
	for (let child = tbl.firstElementChild; child; child = child.nextElementSibling) {
		if (child.namespaceURI !== W_NS) return null;
		if (child.localName === 'tblPr') tblPr = child;
		else if (child.localName === 'tblGrid') {
			grid = childElements(child, 'gridCol').map((col) => Number(wAttr(col, 'w')) || 0);
		} else if (child.localName === 'tr') {
			const row = parseRow(child, context);
			if (!row) return null;
			rows.push(row);
		} else return null;
	}
	if (rows.length === 0) return null;
	const borders = parseBorders(firstChild(tblPr, 'tblBorders'), TABLE_BORDER_SIDES);
	return markPristine<TableNode>({
		type: 'table',
		id: createId('t'),
		...(tblPr ? { tblPr } : {}),
		grid,
		...(borders ? { borders, baseBorders: borders } : {}),
		rows,
		source: tbl
	});
}

function parseRow(tr: Element, context: ParseContext): TableRow | null {
	let trPr: Element | undefined;
	let tblPrEx: Element | undefined;
	const cells: TableCell[] = [];
	for (let child = tr.firstElementChild; child; child = child.nextElementSibling) {
		if (child.namespaceURI !== W_NS) return null;
		if (child.localName === 'trPr') trPr = child;
		else if (child.localName === 'tblPrEx') tblPrEx = child;
		else if (child.localName === 'tc') cells.push(parseCell(child, context));
		else return null;
	}
	if (cells.length === 0) return null;
	return markPristine<TableRow>({
		id: createId('r'),
		...(trPr ? { trPr } : {}),
		...(tblPrEx ? { tblPrEx } : {}),
		cells,
		source: tr
	});
}

function parseCell(tc: Element, context: ParseContext): TableCell {
	const tcPr = firstChild(tc, 'tcPr');
	const span = Number(wAttr(firstChild(tcPr, 'gridSpan'), 'val'));
	const merge = firstChild(tcPr, 'vMerge');
	const blocks = parseBlocks(tc, context);
	const borders = parseBorders(firstChild(tcPr, 'tcBorders'), CELL_DIAGONAL_SIDES);
	return markPristine<TableCell>({
		id: createId('c'),
		...(tcPr ? { tcPr } : {}),
		gridSpan: Number.isFinite(span) && span > 1 ? span : 1,
		...(merge ? { vMerge: wAttr(merge, 'val') === 'restart' ? ('restart' as const) : ('continue' as const) } : {}),
		...(borders ? { borders, baseBorders: borders } : {}),
		blocks,
		source: tc
	});
}

function opaqueBlock(element: Element): OpaqueBlock {
	const invisible = element.namespaceURI === W_NS && INVISIBLE_PARAGRAPH_CHILDREN.has(element.localName);
	return markPristine<OpaqueBlock>({
		type: 'opaque',
		id: createId('o'),
		element,
		label: invisible ? '' : descendantText(element) || 'Embedded content'
	});
}

/** Parses the block children of w:body or w:tc (sectPr and tcPr excluded). */
export function parseBlocks(container: Element, context: ParseContext): BlockNode[] {
	const blocks: BlockNode[] = [];
	for (let child = container.firstElementChild; child; child = child.nextElementSibling) {
		const isW = child.namespaceURI === W_NS;
		if (isW && (child.localName === 'sectPr' || child.localName === 'tcPr')) continue;
		if (isW && child.localName === 'p') blocks.push(parseParagraph(child, context));
		else if (isW && child.localName === 'tbl') blocks.push(parseTable(child, context) ?? opaqueBlock(child));
		else blocks.push(opaqueBlock(child));
	}
	return blocks;
}

// Paragraph-level content that w:ins and w:del cannot hold (they take run content only).
const OUTSIDE_REVISIONS = new Set(['fldSimple', 'subDoc', 'hyperlink']);

/** False for paragraph-level opaque content (w:fldSimple, w:subDoc) that cannot carry a tracked change. */
export function canTrackChange(inline: Inline): boolean {
	return !(
		inline.type === 'opaque' &&
		inline.level === 'paragraph' &&
		inline.element.namespaceURI === W_NS &&
		OUTSIDE_REVISIONS.has(inline.element.localName)
	);
}

// ---------------------------------------------------------------------------
// Measuring and walking

export function inlineLength(inline: Inline): number {
	if (inline.type === 'text') return inline.text.length;
	if (inline.type === 'image') return 1;
	return inline.length;
}

export function paragraphLength(paragraph: ParagraphNode): number {
	let length = 0;
	for (const inline of paragraph.inlines) length += inlineLength(inline);
	return length;
}

/** Plain text of a paragraph; atoms read as U+FFFC. */
export function paragraphText(paragraph: ParagraphNode, options: { hideDeleted?: boolean } = {}): string {
	let text = '';
	for (const inline of paragraph.inlines) {
		if (options.hideDeleted && inline.change?.kind === 'deletion') continue;
		if (inline.type === 'text') text += inline.text;
		else if (inlineLength(inline) === 1) text += '￼';
	}
	return text;
}

/** A paragraph and where it lives: [block] or [table, row, cell, block, ...]. */
export interface ParagraphRef {
	paragraph: ParagraphNode;
	path: number[];
	/** Document order. */
	index: number;
}

export function listParagraphs(blocks: readonly BlockNode[]): ParagraphRef[] {
	const out: ParagraphRef[] = [];
	const walk = (list: readonly BlockNode[], prefix: number[]) => {
		list.forEach((block, index) => {
			if (block.type === 'paragraph') {
				out.push({ paragraph: block, path: [...prefix, index], index: out.length });
			} else if (block.type === 'table') {
				block.rows.forEach((row, rowIndex) =>
					row.cells.forEach((cell, cellIndex) =>
						walk(cell.blocks, [...prefix, index, rowIndex, cellIndex])
					)
				);
			}
		});
	};
	walk(blocks, []);
	return out;
}

export function findParagraph(blocks: readonly BlockNode[], id: string): ParagraphRef | null {
	return listParagraphs(blocks).find((ref) => ref.paragraph.id === id) ?? null;
}

/** The block at a path. */
export function getBlock(blocks: readonly BlockNode[], path: readonly number[]): BlockNode | undefined {
	let list = blocks;
	for (let depth = 0; depth < path.length; depth += 3) {
		const block = list[path[depth]];
		if (depth === path.length - 1) return block;
		if (block?.type !== 'table') return undefined;
		list = block.rows[path[depth + 1]]?.cells[path[depth + 2]]?.blocks ?? [];
	}
	return undefined;
}

/** Copies of the containers along a path, with the block list at its end replaced. */
export function updateContainer(
	blocks: readonly BlockNode[],
	containerPath: readonly number[],
	update: (list: BlockNode[]) => BlockNode[]
): BlockNode[] {
	if (containerPath.length === 0) return update([...blocks]);
	const [tableIndex, rowIndex, cellIndex, ...rest] = containerPath;
	const table = blocks[tableIndex];
	if (table?.type !== 'table') return [...blocks];
	const rows = table.rows.map((row, r) =>
		r !== rowIndex
			? row
			: {
					...row,
					cells: row.cells.map((cell, c) =>
						c !== cellIndex ? cell : { ...cell, blocks: updateContainer(cell.blocks, rest, update) }
					)
				}
	);
	const next = [...blocks];
	next[tableIndex] = { ...table, rows };
	return next;
}

/** Replaces the block at a path with zero or more blocks. */
export function replaceBlock(
	blocks: readonly BlockNode[],
	path: readonly number[],
	replacement: BlockNode[]
): BlockNode[] {
	const index = path[path.length - 1];
	return updateContainer(blocks, path.slice(0, -1), (list) => {
		list.splice(index, 1, ...replacement);
		return list;
	});
}
