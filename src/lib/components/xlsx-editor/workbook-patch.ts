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
	relsPath
} from '../../engines/xlsx/package.js';
import type { CellValue } from './formulas.js';

/** Style edits layered over a cell's own format; undefined keeps the file's. */
export interface CellStyleEdit {
	bold?: boolean;
	align?: 'left' | 'center' | 'right';
	/** Solid fill as `#rrggbb`. */
	fill?: string;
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

function widenDimension(root: Element, extent: { row: number; col: number }): void {
	const dimension = child(root, 'dimension');
	const [start, end] = (dimension?.getAttribute('ref') ?? '').split(':');
	const from = start ? decodeCellRef(start) : null;
	const to = (end ? decodeCellRef(end) : from) ?? from;
	if (!dimension || !from || !to) return;
	const last = { row: Math.max(to.row, extent.row), col: Math.max(to.col, extent.col) };
	dimension.setAttribute('ref', `${encodeCellRef(from.row, from.col)}:${encodeCellRef(last.row, last.col)}`);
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
		const key = `${base}|${edit.bold ?? ''}|${edit.align ?? ''}|${edit.fill ?? ''}`;
		const known = this.created.get(key);
		if (known !== undefined) return known;

		const xf = source.cloneNode(true) as Element;
		if (edit.bold !== undefined) {
			const fonts = child(root, 'fonts');
			const font = fonts ? children(fonts, 'font')[numberAttr(xf, 'fontId') ?? 0] : undefined;
			if (fonts) {
				const next = (font?.cloneNode(true) as Element | undefined) ?? createLike(fonts, 'font');
				for (const old of children(next, 'b')) old.remove();
				if (edit.bold) next.insertBefore(createLike(next, 'b'), next.firstElementChild);
				xf.setAttribute('fontId', String(this.append(fonts, next, 'font')));
				xf.setAttribute('applyFont', '1');
			}
		}
		if (edit.fill !== undefined) {
			const fills = child(root, 'fills');
			if (fills && /^#[0-9a-f]{6}$/i.test(edit.fill)) {
				const fill = createLike(fills, 'fill');
				const pattern = createLike(fills, 'patternFill');
				pattern.setAttribute('patternType', 'solid');
				const fg = createLike(fills, 'fgColor');
				fg.setAttribute('rgb', `FF${edit.fill.slice(1).toUpperCase()}`);
				const bg = createLike(fills, 'bgColor');
				bg.setAttribute('indexed', '64');
				pattern.append(fg, bg);
				fill.append(pattern);
				xf.setAttribute('fillId', String(this.append(fills, fill, 'fill')));
				xf.setAttribute('applyFill', '1');
			}
		}
		if (edit.align !== undefined) {
			let alignment = child(xf, 'alignment');
			if (!alignment) {
				alignment = createLike(xf, 'alignment');
				xf.insertBefore(alignment, xf.firstElementChild);
			}
			alignment.setAttribute('horizontal', edit.align);
			xf.setAttribute('applyAlignment', '1');
		}
		const index = this.append(cellXfs, xf, 'xf');
		this.created.set(key, index);
		return index;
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

/**
 * Writes sheet edits into the original .xlsx package and returns the new
 * bytes. Parts with no edits are kept as they were. Rejects when `original`
 * is not an .xlsx package (e.g. .xls or CSV bytes) or names an unknown sheet;
 * callers can fall back to a plain SheetJS export then.
 */
export async function patchWorkbookBytes(
	original: ArrayBuffer | Uint8Array,
	sheets: SheetPatch[]
): Promise<Uint8Array> {
	const { default: JSZip } = await import('jszip');
	const zip = await JSZip.loadAsync(original);
	const parts = await readWorkbookParts(zip);
	if (!parts) throw new Error('Cannot export: the source file is not an .xlsx workbook.');
	const edits = sheets.filter((sheet) => sheet.cells.length > 0);
	if (edits.length === 0) return new Uint8Array(original);

	const stylesPath = parts.relOfType('/styles');
	const stylesXml = await readPart(zip, stylesPath);
	const styles = new StyleSheet(stylesXml && stylesPath ? parseStrict(stylesXml, stylesPath) : null);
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
		const extent = { row: 0, col: 0 };

		for (const patch of edit.cells) {
			const existing = sheet.has(patch.row, patch.col) ? sheet.cell(patch.row, patch.col) : null;
			if (patch.content) {
				contentChanged = true;
				if (existing) unshareFormula(sheet, existing, edit.formulas ?? {});
			}
			const blank = patch.content?.value === null && patch.content.formula === undefined;
			if (blank && !patch.style) {
				// Clearing keeps a formatted cell's format; a blank, unformatted cell is no cell at all.
				if (!existing) continue;
				if (!existing.getAttribute('s')) {
					sheet.remove(patch.row, patch.col);
					continue;
				}
			}
			const cell = sheet.cell(patch.row, patch.col);
			if (patch.content) writeContent(cell, patch.content.value, patch.content.formula);
			if (patch.style) {
				const base = numberAttr(cell, 's') ?? 0;
				const style = styles.derive(base, patch.style);
				if (style) cell.setAttribute('s', String(style));
				else cell.removeAttribute('s');
			}
			extent.row = Math.max(extent.row, patch.row);
			extent.col = Math.max(extent.col, patch.col);
		}
		widenDimension(root, extent);
		zip.file(part.path, serialize(doc, xml));
	}

	if (styles.changed && styles.doc && stylesPath && stylesXml) {
		zip.file(stylesPath, serialize(styles.doc, stylesXml));
	}
	if (contentChanged) {
		await dropCalcChain(zip, parts.workbookPath, parts.relOfType('/calcChain'));
		const workbook = parseStrict(parts.workbookXml, parts.workbookPath);
		requestRecalculation(workbook);
		zip.file(parts.workbookPath, serialize(workbook, parts.workbookXml));
	}
	return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
