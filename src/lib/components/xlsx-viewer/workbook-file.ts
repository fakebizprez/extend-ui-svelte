// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
// Upload and download helpers for the viewer's workbook actions menu,
// following upstream's ensureWorkbookExtension and downloadWorkbookBuffer.

/** File types the Upload item accepts, as upstream. */
export const WORKBOOK_UPLOAD_ACCEPT =
	'.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const XLS_MIME = 'application/vnd.ms-excel';

/** The download name: the file name with `.xlsx` added unless it ends in `.xlsx` or `.xls`. */
export function workbookDownloadName(name: string): string {
	const trimmed = name.trim();
	if (!trimmed) return 'workbook.xlsx';
	const lower = trimmed.toLowerCase();
	return lower.endsWith('.xlsx') || lower.endsWith('.xls') ? trimmed : `${trimmed}.xlsx`;
}

export function workbookMimeType(name: string): string {
	return name.toLowerCase().endsWith('.xls') ? XLS_MIME : XLSX_MIME;
}

/** A file's bytes, with a FileReader fallback for environments without Blob.arrayBuffer. */
export function readFileBytes(file: Blob): Promise<ArrayBuffer> {
	if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result as ArrayBuffer);
		reader.onerror = () => reject(reader.error ?? new Error('Could not read the workbook file.'));
		reader.readAsArrayBuffer(file);
	});
}

/** Saves bytes through a temporary object URL and link, as upstream does. */
export function downloadWorkbookBytes(bytes: ArrayBuffer | Uint8Array, name: string): void {
	const fileName = workbookDownloadName(name);
	const blob = new Blob([bytes as BlobPart], { type: workbookMimeType(fileName) });
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement('a');
	anchor.href = url;
	anchor.download = fileName;
	anchor.rel = 'noopener';
	document.body.append(anchor);
	anchor.click();
	anchor.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
