// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// The editor's cell formats: style edits layered over the file's own format
// (for display and the toolbar's state), and number format codes per cell
// format, read from styles.xml so edited numbers print the way the file
// formats them. Browser-only: it uses DOMParser and loads jszip and SheetJS
// with dynamic imports.
import type { XlsxCellStyle as FileCellStyle } from '../../engines/xlsx/formatting.js';
import { child, children, numberAttr, parseXml, readPart, readWorkbookParts } from '../../engines/xlsx/package.js';
import type { CellStyleEdit } from './workbook-patch.js';

export type { FileCellStyle };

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

/**
 * Number format codes indexed like the file's cellXfs (`General` where a
 * format has none). Built-in ids resolve through SheetJS's format table.
 * Never rejects: sources that are not .xlsx packages give an empty list.
 */
export async function readCellNumberFormats(data: ArrayBuffer | Uint8Array): Promise<string[]> {
	try {
		const [{ default: JSZip }, XLSX] = await Promise.all([import('jszip'), import('xlsx')]);
		const zip = await JSZip.loadAsync(data);
		const parts = await readWorkbookParts(zip);
		const xml = parts ? await readPart(zip, parts.relOfType('/styles')) : null;
		if (!xml) return [];
		const root = parseXml(xml).documentElement;
		const custom = new Map<number, string>();
		const numFmts = child(root, 'numFmts');
		for (const fmt of numFmts ? children(numFmts, 'numFmt') : []) {
			const id = numberAttr(fmt, 'numFmtId');
			const code = fmt.getAttribute('formatCode');
			if (id !== undefined && code) custom.set(id, code);
		}
		const table = XLSX.SSF.get_table() as Record<number, string>;
		const cellXfs = child(root, 'cellXfs');
		return (cellXfs ? children(cellXfs, 'xf') : []).map((xf) => {
			const id = numberAttr(xf, 'numFmtId') ?? 0;
			return custom.get(id) ?? table[id] ?? 'General';
		});
	} catch {
		return [];
	}
}

/** SheetJS's number formatter (`XLSX.SSF`), passed in once SheetJS has loaded. */
export interface NumberFormatter {
	format(code: string, value: number): string;
}

/** A number as its format code prints it; General (or a code SheetJS rejects) prints it plainly. */
export function formatNumber(value: number, code: string | undefined, ssf: NumberFormatter | null): string {
	if (!ssf || !code || code === 'General') return String(value);
	try {
		return ssf.format(code, value);
	} catch {
		return String(value);
	}
}
