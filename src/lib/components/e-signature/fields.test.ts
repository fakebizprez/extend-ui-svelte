// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Unit tests for the framework-free signature field model (node project).
import { describe, expect, it } from 'vitest';
import {
	applyFieldDate,
	applyFieldSignature,
	bboxToStyle,
	canExportSignedPdf,
	clearFieldValue,
	DEFAULT_SIGNATURE_ASPECT_RATIO,
	fieldRectOnPage,
	formatSignedDate,
	getFieldStatus,
	getFieldType,
	getFieldTypeLabel,
	getSignatureAspectRatio,
	getSignatureGuideSize,
	INITIAL_FIELD,
	isFieldComplete,
	PAGE_HEIGHT,
	PAGE_WIDTH,
	resolveFields,
	type SignatureField
} from './fields.js';

const PNG = 'data:image/png;base64,AAAA';

function field(overrides: Partial<SignatureField> = {}): SignatureField {
	return {
		id: 'f1',
		label: 'Signature',
		page: 1,
		bbox: { x: 300, y: 504, width: 250, height: 58 },
		...overrides
	};
}

describe('upstream constants', () => {
	it('lays fields out on a 612x792 reference page', () => {
		expect(PAGE_WIDTH).toBe(612);
		expect(PAGE_HEIGHT).toBe(792);
	});

	it("keeps upstream's initial field", () => {
		expect(INITIAL_FIELD).toEqual({
			id: 'signature-1',
			label: 'Signature',
			page: 1,
			bbox: { x: 300, y: 504, width: 250, height: 58 }
		});
	});

	it('falls back to the initial field when no fields are given', () => {
		expect(resolveFields(undefined)).toEqual([INITIAL_FIELD]);
		expect(resolveFields([])).toEqual([]);
		const given = [field()];
		expect(resolveFields(given)).toBe(given);
	});
});

describe('bboxToStyle', () => {
	it('positions the field as percentages of the reference page, like upstream', () => {
		expect(bboxToStyle({ x: 306, y: 396, width: 61.2, height: 79.2 })).toBe(
			'left: 50%; top: 50%; width: 10%; height: 10%;'
		);
	});
});

describe('signature guide', () => {
	it('uses the field aspect ratio, or 3 for an empty box', () => {
		expect(DEFAULT_SIGNATURE_ASPECT_RATIO).toBe(3);
		expect(getSignatureAspectRatio({ x: 0, y: 0, width: 250, height: 50 })).toBe(5);
		expect(getSignatureAspectRatio({ x: 0, y: 0, width: 0, height: 50 })).toBe(3);
		expect(getSignatureAspectRatio(undefined)).toBe(3);
	});

	it('fits the guide inside the padded container at the field aspect ratio', () => {
		// Wide container: height-bound (224 - 16 = 208 tall).
		expect(getSignatureGuideSize({ containerWidth: 1000, containerHeight: 224, aspectRatio: 3 })).toEqual({
			width: 624,
			height: 208
		});
		// Narrow container: width-bound (316 - 16 = 300 wide).
		expect(getSignatureGuideSize({ containerWidth: 316, containerHeight: 224, aspectRatio: 3 })).toEqual({
			width: 300,
			height: 100
		});
	});
});

describe('fieldRectOnPage', () => {
	it('flips to the bottom-left origin on a Letter page', () => {
		expect(fieldRectOnPage({ x: 300, y: 504, width: 250, height: 58 }, 612, 792)).toEqual({
			x: 300,
			y: 230,
			width: 250,
			height: 58
		});
	});

	it('scales by pageWidth/612 and pageHeight/792, like upstream downloadSignedPdf', () => {
		const rect = fieldRectOnPage({ x: 306, y: 396, width: 61.2, height: 79.2 }, 1224, 396);
		expect(rect.x).toBeCloseTo(612);
		expect(rect.y).toBeCloseTo(158.4);
		expect(rect.width).toBeCloseTo(122.4);
		expect(rect.height).toBeCloseTo(39.6);
	});
});

describe('field status', () => {
	it('is unsigned until the field holds an image', () => {
		expect(isFieldComplete(field())).toBe(false);
		expect(getFieldStatus(field())).toBe('pending');
		expect(isFieldComplete(field({ imageDataUrl: PNG }))).toBe(true);
		expect(getFieldStatus(field({ imageDataUrl: PNG }))).toBe('signed');
	});

	it('exports only once every field is signed', () => {
		expect(canExportSignedPdf([field()])).toBe(false);
		expect(canExportSignedPdf([field({ imageDataUrl: PNG })])).toBe(true);
		expect(
			canExportSignedPdf([field({ imageDataUrl: PNG }), field({ id: 'f2' })])
		).toBe(false);
		expect(canExportSignedPdf([])).toBe(false);
	});
});

describe('signing and clearing', () => {
	it('stores the image and the signing time on one field without mutating the input', () => {
		const fields = [field(), field({ id: 'f2' })];
		const now = new Date('2026-12-03T10:00:00.000Z');
		const next = applyFieldSignature(fields, 'f2', PNG, { now });

		expect(next).not.toBe(fields);
		expect(fields[1].imageDataUrl).toBeUndefined();
		expect(next[0]).toBe(fields[0]);
		expect(next[1]).toMatchObject({ id: 'f2', imageDataUrl: PNG, signedAt: now.toISOString() });
	});

	it('clears a field back to unsigned', () => {
		const fields = [field({ imageDataUrl: PNG, signedAt: '2026-12-03T10:00:00.000Z' })];
		const next = clearFieldValue(fields, 'f1');
		expect(next[0].imageDataUrl).toBeUndefined();
		expect(next[0].signedAt).toBeUndefined();
		expect(getFieldStatus(next[0])).toBe('pending');
	});

	it('leaves the list unchanged for an unknown id', () => {
		const fields = [field()];
		expect(applyFieldSignature(fields, 'nope', PNG)).toBe(fields);
		expect(clearFieldValue(fields, 'nope')).toBe(fields);
	});
});

describe('initials and date fields', () => {
	const NOW = new Date('2026-12-03T10:00:00.000Z');
	const formatDate = (date: Date) => date.toISOString().slice(0, 10);

	it('treats a field without a type as a signature, like upstream', () => {
		expect(getFieldType(field())).toBe('signature');
		expect(getFieldType(field({ type: 'initials' }))).toBe('initials');
		expect(getFieldTypeLabel('signature')).toBe('Signature');
		expect(getFieldTypeLabel('initials')).toBe('Initials');
		expect(getFieldTypeLabel('date')).toBe('Date');
	});

	it('completes initials with an image and dates with a value', () => {
		expect(isFieldComplete(field({ type: 'initials' }))).toBe(false);
		expect(isFieldComplete(field({ type: 'initials', imageDataUrl: PNG }))).toBe(true);
		expect(isFieldComplete(field({ type: 'date' }))).toBe(false);
		expect(isFieldComplete(field({ type: 'date', value: '  ' }))).toBe(false);
		expect(isFieldComplete(field({ type: 'date', value: '12/3/2026' }))).toBe(true);
		// An image never completes a date field.
		expect(isFieldComplete(field({ type: 'date', imageDataUrl: PNG }))).toBe(false);
	});

	it("formats dates like upstream's date tool (toLocaleDateString)", () => {
		expect(formatSignedDate(NOW)).toBe(NOW.toLocaleDateString());
	});

	it("fills a date field with today's date", () => {
		const fields = [field({ id: 'd', type: 'date' })];
		const next = applyFieldDate(fields, 'd', { now: NOW, formatDate });
		expect(next[0]).toMatchObject({ value: '2026-12-03', signedAt: NOW.toISOString() });
		expect(applyFieldDate(fields, 'nope', { now: NOW })).toBe(fields);
	});

	it('auto-fills empty date fields when a signature is applied, keeping filled ones', () => {
		const fields = [
			field({ id: 's' }),
			field({ id: 'd1', type: 'date' }),
			field({ id: 'd2', type: 'date', value: '1/1/2020', signedAt: '2020-01-01T00:00:00.000Z' }),
			field({ id: 'i', type: 'initials' })
		];
		const next = applyFieldSignature(fields, 's', PNG, { now: NOW, formatDate });
		expect(next.map((entry) => entry.value)).toEqual([undefined, '2026-12-03', '1/1/2020', undefined]);
		expect(next[3]).toBe(fields[3]);
	});

	it('does not put a drawing into a date field', () => {
		const fields = [field({ id: 'd', type: 'date' })];
		expect(applyFieldSignature(fields, 'd', PNG)).toBe(fields);
	});

	it('clears a date value', () => {
		const fields = [field({ id: 'd', type: 'date', value: '12/3/2026', signedAt: NOW.toISOString() })];
		const [cleared] = clearFieldValue(fields, 'd');
		expect(cleared.value).toBeUndefined();
		expect(cleared.signedAt).toBeUndefined();
	});
});
