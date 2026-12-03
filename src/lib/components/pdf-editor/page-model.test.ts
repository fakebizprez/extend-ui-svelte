// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
	createEditState,
	deleteEditPage,
	deleteEditPages,
	exportEditedPdf,
	getPdfFileName,
	insertEditPages,
	isContiguous,
	moveEditBlock,
	moveEditPage,
	resetEditState,
	rotateEditPage,
	rotateEditPages,
	type PdfEditState
} from './page-model.js';

async function threePageSource(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	// Distinct widths so page order is verifiable after export.
	doc.addPage([100, 100]);
	doc.addPage([200, 200]);
	doc.addPage([300, 300]);
	return await doc.save();
}

async function pageSizes(bytes: Uint8Array): Promise<Array<{ width: number; rotation: number }>> {
	const doc = await PDFDocument.load(bytes);
	return doc.getPages().map((page) => ({
		width: page.getSize().width,
		rotation: page.getRotation().angle
	}));
}

describe('createEditState', () => {
	it('creates one unrotated entry per source page', () => {
		expect(createEditState(3)).toEqual({
			pages: [
				{ sourcePage: 1, rotation: 0 },
				{ sourcePage: 2, rotation: 0 },
				{ sourcePage: 3, rotation: 0 }
			]
		});
	});

	it('creates an empty state for zero pages', () => {
		expect(createEditState(0)).toEqual({ pages: [] });
	});
});

describe('rotateEditPage', () => {
	it('rotates clockwise in quarter turns and wraps at 360', () => {
		expect(rotateEditPage(createEditState(1), 0, 'clockwise').pages[0].rotation).toBe(90);
		const state = rotateEditPage(createEditState(1), 0, 'clockwise');
		const twice = rotateEditPage(state, 0, 'clockwise');
		expect(twice.pages[0].rotation).toBe(180);
		const fourTimes = rotateEditPage(
			rotateEditPage(twice, 0, 'clockwise'),
			0,
			'clockwise'
		);
		expect(fourTimes.pages[0].rotation).toBe(0);
	});

	it('rotates counter-clockwise and wraps below 0', () => {
		expect(rotateEditPage(createEditState(1), 0, 'counter-clockwise').pages[0].rotation).toBe(
			270
		);
	});

	it('leaves other pages untouched and ignores out-of-range indexes', () => {
		const state = createEditState(2);
		const rotated = rotateEditPage(state, 0, 'clockwise');
		expect(rotated.pages[1].rotation).toBe(0);
		expect(state.pages[0].rotation).toBe(0);
		expect(rotateEditPage(state, 99, 'clockwise')).toEqual(state);
	});
});

describe('deleteEditPage', () => {
	it('removes the page at the index without mutating the input', () => {
		const state = createEditState(3);
		const deleted = deleteEditPage(state, 1);
		expect(deleted.pages.map((page) => page.sourcePage)).toEqual([1, 3]);
		expect(state.pages).toHaveLength(3);
	});

	it('ignores out-of-range indexes', () => {
		const state = createEditState(2);
		expect(deleteEditPage(state, 5)).toEqual(state);
	});

	it('refuses to delete the last page, like upstream', () => {
		const state = createEditState(1);
		expect(deleteEditPage(state, 0)).toBe(state);
	});
});

describe('moveEditPage', () => {
	it('moves a page earlier and later in the order', () => {
		const state = createEditState(3);
		expect(moveEditPage(state, 2, 0).pages.map((page) => page.sourcePage)).toEqual([3, 1, 2]);
		expect(moveEditPage(state, 0, 2).pages.map((page) => page.sourcePage)).toEqual([2, 3, 1]);
	});

	it('clamps the target index and ignores out-of-range sources', () => {
		const state = createEditState(3);
		expect(moveEditPage(state, 0, 99).pages.map((page) => page.sourcePage)).toEqual([2, 3, 1]);
		expect(moveEditPage(state, 99, 0)).toEqual(state);
	});
});

describe('resetEditState', () => {
	it('restores the original order, rotations, and deletions', () => {
		expect(resetEditState(3)).toEqual(createEditState(3));
		expect(resetEditState(0)).toEqual({ pages: [] });
	});
});

describe('exportEditedPdf', () => {
	it('exports pages in edited order with rotations applied and deletions omitted', async () => {
		const source = await threePageSource();
		let state = createEditState(3);
		state = moveEditPage(state, 2, 0); // [3,1,2]
		state = rotateEditPage(state, 1, 'clockwise'); // source page 1 rotated 90
		state = deleteEditPage(state, 2); // drop source page 2 -> [3,1]

		const exported = await exportEditedPdf(source, state);
		expect(exported).toBeInstanceOf(Uint8Array);
		expect(await pageSizes(exported)).toEqual([
			{ width: 300, rotation: 0 },
			{ width: 100, rotation: 90 }
		]);
	});

	it('adds rotations on top of existing source page rotation', async () => {
		const doc = await PDFDocument.create();
		const page = doc.addPage([100, 100]);
		page.setRotation({ angle: 90, type: 'degrees' } as never);
		const source = await doc.save();

		const state = rotateEditPage(createEditState(1), 0, 'clockwise');
		const exported = await exportEditedPdf(source, state);
		expect(await pageSizes(exported)).toEqual([{ width: 100, rotation: 180 }]);
	});

	it('keeps the AcroForm form fields of kept pages', async () => {
		const doc = await PDFDocument.create();
		const first = doc.addPage([100, 100]);
		doc.addPage([200, 200]);
		const name = doc.getForm().createTextField('name');
		name.setText('Ada');
		name.addToPage(first, { x: 10, y: 10, width: 50, height: 20 });
		const source = await doc.save();

		const exported = await exportEditedPdf(source, rotateEditPage(createEditState(2), 1, 'clockwise'));
		const fields = (await PDFDocument.load(exported)).getForm().getFields();
		expect(fields.map((field) => field.getName())).toEqual(['name']);
	});

	it('round-trips an unedited document with identical page sizes', async () => {
		const source = await threePageSource();
		const exported = await exportEditedPdf(source, createEditState(3));
		expect(await pageSizes(exported)).toEqual([
			{ width: 100, rotation: 0 },
			{ width: 200, rotation: 0 },
			{ width: 300, rotation: 0 }
		]);
	});
});

describe('multi-page edits', () => {
	const order = (state: PdfEditState) => state.pages.map((page) => page.sourcePage);

	it('rotates every selected page in one state', () => {
		const next = rotateEditPages(createEditState(3), [0, 2], 'clockwise');
		expect(next.pages.map((page) => page.rotation)).toEqual([90, 0, 90]);
	});

	it('deletes the selected pages but never every page', () => {
		expect(order(deleteEditPages(createEditState(4), [1, 3]))).toEqual([1, 3]);
		const two = createEditState(2);
		expect(deleteEditPages(two, [0, 1])).toBe(two);
	});

	it('moves a contiguous block one step and refuses gaps or edges', () => {
		expect(order(moveEditBlock(createEditState(4), [1, 2], -1))).toEqual([2, 3, 1, 4]);
		expect(order(moveEditBlock(createEditState(4), [1, 2], 1))).toEqual([1, 4, 2, 3]);
		const state = createEditState(4);
		expect(moveEditBlock(state, [0, 2], 1)).toBe(state);
		expect(moveEditBlock(state, [0, 1], -1)).toBe(state);
	});

	it('inserts pages at an index', () => {
		expect(order(insertEditPages(createEditState(2), 1, [{ sourcePage: 5, rotation: 0 }]))).toEqual([1, 5, 2]);
	});

	it('tells a contiguous selection apart', () => {
		expect(isContiguous([2, 3, 4])).toBe(true);
		expect(isContiguous([2, 4])).toBe(false);
		expect(isContiguous([])).toBe(false);
	});
});

describe('getPdfFileName', () => {
	// Matches the upstream editor's helper.
	it('prefers the explicit file name and adds .pdf', () => {
		expect(getPdfFileName(' report ', 'https://example.com/other.pdf')).toBe('report.pdf');
	});

	it('derives the name from a URL path', () => {
		expect(getPdfFileName(undefined, 'https://example.com/files/bank%20statement.pdf?v=1')).toBe(
			'bank statement.pdf'
		);
	});

	it('falls back to document.pdf for blob and data URLs or no source', () => {
		expect(getPdfFileName(undefined, 'blob:https://example.com/123')).toBe('document.pdf');
		expect(getPdfFileName(undefined, 'data:application/pdf;base64,AAAA')).toBe('document.pdf');
		expect(getPdfFileName(undefined)).toBe('document.pdf');
	});
});
