// MIT License — Svelte 5 port of Extend UI csv-viewer. Upstream: extend-hq/ui (MIT).
// Zoom, column width and download-name rules for the CSV/TSV viewer, taken
// from the React CsvViewer (apps/v4/components/extend/csv-viewer.tsx): zoom
// steps 75–200%, and every grid size (rows, header, columns, text) scaled by
// the zoom and rounded.

/** Upstream ZOOM_OPTIONS. */
export const CSV_ZOOM_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;
export type CsvZoom = (typeof CSV_ZOOM_OPTIONS)[number];
export const DEFAULT_CSV_ZOOM: CsvZoom = 1;

/** Upstream grid sizes at 100%, in CSS px. */
export const HEADER_HEIGHT = 36;
export const FONT_SIZE = 13;
export const ROW_NUMBER_FONT_SIZE = 11;
export const CELL_PADDING_X = 8;

/** Limits for a column the user resizes, at 100% zoom. */
export const MIN_COLUMN_WIDTH = 48;
export const MAX_COLUMN_WIDTH = 1200;
/** Arrow-key resize step, at 100% zoom; Shift moves four times as far. */
export const COLUMN_RESIZE_STEP = 16;

export function isCsvZoom(value: number): value is CsvZoom {
	return (CSV_ZOOM_OPTIONS as readonly number[]).includes(value);
}

/** The neighbouring zoom option, staying at the ends, as upstream's stepZoom. */
export function stepCsvZoom(zoom: CsvZoom, direction: 1 | -1): CsvZoom {
	const index = CSV_ZOOM_OPTIONS.indexOf(zoom);
	const next = Math.min(CSV_ZOOM_OPTIONS.length - 1, Math.max(0, index + direction));
	return CSV_ZOOM_OPTIONS[next] ?? DEFAULT_CSV_ZOOM;
}

/** A size at 100% scaled by the zoom and rounded, as upstream's scale(). */
export function scaleSize(value: number, zoom: number): number {
	return Math.round(value * zoom);
}

/** Upstream column widths at 100%: the first column is wider. */
export function defaultColumnWidth(index: number): number {
	return index === 0 ? 180 : 160;
}

export function clampColumnWidth(width: number): number {
	if (!Number.isFinite(width)) return MIN_COLUMN_WIDTH;
	return Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)));
}

/** Row-number column width at 100%, widening with the digits as glide-data-grid's row markers. */
export function rowNumberColumnWidth(rowCount: number): number {
	if (rowCount > 10000) return 48;
	if (rowCount > 1000) return 44;
	if (rowCount > 100) return 36;
	return 32;
}

/** Upstream's ensureCsvExtension: keep .csv or .tsv, otherwise add .csv. */
export function ensureCsvExtension(fileName: string): string {
	const lower = fileName.toLowerCase();
	return lower.endsWith('.csv') || lower.endsWith('.tsv') ? fileName : `${fileName}.csv`;
}

/** Download name: the uploaded file's name, or upstream's data.csv. */
export function csvDownloadName(uploadedFileName: string | null): string {
	return ensureCsvExtension(uploadedFileName ?? 'data.csv');
}

/** Delimiter and type to write a download with: tab-separated for a .tsv name. */
export function downloadFormat(fileName: string): { delimiter: string; type: string } {
	return fileName.toLowerCase().endsWith('.tsv')
		? { delimiter: '\t', type: 'text/tab-separated-values;charset=utf-8' }
		: { delimiter: ',', type: 'text/csv;charset=utf-8' };
}
