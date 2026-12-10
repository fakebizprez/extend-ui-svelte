// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Redacted pages are replaced by an image PDF.js renders of them. This runs the
// real engine (PDF.js legacy build, the node canvas PDF.js ships with) through the
// real rasterizer, to check what that image holds: filled form fields and
// annotations away from the marks are drawn into it, unless the export is for
// printing without annotations.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { addRedaction, applyRedactions, createDocumentState, setFormValues } from './document-model.js';
import { exportEditorPdf } from './export-pdf.js';
import { createPageRasterizer, type RasterCanvas } from './rasterize.js';

vi.mock('pdfjs-dist', async () => await import('pdfjs-dist/legacy/build/pdf.mjs'));

const require = createRequire(import.meta.url);
type NodeCanvas = RasterCanvas & {
	getContext(type: '2d'): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } };
	encode(type: 'png'): Promise<Uint8Array>;
};
let createNodeCanvas: ((width: number, height: number) => NodeCanvas) | null = null;
try {
	createNodeCanvas = require('@napi-rs/canvas').createCanvas;
} catch {
	// PDF.js installs @napi-rs/canvas as an optional dependency; without it there is nothing to render with.
}

const { createPdfEngine, setPdfWorkerSrc } = await import('../../engines/pdf/index.js');
setPdfWorkerSrc(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href);

/** A page with a filled text field at PDF (72, 600)-(272, 620), and an applied mark away from it. */
async function filledPage() {
	const source = await PDFDocument.create();
	source.addPage([600, 800]);
	source.getForm().createTextField('name').addToPage(source.getPage(0), { x: 72, y: 600, width: 200, height: 20 });
	let doc = setFormValues(createDocumentState(1), { name: 'WWWWWWWWWW' });
	doc = applyRedactions(
		addRedaction(doc, {
			id: 'r1',
			kind: 'area',
			pageNumber: 1,
			rect: { x: 300, y: 100, width: 100, height: 50 },
			rects: [{ x: 300, y: 100, width: 100, height: 50 }]
		})
	);
	return { bytes: await source.save(), doc };
}

/** Dark pixels inside the field's box on the rendered image (scale 1, y down). */
async function darkPixelsInField(annotations: boolean | undefined): Promise<number> {
	const { bytes, doc } = await filledPage();
	let dark = -1;
	const rasterizer = createPageRasterizer({
		createEngine: async () => createPdfEngine(),
		createCanvas: () => {
			const canvas = createNodeCanvas!(1, 1);
			return Object.assign(canvas, {
				toBlob(callback: (blob: Blob | null) => void) {
					const { data } = canvas.getContext('2d').getImageData(72, 180, 200, 20);
					dark = 0;
					for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 0 && data[i]! < 128) dark += 1;
					void canvas.encode('png').then((png) => callback(new Blob([png as BlobPart])));
				}
			});
		}
	});
	try {
		await exportEditorPdf(bytes, doc, { rasterize: rasterizer.rasterize, rasterScale: 1, annotations });
	} finally {
		await rasterizer.dispose();
	}
	return dark;
}

describe.skipIf(!createNodeCanvas)('redacted page image (real PDF.js)', () => {
	it('draws a filled form field away from the marks into the image', async () => {
		expect(await darkPixelsInField(undefined)).toBeGreaterThan(100);
	});

	it('leaves the field out of the image when exporting for print without annotations', async () => {
		expect(await darkPixelsInField(false)).toBe(0);
	});
});
