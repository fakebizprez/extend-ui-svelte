// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Upstream's "Capture area as image": EmbedPDF's capture plugin renders a
// marquee area of a page at scale 2 as a PNG, annotations included. This
// port renders the exported page (so annotations, form values, signatures
// and applied redactions are in it) with PDF.js in a separate engine and
// crops the area out of it.
import type { PdfEngine } from '../../engines/pdf/index.js';
import type { PdfEditorCaptureRect, PdfEditorRect } from './types.js';

/** Upstream's capture settings: scale 2, PNG. */
export const CAPTURE_SCALE = 2;
export const CAPTURE_IMAGE_TYPE = 'image/png';

/** The part of a canvas capture needs: an HTMLCanvasElement in the browser. */
export interface CaptureCanvas {
	width: number;
	height: number;
	getContext(type: '2d'): Pick<CanvasRenderingContext2D, 'drawImage'> | null;
	toBlob(callback: (blob: Blob | null) => void, type?: string): void;
}

export function toCaptureRect(rect: PdfEditorRect): PdfEditorCaptureRect {
	return { origin: { x: rect.x, y: rect.y }, size: { width: rect.width, height: rect.height } };
}

/**
 * Where a page-space rect lands, in whole pixels, on the page rendered at
 * `scale` with an extra clockwise `rotation`. `pageSize` is the page-space
 * size at scale 1.
 */
export function captureCropBox(
	rect: PdfEditorRect,
	pageSize: { width: number; height: number },
	rotation: number,
	scale: number
): PdfEditorRect {
	const turn = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
	const { width: w, height: h } = pageSize;
	const right = rect.x + rect.width;
	const bottom = rect.y + rect.height;
	let box: PdfEditorRect;
	if (turn === 90) box = { x: h - bottom, y: rect.x, width: rect.height, height: rect.width };
	else if (turn === 180) box = { x: w - right, y: h - bottom, width: rect.width, height: rect.height };
	else if (turn === 270) box = { x: rect.y, y: w - right, width: rect.height, height: rect.width };
	else box = { ...rect };
	const sideways = turn === 90 || turn === 270;
	const imageWidth = Math.ceil((sideways ? h : w) * scale);
	const imageHeight = Math.ceil((sideways ? w : h) * scale);
	const left = Math.min(Math.max(Math.floor(box.x * scale), 0), imageWidth);
	const top = Math.min(Math.max(Math.floor(box.y * scale), 0), imageHeight);
	const end = Math.min(Math.max(Math.ceil((box.x + box.width) * scale), left), imageWidth);
	const foot = Math.min(Math.max(Math.ceil((box.y + box.height) * scale), top), imageHeight);
	return { x: left, y: top, width: end - left, height: foot - top };
}

export interface CaptureAreaOptions {
	/** A fresh engine for the capture. The component passes createPdfEngine. */
	createEngine: () => Promise<PdfEngine>;
	/** Defaults to a detached <canvas>. */
	createCanvas?: () => CaptureCanvas;
	/** The PDF to render: the editor exports the captured page alone. */
	bytes: Uint8Array;
	/** 1-based page of `bytes`. */
	pageNumber: number;
	/** The area in page space. */
	rect: PdfEditorRect;
	/** Page-space size at scale 1, before the edit rotation. */
	pageSize: { width: number; height: number };
	/** Edit rotation that `bytes` already carries in the page's /Rotate. */
	rotation: number;
	scale?: number;
}

function encode(canvas: CaptureCanvas): Promise<Blob> {
	return new Promise((resolve, reject) => {
		canvas.toBlob((blob) => {
			if (blob) resolve(blob);
			else reject(new Error('The area could not be captured.'));
		}, CAPTURE_IMAGE_TYPE);
	});
}

/** Render page `pageNumber` of `bytes` and return the area as a PNG. */
export async function captureArea({
	createEngine,
	createCanvas = () => document.createElement('canvas'),
	bytes,
	pageNumber,
	rect,
	pageSize,
	rotation,
	scale = CAPTURE_SCALE
}: CaptureAreaOptions): Promise<Blob> {
	const engine = await createEngine();
	const page = createCanvas();
	const output = createCanvas();
	try {
		await engine.load(bytes);
		await engine.renderPage(pageNumber, page as unknown as HTMLCanvasElement, { scale });
		const crop = captureCropBox(rect, pageSize, rotation, scale);
		output.width = Math.max(crop.width, 1);
		output.height = Math.max(crop.height, 1);
		const context = output.getContext('2d');
		if (!context) throw new Error('The area could not be captured.');
		context.drawImage(page as unknown as CanvasImageSource, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
		return await encode(output);
	} finally {
		// Free the bitmaps right away: a page at scale 2 is several megabytes.
		for (const canvas of [page, output]) {
			canvas.width = 0;
			canvas.height = 0;
		}
		await engine.destroy();
	}
}
