// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import { deserializeAnnotationItems, serializeAnnotationItems } from './annotation-transfer.js';
import type { PdfEditorAnnotation } from './types.js';

const note: PdfEditorAnnotation = {
	id: 'note-1',
	tool: 'textComment',
	pageNumber: 2,
	rect: { x: 10, y: 10, width: 24, height: 24 },
	color: '#ffcd45',
	opacity: 1,
	author: 'Ada',
	createdAt: '2026-01-01T00:00:00.000Z',
	modifiedAt: '2026-01-01T00:00:00.000Z',
	contents: 'Check this'
};

describe('annotation transfer', () => {
	it("wraps annotations in upstream's export format", () => {
		const exported = serializeAnnotationItems([note]);
		expect(exported).toEqual({
			format: 'extend-ui/pdf-editor-annotations',
			version: 1,
			exportedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
			annotations: [{ annotation: note }]
		});
	});

	it('reads the export back, through JSON, or a bare list of items', () => {
		const json = JSON.parse(JSON.stringify(serializeAnnotationItems([note])));
		expect(deserializeAnnotationItems(json)).toEqual([note]);
		expect(deserializeAnnotationItems([{ annotation: note }])).toEqual([note]);
	});

	it('rejects anything else like upstream', () => {
		for (const payload of [null, 'x', { annotations: 'x' }, [{}], [note]]) {
			expect(() => deserializeAnnotationItems(payload)).toThrow('Unrecognized annotation export.');
		}
	});
});
