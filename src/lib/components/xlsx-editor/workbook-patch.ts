// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Export that keeps the file's formatting. SheetJS Community Edition does not
// write cell styles, so instead of re-serializing the workbook this writes
// the edited cells into the original package: only the <c> elements of edited
// cells change (keeping their style index `s`), new cells go in row and
// column order, and every other part (styles.xml, theme, column widths, row
// heights, merges, frozen panes, sheet order and names, defined names,
// drawings) is kept as it was. Style edits from the editor's toolbar are
// appended to styles.xml as new cell formats cloned from the cell's own, so
// its number format, borders and font stay. Browser-only: it uses DOMParser
// and XMLSerializer, and loads jszip with a dynamic import.
import type JSZip from 'jszip';
import { XLSX_ERROR_CODES, XlsxCellError } from '../../engines/xlsx/xlsx.js';
import {
	child,
	children,
	decodeCellRef,
	descendants,
	encodeCellRef,
	numberAttr,
	parseXml,
	readPart,
	readWorkbookParts,
	relsPath,
	SPREADSHEET_NS,
	type WorkbookParts
} from '../../engines/xlsx/package.js';
import type { XlsxMergeRange } from '../../engines/xlsx/formatting.js';
import type { CellValue } from './formulas.js';

/** One side of a cell border: a line style (thin, medium, thick, dashed, dotted, double, hair) and color. */
export interface BorderEdgeEdit {
	style: string;
	/** `#rrggbb`; leave out for the automatic color. */
	color?: string;
}

/**
 * Style edits layered over a cell's own format; undefined keeps the file's.
 * `null` removes what the file has (no fill, no border on that side).
 */
export interface CellStyleEdit {
	bold?: boolean;
	italic?: boolean;
	underline?: boolean;
	strike?: boolean;
	fontName?: string;
	/** Font size in points. */
	fontSize?: number;
	/** Font color as `#rrggbb`. */
	color?: string;
	/** Solid fill as `#rrggbb`, or null for no fill. */
	fill?: string | null;
	align?: 'left' | 'center' | 'right';
	vertical?: 'top' | 'center' | 'bottom';
	wrap?: boolean;
	/** Shrink to fit, upstream's More alignment items. */
	shrink?: boolean;
	/** Number format code, e.g. `0.00%`; `General` for none. */
	numberFormat?: string;
	border?: Partial<Record<'top' | 'right' | 'bottom' | 'left', BorderEdgeEdit | null>>;
}

/** One edited cell, by zero-based row and column. */
export interface CellPatch {
	row: number;
	col: number;
	/** New content; leave out to keep the cell's value (a style-only edit). */
	content?: {
		/** A literal, or the result saved with `formula`. Null is blank. */
		value: CellValue;
		/** Formula text without the leading `=`. Text starting with `=` in `value` stays text. */
		formula?: string;
	};
	style?: CellStyleEdit;
	/** The cell's own cellXfs index, when sort or fill moved another cell's format here; `style` applies over it. */
	base?: number;
}

export interface SheetPatch {
	/** Sheet name as in the workbook. */
	name: string;
	cells: CellPatch[];
	/**
	 * The sheet's formulas (text without `=`, keyed by zero-based `row:col`),
	 * used to write out the cells of a shared formula whose first cell was edited.
	 */
	formulas?: Record<string, string>;
	/** The sheet's merged ranges, zero-based and inclusive; replaces the file's when given. */
	merges?: XlsxMergeRange[];
	/** Resized columns: width in pixels at 100% zoom by zero-based column. */
	columnWidths?: Record<number, number>;
}

const XML_NS = 'http://www.w3.org/XML/1998/namespace';
// CT_Workbook children that come after calcPr, in schema order.
const AFTER_CALC_PR = [
	'oleSize',
	'customWorkbookViews',
	'pivotCaches',
	'smartTagPr',
	'smartTagTypes',
	'webPublishing',
	'fileRecoveryPr',
	'webPublishObjects',
	'extLst'
];

function parseStrict(xml: string, path: string): Document {
	const doc = parseXml(xml);
	if (doc.getElementsByTagName('parsererror').length > 0 || !doc.documentElement) {
		throw new Error(`Cannot export: the workbook part ${path} is not valid XML.`);
	}
	return doc;
}

/** Serializes a part, keeping the original XML declaration (XMLSerializer drops it). */
function serialize(doc: Document, originalXml: string): string {
	const declaration = /^\s*<\?xml[^?]*\?>/.exec(originalXml)?.[0].trim();
	const body = new XMLSerializer().serializeToString(doc);
	return declaration ? `${declaration}\n${body}` : body;
}

/** Creates an element in the namespace (and prefix) of `like`. */
function createLike(like: Element, name: string): Element {
	const doc = like.ownerDocument;
	return doc.createElementNS(like.namespaceURI, like.prefix ? `${like.prefix}:${name}` : name);
}

/** Writes a cell's value (and formula) in place, keeping `r`, `s` and extLst. */
function writeContent(cell: Element, value: CellValue, formula: string | undefined): void {
	for (const node of Array.from(cell.children)) {
		if (['f', 'v', 'is'].includes(node.localName)) node.remove();
	}
	for (const name of ['t', 'cm', 'vm']) cell.removeAttribute(name);
	const before = child(cell, 'extLst') ?? null;
	const add = (name: string, text: string): Element => {
		const element = createLike(cell, name);
		element.textContent = text;
		cell.insertBefore(element, before);
		return element;
	};
	if (typeof value === 'number' && !Number.isFinite(value)) value = new XlsxCellError('#NUM!');
	if (formula !== undefined) add('f', formula);
	if (value === null) return;
	if (typeof value === 'number') {
		add('v', String(value));
	} else if (typeof value === 'boolean') {
		cell.setAttribute('t', 'b');
		add('v', value ? '1' : '0');
	} else if (value instanceof XlsxCellError && XLSX_ERROR_CODES[value.code] !== undefined) {
		cell.setAttribute('t', 'e');
		add('v', value.code);
	} else if (formula !== undefined) {
		// A formula's text result (or an error Excel has no code for).
		cell.setAttribute('t', 'str');
		add('v', String(value));
	} else {
		cell.setAttribute('t', 'inlineStr');
		const inline = createLike(cell, 'is');
		const text = createLike(cell, 't');
		text.setAttributeNS(XML_NS, 'xml:space', 'preserve');
		text.textContent = String(value);
		inline.append(text);
		cell.insertBefore(inline, before);
	}
}

/** A worksheet's rows and cells by zero-based index, with implicit indexes made explicit. */
class SheetCells {
	readonly rows = new Map<number, Element>();
	readonly cells = new Map<string, Element>();
	private readonly rowStyles = new Map<number, number>();
	private readonly columnStyles: { min: number; max: number; style: number }[] = [];

	constructor(
		readonly root: Element,
		readonly sheetData: Element
	) {
		let rowIndex = -1;
		for (const row of children(sheetData, 'row')) {
			const r = numberAttr(row, 'r');
			rowIndex = r ? r - 1 : rowIndex + 1;
			if (!r) row.setAttribute('r', String(rowIndex + 1));
			this.rows.set(rowIndex, row);
			const rowStyle = numberAttr(row, 's');
			if (rowStyle && row.getAttribute('customFormat') === '1') this.rowStyles.set(rowIndex, rowStyle);
			let colIndex = -1;
			for (const cell of children(row, 'c')) {
				const ref = cell.getAttribute('r');
				const position = ref ? decodeCellRef(ref) : null;
				colIndex = position ? position.col : colIndex + 1;
				if (!position) cell.setAttribute('r', encodeCellRef(rowIndex, colIndex));
				this.cells.set(`${rowIndex}:${colIndex}`, cell);
			}
		}
		for (const col of descendants(root, 'col')) {
			const min = numberAttr(col, 'min');
			const style = numberAttr(col, 'style');
			if (min && style) this.columnStyles.push({ min: min - 1, max: (numberAttr(col, 'max') ?? min) - 1, style });
		}
	}

	/** The format a new cell takes: its row's, else its column's, as spreadsheets do. */
	inheritedStyle(row: number, col: number): number | undefined {
		return (
			this.rowStyles.get(row) ??
			this.columnStyles.find((range) => col >= range.min && col <= range.max)?.style
		);
	}

	private row(index: number): Element {
		let row = this.rows.get(index);
		if (row) return row;
		row = createLike(this.sheetData, 'row');
		row.setAttribute('r', String(index + 1));
		const next = [...this.rows.keys()].filter((key) => key > index).sort((a, b) => a - b)[0];
		this.sheetData.insertBefore(row, next === undefined ? null : (this.rows.get(next) ?? null));
		this.rows.set(index, row);
		return row;
	}

	/** The cell element, created in column order (with its inherited format) when missing. */
	cell(rowIndex: number, colIndex: number): Element {
		const key = `${rowIndex}:${colIndex}`;
		let cell = this.cells.get(key);
		if (cell) return cell;
		const row = this.row(rowIndex);
		cell = createLike(row, 'c');
		cell.setAttribute('r', encodeCellRef(rowIndex, colIndex));
		const inherited = this.inheritedStyle(rowIndex, colIndex);
		if (inherited) cell.setAttribute('s', String(inherited));
		const next = children(row, 'c').find(
			(other) => (decodeCellRef(other.getAttribute('r') ?? '')?.col ?? -1) > colIndex
		);
		row.insertBefore(cell, next ?? child(row, 'extLst') ?? null);
		this.cells.set(key, cell);
		return cell;
	}

	has(row: number, col: number): boolean {
		return this.cells.has(`${row}:${col}`);
	}

	remove(row: number, col: number): void {
		const key = `${row}:${col}`;
		this.cells.get(key)?.remove();
		this.cells.delete(key);
	}
}

/**
 * Before an edit replaces the first cell of a shared formula, write the other
 * cells of the group as their own formulas (from `formulas`), since they only
 * point back at the first cell's text.
 */
function unshareFormula(sheet: SheetCells, cell: Element, formulas: Record<string, string>): void {
	const shared = child(cell, 'f');
	if (shared?.getAttribute('t') !== 'shared' || !shared.getAttribute('ref')) return;
	const group = shared.getAttribute('si');
	for (const [key, other] of sheet.cells) {
		const formula = child(other, 'f');
		if (other === cell || formula?.getAttribute('t') !== 'shared') continue;
		if (formula.getAttribute('si') !== group) continue;
		const text = formulas[key];
		if (text === undefined) {
			formula.remove();
			continue;
		}
		formula.removeAttribute('t');
		formula.removeAttribute('si');
		formula.removeAttribute('ref');
		formula.textContent = text;
	}
}

interface Extent {
	minRow: number;
	minCol: number;
	maxRow: number;
	maxCol: number;
}

/** Grows the dimension to cover the edited cells, at both ends. */
function widenDimension(root: Element, extent: Extent): void {
	if (extent.maxRow < 0) return;
	const dimension = child(root, 'dimension');
	const [start, end] = (dimension?.getAttribute('ref') ?? '').split(':');
	const from = start ? decodeCellRef(start) : null;
	const to = (end ? decodeCellRef(end) : from) ?? from;
	if (!dimension || !from || !to) return;
	const first = { row: Math.min(from.row, extent.minRow), col: Math.min(from.col, extent.minCol) };
	const last = { row: Math.max(to.row, extent.maxRow), col: Math.max(to.col, extent.maxCol) };
	dimension.setAttribute('ref', `${encodeCellRef(first.row, first.col)}:${encodeCellRef(last.row, last.col)}`);
}

/** `#rrggbb` as a SpreadsheetML ARGB color. */
function argb(hex: string): string {
	return `FF${hex.replace('#', '').toUpperCase()}`;
}

const BORDER_ORDER = ['start', 'end', 'left', 'right', 'top', 'bottom', 'diagonal', 'vertical', 'horizontal'];

// CT_Worksheet children that come after mergeCells, in schema order.
const AFTER_MERGE_CELLS = [
	'phoneticPr',
	'conditionalFormatting',
	'dataValidations',
	'hyperlinks',
	'printOptions',
	'pageMargins',
	'pageSetup',
	'headerFooter',
	'rowBreaks',
	'colBreaks',
	'customProperties',
	'cellWatches',
	'ignoredErrors',
	'smartTags',
	'drawing',
	'legacyDrawing',
	'legacyDrawingHF',
	'drawingHF',
	'picture',
	'oleObjects',
	'controls',
	'webPublishItems',
	'tableParts',
	'extLst'
];

/** Replaces a worksheet's merged ranges. */
function writeMerges(root: Element, merges: readonly XlsxMergeRange[]): void {
	for (const old of children(root, 'mergeCells')) old.remove();
	if (merges.length === 0) return;
	const mergeCells = createLike(root, 'mergeCells');
	mergeCells.setAttribute('count', String(merges.length));
	for (const merge of merges) {
		const cell = createLike(root, 'mergeCell');
		cell.setAttribute(
			'ref',
			`${encodeCellRef(merge.startRow, merge.startCol)}:${encodeCellRef(merge.endRow, merge.endCol)}`
		);
		mergeCells.append(cell);
	}
	const next = Array.from(root.children).find((node) => AFTER_MERGE_CELLS.includes(node.localName));
	root.insertBefore(mergeCells, next ?? null);
}

/** Appends cell formats for style edits to styles.xml, cloned from each cell's own format. */
class StyleSheet {
	private readonly created = new Map<string, number>();

	constructor(readonly doc: Document | null) {}

	get changed(): boolean {
		return this.created.size > 0;
	}

	/** The cellXfs index for `edit` applied over format `base`. */
	derive(base: number, edit: CellStyleEdit): number {
		const root = this.doc?.documentElement;
		const cellXfs = root ? child(root, 'cellXfs') : undefined;
		const formats = cellXfs ? children(cellXfs, 'xf') : [];
		const source = formats[base] ?? formats[0];
		if (!root || !cellXfs || !source) return base;
		const key = `${base}|${JSON.stringify(Object.entries(edit).sort(([a], [b]) => (a < b ? -1 : 1)))}`;
		const known = this.created.get(key);
		if (known !== undefined) return known;

		const xf = source.cloneNode(true) as Element;
		this.editFont(root, xf, edit);
		if (edit.fill !== undefined) {
			const fills = child(root, 'fills');
			if (edit.fill === null) {
				// fills[0] is always the "none" pattern.
				xf.setAttribute('fillId', '0');
				xf.setAttribute('applyFill', '1');
			} else if (fills && /^#[0-9a-f]{6}$/i.test(edit.fill)) {
				const fill = createLike(fills, 'fill');
				const pattern = createLike(fills, 'patternFill');
				pattern.setAttribute('patternType', 'solid');
				const fg = createLike(fills, 'fgColor');
				fg.setAttribute('rgb', argb(edit.fill));
				const bg = createLike(fills, 'bgColor');
				bg.setAttribute('indexed', '64');
				pattern.append(fg, bg);
				fill.append(pattern);
				xf.setAttribute('fillId', String(this.append(fills, fill, 'fill')));
				xf.setAttribute('applyFill', '1');
			}
		}
		if (edit.border) this.editBorder(root, xf, edit.border);
		if (edit.numberFormat !== undefined) {
			xf.setAttribute('numFmtId', String(this.numberFormatId(root, edit.numberFormat)));
			xf.setAttribute('applyNumberFormat', '1');
		}
		if (
			edit.align !== undefined ||
			edit.vertical !== undefined ||
			edit.wrap !== undefined ||
			edit.shrink !== undefined
		) {
			let alignment = child(xf, 'alignment');
			if (!alignment) {
				alignment = createLike(xf, 'alignment');
				xf.insertBefore(alignment, xf.firstElementChild);
			}
			if (edit.align !== undefined) alignment.setAttribute('horizontal', edit.align);
			if (edit.vertical !== undefined) alignment.setAttribute('vertical', edit.vertical);
			if (edit.wrap) alignment.setAttribute('wrapText', '1');
			else if (edit.wrap === false) alignment.removeAttribute('wrapText');
			if (edit.shrink) alignment.setAttribute('shrinkToFit', '1');
			else if (edit.shrink === false) alignment.removeAttribute('shrinkToFit');
			xf.setAttribute('applyAlignment', '1');
		}
		const index = this.append(cellXfs, xf, 'xf');
		this.created.set(key, index);
		return index;
	}

	/** A new font cloned from the format's own, with the edited properties. */
	private editFont(root: Element, xf: Element, edit: CellStyleEdit): void {
		const toggles = { b: edit.bold, i: edit.italic, strike: edit.strike, u: edit.underline };
		const touched =
			Object.values(toggles).some((value) => value !== undefined) ||
			edit.fontName !== undefined ||
			edit.fontSize !== undefined ||
			edit.color !== undefined;
		const fonts = child(root, 'fonts');
		if (!touched || !fonts) return;
		const font = children(fonts, 'font')[numberAttr(xf, 'fontId') ?? 0];
		const next = (font?.cloneNode(true) as Element | undefined) ?? createLike(fonts, 'font');
		// Toggles go first, in Excel's order (b, i, strike, u).
		for (const [name, on] of Object.entries(toggles)) {
			if (on === undefined) continue;
			for (const old of children(next, name)) old.remove();
		}
		const first = next.firstElementChild;
		for (const [name, on] of Object.entries(toggles)) {
			if (on) next.insertBefore(createLike(next, name), first);
		}
		const setValue = (name: string, attr: string, value: string) => {
			let element = child(next, name);
			if (!element) {
				element = createLike(next, name);
				next.append(element);
			}
			for (const old of Array.from(element.attributes)) element.removeAttribute(old.name);
			element.setAttribute(attr, value);
		};
		if (edit.fontSize !== undefined) setValue('sz', 'val', String(edit.fontSize));
		if (edit.color !== undefined) setValue('color', 'rgb', argb(edit.color));
		if (edit.fontName !== undefined) {
			setValue('name', 'val', edit.fontName);
			// A theme font scheme would override the name.
			for (const old of children(next, 'scheme')) old.remove();
		}
		xf.setAttribute('fontId', String(this.append(fonts, next, 'font')));
		xf.setAttribute('applyFont', '1');
	}

	/** A new border cloned from the format's own, with the edited sides. */
	private editBorder(root: Element, xf: Element, edit: NonNullable<CellStyleEdit['border']>): void {
		const borders = child(root, 'borders');
		if (!borders) return;
		const border = children(borders, 'border')[numberAttr(xf, 'borderId') ?? 0];
		const next = (border?.cloneNode(true) as Element | undefined) ?? createLike(borders, 'border');
		for (const [side, value] of Object.entries(edit)) {
			if (value === undefined) continue;
			let element = child(next, side);
			if (!element) {
				element = createLike(next, side);
				const later = Array.from(next.children).find(
					(node) => BORDER_ORDER.indexOf(node.localName) > BORDER_ORDER.indexOf(side)
				);
				next.insertBefore(element, later ?? null);
			}
			element.replaceChildren();
			element.removeAttribute('style');
			if (!value) continue;
			element.setAttribute('style', value.style);
			const color = createLike(next, 'color');
			if (value.color) color.setAttribute('rgb', argb(value.color));
			else color.setAttribute('auto', '1');
			element.append(color);
		}
		xf.setAttribute('borderId', String(this.append(borders, next, 'border')));
		xf.setAttribute('applyBorder', '1');
	}

	/** The id of a number format code: 0 for General, else a custom entry (reused when present). */
	private numberFormatId(root: Element, code: string): number {
		if (code === 'General') return 0;
		let numFmts = child(root, 'numFmts');
		if (!numFmts) {
			numFmts = createLike(root, 'numFmts');
			numFmts.setAttribute('count', '0');
			// numFmts is the first child of styleSheet.
			root.insertBefore(numFmts, root.firstElementChild);
		}
		const existing = children(numFmts, 'numFmt');
		const same = existing.find((fmt) => fmt.getAttribute('formatCode') === code);
		if (same) return numberAttr(same, 'numFmtId') ?? 0;
		// Custom formats start at 164; lower ids are built in.
		const id = Math.max(163, ...existing.map((fmt) => numberAttr(fmt, 'numFmtId') ?? 0)) + 1;
		const fmt = createLike(numFmts, 'numFmt');
		fmt.setAttribute('numFmtId', String(id));
		fmt.setAttribute('formatCode', code);
		this.append(numFmts, fmt, 'numFmt');
		return id;
	}

	private append(container: Element, element: Element, name: string): number {
		container.append(element);
		const count = children(container, name).length;
		if (container.hasAttribute('count')) container.setAttribute('count', String(count));
		return count - 1;
	}
}

/** Removes the calculation chain: it lists formula cells, and Excel rebuilds it. */
async function dropCalcChain(
	zip: JSZip,
	workbookPath: string,
	calcChainPath: string | undefined
): Promise<void> {
	if (!calcChainPath) return;
	zip.remove(calcChainPath);
	const relsPart = relsPath(workbookPath);
	const relsXml = await readPart(zip, relsPart);
	if (relsXml) {
		const rels = parseStrict(relsXml, relsPart);
		for (const rel of descendants(rels, 'Relationship')) {
			if ((rel.getAttribute('Type') ?? '').endsWith('/calcChain')) rel.remove();
		}
		zip.file(relsPart, serialize(rels, relsXml));
	}
	const typesXml = await readPart(zip, '[Content_Types].xml');
	if (typesXml) {
		const types = parseStrict(typesXml, '[Content_Types].xml');
		for (const override of descendants(types, 'Override')) {
			if (override.getAttribute('PartName') === `/${calcChainPath}`) override.remove();
		}
		zip.file('[Content_Types].xml', serialize(types, typesXml));
	}
}

/** Sets calcPr fullCalcOnLoad so spreadsheet apps recompute formulas on open. */
function requestRecalculation(workbook: Document): void {
	const root = workbook.documentElement;
	let calcPr = child(root, 'calcPr');
	if (!calcPr) {
		calcPr = createLike(root, 'calcPr');
		const next = Array.from(root.children).find((node) => AFTER_CALC_PR.includes(node.localName));
		root.insertBefore(calcPr, next ?? null);
	}
	calcPr.setAttribute('fullCalcOnLoad', '1');
}

const RELATIONSHIPS_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WORKSHEET_TYPE = `${RELATIONSHIPS_NS}/worksheet`;
const WORKSHEET_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
const STYLES_TYPE = `${RELATIONSHIPS_NS}/styles`;
const STYLES_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml';
/** The minimal stylesheet Excel writes, for a package that has none. */
const DEFAULT_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${SPREADSHEET_NS}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/**
 * Writes a stylesheet created for a package that had none at `path`, with its
 * workbook relationship (unless one already points there) and content type.
 */
async function addStylesPart(
	zip: JSZip,
	workbookPath: string,
	path: string,
	hasRelationship: boolean
): Promise<void> {
	if (!hasRelationship) {
		const relsPart = relsPath(workbookPath);
		const rels = await readDoc(zip, relsPart);
		const relRoot = rels.doc.documentElement;
		const ids = new Set(children(relRoot, 'Relationship').map((rel) => rel.getAttribute('Id')));
		let r = 1;
		while (ids.has(`rId${r}`)) r += 1;
		const rel = createLike(relRoot, 'Relationship');
		rel.setAttribute('Id', `rId${r}`);
		rel.setAttribute('Type', STYLES_TYPE);
		const folder = workbookPath.slice(0, workbookPath.lastIndexOf('/') + 1);
		rel.setAttribute('Target', path.startsWith(folder) ? path.slice(folder.length) : `/${path}`);
		relRoot.append(rel);
		zip.file(relsPart, serialize(rels.doc, rels.xml));
	}
	const types = await readDoc(zip, '[Content_Types].xml');
	const overrides = descendants(types.doc, 'Override');
	if (!overrides.some((override) => override.getAttribute('PartName') === `/${path}`)) {
		const override = createLike(types.doc.documentElement, 'Override');
		override.setAttribute('PartName', `/${path}`);
		override.setAttribute('ContentType', STYLES_CONTENT_TYPE);
		types.doc.documentElement.append(override);
		zip.file('[Content_Types].xml', serialize(types.doc, types.xml));
	}
}

/** Whether a package is a macro-enabled workbook (.xlsm), by its workbook content type. */
export async function isMacroEnabledWorkbook(bytes: Uint8Array): Promise<boolean> {
	const { default: JSZip } = await import('jszip');
	const zip = await JSZip.loadAsync(bytes).catch(() => null);
	return (await zip?.file('[Content_Types].xml')?.async('string'))?.includes('sheet.macroEnabled.main+xml') ?? false;
}

/** Reads a part as a strict XML document, with its text for re-serializing. */
async function readDoc(zip: JSZip, path: string): Promise<{ doc: Document; xml: string }> {
	const xml = await readPart(zip, path);
	if (!xml) throw new Error(`Cannot export: the workbook part ${path} is missing.`);
	return { doc: parseStrict(xml, path), xml };
}

/**
 * Makes the workbook's sheets exactly `names`, in that order: sheets not
 * listed are removed (part, relationship, content type, and defined names
 * scoped to them), and new names get an empty worksheet part.
 */
async function syncSheets(zip: JSZip, parts: WorkbookParts, names: readonly string[]): Promise<void> {
	const workbook = parseStrict(parts.workbookXml, parts.workbookPath);
	const relsPart = relsPath(parts.workbookPath);
	const rels = await readDoc(zip, relsPart);
	const types = await readDoc(zip, '[Content_Types].xml');
	const relRoot = rels.doc.documentElement;
	const sheetsEl = descendants(workbook, 'sheets')[0];
	if (!sheetsEl) throw new Error('Cannot export: the workbook lists no sheets.');
	const relId = (sheet: Element) =>
		Array.from(sheet.attributes).find(
			(attr) => attr.localName === 'id' && attr.namespaceURI === RELATIONSHIPS_NS
		)?.value;
	const sheetEls = children(sheetsEl, 'sheet');

	// Removed sheets, last first so defined-name sheet indexes shift correctly.
	for (let index = sheetEls.length - 1; index >= 0; index -= 1) {
		const sheet = sheetEls[index] as Element;
		if (names.includes(sheet.getAttribute('name') ?? '')) continue;
		const id = relId(sheet);
		const path = parts.sheets.find((part) => part.name === sheet.getAttribute('name'))?.path;
		for (const rel of children(relRoot, 'Relationship')) if (rel.getAttribute('Id') === id) rel.remove();
		if (path) {
			zip.remove(path);
			zip.remove(relsPath(path));
			for (const override of descendants(types.doc, 'Override')) {
				if (override.getAttribute('PartName') === `/${path}`) override.remove();
			}
		}
		for (const name of descendants(workbook, 'definedName')) {
			const local = numberAttr(name, 'localSheetId');
			if (local === undefined) continue;
			if (local === index) name.remove();
			else if (local > index) name.setAttribute('localSheetId', String(local - 1));
		}
		sheet.remove();
	}
	for (const view of descendants(workbook, 'workbookView')) {
		for (const attr of ['activeTab', 'firstSheet']) {
			if ((numberAttr(view, attr) ?? 0) >= names.length) view.setAttribute(attr, '0');
		}
	}

	// New sheets: an empty worksheet part each.
	const folder = parts.workbookPath.slice(0, parts.workbookPath.lastIndexOf('/') + 1);
	const existing = new Map(children(sheetsEl, 'sheet').map((sheet) => [sheet.getAttribute('name'), sheet]));
	let sheetId = Math.max(0, ...children(sheetsEl, 'sheet').map((sheet) => numberAttr(sheet, 'sheetId') ?? 0));
	for (const name of names) {
		if (existing.has(name)) continue;
		let n = 1;
		while (zip.file(`${folder}worksheets/sheet${n}.xml`)) n += 1;
		const path = `${folder}worksheets/sheet${n}.xml`;
		zip.file(
			path,
			`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="${SPREADSHEET_NS}" xmlns:r="${RELATIONSHIPS_NS}"><dimension ref="A1"/><sheetData/></worksheet>`
		);
		let r = 1;
		const ids = new Set(children(relRoot, 'Relationship').map((rel) => rel.getAttribute('Id')));
		while (ids.has(`rId${r}`)) r += 1;
		const rel = createLike(relRoot, 'Relationship');
		rel.setAttribute('Id', `rId${r}`);
		rel.setAttribute('Type', WORKSHEET_TYPE);
		rel.setAttribute('Target', `worksheets/sheet${n}.xml`);
		relRoot.append(rel);
		const override = createLike(types.doc.documentElement, 'Override');
		override.setAttribute('PartName', `/${path}`);
		override.setAttribute('ContentType', WORKSHEET_CONTENT_TYPE);
		types.doc.documentElement.append(override);
		const sheet = createLike(sheetsEl, 'sheet');
		sheet.setAttribute('name', name);
		sheetId += 1;
		sheet.setAttribute('sheetId', String(sheetId));
		sheet.setAttributeNS(RELATIONSHIPS_NS, 'r:id', `rId${r}`);
		existing.set(name, sheet);
	}
	// Tab order follows `names`.
	for (const name of names) sheetsEl.append(existing.get(name) as Element);

	zip.file(parts.workbookPath, serialize(workbook, parts.workbookXml));
	zip.file(relsPart, serialize(rels.doc, rels.xml));
	zip.file('[Content_Types].xml', serialize(types.doc, types.xml));
}

/** Pixels at 100% zoom as a SpreadsheetML column width (characters of the default font). */
export function pixelsToColumnWidth(pixels: number): number {
	return Number((pixels / 7).toFixed(4));
}

/** Sets column widths, splitting `<col>` ranges so only the given columns change. */
function writeColumnWidths(root: Element, widths: Record<number, number>): void {
	let cols = child(root, 'cols');
	if (!cols) {
		cols = createLike(root, 'cols');
		// cols comes right before sheetData.
		root.insertBefore(cols, child(root, 'sheetData') ?? null);
	}
	for (const [key, pixels] of Object.entries(widths)) {
		const index = Number(key) + 1;
		const existing = children(cols, 'col').find(
			(col) => (numberAttr(col, 'min') ?? 0) <= index && index <= (numberAttr(col, 'max') ?? 0)
		);
		let target: Element;
		if (existing) {
			const min = numberAttr(existing, 'min') ?? index;
			const max = numberAttr(existing, 'max') ?? index;
			// Split the range around the column; the pieces keep its other settings.
			for (const [from, to] of [
				[min, index - 1],
				[index + 1, max]
			] as const) {
				if (from > to) continue;
				const piece = existing.cloneNode(true) as Element;
				piece.setAttribute('min', String(from));
				piece.setAttribute('max', String(to));
				cols.insertBefore(piece, from < index ? existing : existing.nextSibling);
			}
			target = existing;
		} else {
			target = createLike(cols, 'col');
			const next = children(cols, 'col').find((col) => (numberAttr(col, 'min') ?? 0) > index);
			cols.insertBefore(target, next ?? null);
		}
		target.setAttribute('min', String(index));
		target.setAttribute('max', String(index));
		target.setAttribute('width', String(pixelsToColumnWidth(pixels)));
		target.setAttribute('customWidth', '1');
	}
}

/**
 * Writes sheet edits into the original .xlsx package and returns the new
 * bytes. Parts with no edits are kept as they were. With `sheetNames`, the
 * workbook's sheets become exactly those, in that order (sheets are added or
 * removed). Rejects when `original` is not an .xlsx package (e.g. .xls or CSV
 * bytes) or names an unknown sheet; callers can fall back to a plain SheetJS
 * export then.
 */
export async function patchWorkbookBytes(
	original: ArrayBuffer | Uint8Array,
	sheets: SheetPatch[],
	options: { sheetNames?: readonly string[] } = {}
): Promise<Uint8Array> {
	const { default: JSZip } = await import('jszip');
	const zip = await JSZip.loadAsync(original);
	let parts = await readWorkbookParts(zip);
	if (!parts) throw new Error('Cannot export: the source file is not an .xlsx workbook.');
	const names = options.sheetNames;
	const sheetsChanged =
		names !== undefined &&
		(names.length !== parts.sheets.length || names.some((name, index) => parts?.sheets[index]?.name !== name));
	const edits = sheets.filter(
		(sheet) => sheet.cells.length > 0 || sheet.merges !== undefined || sheet.columnWidths !== undefined
	);
	if (edits.length === 0 && !sheetsChanged) return new Uint8Array(original);
	// A deleted sheet can be in the calc chain, and formulas that read it hold stale results.
	const sheetRemoved = names !== undefined && parts.sheets.some((sheet) => !names.includes(sheet.name));
	if (sheetsChanged && names) {
		if (names.length === 0) throw new Error('Cannot export a workbook without sheets.');
		await syncSheets(zip, parts, names);
		parts = (await readWorkbookParts(zip)) as WorkbookParts;
	}

	const stylesRel = parts.relOfType('/styles');
	let stylesXml = await readPart(zip, stylesRel);
	// A package without a stylesheet gets Excel's default one when a style edit needs it.
	const createStyles = !stylesXml && edits.some((edit) => edit.cells.some((cell) => cell.style));
	if (createStyles) stylesXml = DEFAULT_STYLES;
	const stylesPath =
		stylesRel ?? `${parts.workbookPath.slice(0, parts.workbookPath.lastIndexOf('/') + 1)}styles.xml`;
	const styles = new StyleSheet(stylesXml ? parseStrict(stylesXml, stylesPath) : null);
	let contentChanged = false;

	for (const edit of edits) {
		const part = parts.sheets.find((sheet) => sheet.name === edit.name);
		if (!part) throw new Error(`Cannot export: the workbook has no sheet named "${edit.name}".`);
		const xml = await readPart(zip, part.path);
		if (!xml) throw new Error(`Cannot export: the sheet part ${part.path} is missing.`);
		const doc = parseStrict(xml, part.path);
		const root = doc.documentElement;
		const sheetData = child(root, 'sheetData');
		if (!sheetData) throw new Error(`Cannot export: ${part.path} has no sheetData.`);
		const sheet = new SheetCells(root, sheetData);
		const extent: Extent = { minRow: Infinity, minCol: Infinity, maxRow: -1, maxCol: -1 };

		for (const patch of edit.cells) {
			const existing = sheet.has(patch.row, patch.col) ? sheet.cell(patch.row, patch.col) : null;
			if (patch.content) {
				contentChanged = true;
				if (existing) unshareFormula(sheet, existing, edit.formulas ?? {});
			}
			const blank = patch.content?.value === null && patch.content.formula === undefined;
			if (blank && !patch.style && patch.base === undefined) {
				// Clearing keeps a formatted cell's format; a blank, unformatted cell is no cell at all.
				if (!existing) continue;
				if (!existing.getAttribute('s')) {
					sheet.remove(patch.row, patch.col);
					continue;
				}
			}
			const cell = sheet.cell(patch.row, patch.col);
			if (patch.content) writeContent(cell, patch.content.value, patch.content.formula);
			// Written even when 0: a cell without `s` would take its row's format on reopening.
			if (patch.base !== undefined) cell.setAttribute('s', String(patch.base));
			if (patch.style) {
				const base = numberAttr(cell, 's') ?? 0;
				const style = styles.derive(base, patch.style);
				if (style) cell.setAttribute('s', String(style));
				else cell.removeAttribute('s');
			}
			extent.minRow = Math.min(extent.minRow, patch.row);
			extent.minCol = Math.min(extent.minCol, patch.col);
			extent.maxRow = Math.max(extent.maxRow, patch.row);
			extent.maxCol = Math.max(extent.maxCol, patch.col);
		}
		widenDimension(root, extent);
		if (edit.merges) writeMerges(root, edit.merges);
		if (edit.columnWidths) writeColumnWidths(root, edit.columnWidths);
		zip.file(part.path, serialize(doc, xml));
	}

	if (styles.changed && styles.doc && stylesXml) {
		zip.file(stylesPath, serialize(styles.doc, stylesXml));
		if (createStyles) await addStylesPart(zip, parts.workbookPath, stylesPath, stylesRel !== undefined);
	}
	if (contentChanged || sheetRemoved) {
		await dropCalcChain(zip, parts.workbookPath, parts.relOfType('/calcChain'));
		const workbook = parseStrict(parts.workbookXml, parts.workbookPath);
		requestRecalculation(workbook);
		zip.file(parts.workbookPath, serialize(workbook, parts.workbookXml));
	}
	return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
