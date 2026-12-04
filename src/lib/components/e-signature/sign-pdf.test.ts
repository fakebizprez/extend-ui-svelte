// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Unit tests for the framework-free e-signature PDF helpers (node project).
import { describe, expect, it } from 'vitest';
import {
	decodePDFRawStream,
	degrees,
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFName,
	PDFRawStream
} from 'pdf-lib';
import type { SignatureField } from './fields.js';
import {
	clampPage,
	clampScale,
	dataUrlToBytes,
	DEFAULT_POSITION_X,
	DEFAULT_POSITION_Y,
	DEFAULT_SCALE,
	DEFAULT_SIGNATURE_HEIGHT,
	DEFAULT_SIGNATURE_WIDTH,
	defaultPlacementForPage,
	embedSignaturePng,
	getSignedDownloadFileName,
	MAX_SCALE,
	MIN_SCALE,
	resolvePlacement,
	stampSignedFields
} from './sign-pdf.js';

const ONE_PX_PNG_DATA_URL =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function blankPdfBytes(pages = 1, size: [number, number] = [612, 792]): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	for (let i = 0; i < pages; i += 1) {
		doc.addPage(size);
	}
	return await doc.save();
}

/** Decoded content-stream text of one page (0-based). */
function pageContent(doc: PDFDocument, index: number): string {
	const contents = doc.getPage(index).node.Contents();
	if (!contents) return '';
	const streams =
		contents instanceof PDFArray
			? contents.asArray().map((ref) => doc.context.lookup(ref))
			: [contents];
	return streams
		.map((stream) =>
			stream instanceof PDFRawStream
				? new TextDecoder().decode(decodePDFRawStream(stream).decode())
				: ''
		)
		.join('\n');
}

/** Image XObject names in one page's resources (0-based). */
function pageImageNames(doc: PDFDocument, index: number): string[] {
	const xObjects = doc.getPage(index).node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
	return (xObjects?.keys() ?? []).map(String).filter((name) => name.startsWith('/Image'));
}

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function multiply(m: Matrix, n: Matrix): Matrix {
	// PDF `cm` pre-multiplies: CTM' = m x CTM.
	return [
		m[0] * n[0] + m[1] * n[2],
		m[0] * n[1] + m[1] * n[3],
		m[2] * n[0] + m[3] * n[2],
		m[2] * n[1] + m[3] * n[3],
		m[4] * n[0] + m[5] * n[2] + n[4],
		m[4] * n[1] + m[5] * n[3] + n[5]
	];
}

/** Every image drawn on a page, as the unit square mapped through the CTM. */
function drawnImages(
	content: string
): { name: string; x: number; y: number; width: number; height: number; ctm: Matrix }[] {
	const images = [];
	const stack: Matrix[] = [];
	let ctm = IDENTITY;
	for (const line of content.split('\n')) {
		const parts = line.trim().split(/\s+/);
		const op = parts.at(-1);
		if (op === 'q') stack.push(ctm);
		else if (op === 'Q') ctm = stack.pop() ?? IDENTITY;
		else if (op === 'cm') ctm = multiply(parts.slice(0, 6).map(Number) as Matrix, ctm);
		else if (op === 'Do') {
			images.push({ name: parts[0], x: ctm[4], y: ctm[5], width: ctm[0], height: ctm[3], ctm });
		}
	}
	return images;
}

/** Every text run drawn on a page: decoded hex string, font size, and text position. */
function drawnText(content: string): { text: string; size: number; x: number; y: number }[] {
	const runs = [];
	let size = 0;
	let x = 0;
	let y = 0;
	for (const line of content.split('\n')) {
		const parts = line.trim().split(/\s+/);
		const op = parts.at(-1);
		if (op === 'Tf') size = Number(parts[1]);
		else if (op === 'Tm') {
			x = Number(parts[4]);
			y = Number(parts[5]);
		} else if (op === 'Tj') {
			const hex = line.trim().match(/^<([0-9A-Fa-f]*)>/)?.[1] ?? '';
			const text = (hex.match(/../g) ?? []).map((pair) => String.fromCharCode(parseInt(pair, 16))).join('');
			runs.push({ text, size, x, y });
		}
	}
	return runs;
}

function signatureField(overrides: Partial<SignatureField> = {}): SignatureField {
	return {
		id: 'signature-1',
		label: 'Signature',
		page: 1,
		bbox: { x: 300, y: 504, width: 250, height: 58 },
		imageDataUrl: ONE_PX_PNG_DATA_URL,
		...overrides
	};
}

describe('defaultPlacementForPage', () => {
	it('keeps upstream\'s field on a Letter page', () => {
		expect(defaultPlacementForPage(612, 792)).toEqual({ x: 300, y: 230, width: 250, height: 58 });
	});

	it('scales upstream\'s field by pageWidth/612 and pageHeight/792 on A4', () => {
		const placement = defaultPlacementForPage(595.28, 841.89);
		expect(placement.x).toBeCloseTo(291.8, 1);
		expect(placement.y).toBeCloseTo(244.5, 1);
		expect(placement.width).toBeCloseTo(243.2, 1);
		expect(placement.height).toBeCloseTo(61.65, 1);
	});
});

describe('signature placement helpers', () => {
	it('exposes the documented defaults', () => {
		// Upstream's INITIAL_FIELD bbox { x: 300, y: 504, width: 250, height: 58 } is
		// measured from the top-left of a 612x792 page; y here is from the bottom.
		expect(DEFAULT_SIGNATURE_WIDTH).toBe(250);
		expect(DEFAULT_SIGNATURE_HEIGHT).toBe(58);
		expect(DEFAULT_POSITION_X).toBe(300);
		expect(DEFAULT_POSITION_Y).toBe(792 - (504 + 58));
		expect(DEFAULT_SCALE).toBe(1);
		expect(MIN_SCALE).toBe(0.25);
		expect(MAX_SCALE).toBe(3);
	});

	it('clamps the scale into the slider range', () => {
		expect(clampScale(1)).toBe(1);
		expect(clampScale(0)).toBe(MIN_SCALE);
		expect(clampScale(-2)).toBe(MIN_SCALE);
		expect(clampScale(99)).toBe(MAX_SCALE);
		expect(clampScale(Number.NaN)).toBe(DEFAULT_SCALE);
	});

	it('clamps the page into the loaded document', () => {
		expect(clampPage(2, 3)).toBe(2);
		expect(clampPage(0, 3)).toBe(1);
		expect(clampPage(9, 3)).toBe(3);
		expect(clampPage(1, 0)).toBe(0);
	});

	it('resolves a placement by scaling the signature box', () => {
		expect(
			resolvePlacement({
				page: 2,
				x: 72,
				y: 100,
				width: 150,
				height: 50,
				scale: 2,
				pageCount: 3
			})
		).toEqual({ page: 2, x: 72, y: 100, width: 300, height: 100 });
	});

	it('resolves a placement with clamped scale and page', () => {
		expect(
			resolvePlacement({
				page: 9,
				x: -10,
				y: -5,
				width: 150,
				height: 50,
				scale: 99,
				pageCount: 3
			})
		).toEqual({ page: 3, x: 0, y: 0, width: 450, height: 150 });
	});
});

describe('dataUrlToBytes', () => {
	it('decodes a PNG data URL into bytes', () => {
		const bytes = dataUrlToBytes(ONE_PX_PNG_DATA_URL);
		expect(bytes).toBeInstanceOf(Uint8Array);
		expect(bytes.length).toBeGreaterThan(0);
		// PNG magic bytes.
		expect(Array.from(bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
	});

	it('rejects malformed data URLs', () => {
		expect(() => dataUrlToBytes('not-a-data-url')).toThrow(TypeError);
		expect(() => dataUrlToBytes('data:image/png;base64,%%%')).toThrow(TypeError);
	});
});

describe('embedSignaturePng', () => {
	it('embeds the signature and keeps the page count', async () => {
		const pdfBytes = await blankPdfBytes(3);
		const pngBytes = dataUrlToBytes(ONE_PX_PNG_DATA_URL);
		const placement = resolvePlacement({
			page: 2,
			x: 72,
			y: 72,
			width: 150,
			height: 50,
			scale: 1,
			pageCount: 3
		});

		const signed = await embedSignaturePng(pdfBytes, pngBytes, placement);

		expect(signed).toBeInstanceOf(Uint8Array);
		expect(signed.length).toBeGreaterThan(pdfBytes.length);
		const reloaded = await PDFDocument.load(signed);
		expect(reloaded.getPageCount()).toBe(3);
	});

	it('rejects out-of-range pages', async () => {
		const pdfBytes = await blankPdfBytes(1);
		const pngBytes = dataUrlToBytes(ONE_PX_PNG_DATA_URL);

		await expect(
			embedSignaturePng(pdfBytes, pngBytes, { page: 2, x: 72, y: 72, width: 150, height: 50 })
		).rejects.toThrow(RangeError);
		await expect(
			embedSignaturePng(pdfBytes, pngBytes, { page: 0, x: 72, y: 72, width: 150, height: 50 })
		).rejects.toThrow(RangeError);
	});
});

describe('stampSignedFields', () => {
	it("stamps a signed field into upstream's bbox on a Letter page", async () => {
		const pdfBytes = await blankPdfBytes(1);

		const signed = await stampSignedFields(pdfBytes, [signatureField()]);

		const doc = await PDFDocument.load(signed);
		expect(pageImageNames(doc, 0)).toHaveLength(1);
		const [image] = drawnImages(pageContent(doc, 0));
		expect(image).toMatchObject({ x: 300, y: 230, width: 250, height: 58 });
	});

	it('stamps every signed field onto its own page and skips unsigned ones', async () => {
		const pdfBytes = await blankPdfBytes(3);
		const fields = [
			signatureField({ id: 'a', page: 1, bbox: { x: 72, y: 72, width: 200, height: 50 } }),
			signatureField({ id: 'b', page: 2, imageDataUrl: undefined }),
			signatureField({ id: 'c', page: 3, bbox: { x: 100, y: 600, width: 150, height: 40 } }),
			signatureField({ id: 'd', page: 3, bbox: { x: 350, y: 600, width: 150, height: 40 } })
		];

		const doc = await PDFDocument.load(await stampSignedFields(pdfBytes, fields));

		expect(doc.getPageCount()).toBe(3);
		expect(drawnImages(pageContent(doc, 0))).toEqual([
			expect.objectContaining({ x: 72, y: 792 - 122, width: 200, height: 50 })
		]);
		expect(drawnImages(pageContent(doc, 1))).toEqual([]);
		expect(pageImageNames(doc, 1)).toEqual([]);
		const third = drawnImages(pageContent(doc, 2));
		expect(third.map(({ x, y }) => [x, y])).toEqual([
			[100, 152],
			[350, 152]
		]);
	});

	it('scales the reference bbox to an A4 page, like upstream downloadSignedPdf', async () => {
		const pdfBytes = await blankPdfBytes(1, [595.28, 841.89]);

		const doc = await PDFDocument.load(await stampSignedFields(pdfBytes, [signatureField()]));

		const [image] = drawnImages(pageContent(doc, 0));
		expect(image.x).toBeCloseTo(291.8, 1);
		expect(image.y).toBeCloseTo(244.5, 1);
		expect(image.width).toBeCloseTo(243.2, 1);
		expect(image.height).toBeCloseTo(61.65, 1);
	});

	it('leaves the input bytes untouched and rejects fields outside the document', async () => {
		const pdfBytes = await blankPdfBytes(1);
		const copy = pdfBytes.slice();

		await stampSignedFields(pdfBytes, [signatureField()]);
		expect(pdfBytes).toEqual(copy);

		await expect(stampSignedFields(pdfBytes, [signatureField({ page: 2 })])).rejects.toThrow(
			RangeError
		);
	});
});

/** User-space bounds of the unit square mapped through a matrix. */
function bounds(m: Matrix): { left: number; bottom: number; right: number; top: number } {
	const xs = [0, 1, 0, 1].map((u, i) => m[0] * u + m[2] * [0, 0, 1, 1][i] + m[4]);
	const ys = [0, 1, 0, 1].map((u, i) => m[1] * u + m[3] * [0, 0, 1, 1][i] + m[5]);
	return { left: Math.min(...xs), bottom: Math.min(...ys), right: Math.max(...xs), top: Math.max(...ys) };
}

/** The text matrix of every text run drawn on a page. */
function textMatrices(content: string): Matrix[] {
	return content
		.split('\n')
		.map((line) => line.trim().split(/\s+/))
		.filter((parts) => parts.at(-1) === 'Tm')
		.map((parts) => parts.slice(0, 6).map(Number) as Matrix);
}

async function pdfWithPage(setup: (page: ReturnType<PDFDocument['addPage']>) => void) {
	const doc = await PDFDocument.create();
	setup(doc.addPage([612, 792]));
	return await doc.save();
}

// The viewer shows the CropBox turned clockwise by /Rotate (PDF.js getViewport),
// so a field's 612x792 bbox is measured on that shown page.
describe('stampSignedFields on rotated and cropped pages', () => {
	// Top-left quarter-width band of the shown page: half its width, a tenth of its height.
	const band = { x: 0, y: 0, width: 306, height: 79.2 };

	it('stamps on a /Rotate 90 page where the field shows, turned upright', async () => {
		const pdf = await pdfWithPage((page) => page.setRotation(degrees(90)));
		const doc = await PDFDocument.load(await stampSignedFields(pdf, [signatureField({ bbox: band })]));

		const [image] = drawnImages(pageContent(doc, 0));
		// Shown 792x612: the band is 396 wide, 61.2 tall. Its top-left is the
		// unrotated bottom-left, and "right" on screen is "up" in the file.
		const box = bounds(image.ctm);
		expect(box.left).toBeCloseTo(0, 5);
		expect(box.right).toBeCloseTo(61.2, 5);
		expect(box.bottom).toBeCloseTo(0, 5);
		expect(box.top).toBeCloseTo(396, 5);
		// Image x axis runs along +y (upright on screen), y axis along -x.
		expect(image.ctm.slice(0, 4).map((v) => Math.round(v))).toEqual([0, 396, -61, 0]);
	});

	it('stamps on /Rotate 270 and 180 pages where the field shows', async () => {
		const at270 = await PDFDocument.load(
			await stampSignedFields(
				await pdfWithPage((page) => page.setRotation(degrees(270))),
				[signatureField({ bbox: band })]
			)
		);
		// Shown top-left is the unrotated top-right corner.
		expect(bounds(drawnImages(pageContent(at270, 0))[0].ctm)).toEqual({
			left: expect.closeTo(612 - 61.2, 5),
			right: expect.closeTo(612, 5),
			bottom: expect.closeTo(792 - 396, 5),
			top: expect.closeTo(792, 5)
		});

		const at180 = await PDFDocument.load(
			await stampSignedFields(
				await pdfWithPage((page) => page.setRotation(degrees(180))),
				[signatureField({ bbox: band })]
			)
		);
		expect(bounds(drawnImages(pageContent(at180, 0))[0].ctm)).toEqual({
			left: expect.closeTo(306, 5),
			right: expect.closeTo(612, 5),
			bottom: expect.closeTo(0, 5),
			top: expect.closeTo(79.2, 5)
		});
	});

	it('stamps relative to a CropBox inset from the MediaBox', async () => {
		const pdf = await pdfWithPage((page) => page.setCropBox(100, 200, 306, 396));
		const doc = await PDFDocument.load(
			await stampSignedFields(pdf, [
				signatureField({ bbox: { x: 306, y: 396, width: 306, height: 396 } })
			])
		);
		// The bottom-right quarter of the shown crop area.
		expect(drawnImages(pageContent(doc, 0))[0]).toMatchObject({
			x: 253,
			y: 200,
			width: 153,
			height: 198
		});
	});

	it('writes a date on a /Rotate 90 page inside the field, turned upright', async () => {
		const pdf = await pdfWithPage((page) => page.setRotation(degrees(90)));
		const doc = await PDFDocument.load(
			await stampSignedFields(pdf, [
				signatureField({ type: 'date', imageDataUrl: undefined, value: '12/3/2026', bbox: band })
			])
		);
		const [tm] = textMatrices(pageContent(doc, 0));
		// Baseline runs along +y, glyphs grow toward -x.
		expect(tm.slice(0, 4).map((v) => Math.round(v))).toEqual([0, 1, -1, 0]);
		// Origin sits inside the field's file-space box x 0..61.2, y 0..396.
		expect(tm[4]).toBeGreaterThan(0);
		expect(tm[4]).toBeLessThan(61.2);
		expect(tm[5]).toBeGreaterThan(0);
		expect(tm[5]).toBeLessThan(10);
	});
});

describe('stampSignedFields with initials and dates', () => {
	it('stamps initials as an image in their box', async () => {
		const doc = await PDFDocument.load(
			await stampSignedFields(await blankPdfBytes(1), [
				signatureField({ id: 'i', type: 'initials', bbox: { x: 500, y: 700, width: 60, height: 40 } })
			])
		);
		expect(drawnImages(pageContent(doc, 0))).toEqual([
			expect.objectContaining({ x: 500, y: 52, width: 60, height: 40 })
		]);
	});

	it('writes a date as Helvetica text, left-aligned and vertically centred in its box', async () => {
		const doc = await PDFDocument.load(
			await stampSignedFields(await blankPdfBytes(2), [
				signatureField({
					id: 'd',
					type: 'date',
					page: 2,
					imageDataUrl: undefined,
					value: '12/3/2026',
					bbox: { x: 100, y: 400, width: 120, height: 20 }
				})
			])
		);

		expect(drawnText(pageContent(doc, 0))).toEqual([]);
		const runs = drawnText(pageContent(doc, 1));
		expect(runs).toHaveLength(1);
		const [run] = runs;
		expect(run.text).toBe('12/3/2026');
		// 60% of the box height, inside the box with a small inset.
		expect(run.size).toBeCloseTo(12, 5);
		expect(run.x).toBeGreaterThan(100);
		expect(run.x).toBeLessThan(110);
		const bottom = 792 - 420;
		expect(run.y).toBeGreaterThan(bottom);
		expect(run.y + run.size).toBeLessThan(bottom + 20 + 1);
		expect(drawnImages(pageContent(doc, 1))).toEqual([]);
		expect(pageContent(doc, 1)).toMatch(/\/Helvetica-\d+ 12 Tf/);
	});

	it('shrinks a long date to fit the box width', async () => {
		const doc = await PDFDocument.load(
			await stampSignedFields(await blankPdfBytes(1), [
				signatureField({
					type: 'date',
					imageDataUrl: undefined,
					value: 'Wednesday, December 3, 2026',
					bbox: { x: 100, y: 400, width: 80, height: 40 }
				})
			])
		);
		const [run] = drawnText(pageContent(doc, 0));
		expect(run.text).toBe('Wednesday, December 3, 2026');
		expect(run.size).toBeLessThan(24);
		expect(run.size).toBeGreaterThan(3);
	});

	it('falls back to the ISO signing date when the standard font cannot encode the text', async () => {
		const doc = await PDFDocument.load(
			await stampSignedFields(await blankPdfBytes(1), [
				signatureField({
					type: 'date',
					imageDataUrl: undefined,
					value: '٣/١٢/٢٠٢٦',
					signedAt: '2026-12-03T10:00:00.000Z',
					bbox: { x: 100, y: 400, width: 120, height: 20 }
				})
			])
		);
		expect(drawnText(pageContent(doc, 0)).map((run) => run.text)).toEqual(['2026-12-03']);
	});

	it('skips an empty date field', async () => {
		const doc = await PDFDocument.load(
			await stampSignedFields(await blankPdfBytes(1), [
				signatureField({ type: 'date', imageDataUrl: undefined })
			])
		);
		expect(drawnText(pageContent(doc, 0))).toEqual([]);
	});
});

describe('getSignedDownloadFileName', () => {
	it('marks the explicit file name as signed', () => {
		expect(getSignedDownloadFileName('contract', 'https://example.com/a.pdf')).toBe(
			'contract-signed.pdf'
		);
		expect(getSignedDownloadFileName('contract.pdf', 'https://example.com/a.pdf')).toBe(
			'contract-signed.pdf'
		);
	});

	it('falls back to the source name and then a default', () => {
		expect(getSignedDownloadFileName(undefined, 'https://example.com/files/bank.pdf')).toBe(
			'bank-signed.pdf'
		);
		expect(getSignedDownloadFileName(undefined, '')).toBe('document-signed.pdf');
		expect(getSignedDownloadFileName('   ', '')).toBe('document-signed.pdf');
	});
});
