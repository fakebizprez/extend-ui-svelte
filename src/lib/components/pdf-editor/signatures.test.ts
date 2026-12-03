// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it, vi } from 'vitest';
import {
	DEFAULT_SIGNATURE_STORAGE_KEY,
	contentBounds,
	createSignatureEntry,
	loadSignatureEntries,
	parseSignatureEntries,
	renderTypedSignature,
	saveSignatureEntries,
	signaturePlacementRect,
	signatureStorageKey
} from './signatures.js';
import type { PdfEditorSignatureEntry } from './types.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function entry(id: string, withInitials = false): PdfEditorSignatureEntry {
	return {
		id,
		createdAt: 1700000000000,
		signature: { dataUrl: PNG, width: 300, height: 100 },
		...(withInitials ? { initials: { dataUrl: PNG, width: 80, height: 40 } } : {})
	};
}

function memoryStorage(): Storage {
	const data = new Map<string, string>();
	return {
		get length() {
			return data.size;
		},
		clear: () => data.clear(),
		getItem: (key) => data.get(key) ?? null,
		key: (index) => [...data.keys()][index] ?? null,
		removeItem: (key) => void data.delete(key),
		setItem: (key, value) => void data.set(key, String(value))
	};
}

describe('signature storage', () => {
	it('resolves upstream persistSignatures to a storage key', () => {
		expect(DEFAULT_SIGNATURE_STORAGE_KEY).toBe('pdf-editor:signatures');
		expect(signatureStorageKey(true)).toBe('pdf-editor:signatures');
		expect(signatureStorageKey(undefined)).toBe('pdf-editor:signatures');
		expect(signatureStorageKey(false)).toBeNull();
		expect(signatureStorageKey('my-app:signatures')).toBe('my-app:signatures');
	});

	it('round-trips entries and skips malformed ones', () => {
		const storage = memoryStorage();
		saveSignatureEntries(storage, 'key', [entry('a'), entry('b', true)]);
		expect(loadSignatureEntries(storage, 'key')).toEqual([entry('a'), entry('b', true)]);

		const raw = JSON.stringify([entry('ok'), { id: 'x' }, { ...entry('bad'), signature: { dataUrl: 'javascript:1' } }, 3]);
		expect(parseSignatureEntries(raw).map((item) => item.id)).toEqual(['ok']);
		expect(parseSignatureEntries('not json')).toEqual([]);
		expect(parseSignatureEntries(null)).toEqual([]);
		expect(loadSignatureEntries(memoryStorage(), 'missing')).toEqual([]);
	});

	it('ignores storage that throws', () => {
		const broken = {
			getItem: () => {
				throw new Error('denied');
			},
			setItem: () => {
				throw new Error('quota');
			}
		} as unknown as Storage;
		expect(loadSignatureEntries(broken, 'key')).toEqual([]);
		expect(() => saveSignatureEntries(broken, 'key', [entry('a')])).not.toThrow();
	});

	it('creates entries with an id and a timestamp', () => {
		const signature = { dataUrl: PNG, width: 10, height: 5 };
		const created = createSignatureEntry(signature, undefined, 42);
		expect(created).toEqual({ id: expect.stringMatching(/^signature-/), createdAt: 42, signature });
		expect(createSignatureEntry(signature, signature, 42).initials).toBe(signature);
	});
});

describe('signaturePlacementRect', () => {
	const page = { width: 612, height: 792 };

	it('centres the signature on the click, fitted into the default box with its aspect ratio', () => {
		// 300x100 fits 180x60 as 180x60.
		expect(signaturePlacementRect({ width: 300, height: 100 }, { x: 300, y: 400 }, 'signature', page)).toEqual({
			x: 210,
			y: 370,
			width: 180,
			height: 60
		});
		// A tall image is limited by the height.
		expect(signaturePlacementRect({ width: 100, height: 100 }, { x: 300, y: 400 }, 'signature', page)).toEqual({
			x: 270,
			y: 370,
			width: 60,
			height: 60
		});
		// Initials use a smaller box.
		const initials = signaturePlacementRect({ width: 80, height: 40 }, { x: 100, y: 100 }, 'initials', page);
		expect(initials.width).toBe(72);
		expect(initials.height).toBe(36);
	});

	it('keeps the signature on the page', () => {
		expect(signaturePlacementRect({ width: 300, height: 100 }, { x: 5, y: 790 }, 'signature', page)).toEqual({
			x: 0,
			y: 732,
			width: 180,
			height: 60
		});
	});
});

describe('contentBounds', () => {
	it('finds the box of the non-transparent pixels', () => {
		const width = 6;
		const height = 4;
		const data = new Uint8ClampedArray(width * height * 4);
		const paint = (x: number, y: number) => (data[(y * width + x) * 4 + 3] = 255);
		paint(1, 1);
		paint(4, 2);
		expect(contentBounds(data, width, height)).toEqual({ x: 1, y: 1, width: 4, height: 2 });
		expect(contentBounds(new Uint8ClampedArray(width * height * 4), width, height)).toBeNull();
	});
});

describe('renderTypedSignature', () => {
	it('draws the text on a canvas sized to it', () => {
		const calls: string[] = [];
		const context = {
			font: '',
			fillStyle: '',
			textBaseline: '',
			measureText: (text: string) => ({ width: text.length * 20 }),
			scale: vi.fn(),
			fillText: (text: string) => calls.push(text)
		};
		const canvas = {
			width: 0,
			height: 0,
			getContext: () => context,
			toDataURL: () => PNG
		};
		const image = renderTypedSignature('Ada', { fontFamily: "'Caveat', cursive", color: '#1d4ed8' }, () =>
			canvas as unknown as HTMLCanvasElement
		);
		expect(calls).toEqual(['Ada']);
		expect(context.font).toBe("40px 'Caveat', cursive");
		expect(context.fillStyle).toBe('#1d4ed8');
		expect(image).toEqual({ dataUrl: PNG, width: 80, height: 60 });
		expect(canvas.width).toBe(160);
	});

	it('returns null for empty text or without a 2D context', () => {
		const canvas = { getContext: () => null } as unknown as HTMLCanvasElement;
		expect(renderTypedSignature('Ada', { fontFamily: 'serif', color: '#000' }, () => canvas)).toBeNull();
		expect(renderTypedSignature('  ', { fontFamily: 'serif', color: '#000' }, () => canvas)).toBeNull();
	});
});
