// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
// Sheet thumbnails for the tab previews, following react-xlsx's
// useXlsxViewerThumbnails: the used range from its first cell, capped at
// 200 rows or 900px and 80 columns or 1440px, with 24px column and 40px row
// headers, painted on a canvas and scaled to fit the requested resolution
// (upstream's xlsx-viewer asks for 560x360). Pure: painting goes through a
// 2D context the caller passes in.
import type { XlsxCellStyle, XlsxMergeRange } from '../../engines/xlsx/formatting.js';
import type { UsedRange } from './grid-navigation.js';
import {
	borderLine,
	CELL_PADDING,
	cellColors,
	cellFont,
	cellFontSize,
	cellStyleView,
	generalJustify,
	type CellStyleView
} from './cell-format.js';

/** Resolution upstream's xlsx-viewer asks react-xlsx for. */
export const THUMBNAIL_MAX_WIDTH = 560;
export const THUMBNAIL_MAX_HEIGHT = 360;
const HEADER_HEIGHT = 24;
const ROW_HEADER_WIDTH = 40;
const FALLBACK_ROWS = 12;
const FALLBACK_COLS = 8;
const MAX_ROWS = 200;
const MAX_COLS = 80;
const MAX_SOURCE_HEIGHT = 900;
const MAX_SOURCE_WIDTH = 1440;
const HEADER_FONT = '600 11px system-ui, sans-serif';
const INDENT_WIDTH = 9;
const VERTICAL_PADDING = 2;

/** Zero-based column index to spreadsheet letters (0 is A, 26 is AA). */
export function columnLetter(index: number): string {
	let letters = '';
	for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
		letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
	}
	return letters;
}

/** A row or column in the thumbnail: its sheet index, offset and size in px at 100% zoom. */
export interface ThumbnailAxisItem {
	index: number;
	start: number;
	size: number;
}

export interface SheetThumbnailPlan {
	rows: ThumbnailAxisItem[];
	cols: ThumbnailAxisItem[];
	headerHeight: number;
	rowHeaderWidth: number;
	/** Size of the painted area at 100% zoom. */
	sourceWidth: number;
	sourceHeight: number;
	/** Image size: the source scaled down to fit, never up. */
	width: number;
	height: number;
	scale: number;
}

function pickAxis(
	bounds: [number, number] | null,
	fallbackCount: number,
	maxCount: number,
	maxPixels: number,
	sizeOf: (index: number) => number
): ThumbnailAxisItem[] {
	const [first, last] = bounds ?? [0, fallbackCount - 1];
	const items: ThumbnailAxisItem[] = [];
	let start = 0;
	for (let index = first; index <= last; index += 1) {
		const size = Math.max(1, sizeOf(index));
		items.push({ index, start, size });
		start += size;
		// Like react-xlsx, the item that reaches a limit is kept.
		if (items.length >= maxCount || start >= maxPixels) break;
	}
	return items;
}

function axisSize(items: readonly ThumbnailAxisItem[]): number {
	const last = items[items.length - 1];
	return last ? last.start + last.size : 0;
}

/** Which rows and columns a sheet's thumbnail shows, and its image size. */
export function planSheetThumbnail(options: {
	/** The cells holding a value (grid-navigation's usedRange); undefined for an empty sheet. */
	used: UsedRange | undefined;
	/** Row height in px at 100% zoom. */
	rowHeight: (row: number) => number;
	/** Column width in px at 100% zoom. */
	colWidth: (col: number) => number;
	maxWidth?: number;
	maxHeight?: number;
}): SheetThumbnailPlan {
	const { used, maxWidth = THUMBNAIL_MAX_WIDTH, maxHeight = THUMBNAIL_MAX_HEIGHT } = options;
	const rows = pickAxis(
		used ? [used.firstRow, used.lastRow] : null,
		FALLBACK_ROWS,
		MAX_ROWS,
		MAX_SOURCE_HEIGHT,
		options.rowHeight
	);
	const cols = pickAxis(
		used ? [used.firstCol, used.lastCol] : null,
		FALLBACK_COLS,
		MAX_COLS,
		MAX_SOURCE_WIDTH,
		options.colWidth
	);
	const sourceWidth = ROW_HEADER_WIDTH + axisSize(cols);
	const sourceHeight = HEADER_HEIGHT + axisSize(rows);
	const scale = Math.min(maxWidth / sourceWidth, maxHeight / sourceHeight, 1);
	return {
		rows,
		cols,
		headerHeight: HEADER_HEIGHT,
		rowHeaderWidth: ROW_HEADER_WIDTH,
		sourceWidth,
		sourceHeight,
		width: Math.max(1, Math.round(sourceWidth * scale)),
		height: Math.max(1, Math.round(sourceHeight * scale)),
		scale
	};
}

/** Theme colors for a thumbnail, as concrete CSS colors. */
export interface ThumbnailPalette {
	surface: string;
	text: string;
	border: string;
	headerSurface: string;
	headerText: string;
}

/** The viewer's light and dark theme colors, for when its CSS can't be read. */
export const THUMBNAIL_PALETTES: Readonly<Record<'light' | 'dark', ThumbnailPalette>> = {
	light: {
		surface: '#ffffff',
		text: '#171717',
		border: '#e5e5e5',
		headerSurface: '#fafafa',
		headerText: '#525252'
	},
	dark: {
		surface: '#0a0a0a',
		text: '#e5e5e5',
		border: '#262626',
		headerSurface: '#171717',
		headerText: '#a3a3a3'
	}
};

/** What one cell shows. */
export interface ThumbnailCell {
	/** Display text (number-format text for numbers and dates). */
	text: string;
	/** The raw value, for General alignment. */
	value: unknown;
	style?: XlsxCellStyle;
}

/** The parts of a canvas 2D context the painter uses. */
export type ThumbnailContext = Pick<
	CanvasRenderingContext2D,
	| 'setTransform'
	| 'fillRect'
	| 'fillText'
	| 'beginPath'
	| 'moveTo'
	| 'lineTo'
	| 'stroke'
	| 'save'
	| 'restore'
	| 'rect'
	| 'clip'
	| 'measureText'
	| 'fillStyle'
	| 'strokeStyle'
	| 'lineWidth'
	| 'font'
	| 'textAlign'
	| 'textBaseline'
>;

interface Rect {
	left: number;
	top: number;
	width: number;
	height: number;
}

function line(context: ThumbnailContext, x1: number, y1: number, x2: number, y2: number): void {
	context.beginPath();
	context.moveTo(x1, y1);
	context.lineTo(x2, y2);
	context.stroke();
}

/** Breaks text into lines that fit a width, keeping its own line breaks. */
function wrapLines(context: ThumbnailContext, text: string, width: number): string[] {
	const lines: string[] = [];
	for (const paragraph of text.split('\n')) {
		let current = '';
		for (const word of paragraph.split(' ')) {
			const next = current ? `${current} ${word}` : word;
			if (current && context.measureText(next).width > width) {
				lines.push(current);
				current = word;
			} else {
				current = next;
			}
		}
		lines.push(current);
	}
	return lines;
}

function paintBorders(
	context: ThumbnailContext,
	rect: Rect,
	style: XlsxCellStyle | undefined,
	palette: ThumbnailPalette
): void {
	const right = rect.left + rect.width;
	const bottom = rect.top + rect.height;
	const sides = {
		top: [rect.left, rect.top, right, rect.top],
		right: [right, rect.top, right, bottom],
		bottom: [rect.left, bottom, right, bottom],
		left: [rect.left, rect.top, rect.left, bottom]
	} as const;
	for (const side of ['top', 'right', 'bottom', 'left'] as const) {
		const border = style?.border?.[side];
		if (!border) continue;
		const { width, color } = borderLine(border);
		context.strokeStyle = color ?? palette.text;
		context.lineWidth = width;
		const [x1, y1, x2, y2] = sides[side];
		line(context, x1, y1, x2, y2);
	}
}

function paintText(
	context: ThumbnailContext,
	rect: Rect,
	cell: ThumbnailCell,
	view: CellStyleView,
	color: string
): void {
	const justify = view.justify ?? generalJustify(cell.value);
	const indent = (cell.style?.indent ?? 0) * INDENT_WIDTH;
	const padLeft = CELL_PADDING + (justify === 'flex-end' ? 0 : indent);
	const padRight = CELL_PADDING + (justify === 'flex-end' ? indent : 0);
	const left = rect.left + padLeft;
	const width = rect.width - padLeft - padRight;
	const top = rect.top + VERTICAL_PADDING;
	const height = rect.height - 2 * VERTICAL_PADDING;
	if (width <= 0 || height <= 0) return;

	context.save();
	context.beginPath();
	context.rect(left, top, width, height);
	context.clip();
	context.font = cellFont(cell.style);
	context.fillStyle = color;
	context.textBaseline = 'middle';
	context.textAlign = justify === 'flex-end' ? 'right' : justify === 'center' ? 'center' : 'left';
	const x = justify === 'flex-end' ? left + width : justify === 'center' ? left + width / 2 : left;
	const lines =
		view.wrap || cell.text.includes('\n') ? wrapLines(context, cell.text, width) : [cell.text];
	const lineHeight = cellFontSize(cell.style) * 1.25;
	const block = lines.length * lineHeight;
	// Centered unless the format says otherwise, like the grid.
	const blockTop =
		view.align === 'flex-start'
			? top
			: view.align === 'flex-end'
				? top + height - block
				: top + (height - block) / 2;
	lines.forEach((text, index) => context.fillText(text, x, blockTop + (index + 0.5) * lineHeight));
	context.restore();
}

/**
 * Paints a sheet's thumbnail: cells with their fills, grid lines, borders and
 * text, then the column letters and row numbers. Merged cells span their
 * range. The canvas should be `plan.width` by `plan.height` times pixelRatio.
 */
export function paintSheetThumbnail(
	context: ThumbnailContext,
	plan: SheetThumbnailPlan,
	options: {
		cell: (row: number, col: number) => ThumbnailCell | null;
		merges: readonly XlsxMergeRange[];
		palette: ThumbnailPalette;
		pixelRatio?: number;
	}
): void {
	const { cell, merges, palette, pixelRatio = 1 } = options;
	const { rows, cols, headerHeight, rowHeaderWidth, sourceWidth, sourceHeight } = plan;
	const ratio = pixelRatio * plan.scale;
	context.setTransform(ratio, 0, 0, ratio, 0, 0);
	context.fillStyle = palette.surface;
	context.fillRect(0, 0, sourceWidth, sourceHeight);

	const rowByIndex = new Map(rows.map((item) => [item.index, item]));
	const colByIndex = new Map(cols.map((item) => [item.index, item]));
	const anchors = new Map<string, XlsxMergeRange>();
	const covered = new Set<string>();
	for (const merge of merges) {
		anchors.set(`${merge.startRow}:${merge.startCol}`, merge);
		for (let row = merge.startRow; row <= merge.endRow; row += 1) {
			for (let col = merge.startCol; col <= merge.endCol; col += 1) {
				if (row !== merge.startRow || col !== merge.startCol) covered.add(`${row}:${col}`);
			}
		}
	}
	const span = (from: number, to: number, items: Map<number, ThumbnailAxisItem>) => {
		let size = 0;
		for (let index = from; index <= to; index += 1) size += items.get(index)?.size ?? 0;
		return size;
	};
	const views = new Map<XlsxCellStyle | undefined, CellStyleView>();

	for (const rowItem of rows) {
		for (const colItem of cols) {
			const key = `${rowItem.index}:${colItem.index}`;
			if (covered.has(key)) continue;
			const merge = anchors.get(key);
			const rect: Rect = {
				left: rowHeaderWidth + colItem.start,
				top: headerHeight + rowItem.start,
				width: merge ? span(merge.startCol, merge.endCol, colByIndex) : colItem.size,
				height: merge ? span(merge.startRow, merge.endRow, rowByIndex) : rowItem.size
			};
			const data = cell(rowItem.index, colItem.index);
			const colors = cellColors(data?.style);
			context.fillStyle = colors.fill ?? palette.surface;
			context.fillRect(rect.left, rect.top, rect.width, rect.height);

			context.strokeStyle = palette.border;
			context.lineWidth = 1;
			const right = rect.left + rect.width - 0.5;
			const bottom = rect.top + rect.height - 0.5;
			line(context, right, rect.top, right, rect.top + rect.height);
			line(context, rect.left, bottom, rect.left + rect.width, bottom);
			if (!data) continue;
			paintBorders(context, rect, data.style, palette);
			if (!data.text) continue;
			let view = views.get(data.style);
			if (!view) {
				view = cellStyleView(data.style);
				views.set(data.style, view);
			}
			paintText(context, rect, data, view, colors.color ?? palette.text);
		}
	}

	// Column letters and row numbers, as react-xlsx draws them.
	context.fillStyle = palette.headerSurface;
	context.fillRect(rowHeaderWidth, 0, sourceWidth - rowHeaderWidth, headerHeight);
	context.fillRect(0, 0, rowHeaderWidth, sourceHeight);
	context.strokeStyle = palette.border;
	context.lineWidth = 1;
	line(context, rowHeaderWidth, headerHeight - 0.5, sourceWidth, headerHeight - 0.5);
	line(context, rowHeaderWidth - 0.5, headerHeight, rowHeaderWidth - 0.5, sourceHeight);
	context.font = HEADER_FONT;
	context.textBaseline = 'middle';
	context.textAlign = 'center';
	for (const col of cols) {
		const left = rowHeaderWidth + col.start;
		context.strokeStyle = palette.border;
		line(context, left + col.size - 0.5, 0, left + col.size - 0.5, headerHeight);
		context.fillStyle = palette.headerText;
		context.fillText(columnLetter(col.index), left + col.size / 2, headerHeight / 2);
	}
	for (const row of rows) {
		const top = headerHeight + row.start;
		context.strokeStyle = palette.border;
		line(context, 0, top + row.size - 0.5, rowHeaderWidth, top + row.size - 0.5);
		context.fillStyle = palette.headerText;
		context.fillText(String(row.index + 1), rowHeaderWidth / 2, top + row.size / 2);
	}
}
