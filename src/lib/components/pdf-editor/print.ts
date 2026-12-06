// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Printing, like upstream's EmbedPDF print plugin: the pages are rendered to
// images, laid out one per sheet in a hidden frame, and the browser's print
// dialog opens on that frame.
import type { PdfEngine } from '../../engines/pdf/index.js';
import { createPageRasterizer } from './rasterize.js';

export type { PdfEditorPrintOptions } from './types.js';

/** Render scale: 144 dpi, like the redaction pass. */
export const PRINT_SCALE = 2;

const RANGE_ERROR = 'Enter pages like 1-3, 5.';

/** Upstream's page range syntax ("1-3, 5, 8-10") as sorted 1-based page numbers. */
export function parsePageRange(range: string, pageCount: number): number[] {
	const parts = range.split(',').map((part) => part.trim());
	const pages = new Set<number>();
	for (const part of parts) {
		const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
		if (!match) throw new Error(RANGE_ERROR);
		const from = Number(match[1]);
		const to = Number(match[2] ?? match[1]);
		const [low, high] = from <= to ? [from, to] : [to, from];
		if (low < 1 || high > pageCount) throw new Error(`Pages must be between 1 and ${pageCount}.`);
		for (let page = low; page <= high; page += 1) pages.add(page);
	}
	return [...pages].sort((a, b) => a - b);
}

export interface PrintImagesOptions {
	/** Called once the frame and its images exist, before printing (tests use it). */
	onFrame?: (frame: HTMLIFrameElement) => void;
}

/** Print page images, one per sheet, through a hidden frame. Resolves after the print dialog closes. */
export async function printImages(images: Blob[], { onFrame }: PrintImagesOptions = {}): Promise<void> {
	const urls = images.map((image) => URL.createObjectURL(image));
	const frame = document.createElement('iframe');
	frame.setAttribute('aria-hidden', 'true');
	frame.tabIndex = -1;
	frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
	document.body.appendChild(frame);
	try {
		const frameDocument = frame.contentDocument;
		const frameWindow = frame.contentWindow;
		if (!frameDocument || !frameWindow) throw new Error('Printing is not available.');
		const style = frameDocument.createElement('style');
		style.textContent =
			'@page{margin:0}html,body{margin:0;padding:0}img{display:block;width:100%;height:auto;break-after:page}img:last-child{break-after:auto}';
		frameDocument.head.appendChild(style);
		const loads = urls.map((url) => {
			const image = frameDocument.createElement('img');
			image.alt = '';
			const loaded = new Promise<void>((resolve, reject) => {
				image.addEventListener('load', () => resolve(), { once: true });
				image.addEventListener('error', () => reject(new Error('A page could not be prepared for printing.')), {
					once: true
				});
			});
			image.src = url;
			frameDocument.body.appendChild(image);
			return loaded;
		});
		onFrame?.(frame);
		await Promise.all(loads);
		await new Promise<void>((resolve) => {
			// Some browsers return from print() at once; afterprint says the dialog closed.
			const timer = setTimeout(resolve, 60_000);
			frameWindow.addEventListener(
				'afterprint',
				() => {
					clearTimeout(timer);
					resolve();
				},
				{ once: true }
			);
			frameWindow.focus();
			frameWindow.print();
		});
	} finally {
		frame.remove();
		for (const url of urls) URL.revokeObjectURL(url);
	}
}

/**
 * Render every page of `bytes` with a separate PDF.js engine and print them.
 * `annotations: false` leaves out the file's own annotations and form fields.
 */
export async function printPdf(
	bytes: Uint8Array,
	pageCount: number,
	createEngine: () => Promise<PdfEngine>,
	{ annotations = true }: { annotations?: boolean } = {}
): Promise<void> {
	const rasterizer = createPageRasterizer({ createEngine });
	const images: Blob[] = [];
	try {
		for (let page = 1; page <= pageCount; page += 1) {
			const png = await rasterizer.rasterize(bytes, page, { rotation: 0, scale: PRINT_SCALE, annotations });
			images.push(new Blob([png as BlobPart], { type: 'image/png' }));
		}
	} finally {
		void rasterizer.dispose();
	}
	await printImages(images);
}
