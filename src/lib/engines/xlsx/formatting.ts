// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Cell formatting for the XLSX viewer, read straight from the workbook's
// SpreadsheetML parts. SheetJS Community Edition gives values and number
// format text (cell.w) but not fonts, borders, alignment, per-cell style
// indexes or frozen panes, so this module reads styles.xml, the theme, and
// each sheet's sheetViews, cols, merges and cell style indexes itself.
// Browser-only like the rest of the engine: it uses DOMParser, and jszip is
// loaded with a dynamic import.

/** One side of a cell border. */
export interface XlsxBorderSide {
	/** SpreadsheetML border style: thin, medium, thick, dashed, dotted, double, hair, ... */
	style: string;
	/** `#rrggbb`, or undefined for the automatic color. */
	color?: string;
}

/** A resolved cell format (one cellXfs entry). Colors are `#rrggbb`. */
export interface XlsxCellStyle {
	bold?: boolean;
	italic?: boolean;
	underline?: 'single' | 'double';
	strike?: boolean;
	/** Font size in points. */
	fontSize?: number;
	fontName?: string;
	/** Font color; undefined for the automatic color. */
	color?: string;
	/** Solid background color. */
	fill?: string;
	/** left, center, right, justify, fill, centerContinuous, distributed or general. */
	horizontal?: string;
	/** top, center, bottom, justify or distributed. */
	vertical?: string;
	wrap?: boolean;
	/** Indent level (each level is about three characters). */
	indent?: number;
	border?: Partial<Record<'top' | 'right' | 'bottom' | 'left', XlsxBorderSide>>;
}

/** A merged range, zero-based and inclusive. */
export interface XlsxMergeRange {
	startRow: number;
	startCol: number;
	endRow: number;
	endCol: number;
}

/** Layout and formatting for one sheet. */
export interface XlsxSheetFormatting {
	/** cellXfs index per cell, keyed by zero-based `row:col`. Cells with style 0 are left out. */
	cellStyles: Record<string, number>;
	/** cellXfs index of whole rows (`<row s customFormat>`), applied to cells without their own. */
	rowStyles: Record<number, number>;
	/** cellXfs index of whole columns (`<col style>`), applied after row styles. */
	columnStyles: Record<number, number>;
	/** Column widths in pixels at 100% zoom, by zero-based column. */
	columnWidths: Record<number, number>;
	/** The sheet's default column width in pixels, when it sets one. */
	defaultColumnWidth?: number;
	merges: XlsxMergeRange[];
	/** Rows above the frozen pane split. */
	frozenRows: number;
	/** Columns left of the frozen pane split. */
	frozenColumns: number;
}

/** Formatting for a whole workbook. */
export interface XlsxWorkbookFormatting {
	/** Resolved cell formats, indexed like the file's cellXfs. */
	styles: XlsxCellStyle[];
	/** Per-sheet formatting by sheet name. */
	sheets: Record<string, XlsxSheetFormatting>;
}

export const EMPTY_XLSX_FORMATTING: XlsxWorkbookFormatting = Object.freeze({
	styles: [],
	sheets: {}
}) as XlsxWorkbookFormatting;

/** Formatting for a sheet the file says nothing about. */
export function emptySheetFormatting(): XlsxSheetFormatting {
	return {
		cellStyles: {},
		rowStyles: {},
		columnStyles: {},
		columnWidths: {},
		merges: [],
		frozenRows: 0,
		frozenColumns: 0
	};
}

/** Pixel width of the default font's widest digit (Calibri 11), as Excel uses it. */
const MAX_DIGIT_WIDTH = 7;

/** Converts a SpreadsheetML column width (in characters, padding included) to pixels. */
export function columnWidthToPixels(width: number): number {
	return Math.trunc(
		((256 * width + Math.trunc(128 / MAX_DIGIT_WIDTH)) / 256) * MAX_DIGIT_WIDTH
	);
}

/** Zero-based position of an A1 reference such as `AB12`, or null. */
export function decodeCellRef(ref: string): { row: number; col: number } | null {
	const match = /^\$?([A-Z]+)\$?(\d+)$/i.exec(ref.trim());
	if (!match) return null;
	let col = 0;
	for (const char of (match[1] as string).toUpperCase()) col = col * 26 + (char.charCodeAt(0) - 64);
	return { row: Number(match[2]) - 1, col: col - 1 };
}

// The legacy 64-color palette that `indexed` colors refer to.
const DEFAULT_INDEXED_COLORS = [
	'000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
	'000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
	'800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080',
	'9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF',
	'000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF',
	'00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
	'3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696',
	'003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'
];

// clrScheme children in file order; theme color indexes swap the first two pairs.
const SCHEME_ORDER = [
	'dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3',
	'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'
];
const THEME_INDEX_ORDER = [
	'lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3',
	'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'
];

interface ColorContext {
	theme: string[];
	indexed: string[];
}

function parseXml(text: string): Document {
	return new DOMParser().parseFromString(text, 'application/xml');
}

/** Direct children with a local name, in any namespace. */
function children(parent: Element, name: string): Element[] {
	return Array.from(parent.children).filter((child) => child.localName === name);
}

function child(parent: Element, name: string): Element | undefined {
	return children(parent, name)[0];
}

function descendants(root: Document | Element, name: string): Element[] {
	return Array.from(root.getElementsByTagNameNS('*', name));
}

function numberAttr(element: Element | undefined, name: string): number | undefined {
	const raw = element?.getAttribute(name);
	if (raw === null || raw === undefined || raw === '') return undefined;
	const value = Number(raw);
	return Number.isFinite(value) ? value : undefined;
}

/** A boolean element such as `<b/>` or `<b val="0"/>`. */
function flag(parent: Element, name: string): boolean | undefined {
	const element = child(parent, name);
	if (!element) return undefined;
	const value = element.getAttribute('val');
	return value === null || !['0', 'false', 'off'].includes(value.toLowerCase());
}

function toHex(value: number): string {
	return Math.round(Math.min(255, Math.max(0, value)))
		.toString(16)
		.padStart(2, '0');
}

/** Applies a SpreadsheetML tint (-1..1) to a hex color in HSL space. */
export function applyTint(hex: string, tint: number): string {
	if (!tint) return hex;
	const r = parseInt(hex.slice(0, 2), 16) / 255;
	const g = parseInt(hex.slice(2, 4), 16) / 255;
	const b = parseInt(hex.slice(4, 6), 16) / 255;
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	let h = 0;
	let s = 0;
	let l = (max + min) / 2;
	if (max !== min) {
		const d = max - min;
		s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
		h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
		h /= 6;
	}
	l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
	const hue = (p: number, q: number, t: number) => {
		const x = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
		if (x < 1 / 6) return p + (q - p) * 6 * x;
		if (x < 1 / 2) return q;
		if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
		return p;
	};
	if (s === 0) return `${toHex(l * 255)}${toHex(l * 255)}${toHex(l * 255)}`.toUpperCase();
	const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
	const p = 2 * l - q;
	return `${toHex(hue(p, q, h + 1 / 3) * 255)}${toHex(hue(p, q, h) * 255)}${toHex(
		hue(p, q, h - 1 / 3) * 255
	)}`.toUpperCase();
}

/** Resolves a `<color>`-like element to `#rrggbb`; undefined for automatic colors. */
function resolveColor(element: Element | undefined, context: ColorContext): string | undefined {
	if (!element || element.getAttribute('auto') === '1') return undefined;
	let hex: string | undefined;
	const rgb = element.getAttribute('rgb');
	const theme = numberAttr(element, 'theme');
	const indexed = numberAttr(element, 'indexed');
	if (rgb && /^[0-9a-f]{6,8}$/i.test(rgb)) hex = rgb.slice(-6);
	else if (theme !== undefined) hex = context.theme[theme];
	else if (indexed !== undefined) hex = context.indexed[indexed];
	if (!hex) return undefined;
	return `#${applyTint(hex.toUpperCase(), numberAttr(element, 'tint') ?? 0)}`;
}

/** Theme colors in SpreadsheetML index order, from a theme part. */
export function parseThemeColors(themeXml: string | null | undefined): string[] {
	if (!themeXml) return [];
	const scheme = descendants(parseXml(themeXml), 'clrScheme')[0];
	if (!scheme) return [];
	const byName: Record<string, string> = {};
	for (const name of SCHEME_ORDER) {
		const slot = child(scheme, name);
		const color = slot?.children[0];
		const value = color?.getAttribute('val');
		const hex = color?.localName === 'sysClr' ? color.getAttribute('lastClr') : value;
		if (hex && /^[0-9a-f]{6}$/i.test(hex)) byName[name] = hex.toUpperCase();
	}
	return THEME_INDEX_ORDER.map((name) => byName[name] ?? '');
}

function parseFont(font: Element, context: ColorContext): XlsxCellStyle {
	const style: XlsxCellStyle = {};
	if (flag(font, 'b')) style.bold = true;
	if (flag(font, 'i')) style.italic = true;
	if (flag(font, 'strike')) style.strike = true;
	const underline = child(font, 'u');
	if (underline) {
		const value = underline.getAttribute('val') ?? 'single';
		if (value === 'double' || value === 'doubleAccounting') style.underline = 'double';
		else if (value !== 'none') style.underline = 'single';
	}
	const size = numberAttr(child(font, 'sz'), 'val');
	if (size) style.fontSize = size;
	const name = child(font, 'name')?.getAttribute('val');
	if (name) style.fontName = name;
	const color = resolveColor(child(font, 'color'), context);
	if (color) style.color = color;
	return style;
}

function parseFill(fill: Element, context: ColorContext): string | undefined {
	const pattern = child(fill, 'patternFill');
	if (pattern) {
		const type = pattern.getAttribute('patternType') ?? (child(pattern, 'fgColor') ? 'solid' : 'none');
		if (type === 'none') return undefined;
		return (
			resolveColor(child(pattern, 'fgColor'), context) ??
			(type === 'solid' ? undefined : resolveColor(child(pattern, 'bgColor'), context))
		);
	}
	const gradient = child(fill, 'gradientFill');
	const stop = gradient ? child(gradient, 'stop') : undefined;
	return stop ? resolveColor(child(stop, 'color'), context) : undefined;
}

function parseBorder(border: Element, context: ColorContext): XlsxCellStyle['border'] {
	const result: NonNullable<XlsxCellStyle['border']> = {};
	const sides = [
		['top', ['top']],
		['right', ['right', 'end']],
		['bottom', ['bottom']],
		['left', ['left', 'start']]
	] as const;
	for (const [side, names] of sides) {
		const element = names.map((name) => child(border, name)).find(Boolean);
		const style = element?.getAttribute('style');
		if (!element || !style || style === 'none') continue;
		result[side] = { style, color: resolveColor(child(element, 'color'), context) };
	}
	return Object.keys(result).length ? result : undefined;
}

/**
 * Resolves every cellXfs entry of a styles part into an XlsxCellStyle.
 * `themeXml` supplies theme colors; without it, theme colors are dropped.
 */
export function parseStylesXml(
	stylesXml: string | null | undefined,
	themeXml?: string | null
): XlsxCellStyle[] {
	if (!stylesXml) return [];
	const doc = parseXml(stylesXml);
	const sheet = doc.documentElement;
	if (!sheet || sheet.localName !== 'styleSheet') return [];
	const customIndexed = descendants(doc, 'indexedColors')[0];
	const indexed = [...DEFAULT_INDEXED_COLORS];
	if (customIndexed) {
		children(customIndexed, 'rgbColor').forEach((color, index) => {
			const rgb = color.getAttribute('rgb');
			if (rgb && /^[0-9a-f]{6,8}$/i.test(rgb)) indexed[index] = rgb.slice(-6).toUpperCase();
		});
	}
	const context: ColorContext = { theme: parseThemeColors(themeXml), indexed };
	const section = (name: string, item: string) => {
		const container = child(sheet, name);
		return container ? children(container, item) : [];
	};
	const fonts = section('fonts', 'font').map((font) => parseFont(font, context));
	const fills = section('fills', 'fill').map((fill) => parseFill(fill, context));
	const borders = section('borders', 'border').map((border) => parseBorder(border, context));

	return section('cellXfs', 'xf').map((xf) => {
		// Excel applies the font, fill and border ids whatever the apply* flags say.
		const style: XlsxCellStyle = { ...fonts[numberAttr(xf, 'fontId') ?? 0] };
		const fill = fills[numberAttr(xf, 'fillId') ?? 0];
		if (fill) style.fill = fill;
		const border = borders[numberAttr(xf, 'borderId') ?? 0];
		if (border) style.border = border;
		const alignment = child(xf, 'alignment');
		if (alignment) {
			const horizontal = alignment.getAttribute('horizontal');
			const vertical = alignment.getAttribute('vertical');
			if (horizontal) style.horizontal = horizontal;
			if (vertical) style.vertical = vertical;
			if (['1', 'true'].includes(alignment.getAttribute('wrapText') ?? '')) style.wrap = true;
			const indent = numberAttr(alignment, 'indent');
			if (indent) style.indent = indent;
		}
		return style;
	});
}

/** Reads one worksheet part's frozen pane, columns, merges and cell style indexes. */
export function parseSheetFormatting(sheetXml: string | null | undefined): XlsxSheetFormatting {
	const result = emptySheetFormatting();
	if (!sheetXml) return result;
	const doc = parseXml(sheetXml);
	const root = doc.documentElement;
	if (!root || root.localName !== 'worksheet') return result;

	const view = descendants(doc, 'sheetView')[0];
	const pane = view ? child(view, 'pane') : undefined;
	const paneState = pane?.getAttribute('state');
	if (pane && (paneState === 'frozen' || paneState === 'frozenSplit')) {
		result.frozenRows = Math.max(0, Math.floor(numberAttr(pane, 'ySplit') ?? 0));
		result.frozenColumns = Math.max(0, Math.floor(numberAttr(pane, 'xSplit') ?? 0));
	}

	const format = child(root, 'sheetFormatPr');
	const defaultWidth = numberAttr(format, 'defaultColWidth');
	const baseWidth = numberAttr(format, 'baseColWidth');
	if (defaultWidth) result.defaultColumnWidth = columnWidthToPixels(defaultWidth);
	else if (baseWidth) result.defaultColumnWidth = baseWidth * MAX_DIGIT_WIDTH + 8;

	for (const col of descendants(root, 'col')) {
		const min = numberAttr(col, 'min');
		const max = numberAttr(col, 'max') ?? min;
		if (!min || !max) continue;
		const width = numberAttr(col, 'width');
		const style = numberAttr(col, 'style');
		// Excel writes one <col> for the rest of the sheet (max 16384); cap the loop.
		for (let index = min - 1; index < Math.min(max, min + 1024); index += 1) {
			if (width !== undefined && col.getAttribute('customWidth') !== '0') {
				result.columnWidths[index] = columnWidthToPixels(width);
			}
			if (style) result.columnStyles[index] = style;
		}
	}

	for (const merge of descendants(root, 'mergeCell')) {
		const [start, end] = (merge.getAttribute('ref') ?? '').split(':');
		const from = start ? decodeCellRef(start) : null;
		const to = end ? decodeCellRef(end) : from;
		if (!from || !to) continue;
		result.merges.push({
			startRow: Math.min(from.row, to.row),
			startCol: Math.min(from.col, to.col),
			endRow: Math.max(from.row, to.row),
			endCol: Math.max(from.col, to.col)
		});
	}

	const data = descendants(root, 'sheetData')[0];
	let rowIndex = -1;
	for (const row of data ? children(data, 'row') : []) {
		const r = numberAttr(row, 'r');
		rowIndex = r ? r - 1 : rowIndex + 1;
		const rowStyle = numberAttr(row, 's');
		if (rowStyle && row.getAttribute('customFormat') === '1') result.rowStyles[rowIndex] = rowStyle;
		let colIndex = -1;
		for (const cell of children(row, 'c')) {
			const ref = cell.getAttribute('r');
			const position = ref ? decodeCellRef(ref) : null;
			colIndex = position ? position.col : colIndex + 1;
			const style = numberAttr(cell, 's');
			if (style) result.cellStyles[`${position?.row ?? rowIndex}:${colIndex}`] = style;
		}
	}
	return result;
}

/** The cellXfs index that applies to a cell: its own, else its row's, else its column's. */
export function cellStyleIndex(sheet: XlsxSheetFormatting, row: number, col: number): number {
	return sheet.cellStyles[`${row}:${col}`] ?? sheet.rowStyles[row] ?? sheet.columnStyles[col] ?? 0;
}

const RELATIONSHIP_NS_SUFFIX = '/relationships';

/** Resolves a relationship target against the folder of the part that owns it. */
function resolveTarget(ownerPath: string, target: string): string {
	if (target.startsWith('/')) return target.slice(1);
	const parts = ownerPath.split('/').slice(0, -1);
	for (const segment of target.split('/')) {
		if (segment === '..') parts.pop();
		else if (segment && segment !== '.') parts.push(segment);
	}
	return parts.join('/');
}

function relsPath(partPath: string): string {
	const slash = partPath.lastIndexOf('/');
	return `${partPath.slice(0, slash + 1)}_rels/${partPath.slice(slash + 1)}.rels`;
}

interface Relationship {
	type: string;
	target: string;
}

function parseRels(xml: string | null, ownerPath: string): Map<string, Relationship> {
	const rels = new Map<string, Relationship>();
	if (!xml) return rels;
	for (const rel of descendants(parseXml(xml), 'Relationship')) {
		const id = rel.getAttribute('Id');
		const target = rel.getAttribute('Target');
		if (!id || !target || rel.getAttribute('TargetMode') === 'External') continue;
		rels.set(id, {
			type: rel.getAttribute('Type') ?? '',
			target: resolveTarget(ownerPath, target)
		});
	}
	return rels;
}

/**
 * Reads cell formatting, column widths, merges and frozen panes from .xlsx
 * bytes. Never rejects: files without SpreadsheetML parts (.xls, .ods, CSV)
 * or with unreadable parts come back as EMPTY_XLSX_FORMATTING.
 */
export async function readWorkbookFormatting(
	data: ArrayBuffer | Uint8Array
): Promise<XlsxWorkbookFormatting> {
	try {
		const { default: JSZip } = await import('jszip');
		const zip = await JSZip.loadAsync(data);
		const read = async (path: string | undefined) =>
			path ? ((await zip.file(path)?.async('string')) ?? null) : null;

		const rootRels = parseRels(await read('_rels/.rels'), '');
		const workbookPath =
			[...rootRels.values()].find((rel) => rel.type.endsWith('/officeDocument'))?.target ??
			'xl/workbook.xml';
		const workbookXml = await read(workbookPath);
		if (!workbookXml) return EMPTY_XLSX_FORMATTING;
		const workbookRels = parseRels(await read(relsPath(workbookPath)), workbookPath);
		const relOfType = (suffix: string) =>
			[...workbookRels.values()].find((rel) => rel.type.endsWith(suffix))?.target;

		const styles = parseStylesXml(await read(relOfType('/styles')), await read(relOfType('/theme')));
		const sheets: Record<string, XlsxSheetFormatting> = {};
		for (const sheet of descendants(parseXml(workbookXml), 'sheet')) {
			const name = sheet.getAttribute('name');
			const idAttr = Array.from(sheet.attributes).find(
				(attr) => attr.localName === 'id' && attr.namespaceURI?.endsWith(RELATIONSHIP_NS_SUFFIX)
			);
			const target = idAttr ? workbookRels.get(idAttr.value)?.target : undefined;
			if (!name || !target) continue;
			sheets[name] = parseSheetFormatting(await read(target));
		}
		return { styles, sheets };
	} catch {
		return EMPTY_XLSX_FORMATTING;
	}
}
