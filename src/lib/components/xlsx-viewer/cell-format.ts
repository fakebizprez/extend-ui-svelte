// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
// Turns resolved SpreadsheetML cell formats into inline CSS for the viewer's
// grid cells. Pure and DOM-free.
import type { XlsxBorderSide, XlsxCellStyle } from '../../engines/xlsx/formatting.js';

/** Font size the grid uses for 11pt text (Excel's default) at 100% zoom, in px. */
export const BASE_FONT_SIZE = 13;
const DEFAULT_FONT_POINTS = 11;
/** Horizontal cell padding at 100% zoom, in px. */
export const CELL_PADDING = 8;
/** Width of one indent level at 100% zoom, in px. */
const INDENT_WIDTH = 9;

export type Justify = 'flex-start' | 'center' | 'flex-end';

/** CSS for one cellXfs entry at one zoom level. */
export interface CellStyleView {
	/** Inline declarations (colors, fonts, borders, padding), without alignment. */
	css: string;
	/** Horizontal placement, or undefined for General (which depends on the value). */
	justify?: Justify;
	/** Vertical placement, or undefined for the grid default (centered). */
	align?: Justify;
	wrap: boolean;
}

const HORIZONTAL: Record<string, Justify> = {
	left: 'flex-start',
	fill: 'flex-start',
	justify: 'flex-start',
	center: 'center',
	centerContinuous: 'center',
	distributed: 'center',
	right: 'flex-end'
};

const VERTICAL: Record<string, Justify> = {
	top: 'flex-start',
	center: 'center',
	justify: 'center',
	distributed: 'center',
	bottom: 'flex-end'
};

const TEXT_ALIGN: Record<Justify, string> = {
	'flex-start': 'left',
	center: 'center',
	'flex-end': 'right'
};

/** SpreadsheetML border styles as CSS width and style. */
const BORDER_STYLES: Record<string, [number, string]> = {
	hair: [1, 'dotted'],
	thin: [1, 'solid'],
	dotted: [1, 'dotted'],
	dashed: [1, 'dashed'],
	dashDot: [1, 'dashed'],
	dashDotDot: [1, 'dashed'],
	double: [3, 'double'],
	medium: [2, 'solid'],
	mediumDashed: [2, 'dashed'],
	mediumDashDot: [2, 'dashed'],
	mediumDashDotDot: [2, 'dashed'],
	slantDashDot: [2, 'dashed'],
	thick: [3, 'solid']
};

/** `#rrggbb` only, so file colors can never inject other CSS. */
function safeColor(color: string | undefined): string | undefined {
	return color && /^#[0-9a-f]{6}$/i.test(color) ? color.toUpperCase() : undefined;
}

/** A font name as a quoted CSS family, with anything but letters, digits, spaces, dots and dashes removed. */
function fontFamily(name: string): string | undefined {
	const clean = name.replace(/[^\w .-]/g, '').trim();
	return clean ? `"${clean}"` : undefined;
}

/** CSS for one border side; automatic borders use the grid's text color. */
export function borderCss(side: XlsxBorderSide): string {
	const [width, style] = BORDER_STYLES[side.style] ?? [1, 'solid'];
	return `${width}px ${style} ${safeColor(side.color) ?? 'var(--xlsx-fg)'}`;
}

/** A border side's width in px at 100% zoom, and its color (undefined for automatic). */
export function borderLine(side: XlsxBorderSide): { width: number; color?: string } {
	return { width: (BORDER_STYLES[side.style] ?? [1])[0], color: safeColor(side.color) };
}

/**
 * A cell's fill and text colors as `#RRGGBB`. Plain black text without a fill
 * and white fills are left undefined, for the grid's theme colors, so
 * automatic-looking cells stay readable in dark mode.
 */
export function cellColors(style: XlsxCellStyle | undefined): { fill?: string; color?: string } {
	const rawFill = safeColor(style?.fill);
	const fill = rawFill && rawFill !== '#FFFFFF' ? rawFill : undefined;
	const rawColor = safeColor(style?.color);
	const color = rawColor && !(rawColor === '#000000' && !fill) ? rawColor : undefined;
	return { fill, color };
}

function round(value: number): number {
	return Math.round(value * 100) / 100;
}

/**
 * Builds the inline CSS for a cell format at a zoom scale (1 is 100%).
 * Plain black text without a fill and white fills are left to the grid's
 * theme colors, so automatic-looking cells stay readable in dark mode.
 */
export function cellStyleView(style: XlsxCellStyle | undefined, scale = 1): CellStyleView {
	if (!style) return { css: '', wrap: false };
	const parts: string[] = [];
	const { fill, color } = cellColors(style);
	if (fill) parts.push(`background: ${fill}`);
	if (color) parts.push(`color: ${color}`);
	if (style.bold) parts.push('font-weight: 700');
	if (style.italic) parts.push('font-style: italic');
	const lines = [style.underline ? 'underline' : '', style.strike ? 'line-through' : ''].filter(Boolean);
	if (lines.length) parts.push(`text-decoration-line: ${lines.join(' ')}`);
	if (style.underline === 'double') parts.push('text-decoration-style: double');
	if (style.fontSize && style.fontSize !== DEFAULT_FONT_POINTS) {
		parts.push(`font-size: ${round((BASE_FONT_SIZE * scale * style.fontSize) / DEFAULT_FONT_POINTS)}px`);
	}
	const family = style.fontName ? fontFamily(style.fontName) : undefined;
	if (family) parts.push(`font-family: ${family}, var(--xlsx-font-family)`);
	for (const side of ['top', 'right', 'bottom', 'left'] as const) {
		const border = style.border?.[side];
		if (border) parts.push(`border-${side}: ${borderCss(border)}`);
	}
	const justify = style.horizontal ? HORIZONTAL[style.horizontal] : undefined;
	const align = style.vertical ? VERTICAL[style.vertical] : undefined;
	if (style.indent) {
		const side = justify === 'flex-end' ? 'right' : 'left';
		parts.push(`padding-${side}: ${round((CELL_PADDING + style.indent * INDENT_WIDTH) * scale)}px`);
	}
	return { css: parts.join('; '), justify, align, wrap: Boolean(style.wrap) };
}

/** A cell format's font size in px at a zoom scale. */
export function cellFontSize(style: XlsxCellStyle | undefined, scale = 1): number {
	return round((BASE_FONT_SIZE * scale * (style?.fontSize ?? DEFAULT_FONT_POINTS)) / DEFAULT_FONT_POINTS);
}

/** Canvas font shorthand for a cell format at a zoom scale, for measuring or painting its text. */
export function cellFont(style: XlsxCellStyle | undefined, scale = 1): string {
	const size = cellFontSize(style, scale);
	const family = style?.fontName ? fontFamily(style.fontName) : undefined;
	return [
		style?.italic ? 'italic' : '',
		style?.bold ? '700' : '',
		`${size}px`,
		`${family ? `${family}, ` : ''}system-ui, sans-serif`
	]
		.filter(Boolean)
		.join(' ');
}

/**
 * Horizontal room a cell keeps around its text at 100% zoom: padding on both
 * sides, indent, and the left and right borders (the grid line by default).
 */
export function cellTextInset(style: XlsxCellStyle | undefined): number {
	const left = style?.border?.left;
	const right = style?.border?.right;
	const borders =
		(left ? (BORDER_STYLES[left.style]?.[0] ?? 1) : 0) +
		(right ? (BORDER_STYLES[right.style]?.[0] ?? 1) : 1);
	return 2 * CELL_PADDING + (style?.indent ?? 0) * INDENT_WIDTH + borders;
}

/**
 * Excel's General alignment: numbers (and dates, which are numbers) to the
 * right, booleans and errors centered, text to the left.
 */
export function generalJustify(value: unknown): Justify {
	if (typeof value === 'number') return 'flex-end';
	if (typeof value === 'boolean' || (typeof value === 'object' && value !== null)) return 'center';
	return 'flex-start';
}

/** Inline alignment declarations for a cell. */
export function alignmentCss(justify: Justify, align: Justify | undefined): string {
	const parts = [`justify-content: ${justify}`, `text-align: ${TEXT_ALIGN[justify]}`];
	if (align) parts.push(`align-items: ${align}`);
	return parts.join('; ');
}
