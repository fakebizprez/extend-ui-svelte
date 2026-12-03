// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
// Column resize math for the viewer's header handles: limits, keyboard
// steps, and fitting a column to its text (upstream double-clicks a column's
// edge to autofit it). Widths are pixels at 100% zoom. Pure, except
// createTextMeasurer, which uses a canvas when the browser has one.
import { columnWidthToPixels } from '../../engines/xlsx/formatting.js';

/** Narrowest column a resize leaves, at 100% zoom. */
export const MIN_COLUMN_WIDTH = 16;
/** Widest column: 255 characters, the SpreadsheetML limit upstream also caps at. */
export const MAX_COLUMN_WIDTH = columnWidthToPixels(255);
/** Arrow-key resize step at 100% zoom; Shift moves four times as far. */
export const COLUMN_RESIZE_STEP = 16;

export function clampColumnWidth(width: number): number {
	if (!Number.isFinite(width)) return MIN_COLUMN_WIDTH;
	return Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)));
}

/** The width a key gives a column: arrows step, Home and End jump to the limits; null for other keys. */
export function keyboardColumnWidth(key: string, shiftKey: boolean, width: number): number | null {
	const step = COLUMN_RESIZE_STEP * (shiftKey ? 4 : 1);
	if (key === 'ArrowRight') return clampColumnWidth(width + step);
	if (key === 'ArrowLeft') return clampColumnWidth(width - step);
	if (key === 'Home') return MIN_COLUMN_WIDTH;
	if (key === 'End') return MAX_COLUMN_WIDTH;
	return null;
}

export interface AutofitCell {
	/** The text the cell shows. */
	text: string;
	/** Canvas font shorthand for the cell's format at 100% zoom. */
	font: string;
	/** Horizontal room the text does not use: padding, indent and border. */
	extra: number;
}

export type MeasureText = (text: string, font: string) => number;

/** Width that fits every cell's text, or null when the column shows no text. */
export function autofitColumnWidth(cells: Iterable<AutofitCell>, measure: MeasureText): number | null {
	let widest = 0;
	for (const cell of cells) {
		if (!cell.text) continue;
		widest = Math.max(widest, measure(cell.text, cell.font) + cell.extra);
	}
	return widest > 0 ? clampColumnWidth(Math.ceil(widest)) : null;
}

/** Rough text width from the font's pixel size, for when no canvas is available. */
export function estimateTextWidth(text: string, font: string): number {
	const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 13);
	return text.length * size * 0.6;
}

/** Measures text with a 2D canvas, falling back to estimateTextWidth. */
export function createTextMeasurer(): MeasureText {
	let context: CanvasRenderingContext2D | null = null;
	try {
		context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
	} catch {
		context = null;
	}
	if (!context || typeof context.measureText !== 'function') return estimateTextWidth;
	const canvas = context;
	return (text, font) => {
		canvas.font = font;
		return canvas.measureText(text).width;
	};
}
