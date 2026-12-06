// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Renders pages of an export pass to PNG bytes for exportEditorPdf's
// `rasterize` option: redacted pages are replaced by an image of themselves.
// Upstream redacts with PDFium through EmbedPDF; this port renders with
// PDF.js in a separate engine, so the editor's own document stays untouched.
import type { PdfEngine } from '../../engines/pdf/index.js';
import type { PdfEditorRasterizeOptions } from './export-pdf.js';

/** The part of a canvas the rasterizer needs: an HTMLCanvasElement in the browser. */
export interface RasterCanvas {
	width: number;
	height: number;
	toBlob(callback: (blob: Blob | null) => void, type?: string): void;
}

export interface PageRasterizerOptions {
	/** A fresh engine for the export pass. The component passes createPdfEngine. */
	createEngine: () => Promise<PdfEngine>;
	/** Defaults to a detached <canvas>. */
	createCanvas?: () => RasterCanvas;
}

export interface PageRasterizer {
	rasterize: (bytes: Uint8Array, pageNumber: number, options: PdfEditorRasterizeOptions) => Promise<Uint8Array>;
	/** Release the engine. */
	dispose: () => Promise<void>;
}

function canvasToPng(canvas: RasterCanvas): Promise<Uint8Array> {
	return new Promise((resolve, reject) => {
		canvas.toBlob((blob) => {
			if (!blob) {
				reject(new Error('The page could not be rendered.'));
				return;
			}
			blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
		}, 'image/png');
	});
}

export function createPageRasterizer({
	createEngine,
	createCanvas = () => document.createElement('canvas')
}: PageRasterizerOptions): PageRasterizer {
	let engine: Promise<PdfEngine> | null = null;
	let loaded: { bytes: Uint8Array; done: Promise<unknown> } | null = null;

	async function ready(bytes: Uint8Array): Promise<PdfEngine> {
		engine ??= createEngine();
		const current = await engine;
		if (loaded?.bytes !== bytes) loaded = { bytes, done: current.load(bytes) };
		await loaded.done;
		return current;
	}

	return {
		async rasterize(bytes, pageNumber, { rotation, scale, annotations }) {
			const current = await ready(bytes);
			const canvas = createCanvas();
			try {
				await current.renderPage(pageNumber, canvas as HTMLCanvasElement, {
					rotation,
					scale,
					...(annotations === false ? { annotations } : {})
				});
				return await canvasToPng(canvas);
			} finally {
				// Free the bitmap right away: a page at 144 dpi is several megabytes.
				canvas.width = 0;
				canvas.height = 0;
			}
		},
		async dispose() {
			const current = engine;
			engine = null;
			loaded = null;
			if (current) await (await current).destroy();
		}
	};
}
