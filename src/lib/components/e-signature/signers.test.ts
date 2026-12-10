// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Unit tests for the signer model, a port addition (node project).
import { describe, expect, it } from 'vitest';
import {
	applyFieldSignature,
	canExportSignedPdf,
	getDocumentStatus,
	getDocumentStatusLabel,
	getSigningProgress,
	isFieldRequired,
	type SignatureField
} from './fields.js';
import {
	canSignField,
	getSigner,
	getSignerColor,
	getSignerFields,
	getSignerStatus,
	SIGNER_COLORS,
	type Signer
} from './signers.js';

const PNG = 'data:image/png;base64,AAAA';
const NOW = new Date('2026-12-03T10:00:00.000Z');
const formatDate = (date: Date) => date.toISOString().slice(0, 10);

function field(overrides: Partial<SignatureField> = {}): SignatureField {
	return {
		id: 'f1',
		label: 'Signature',
		page: 1,
		bbox: { x: 72, y: 660, width: 220, height: 50 },
		...overrides
	};
}

const SIGNERS: Signer[] = [
	{ id: 'buyer', name: 'Jordan Lee', email: 'jordan@example.com' },
	{ id: 'seller', name: 'Sam Patel' },
	{ id: 'agent', name: 'Riley Chen', color: '#ff00aa' }
];

describe('signers', () => {
	it('finds a signer by id', () => {
		expect(getSigner(SIGNERS, 'seller')?.name).toBe('Sam Patel');
		expect(getSigner(SIGNERS, 'nobody')).toBeUndefined();
		expect(getSigner(SIGNERS, undefined)).toBeUndefined();
	});

	it('gives each signer a palette color by position unless it sets its own', () => {
		expect(SIGNER_COLORS.length).toBeGreaterThanOrEqual(6);
		expect(new Set(SIGNER_COLORS).size).toBe(SIGNER_COLORS.length);
		expect(getSignerColor(SIGNERS, 'buyer')).toBe(SIGNER_COLORS[0]);
		expect(getSignerColor(SIGNERS, 'seller')).toBe(SIGNER_COLORS[1]);
		expect(getSignerColor(SIGNERS, 'agent')).toBe('#ff00aa');
		expect(getSignerColor(SIGNERS, 'nobody')).toBeUndefined();
		expect(getSignerColor(SIGNERS, undefined)).toBeUndefined();
	});

	it('wraps around the palette when there are more signers than colors', () => {
		const many = Array.from({ length: SIGNER_COLORS.length + 1 }, (_, i) => ({
			id: `s${i}`,
			name: `Signer ${i}`
		}));
		expect(getSignerColor(many, `s${SIGNER_COLORS.length}`)).toBe(SIGNER_COLORS[0]);
	});

	it("lists a signer's own fields", () => {
		const fields = [
			field({ id: 'a', signerId: 'buyer' }),
			field({ id: 'b', signerId: 'seller' }),
			field({ id: 'c' }),
			field({ id: 'd', signerId: 'buyer', type: 'date' })
		];
		expect(getSignerFields(fields, 'buyer').map((entry) => entry.id)).toEqual(['a', 'd']);
		expect(getSignerFields(fields, 'nobody')).toEqual([]);
	});

	it('lets the active signer act on their own and unassigned fields only', () => {
		const mine = field({ signerId: 'buyer' });
		const theirs = field({ signerId: 'seller' });
		const open = field();
		expect([mine, theirs, open].map((entry) => canSignField(entry, 'buyer'))).toEqual([
			true,
			false,
			true
		]);
		// With nobody selected, every field can be signed (preparer view).
		expect([mine, theirs, open].map((entry) => canSignField(entry, undefined))).toEqual([
			true,
			true,
			true
		]);
	});
});

describe('required fields', () => {
	it('treats fields as required unless marked optional', () => {
		expect(isFieldRequired(field())).toBe(true);
		expect(isFieldRequired(field({ required: true }))).toBe(true);
		expect(isFieldRequired(field({ required: false }))).toBe(false);
	});

	it('exports once every required field is signed, whatever the optional ones hold', () => {
		const required = field({ id: 'r' });
		const optional = field({ id: 'o', required: false });
		const signedRequired = { ...required, imageDataUrl: PNG };
		expect(canExportSignedPdf([required, optional])).toBe(false);
		expect(canExportSignedPdf([signedRequired, optional])).toBe(true);
		expect(canExportSignedPdf([signedRequired, { ...optional, imageDataUrl: PNG }])).toBe(true);
	});

	it('needs at least one signed field when every field is optional', () => {
		const optional = field({ id: 'o', required: false });
		expect(canExportSignedPdf([optional])).toBe(false);
		expect(canExportSignedPdf([{ ...optional, imageDataUrl: PNG }])).toBe(true);
		expect(canExportSignedPdf([])).toBe(false);
	});
});

describe('date auto-fill per signer', () => {
	it("fills only the signing signer's empty date fields", () => {
		const fields = [
			field({ id: 'buyer-sig', signerId: 'buyer' }),
			field({ id: 'buyer-date', signerId: 'buyer', type: 'date' }),
			field({ id: 'seller-date', signerId: 'seller', type: 'date' }),
			field({ id: 'open-date', type: 'date' })
		];
		const next = applyFieldSignature(fields, 'buyer-sig', PNG, { now: NOW, formatDate });
		expect(next.map((entry) => entry.value)).toEqual([undefined, '2026-12-03', undefined, undefined]);
		expect(next[2]).toBe(fields[2]);
		expect(next[3]).toBe(fields[3]);
	});

	it('fills unassigned date fields when an unassigned field is signed', () => {
		const fields = [
			field({ id: 'sig' }),
			field({ id: 'date', type: 'date' }),
			field({ id: 'seller-date', signerId: 'seller', type: 'date' })
		];
		const next = applyFieldSignature(fields, 'sig', PNG, { now: NOW, formatDate });
		expect(next.map((entry) => entry.value)).toEqual([undefined, '2026-12-03', undefined]);
	});
});

describe('status', () => {
	const fields = [
		field({ id: 'buyer-sig', signerId: 'buyer' }),
		field({ id: 'buyer-date', signerId: 'buyer', type: 'date' }),
		field({ id: 'seller-sig', signerId: 'seller' }),
		field({ id: 'witness', type: 'initials', required: false })
	];
	const sign = (list: SignatureField[], ...ids: string[]) =>
		list.map((entry) =>
			ids.includes(entry.id)
				? entry.type === 'date'
					? { ...entry, value: '12/3/2026' }
					: { ...entry, imageDataUrl: PNG }
				: entry
		);

	it('counts required fields signed', () => {
		expect(getSigningProgress(fields)).toEqual({ signed: 0, required: 3 });
		expect(getSigningProgress(sign(fields, 'buyer-sig', 'witness'))).toEqual({ signed: 1, required: 3 });
		expect(getSigningProgress([])).toEqual({ signed: 0, required: 0 });
	});

	it('moves the document from pending through in progress to completed', () => {
		expect(getDocumentStatus(fields)).toBe('pending');
		expect(getDocumentStatus(sign(fields, 'witness'))).toBe('in-progress');
		expect(getDocumentStatus(sign(fields, 'buyer-sig'))).toBe('in-progress');
		expect(getDocumentStatus(sign(fields, 'buyer-sig', 'buyer-date', 'seller-sig'))).toBe('completed');
		expect(getDocumentStatus([])).toBe('pending');
	});

	it('labels document statuses', () => {
		expect(getDocumentStatusLabel('pending')).toBe('Awaiting signatures');
		expect(getDocumentStatusLabel('in-progress')).toBe('Partially signed');
		expect(getDocumentStatusLabel('completed')).toBe('Completed');
	});

	it('marks a signer signed once their required fields are complete', () => {
		expect(getSignerStatus(fields, 'buyer')).toBe('pending');
		expect(getSignerStatus(sign(fields, 'buyer-sig'), 'buyer')).toBe('pending');
		expect(getSignerStatus(sign(fields, 'buyer-sig', 'buyer-date'), 'buyer')).toBe('signed');
		expect(getSignerStatus(sign(fields, 'buyer-sig', 'buyer-date'), 'seller')).toBe('pending');
		// A signer with nothing assigned has nothing to sign.
		expect(getSignerStatus(fields, 'nobody')).toBe('pending');
	});

	it('needs one signed field from a signer whose fields are all optional', () => {
		const optional = [field({ id: 'o', signerId: 'agent', required: false })];
		expect(getSignerStatus(optional, 'agent')).toBe('pending');
		expect(getSignerStatus(sign(optional, 'o'), 'agent')).toBe('signed');
	});
});
