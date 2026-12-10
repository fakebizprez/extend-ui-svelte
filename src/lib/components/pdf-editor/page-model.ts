// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Framework-free page-order model plus the pdf-lib export used by PdfEditor.
import { ensurePdfExtension } from '../pdf-viewer/zoom.js';

/** One page in the edited document: which source page it came from and its rotation. */
export interface EditedPdfPage {
	/** 1-based page number in the original document. */
	sourcePage: number;
	/** Clockwise rotation in degrees (0, 90, 180, or 270). */
	rotation: number;
}

/** The editor's page list: order, per-page rotations, and deletions (omitted pages). */
export interface PdfEditState {
	pages: EditedPdfPage[];
}

export type PdfRotateDirection = 'clockwise' | 'counter-clockwise';

/** Fresh state with every source page in order and unrotated. */
export function createEditState(pageCount: number): PdfEditState {
	const pages: EditedPdfPage[] = [];
	for (let page = 1; page <= Math.max(0, Math.floor(pageCount)); page += 1) {
		pages.push({ sourcePage: page, rotation: 0 });
	}
	return { pages };
}

/** Restore the original order, rotations, and deleted pages. */
export function resetEditState(pageCount: number): PdfEditState {
	return createEditState(pageCount);
}

/** Rotate the page at `index` a quarter turn. Out-of-range indexes return the state unchanged. */
export function rotateEditPage(
	state: PdfEditState,
	index: number,
	direction: PdfRotateDirection
): PdfEditState {
	if (!Number.isInteger(index) || index < 0 || index >= state.pages.length) return state;
	const delta = direction === 'clockwise' ? 90 : -90;
	return {
		pages: state.pages.map((page, i) =>
			i === index ? { ...page, rotation: (((page.rotation + delta) % 360) + 360) % 360 } : page
		)
	};
}

/** Remove the page at `index`; the last remaining page is never removed. Out-of-range indexes return the state unchanged. */
export function deleteEditPage(state: PdfEditState, index: number): PdfEditState {
	if (!Number.isInteger(index) || index < 0 || index >= state.pages.length) return state;
	// Like upstream, a document always keeps at least one page.
	if (state.pages.length <= 1) return state;
	return { pages: state.pages.filter((_, i) => i !== index) };
}

/** Move the page at `fromIndex` to `toIndex` (clamped). Out-of-range sources are ignored. */
export function moveEditPage(state: PdfEditState, fromIndex: number, toIndex: number): PdfEditState {
	if (!Number.isInteger(fromIndex) || fromIndex < 0 || fromIndex >= state.pages.length) {
		return state;
	}
	const pages = [...state.pages];
	const [moved] = pages.splice(fromIndex, 1);
	const target = Math.min(Math.max(Math.floor(toIndex), 0), pages.length);
	pages.splice(target, 0, moved!);
	return { pages };
}

/** Rotate every page in `indices` a quarter turn. */
export function rotateEditPages(state: PdfEditState, indices: number[], direction: PdfRotateDirection): PdfEditState {
	return indices.reduce((next, index) => rotateEditPage(next, index, direction), state);
}

/** Remove the pages in `indices`; like upstream, a selection covering every page removes nothing. */
export function deleteEditPages(state: PdfEditState, indices: number[]): PdfEditState {
	const remove = new Set(indices);
	const pages = state.pages.filter((_, index) => !remove.has(index));
	return pages.length === 0 || pages.length === state.pages.length ? state : { pages };
}

/** True for a non-empty run of consecutive, ascending indexes. */
export function isContiguous(indices: number[]): boolean {
	return indices.length > 0 && indices.every((value, i) => i === 0 || value === indices[i - 1]! + 1);
}

/**
 * Move a contiguous block of pages one step, like upstream: the neighbour
 * moves to the other side of the block. Gaps and edges return the state unchanged.
 */
export function moveEditBlock(state: PdfEditState, indices: number[], delta: -1 | 1): PdfEditState {
	if (!isContiguous(indices)) return state;
	const first = indices[0]!;
	const last = indices[indices.length - 1]!;
	if (delta < 0) return first === 0 ? state : moveEditPage(state, first - 1, last);
	return last >= state.pages.length - 1 ? state : moveEditPage(state, last + 1, first);
}

/** Insert pages before `index` (clamped). */
export function insertEditPages(state: PdfEditState, index: number, pages: EditedPdfPage[]): PdfEditState {
	const at = Math.min(Math.max(Math.floor(index), 0), state.pages.length);
	return { pages: [...state.pages.slice(0, at), ...pages, ...state.pages.slice(at)] };
}

/**
 * Build the edited PDF bytes: source pages kept in the edited order with
 * per-page rotations applied on top of any rotation the source page already
 * has. Deleted pages are omitted. pdf-lib loads lazily so this module stays
 * safe to import during SSR; call it from client-only code paths.
 */
export async function exportEditedPdf(
	sourceBytes: Uint8Array,
	state: PdfEditState
): Promise<Uint8Array> {
	// The full editor export rewrites the source in place, so form fields,
	// outlines and metadata survive page edits.
	const { exportEditorPdf } = await import('./export-pdf.js');
	return await exportEditorPdf(sourceBytes, {
		pages: state.pages,
		annotations: [],
		formValues: {},
		redactions: [],
		appliedRedactions: []
	});
}

/**
 * Editor file name, matching the upstream helper: the explicit name wins,
 * then the last URL path segment (not for blob: or data: URLs), then
 * "document.pdf".
 */
export function getPdfFileName(fileName: string | undefined, src?: string): string {
	if (fileName?.trim()) return ensurePdfExtension(fileName.trim());
	if (src && !src.startsWith('blob:') && !src.startsWith('data:')) {
		const rawName = (src.split(/[?#]/)[0] ?? '').split('/').pop() || '';
		if (rawName) {
			try {
				return ensurePdfExtension(decodeURIComponent(rawName));
			} catch {
				return ensurePdfExtension(rawName);
			}
		}
	}
	return 'document.pdf';
}
