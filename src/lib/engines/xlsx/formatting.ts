// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Cell formatting for the XLSX viewer, read straight from the workbook's
// SpreadsheetML parts. SheetJS Community Edition gives values and number
// format text (cell.w) but not fonts, borders, alignment, per-cell style
// indexes or frozen panes, so this module reads styles.xml, the theme, and
// each sheet's sheetViews, cols, merges and cell style indexes itself, plus
// hidden rows and columns, conditional formats (with their dxf styles),
// rich text runs and Excel tables.
// Browser-only like the rest of the engine: it uses DOMParser, and jszip is
// loaded with a dynamic import.
import type JSZip from 'jszip';
import {
	child,
	children,
	decodeCellRef,
	descendants,
	numberAttr,
	parseRels,
	parseXml,
	readPart,
	readWorkbookParts,
	relsPath
} from './package.js';

export { decodeCellRef };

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
	/** Shrink to fit (`shrinkToFit`): kept for editing and export, not drawn smaller. */
	shrink?: boolean;
	/** Indent level (each level is about three characters). */
	indent?: number;
	border?: Partial<Record<'top' | 'right' | 'bottom' | 'left', XlsxBorderSide>>;
	/** Number format code (`0.00%`); undefined for General. */
	numberFormat?: string;
}

/** A merged range, zero-based and inclusive. */
export interface XlsxMergeRange {
	startRow: number;
	startCol: number;
	endRow: number;
	endCol: number;
}

/** A run of rich text: its text and, when it sets one, its own font. */
export interface XlsxTextRun {
	text: string;
	/** Font properties only (bold, italic, underline, strike, size, name, color). */
	font?: XlsxCellStyle;
}

/** One threshold of a color scale, data bar or icon set (`<cfvo>`). */
export interface XlsxConditionalThreshold {
	/** min, max, num, percent, percentile or formula. */
	type: string;
	value?: string;
	/** False when an icon set threshold is exclusive (`gte="0"`). */
	gte?: boolean;
}

/** One conditional formatting rule (`<cfRule>`) and the ranges it covers. */
export interface XlsxConditionalRule {
	/** cellIs, containsText, colorScale, dataBar, top10, aboveAverage, expression, ... */
	type: string;
	/** Lower numbers win. */
	priority: number;
	ranges: XlsxMergeRange[];
	/** The rule's dxf format, resolved. */
	style?: XlsxCellStyle;
	operator?: string;
	stopIfTrue?: boolean;
	/** `<formula>` texts, as written in the file. */
	formulas: string[];
	/** Text of containsText, notContainsText, beginsWith and endsWith rules. */
	text?: string;
	rank?: number;
	percent?: boolean;
	bottom?: boolean;
	/** False for below-average rules; Excel's default is true. */
	aboveAverage?: boolean;
	equalAverage?: boolean;
	/** Color scale, data bar and icon set thresholds. */
	thresholds?: XlsxConditionalThreshold[];
	/** Color scale stops, or the data bar color. `#rrggbb`. */
	colors?: string[];
	/** Period of a timePeriod rule: today, yesterday, last7Days, thisMonth, ... */
	timePeriod?: string;
	/** Icon set name (3Arrows, 3TrafficLights1, ...); Excel's default is 3TrafficLights1. */
	iconSet?: string;
	/** Icon set order flipped. */
	reverse?: boolean;
	/** False when an icon set or data bar hides the cell's value. */
	showValue?: boolean;
}

/** An Excel table (ListObject) on a sheet. */
export interface XlsxTable {
	name: string;
	/** The table's whole range, header and totals rows included. */
	range: XlsxMergeRange;
	headerRowCount: number;
	totalsRowCount: number;
	/** Column names, left to right. */
	columns: string[];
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
	/** The sheet's default row height in pixels (`sheetFormatPr defaultRowHeight`), when it sets one. */
	defaultRowHeight?: number;
	merges: XlsxMergeRange[];
	/** Rows above the frozen pane split. */
	frozenRows: number;
	/** Columns left of the frozen pane split. */
	frozenColumns: number;
	/** Zero-based rows the file hides. */
	hiddenRows: Record<number, true>;
	/** Zero-based columns the file hides. */
	hiddenColumns: Record<number, true>;
	/** Conditional formatting rules in file order. */
	conditionalFormats: XlsxConditionalRule[];
	/** Rich text runs of cells holding rich text, keyed by zero-based `row:col`. */
	richText: Record<string, XlsxTextRun[]>;
	/** Excel tables on the sheet (filled in by readWorkbookFormatting). */
	tables: XlsxTable[];
}

/** What parseSheetFormatting needs from the rest of the workbook. */
export interface XlsxSheetContext {
	/** The styles part's dxf formats, for conditional formatting rules. */
	dxfs?: XlsxCellStyle[];
	/** Rich text runs per shared string index (undefined for plain strings). */
	richStrings?: (XlsxTextRun[] | undefined)[];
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
		frozenColumns: 0,
		hiddenRows: {},
		hiddenColumns: {},
		conditionalFormats: [],
		richText: {},
		tables: []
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

/** Theme colors by index and the indexed palette, for resolving `<color>` elements. */
export interface ColorContext {
	theme: string[];
	indexed: string[];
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
	// Rich text runs name their font with rFont.
	const name = (child(font, 'name') ?? child(font, 'rFont'))?.getAttribute('val');
	if (name) style.fontName = name;
	const color = resolveColor(child(font, 'color'), context);
	if (color) style.color = color;
	return style;
}

function parseFill(fill: Element, context: ColorContext, differential = false): string | undefined {
	const pattern = child(fill, 'patternFill');
	// A dxf's solid fill keeps its color in bgColor, and may leave out patternType.
	if (pattern && differential) {
		const type = pattern.getAttribute('patternType') ?? 'solid';
		if (type === 'none') return undefined;
		return (
			resolveColor(child(pattern, type === 'solid' ? 'bgColor' : 'fgColor'), context) ??
			resolveColor(child(pattern, 'bgColor'), context)
		);
	}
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

/** Theme and indexed colors, from the theme part and the styles part's custom palette. */
function colorContext(stylesSheet: Element | null, themeXml: string | null | undefined): ColorContext {
	const customIndexed = stylesSheet ? descendants(stylesSheet, 'indexedColors')[0] : undefined;
	const indexed = [...DEFAULT_INDEXED_COLORS];
	if (customIndexed) {
		children(customIndexed, 'rgbColor').forEach((color, index) => {
			const rgb = color.getAttribute('rgb');
			if (rgb && /^[0-9a-f]{6,8}$/i.test(rgb)) indexed[index] = rgb.slice(-6).toUpperCase();
		});
	}
	return { theme: parseThemeColors(themeXml), indexed };
}

/** The styleSheet element of a styles part, or null. */
function styleSheet(stylesXml: string | null | undefined): Element | null {
	if (!stylesXml) return null;
	const root = parseXml(stylesXml).documentElement;
	return root && root.localName === 'styleSheet' ? root : null;
}

/**
 * Resolves the styles part's differential formats (`<dxfs>`), which
 * conditional formatting rules refer to by dxfId.
 */
export function parseDifferentialStyles(
	stylesXml: string | null | undefined,
	themeXml?: string | null
): XlsxCellStyle[] {
	const sheet = styleSheet(stylesXml);
	return sheet ? differentialStyles(sheet, colorContext(sheet, themeXml)) : [];
}

function differentialStyles(sheet: Element, context: ColorContext): XlsxCellStyle[] {
	const dxfs = child(sheet, 'dxfs');
	return (dxfs ? children(dxfs, 'dxf') : []).map((dxf) => {
		const fontElement = child(dxf, 'font');
		const style: XlsxCellStyle = fontElement ? parseFont(fontElement, context) : {};
		const fillElement = child(dxf, 'fill');
		const fill = fillElement ? parseFill(fillElement, context, true) : undefined;
		if (fill) style.fill = fill;
		const borderElement = child(dxf, 'border');
		const border = borderElement ? parseBorder(borderElement, context) : undefined;
		if (border) style.border = border;
		return style;
	});
}

/** Runs of a rich string item (`<si>` or `<is>`); undefined when it has none. */
function parseRuns(item: Element, context: ColorContext): XlsxTextRun[] | undefined {
	const runs = children(item, 'r').map((run): XlsxTextRun => {
		const text = children(run, 't')
			.map((t) => t.textContent ?? '')
			.join('');
		const props = child(run, 'rPr');
		const font = props ? parseFont(props, context) : undefined;
		return font && Object.keys(font).length ? { text, font } : { text };
	});
	return runs.length ? runs : undefined;
}

/**
 * Rich text runs per shared string, by index; plain strings are undefined.
 * `themeXml` and `stylesXml` resolve theme and indexed run colors.
 */
export function parseSharedStrings(
	sharedStringsXml: string | null | undefined,
	themeXml?: string | null,
	stylesXml?: string | null
): (XlsxTextRun[] | undefined)[] {
	return sharedStringRuns(sharedStringsXml, () => colorContext(styleSheet(stylesXml), themeXml));
}

function sharedStringRuns(
	sharedStringsXml: string | null | undefined,
	colors: () => ColorContext
): (XlsxTextRun[] | undefined)[] {
	// Without a single run (`<r>`) every string is plain; skip the DOM parse.
	if (!sharedStringsXml || !/<(?:\w+:)?r[\s>]/.test(sharedStringsXml)) return [];
	const root = parseXml(sharedStringsXml).documentElement;
	if (!root || root.localName !== 'sst') return [];
	const context = colors();
	return children(root, 'si').map((item) => parseRuns(item, context));
}

/** Parses a space-separated list of A1 cells and ranges (`B2:C6 E1`). */
function parseSqref(sqref: string): XlsxMergeRange[] {
	const ranges: XlsxMergeRange[] = [];
	for (const part of sqref.trim().split(/\s+/)) {
		const [start, end] = part.split(':');
		const from = start ? decodeCellRef(start) : null;
		const to = end ? decodeCellRef(end) : from;
		if (!from || !to) continue;
		ranges.push({
			startRow: Math.min(from.row, to.row),
			startCol: Math.min(from.col, to.col),
			endRow: Math.max(from.row, to.row),
			endCol: Math.max(from.col, to.col)
		});
	}
	return ranges;
}

/** A boolean attribute (`1`/`true`); undefined when absent. */
function boolAttr(element: Element, name: string): boolean | undefined {
	const raw = element.getAttribute(name);
	return raw === null ? undefined : raw === '1' || raw.toLowerCase() === 'true';
}

function parseConditionalRule(
	rule: Element,
	ranges: XlsxMergeRange[],
	dxfs: XlsxCellStyle[],
	context: ColorContext
): XlsxConditionalRule {
	const parsed: XlsxConditionalRule = {
		type: rule.getAttribute('type') ?? '',
		priority: numberAttr(rule, 'priority') ?? Number.MAX_SAFE_INTEGER,
		ranges,
		formulas: []
	};
	const dxfId = numberAttr(rule, 'dxfId');
	const style = dxfId === undefined ? undefined : dxfs[dxfId];
	if (style) parsed.style = style;
	const operator = rule.getAttribute('operator');
	if (operator) parsed.operator = operator;
	if (boolAttr(rule, 'stopIfTrue')) parsed.stopIfTrue = true;
	parsed.formulas = children(rule, 'formula').map((formula) => formula.textContent ?? '');
	const text = rule.getAttribute('text');
	if (text !== null) parsed.text = text;
	const rank = numberAttr(rule, 'rank');
	if (rank !== undefined) parsed.rank = rank;
	if (boolAttr(rule, 'percent')) parsed.percent = true;
	if (boolAttr(rule, 'bottom')) parsed.bottom = true;
	const above = boolAttr(rule, 'aboveAverage');
	if (above !== undefined) parsed.aboveAverage = above;
	if (boolAttr(rule, 'equalAverage')) parsed.equalAverage = true;
	const period = rule.getAttribute('timePeriod');
	if (period) parsed.timePeriod = period;
	const scale = child(rule, 'colorScale') ?? child(rule, 'dataBar') ?? child(rule, 'iconSet');
	if (scale) {
		parsed.thresholds = children(scale, 'cfvo').map((cfvo) => {
			const type = cfvo.getAttribute('type') ?? 'num';
			const value = cfvo.getAttribute('val');
			const threshold: XlsxConditionalThreshold = value === null ? { type } : { type, value };
			if (boolAttr(cfvo, 'gte') === false) threshold.gte = false;
			return threshold;
		});
		parsed.colors = children(scale, 'color')
			.map((color) => resolveColor(color, context))
			.filter((color): color is string => Boolean(color));
		const iconSet = scale.getAttribute('iconSet');
		if (iconSet) parsed.iconSet = iconSet;
		if (boolAttr(scale, 'reverse')) parsed.reverse = true;
		if (boolAttr(scale, 'showValue') === false) parsed.showValue = false;
	}
	return parsed;
}

/**
 * Resolves every cellXfs entry of a styles part into an XlsxCellStyle.
 * `themeXml` supplies theme colors; without it, theme colors are dropped.
 * `builtInFormats` (SheetJS's `SSF.get_table()`) names the built-in number
 * format ids; without it only the file's own `<numFmt>` codes are read.
 */
export function parseStylesXml(
	stylesXml: string | null | undefined,
	themeXml?: string | null,
	builtInFormats?: Readonly<Record<number, string>>
): XlsxCellStyle[] {
	const sheet = styleSheet(stylesXml);
	return sheet ? cellFormats(sheet, colorContext(sheet, themeXml), builtInFormats) : [];
}

function cellFormats(
	sheet: Element,
	context: ColorContext,
	builtInFormats: Readonly<Record<number, string>> = {}
): XlsxCellStyle[] {
	const section = (name: string, item: string) => {
		const container = child(sheet, name);
		return container ? children(container, item) : [];
	};
	const fonts = section('fonts', 'font').map((font) => parseFont(font, context));
	const fills = section('fills', 'fill').map((fill) => parseFill(fill, context));
	const borders = section('borders', 'border').map((border) => parseBorder(border, context));
	const customFormats = new Map<number, string>();
	for (const fmt of section('numFmts', 'numFmt')) {
		const id = numberAttr(fmt, 'numFmtId');
		const code = fmt.getAttribute('formatCode');
		if (id !== undefined && code) customFormats.set(id, code);
	}

	return section('cellXfs', 'xf').map((xf) => {
		// Excel applies the font, fill and border ids whatever the apply* flags say.
		const style: XlsxCellStyle = { ...fonts[numberAttr(xf, 'fontId') ?? 0] };
		const formatId = numberAttr(xf, 'numFmtId') ?? 0;
		const numberFormat = customFormats.get(formatId) ?? builtInFormats[formatId];
		if (numberFormat && numberFormat !== 'General') style.numberFormat = numberFormat;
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
			if (['1', 'true'].includes(alignment.getAttribute('shrinkToFit') ?? '')) style.shrink = true;
			const indent = numberAttr(alignment, 'indent');
			if (indent) style.indent = indent;
		}
		return style;
	});
}

/**
 * Reads one worksheet part's frozen pane, default sizes, columns, merges,
 * cell style indexes, hidden rows and columns, conditional formats and rich
 * text. `context` supplies the workbook's dxf styles and rich shared strings.
 */
export function parseSheetFormatting(
	sheetXml: string | null | undefined,
	context: XlsxSheetContext & { colors?: ColorContext } = {}
): XlsxSheetFormatting {
	const result = emptySheetFormatting();
	if (!sheetXml) return result;
	const doc = parseXml(sheetXml);
	const root = doc.documentElement;
	if (!root || root.localName !== 'worksheet') return result;

	const colors = context.colors ?? colorContext(null, null);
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
	// Row heights are in points; 4/3 px per pt at 96 dpi.
	const defaultHeight = numberAttr(format, 'defaultRowHeight');
	if (defaultHeight) result.defaultRowHeight = (defaultHeight * 4) / 3;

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
			if (boolAttr(col, 'hidden')) result.hiddenColumns[index] = true;
		}
	}

	for (const merge of descendants(root, 'mergeCell')) {
		result.merges.push(...parseSqref(merge.getAttribute('ref') ?? ''));
	}

	const data = descendants(root, 'sheetData')[0];
	let rowIndex = -1;
	for (const row of data ? children(data, 'row') : []) {
		const r = numberAttr(row, 'r');
		rowIndex = r ? r - 1 : rowIndex + 1;
		const rowStyle = numberAttr(row, 's');
		if (rowStyle && row.getAttribute('customFormat') === '1') result.rowStyles[rowIndex] = rowStyle;
		if (boolAttr(row, 'hidden')) result.hiddenRows[rowIndex] = true;
		let colIndex = -1;
		for (const cell of children(row, 'c')) {
			const ref = cell.getAttribute('r');
			const position = ref ? decodeCellRef(ref) : null;
			colIndex = position ? position.col : colIndex + 1;
			const key = `${position?.row ?? rowIndex}:${colIndex}`;
			const style = numberAttr(cell, 's');
			// An explicit 0 is the cell's own format; its row's or column's does not apply.
			if (style !== undefined) result.cellStyles[key] = style;
			const type = cell.getAttribute('t');
			const inline = type === 'inlineStr' ? child(cell, 'is') : undefined;
			const runs = inline
				? parseRuns(inline, colors)
				: type === 's'
					? context.richStrings?.[Number(child(cell, 'v')?.textContent ?? NaN)]
					: undefined;
			if (runs) result.richText[key] = runs;
		}
	}

	for (const block of descendants(root, 'conditionalFormatting')) {
		const ranges = parseSqref(block.getAttribute('sqref') ?? '');
		if (!ranges.length) continue;
		for (const rule of children(block, 'cfRule')) {
			result.conditionalFormats.push(parseConditionalRule(rule, ranges, context.dxfs ?? [], colors));
		}
	}
	return result;
}

/** The cellXfs index that applies to a cell: its own, else its row's, else its column's. */
export function cellStyleIndex(sheet: XlsxSheetFormatting, row: number, col: number): number {
	return sheet.cellStyles[`${row}:${col}`] ?? sheet.rowStyles[row] ?? sheet.columnStyles[col] ?? 0;
}

/** Parses a table part (`xl/tables/tableN.xml`); null when it is not one. */
export function parseTableXml(tableXml: string | null | undefined): XlsxTable | null {
	if (!tableXml) return null;
	const root = parseXml(tableXml).documentElement;
	if (!root || root.localName !== 'table') return null;
	const [range] = parseSqref(root.getAttribute('ref') ?? '');
	if (!range) return null;
	const columnsElement = child(root, 'tableColumns');
	return {
		name: root.getAttribute('displayName') ?? root.getAttribute('name') ?? '',
		range,
		headerRowCount: numberAttr(root, 'headerRowCount') ?? 1,
		totalsRowCount: numberAttr(root, 'totalsRowCount') ?? 0,
		columns: (columnsElement ? children(columnsElement, 'tableColumn') : []).map(
			(column) => column.getAttribute('name') ?? ''
		)
	};
}

/** The Excel tables a worksheet part links to through its relationships. */
async function readSheetTables(zip: JSZip, sheetPath: string): Promise<XlsxTable[]> {
	const rels = parseRels(await readPart(zip, relsPath(sheetPath)), sheetPath);
	const tables: XlsxTable[] = [];
	for (const rel of rels.values()) {
		if (!rel.type.endsWith('/table')) continue;
		const table = parseTableXml(await readPart(zip, rel.target));
		if (table) tables.push(table);
	}
	return tables;
}

/** Runs one part's reader; a part that fails is logged and read as `fallback`. */
async function readOrWarn<T>(part: string, read: () => Promise<T> | T, fallback: T): Promise<T> {
	try {
		return await read();
	} catch (failure) {
		console.warn(`Could not read ${part} formatting; it is left out.`, failure);
		return fallback;
	}
}

/**
 * Reads cell formatting, column widths, merges and frozen panes from .xlsx
 * bytes. Never rejects: files without SpreadsheetML parts (.xls, .ods, CSV)
 * come back as EMPTY_XLSX_FORMATTING. Each part is read on its own, so one
 * unreadable part does not blank the rest: an unreadable styles, theme or
 * shared-strings part reads as empty, and a sheet that fails is left out of
 * `sheets` (its formats, merges included, are unknown). Failures are logged.
 */
export async function readWorkbookFormatting(
	data: ArrayBuffer | Uint8Array
): Promise<XlsxWorkbookFormatting> {
	let zip: JSZip;
	let parts: Awaited<ReturnType<typeof readWorkbookParts>>;
	let SSF: typeof import('xlsx').SSF;
	try {
		const [{ default: JSZipClass }, xlsx] = await Promise.all([import('jszip'), import('xlsx')]);
		SSF = xlsx.SSF;
		zip = await JSZipClass.loadAsync(data);
		parts = await readWorkbookParts(zip);
	} catch {
		// Not a zip package (.xls, .ods, CSV) or no readable workbook part.
		return EMPTY_XLSX_FORMATTING;
	}
	if (!parts) return EMPTY_XLSX_FORMATTING;
	const workbook = parts;
	// The styles part and theme are parsed once and shared by every reader below.
	const stylesSheet = await readOrWarn(
		'styles',
		async () => styleSheet(await readPart(zip, workbook.relOfType('/styles'))),
		null
	);
	const colors = await readOrWarn(
		'theme',
		async () => colorContext(stylesSheet, await readPart(zip, workbook.relOfType('/theme'))),
		colorContext(stylesSheet, null)
	);
	const styles = await readOrWarn(
		'cell styles',
		() =>
			stylesSheet ? cellFormats(stylesSheet, colors, SSF.get_table() as Record<number, string>) : [],
		[]
	);
	const context = {
		dxfs: await readOrWarn(
			'differential styles',
			() => (stylesSheet ? differentialStyles(stylesSheet, colors) : []),
			[]
		),
		richStrings: await readOrWarn(
			'shared strings',
			async () =>
				sharedStringRuns(await readPart(zip, workbook.relOfType('/sharedStrings')), () => colors),
			[]
		),
		colors
	};
	const sheets: Record<string, XlsxSheetFormatting> = {};
	for (const sheet of workbook.sheets) {
		const formatting = await readOrWarn(
			`sheet "${sheet.name}"`,
			async () => {
				const result = parseSheetFormatting(await readPart(zip, sheet.path), context);
				result.tables = await readSheetTables(zip, sheet.path);
				return result;
			},
			null
		);
		if (formatting) sheets[sheet.name] = formatting;
	}
	return { styles, sheets };
}
