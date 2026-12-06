// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it, vi } from 'vitest';
import type { PdfEngine } from '../../engines/pdf/index.js';
import { createPageRasterizer, type RasterCanvas } from './rasterize.js';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

function fakeEngine() {
	return {
		load: vi.fn(async () => 2),
		renderPage: vi.fn(async (_page: number, _canvas: unknown, _options: unknown) => ({ width: 10, height: 10 })),
		destroy: vi.fn(async () => {})
	};
}

function fakeCanvas(png: Uint8Array | null = PNG): RasterCanvas {
	return {
		width: 0,
		height: 0,
		toBlob: (callback: (blob: Blob | null) => void) => callback(png ? new Blob([png as BlobPart]) : null)
	};
}

describe('createPageRasterizer', () => {
	it('loads the bytes once in its own engine and renders each page to PNG bytes', async () => {
		const engine = fakeEngine();
		const canvases: RasterCanvas[] = [];
		const rasterizer = createPageRasterizer({
			createEngine: async () => engine as unknown as PdfEngine,
			createCanvas: () => {
				const canvas = fakeCanvas();
				canvases.push(canvas);
				return canvas;
			}
		});
		const bytes = new Uint8Array([1, 2, 3]);
		expect(await rasterizer.rasterize(bytes, 1, { rotation: -90, scale: 2 })).toEqual(PNG);
		await rasterizer.rasterize(bytes, 2, { rotation: 0, scale: 2 });

		expect(engine.load).toHaveBeenCalledTimes(1);
		expect(engine.load).toHaveBeenCalledWith(bytes);
		expect(engine.renderPage.mock.calls.map(([page, canvas, options]) => [page, canvases.indexOf(canvas as never), options])).toEqual([
			[1, 0, { rotation: -90, scale: 2 }],
			[2, 1, { rotation: 0, scale: 2 }]
		]);
		// The canvas memory is released once each page is encoded.
		expect(canvases.map((canvas) => [canvas.width, canvas.height])).toEqual([
			[0, 0],
			[0, 0]
		]);

		await rasterizer.dispose();
		expect(engine.destroy).toHaveBeenCalledTimes(1);
	});

	it('renders without annotations when asked', async () => {
		const engine = fakeEngine();
		const rasterizer = createPageRasterizer({ createEngine: async () => engine as unknown as PdfEngine, createCanvas: () => fakeCanvas() });
		await rasterizer.rasterize(new Uint8Array([1]), 1, { rotation: 0, scale: 2, annotations: false });
		expect(engine.renderPage.mock.calls[0][2]).toEqual({ rotation: 0, scale: 2, annotations: false });
	});

	it('loads new bytes when they change', async () => {
		const engine = fakeEngine();
		const rasterizer = createPageRasterizer({ createEngine: async () => engine as unknown as PdfEngine, createCanvas: () => fakeCanvas() });
		await rasterizer.rasterize(new Uint8Array([1]), 1, { rotation: 0, scale: 1 });
		await rasterizer.rasterize(new Uint8Array([2]), 1, { rotation: 0, scale: 1 });
		expect(engine.load).toHaveBeenCalledTimes(2);
	});

	it('rejects when the canvas cannot be encoded', async () => {
		const rasterizer = createPageRasterizer({
			createEngine: async () => fakeEngine() as unknown as PdfEngine,
			createCanvas: () => fakeCanvas(null)
		});
		await expect(rasterizer.rasterize(new Uint8Array([1]), 1, { rotation: 0, scale: 1 })).rejects.toThrow(
			'The page could not be rendered.'
		);
	});

	it('does nothing on dispose when it never ran', async () => {
		const createEngine = vi.fn();
		await createPageRasterizer({ createEngine, createCanvas: () => fakeCanvas() }).dispose();
		expect(createEngine).not.toHaveBeenCalled();
	});
});
