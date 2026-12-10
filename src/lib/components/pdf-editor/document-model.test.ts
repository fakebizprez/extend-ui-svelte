// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	addAnnotation,
	addRedaction,
	applyRedactions,
	clearRedactions,
	createAnnotation,
	createDocumentState,
	diffAnnotations,
	pageAnnotations,
	removeAnnotations,
	removeRedaction,
	resizeAnnotation,
	setFormValue,
	sameDocumentState,
	setFormValues,
	translateAnnotation,
	updateAnnotation,
	visibleAnnotations,
	withAppliedRedactions,
	withPages
} from './document-model.js';
import { deleteEditPage } from './page-model.js';
import type { PdfEditorAnnotation } from './types.js';

function square(id: string, pageNumber = 1): PdfEditorAnnotation {
	return createAnnotation({
		id,
		tool: 'square',
		pageNumber,
		rect: { x: 10, y: 20, width: 100, height: 50 },
		color: '#e11d48',
		author: 'Ada',
		now: '2026-01-01T00:00:00.000Z'
	});
}

describe('createDocumentState', () => {
	it('holds pages, annotations, form values and redactions', () => {
		const doc = createDocumentState(2, { name: 'Ada' });
		expect(doc.pages).toEqual([
			{ sourcePage: 1, rotation: 0 },
			{ sourcePage: 2, rotation: 0 }
		]);
		expect(doc.annotations).toEqual([]);
		expect(doc.formValues).toEqual({ name: 'Ada' });
		expect(doc.redactions).toEqual([]);
		expect(doc.appliedRedactions).toEqual([]);
	});

	it('keeps everything but the pages when a page edit is applied', () => {
		const doc = addAnnotation(createDocumentState(2), square('a'));
		const next = withPages(doc, deleteEditPage(doc, 0));
		expect(next.pages).toEqual([{ sourcePage: 2, rotation: 0 }]);
		expect(next.annotations).toBe(doc.annotations);
	});
});

describe('createAnnotation', () => {
	it('fills upstream defaults: opacity 1, empty contents, timestamps', () => {
		const annotation = square('a');
		expect(annotation).toMatchObject({
			id: 'a',
			tool: 'square',
			opacity: 1,
			contents: '',
			author: 'Ada',
			createdAt: '2026-01-01T00:00:00.000Z',
			modifiedAt: '2026-01-01T00:00:00.000Z'
		});
	});

	it('generates an id when none is given', () => {
		const one = createAnnotation({ tool: 'textComment', pageNumber: 1, rect: { x: 0, y: 0, width: 20, height: 20 }, color: '#000000', author: 'A' });
		const two = createAnnotation({ tool: 'textComment', pageNumber: 1, rect: { x: 0, y: 0, width: 20, height: 20 }, color: '#000000', author: 'A' });
		expect(one.id).toBeTruthy();
		expect(one.id).not.toBe(two.id);
	});
});

describe('annotations', () => {
	it('adds, updates and removes annotations immutably', () => {
		const start = createDocumentState(1);
		const added = addAnnotation(start, square('a'));
		expect(start.annotations).toEqual([]);
		expect(added.annotations.map((item) => item.id)).toEqual(['a']);

		const updated = updateAnnotation(added, 'a', { color: '#2563eb' }, '2026-02-02T00:00:00.000Z');
		expect(updated.annotations[0]).toMatchObject({ color: '#2563eb', modifiedAt: '2026-02-02T00:00:00.000Z' });
		expect(added.annotations[0]?.color).toBe('#e11d48');

		expect(removeAnnotations(updated, ['a']).annotations).toEqual([]);
	});

	it('returns the same state for no-op edits', () => {
		const doc = addAnnotation(createDocumentState(1), square('a'));
		expect(updateAnnotation(doc, 'missing', { color: '#000000' })).toBe(doc);
		expect(removeAnnotations(doc, ['missing'])).toBe(doc);
		expect(translateAnnotation(doc, 'a', 0, 0)).toBe(doc);
	});

	it('moves every part of an annotation', () => {
		const ink = createAnnotation({
			id: 'ink',
			tool: 'ink',
			pageNumber: 1,
			rect: { x: 0, y: 0, width: 10, height: 10 },
			color: '#000000',
			author: 'A',
			paths: [[{ x: 0, y: 0 }, { x: 10, y: 10 }]]
		});
		const doc = translateAnnotation(addAnnotation(createDocumentState(1), ink), 'ink', 5, 7);
		expect(doc.annotations[0]?.rect).toEqual({ x: 5, y: 7, width: 10, height: 10 });
		expect(doc.annotations[0]?.paths).toEqual([[{ x: 5, y: 7 }, { x: 15, y: 17 }]]);
	});

	it('resizes an annotation and scales its geometry into the new box', () => {
		const line = createAnnotation({
			id: 'line',
			tool: 'lineArrow',
			pageNumber: 1,
			rect: { x: 0, y: 0, width: 10, height: 10 },
			color: '#000000',
			author: 'A',
			points: [{ x: 0, y: 0 }, { x: 10, y: 10 }]
		});
		const doc = resizeAnnotation(addAnnotation(createDocumentState(1), line), 'line', { x: 10, y: 10, width: 20, height: 40 });
		expect(doc.annotations[0]?.rect).toEqual({ x: 10, y: 10, width: 20, height: 40 });
		expect(doc.annotations[0]?.points).toEqual([{ x: 10, y: 10 }, { x: 30, y: 50 }]);
	});

	it('hides annotations whose page was deleted and lists a page in order', () => {
		let doc = createDocumentState(2);
		doc = addAnnotation(doc, square('one', 1));
		doc = addAnnotation(doc, square('two', 2));
		doc = withPages(doc, deleteEditPage(doc, 0));
		expect(visibleAnnotations(doc).map((item) => item.id)).toEqual(['two']);
		expect(pageAnnotations(doc, 2).map((item) => item.id)).toEqual(['two']);
		expect(pageAnnotations(doc, 1)).toEqual([]);
	});
});

describe('diffAnnotations', () => {
	it('reports creates, updates and deletes like upstream annotation events', () => {
		const a = square('a');
		const b = square('b', 2);
		const before = [a, b];
		const changedA = { ...a, color: '#000000' };
		const c = square('c');
		const events = diffAnnotations(before, [changedA, c]);
		expect(events).toEqual([
			{ type: 'update', annotation: changedA, pageIndex: 0, committed: true },
			{ type: 'create', annotation: c, pageIndex: 0, committed: true },
			{ type: 'delete', annotation: b, pageIndex: 1, committed: true }
		]);
		expect(diffAnnotations(before, before)).toEqual([]);
	});
});

describe('form values', () => {
	it('sets values and keeps the state for unchanged ones', () => {
		const doc = createDocumentState(1, { name: '' });
		const next = setFormValue(doc, 'name', 'Ada');
		expect(next.formValues).toEqual({ name: 'Ada' });
		expect(setFormValue(next, 'name', 'Ada')).toBe(next);
		expect(setFormValues(next, { name: '', agree: 'Yes' }).formValues).toEqual({ name: '', agree: 'Yes' });
		expect(setFormValues(next, { name: 'Ada' })).toBe(next);
	});
});

describe('redactions', () => {
	const mark = {
		id: 'r1',
		kind: 'area' as const,
		pageNumber: 1,
		rect: { x: 0, y: 0, width: 10, height: 10 },
		rects: [{ x: 0, y: 0, width: 10, height: 10 }]
	};

	it('adds, removes and clears pending marks', () => {
		const doc = addRedaction(createDocumentState(1), mark);
		expect(doc.redactions).toEqual([mark]);
		expect(removeRedaction(doc, 'r1').redactions).toEqual([]);
		expect(clearRedactions(doc).redactions).toEqual([]);
		expect(removeRedaction(doc, 'missing')).toBe(doc);
	});

	it('applies all pending marks, or only the given ones', () => {
		const second = { ...mark, id: 'r2' };
		const doc = addRedaction(addRedaction(createDocumentState(1), mark), second);
		const one = applyRedactions(doc, ['r2']);
		expect(one.redactions.map((item) => item.id)).toEqual(['r1']);
		expect(one.appliedRedactions.map((item) => item.id)).toEqual(['r2']);
		const all = applyRedactions(one);
		expect(all.redactions).toEqual([]);
		expect(all.appliedRedactions.map((item) => item.id)).toEqual(['r2', 'r1']);
		expect(applyRedactions(all)).toBe(all);
	});

	it('makes marks applied in any stored state, without duplicates', () => {
		const pending = addRedaction(createDocumentState(2), mark);
		const applied = withAppliedRedactions(pending, [mark]);
		expect(applied.redactions).toEqual([]);
		expect(applied.appliedRedactions).toEqual([mark]);
		// A state from before the mark existed gets it applied too.
		expect(withAppliedRedactions(createDocumentState(2), [mark]).appliedRedactions).toEqual([mark]);
		expect(withAppliedRedactions(applied, [mark]).appliedRedactions).toEqual([mark]);
	});

	it('drops the annotations a mark covers on its page only', () => {
		let doc = addAnnotation(createDocumentState(2), square('under', 1));
		doc = addAnnotation(doc, square('other-page', 2));
		const away = { ...square('away', 1), rect: { x: 300, y: 300, width: 20, height: 20 } };
		doc = addAnnotation(doc, away);
		const cover = { ...mark, rects: [{ x: 50, y: 30, width: 10, height: 10 }], rect: { x: 50, y: 30, width: 10, height: 10 } };
		const next = withAppliedRedactions(doc, [cover]);
		expect(next.annotations.map((item) => item.id)).toEqual(['other-page', 'away']);
		expect(withAppliedRedactions(doc, [mark]).annotations).toBe(doc.annotations);
	});

	it('tells states apart by content, not identity', () => {
		const doc = addRedaction(createDocumentState(1), mark);
		expect(sameDocumentState(doc, { ...doc, redactions: [{ ...mark }] })).toBe(true);
		expect(sameDocumentState(doc, createDocumentState(1))).toBe(false);
		expect(sameDocumentState(doc, withAppliedRedactions(doc, [mark]))).toBe(false);
		expect(sameDocumentState(doc, { ...doc, pages: [...doc.pages], formValues: { ...doc.formValues } })).toBe(true);
		const pages = createDocumentState(2);
		expect(sameDocumentState(pages, withPages(pages, deleteEditPage(pages, 0)))).toBe(false);
		expect(sameDocumentState(pages, setFormValue(pages, 'name', 'Ada'))).toBe(false);
	});
});
