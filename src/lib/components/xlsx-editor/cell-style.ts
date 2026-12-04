// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// The editor's cell formats: style edits layered over the file's own format
// (for display and the toolbar's state), and numbers printed with a format
// code so edited numbers print the way the file formats them. Pure.
import type { XlsxCellStyle as FileCellStyle } from '../../engines/xlsx/formatting.js';
import type { CellStyleEdit } from './workbook-patch.js';

/** A file format with edits applied, in the file reader's shape (for the viewer's cell CSS). */
export function resolveCellStyle(
	file: FileCellStyle | undefined,
	edit: CellStyleEdit | undefined
): FileCellStyle | undefined {
	if (!edit) return file;
	const style: FileCellStyle = { ...file, border: file?.border ? { ...file.border } : undefined };
	const set = <K extends keyof FileCellStyle>(key: K, value: FileCellStyle[K] | undefined) => {
		if (value === undefined) delete style[key];
		else style[key] = value;
	};
	if (edit.bold !== undefined) set('bold', edit.bold || undefined);
	if (edit.italic !== undefined) set('italic', edit.italic || undefined);
	if (edit.strike !== undefined) set('strike', edit.strike || undefined);
	if (edit.underline !== undefined) set('underline', edit.underline ? 'single' : undefined);
	if (edit.fontName !== undefined) set('fontName', edit.fontName);
	if (edit.fontSize !== undefined) set('fontSize', edit.fontSize);
	if (edit.color !== undefined) set('color', edit.color);
	if (edit.fill !== undefined) set('fill', edit.fill ?? undefined);
	if (edit.align !== undefined) set('horizontal', edit.align);
	if (edit.vertical !== undefined) set('vertical', edit.vertical);
	if (edit.wrap !== undefined) set('wrap', edit.wrap || undefined);
	if (edit.shrink !== undefined) set('shrink', edit.shrink || undefined);
	if (edit.border) {
		const border = { ...style.border };
		for (const [side, value] of Object.entries(edit.border) as [keyof typeof border, typeof edit.border.top][]) {
			if (value === undefined) continue;
			if (value) border[side] = { style: value.style, color: value.color };
			else delete border[side];
		}
		style.border = Object.keys(border).length > 0 ? border : undefined;
	}
	if (!style.border) delete style.border;
	return style;
}

/** SheetJS's number formatter (`XLSX.SSF`), passed in once SheetJS has loaded. */
export interface NumberFormatter {
	format(code: string, value: number, options?: { date1904?: boolean }): string;
}

/**
 * A number as its format code prints it; General (or a code SheetJS rejects)
 * prints it plainly. `date1904` counts date serials from 1904-01-01, for
 * workbooks saved with the 1904 date system.
 */
export function formatNumber(
	value: number,
	code: string | undefined,
	ssf: NumberFormatter | null,
	date1904 = false
): string {
	if (!ssf || !code || code === 'General') return String(value);
	try {
		return ssf.format(code, value, { date1904 });
	} catch {
		return String(value);
	}
}
