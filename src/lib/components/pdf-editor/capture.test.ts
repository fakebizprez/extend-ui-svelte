// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it, vi } from 'vitest';
import type { PdfEngine } from '../../engines/pdf/index.js';
import { CAPTURE_IMAGE_TYPE, CAPTURE_SCALE, captureArea, captureCropBox, toCaptureRect } from './capture.js';

const PAGE = { width: 600, height: 800 };
const RECT = { x: 100, y: 50, width: 200, height: 100 };

describe('captureCropBox', () => {
	it('scales the page-space rect into image pixels', () => {
		expect(captureCropBox(RECT, PAGE, 0, 2)).toEqual({ x: 200, y: 100, width: 400, height: 200 });
	});

	it('turns the rect with the page when the edit rotates it', () => {
		// 90° clockwise: page (x, y) shows at (height - y, x).
		expect(captureCropBox(RECT, PAGE, 90, 1)).toEqual({ x: 650, y: 100, width: 100, height: 200 });
		expect(captureCropBox(RECT, PAGE, 180, 1)).toEqual({ x: 300, y: 650, width: 200, height: 100 });
		// 270°: page (x, y) shows at (y, width - x).
		expect(captureCropBox(RECT, PAGE, 270, 1)).toEqual({ x: 50, y: 300, width: 100, height: 200 });
		expect(captureCropBox(RECT, PAGE, -90, 1)).toEqual(captureCropBox(RECT, PAGE, 270, 1));
	});

	it('covers partial pixels and stays inside the image', () => {
		expect(captureCropBox({ x: 0.3, y: 0.3, width: 10.2, height: 10.2 }, PAGE, 0, 1)).toEqual({
			x: 0,
			y: 0,
			width: 11,
			height: 11
		});
		expect(captureCropBox({ x: 590, y: 790, width: 20, height: 20 }, PAGE, 0, 2)).toEqual({
			x: 1180,
			y: 1580,
			width: 20,
			height: 20
		});
	});
});

describe('toCaptureRect', () => {
	it("gives upstream's EmbedPDF rect: origin and size", () => {
		expect(toCaptureRect(RECT)).toEqual({ origin: { x: 100, y: 50 }, size: { width: 200, height: 100 } });
	});
});

describe('captureArea', () => {
	function fakeCanvas() {
		const drawImage = vi.fn();
		return {
			width: 0,
			height: 0,
			drawImage,
			getContext: vi.fn(() => ({ drawImage })),
			toBlob: vi.fn((callback: (blob: Blob | null) => void, type?: string) =>
				callback(new Blob(['png'], { type: type ?? '' }))
			)
		};
	}

	it('renders the page in a fresh engine and crops the area into a PNG', async () => {
		const canvases: ReturnType<typeof fakeCanvas>[] = [];
		const engine = {
			load: vi.fn(async () => 1),
			renderPage: vi.fn(async (_page: number, _canvas: unknown, _options: unknown) => ({ width: 1200, height: 1600 })),
			destroy: vi.fn(async () => {})
		};
		const bytes = new Uint8Array([1, 2, 3]);
		const blob = await captureArea({
			createEngine: async () => engine as unknown as PdfEngine,
			createCanvas: () => {
				const canvas = fakeCanvas();
				canvases.push(canvas);
				return canvas;
			},
			bytes,
			pageNumber: 1,
			rect: RECT,
			pageSize: PAGE,
			rotation: 0
		});

		expect(CAPTURE_SCALE).toBe(2);
		expect(CAPTURE_IMAGE_TYPE).toBe('image/png');
		expect(engine.load).toHaveBeenCalledWith(bytes);
		const [page, rendered, options] = engine.renderPage.mock.calls[0]!;
		expect(page).toBe(1);
		expect(rendered).toBe(canvases[0]);
		expect(options).toEqual({ scale: 2 });
		const output = canvases[1]!;
		expect(output.getContext).toHaveBeenCalledWith('2d');
		expect(output.drawImage).toHaveBeenCalledWith(canvases[0], 200, 100, 400, 200, 0, 0, 400, 200);
		expect(blob.type).toBe('image/png');
		expect(engine.destroy).toHaveBeenCalled();
		// Both bitmaps are released.
		expect(canvases.map((canvas) => [canvas.width, canvas.height])).toEqual([
			[0, 0],
			[0, 0]
		]);
	});

	it('rejects when the canvas cannot encode, and still releases the engine', async () => {
		const engine = {
			load: vi.fn(async () => 1),
			renderPage: vi.fn(async () => ({ width: 1, height: 1 })),
			destroy: vi.fn(async () => {})
		};
		const broken = () => ({ ...fakeCanvas(), toBlob: (callback: (blob: Blob | null) => void) => callback(null) });
		await expect(
			captureArea({
				createEngine: async () => engine as unknown as PdfEngine,
				createCanvas: broken,
				bytes: new Uint8Array(),
				pageNumber: 1,
				rect: RECT,
				pageSize: PAGE,
				rotation: 0
			})
		).rejects.toThrow('The area could not be captured.');
		expect(engine.destroy).toHaveBeenCalled();
	});
});
