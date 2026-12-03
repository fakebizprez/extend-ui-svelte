// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Framework-free e-signature placement and PDF stamping helpers.
//
// Coordinates follow pdf-lib: origin at the bottom-left of the page,
// measured in PDF points (1/72 inch). pdf-lib is isomorphic, so this module
// is safe to import during SSR; the canvas-based signature_pad wrapper stays
// in the component and loads on the client only.
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import {
	fieldRectOnPage,
	isDrawnField,
	isFieldComplete,
	type BoundingBox,
	type SignatureField
} from './fields.js';

/** Date text height as a share of the field box height. */
const DATE_TEXT_HEIGHT_RATIO = 0.6;

/** Smallest date text size in points before the text overflows instead. */
const MIN_DATE_FONT_SIZE = 4;

/** Text the standard font can encode: the value, else the ISO signing date. */
function encodableDate(font: PDFFont, field: SignatureField): string {
	const text = (field.value ?? '').trim();
	try {
		font.encodeText(text);
		return text;
	} catch {
		const iso = field.signedAt?.slice(0, 10) ?? '';
		return iso || text.replace(/[^\x20-\x7e]/g, '?');
	}
}

/**
 * Write a date into its field box: Helvetica, black, left-aligned with a
 * small inset, vertically centred, sized to 60% of the box height and
 * shrunk to fit the box width.
 */
function drawDateText(page: PDFPage, font: PDFFont, rect: BoundingBox, text: string): void {
	const inset = Math.min(4, rect.width * 0.05);
	const unitWidth = font.widthOfTextAtSize(text, 1);
	const fitWidth = unitWidth > 0 ? (rect.width - inset * 2) / unitWidth : Infinity;
	const size = Math.max(MIN_DATE_FONT_SIZE, Math.min(rect.height * DATE_TEXT_HEIGHT_RATIO, fitWidth));
	const textHeight = font.heightAtSize(size, { descender: false });
	page.drawText(text, {
		x: rect.x + inset,
		y: rect.y + (rect.height - textHeight) / 2,
		size,
		font,
		color: rgb(0, 0, 0)
	});
}

// Defaults match upstream's INITIAL_FIELD bbox { x: 300, y: 504, width: 250,
// height: 58 }, which is measured from the top-left of a 612x792 page.

/** Signature box width in PDF points before scaling. */
export const DEFAULT_SIGNATURE_WIDTH = 250;

/** Signature box height in PDF points before scaling. */
export const DEFAULT_SIGNATURE_HEIGHT = 58;

/** Placement offset from the left page edge in PDF points. */
export const DEFAULT_POSITION_X = 300;

/** Placement offset from the bottom page edge in PDF points (792 - 504 - 58). */
export const DEFAULT_POSITION_Y = 230;

/**
 * Upstream's default field on the page actually being signed: like its
 * downloadSignedPdf, the 612x792 reference bbox scales by pageWidth/612 and
 * pageHeight/792, and y flips to the bottom-left origin.
 */
export function defaultPlacementForPage(
	pageWidth: number,
	pageHeight: number
): { x: number; y: number; width: number; height: number } {
	const scaleX = pageWidth / 612;
	const scaleY = pageHeight / 792;
	return {
		x: 300 * scaleX,
		y: pageHeight - (504 + 58) * scaleY,
		width: 250 * scaleX,
		height: 58 * scaleY
	};
}

/** Default placement scale multiplier. */
export const DEFAULT_SCALE = 1;

/** Minimum placement scale offered by the scale control. */
export const MIN_SCALE = 0.25;

/** Maximum placement scale offered by the scale control. */
export const MAX_SCALE = 3;

/** Resolved signature placement on one PDF page. */
export interface SignaturePlacement {
	/** 1-based page number. */
	page: number;
	/** Offset from the left page edge in PDF points. */
	x: number;
	/** Offset from the bottom page edge in PDF points. */
	y: number;
	/** Box width in PDF points after scaling. */
	width: number;
	/** Box height in PDF points after scaling. */
	height: number;
}

/** Unresolved placement input: raw control values plus the page count. */
export interface SignaturePlacementInput {
	page: number;
	x: number;
	y: number;
	width: number;
	height: number;
	scale: number;
	pageCount: number;
}

/** Clamp a scale into the slider range; NaN falls back to the default. */
export function clampScale(value: number): number {
	if (typeof value !== 'number' || Number.isNaN(value)) return DEFAULT_SCALE;
	return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
}

/** Clamp a 1-based page into the loaded document; 0 when nothing is loaded. */
export function clampPage(page: number, pageCount: number): number {
	if (!(pageCount > 0)) return 0;
	if (typeof page !== 'number' || Number.isNaN(page)) return 1;
	return Math.min(pageCount, Math.max(1, Math.floor(page)));
}

/**
 * Resolve raw placement controls into PDF points: the page is clamped into
 * the document, negative offsets are clamped to the page corner, and the
 * signature box is multiplied by the clamped scale.
 */
export function resolvePlacement(input: SignaturePlacementInput): SignaturePlacement {
	const scale = clampScale(input.scale);
	return {
		page: clampPage(input.page, input.pageCount),
		x: Math.max(0, input.x),
		y: Math.max(0, input.y),
		width: Math.max(0, input.width) * scale,
		height: Math.max(0, input.height) * scale
	};
}

/** Decode a `data:image/...;base64,...` URL into raw bytes. */
export function dataUrlToBytes(dataUrl: string): Uint8Array {
	const match = /^data:image\/[a-zA-Z0-9.+-]+;base64,([A-Za-z0-9+/=]+)$/.exec(
		(dataUrl ?? '').trim()
	);
	if (!match?.[1]) {
		throw new TypeError('dataUrlToBytes: expected a base64 image data URL.');
	}
	let binary: string;
	try {
		binary = atob(match[1]);
	} catch {
		throw new TypeError('dataUrlToBytes: expected a base64 image data URL.');
	}
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

/**
 * Stamp PNG signature bytes onto one page of the PDF and return the saved
 * document bytes. The input is never mutated; placing again onto the
 * original bytes replaces the previous stamp instead of stacking it.
 */
export async function embedSignaturePng(
	pdfBytes: Uint8Array,
	pngBytes: Uint8Array,
	placement: SignaturePlacement
): Promise<Uint8Array> {
	const doc = await PDFDocument.load(pdfBytes);
	const pageCount = doc.getPageCount();
	if (!Number.isInteger(placement.page) || placement.page < 1 || placement.page > pageCount) {
		throw new RangeError(
			`embedSignaturePng: page ${placement.page} out of range (1..${pageCount}).`
		);
	}
	const png = await doc.embedPng(pngBytes);
	doc.getPage(placement.page - 1).drawImage(png, {
		x: placement.x,
		y: placement.y,
		width: placement.width,
		height: placement.height
	});
	return await doc.save();
}

/**
 * Stamp every completed field onto its page and return the saved document
 * bytes, like upstream's downloadSignedPdf but for any number of fields:
 * each drawn signature or initials image fills its field box, scaled from
 * the 612x792 reference page to the real page size, and each date is
 * written as Helvetica text in its box. Incomplete fields are skipped. The
 * input is never mutated, so stamping again from the original bytes starts
 * clean.
 */
export async function stampSignedFields(
	pdfBytes: Uint8Array,
	fields: readonly SignatureField[]
): Promise<Uint8Array> {
	const doc = await PDFDocument.load(pdfBytes);
	const pageCount = doc.getPageCount();
	let font: PDFFont | null = null;
	for (const field of fields) {
		if (!isFieldComplete(field)) continue;
		if (!Number.isInteger(field.page) || field.page < 1 || field.page > pageCount) {
			throw new RangeError(
				`stampSignedFields: field "${field.id}" is on page ${field.page}, outside 1..${pageCount}.`
			);
		}
		const page = doc.getPage(field.page - 1);
		const { width: pageWidth, height: pageHeight } = page.getSize();
		const rect = fieldRectOnPage(field.bbox, pageWidth, pageHeight);
		if (!isDrawnField(field)) {
			font ??= await doc.embedFont(StandardFonts.Helvetica);
			drawDateText(page, font, rect, encodableDate(font, field));
		} else if (field.imageDataUrl) {
			const bytes = dataUrlToBytes(field.imageDataUrl);
			const image = /^data:image\/jpe?g/i.test(field.imageDataUrl.trim())
				? await doc.embedJpg(bytes)
				: await doc.embedPng(bytes);
			page.drawImage(image, rect);
		}
	}
	return await doc.save();
}

/** Append ".pdf" unless the name already ends with it (case-insensitive). */
export function ensurePdfExtension(fileName: string): string {
	return fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
}

/**
 * Download file name for the signed document: the explicit fileName wins,
 * otherwise the last src path segment (query and hash stripped) is used,
 * falling back to "document". The base is marked "-signed".
 */
export function getSignedDownloadFileName(fileName: string | undefined, src: string): string {
	let base = 'document';
	if (fileName?.trim()) {
		base = fileName.trim();
	} else {
		const pathname = (src.split(/[?#]/)[0] ?? '').trim();
		const rawName = pathname.split('/').pop();
		if (rawName) base = rawName;
	}
	try {
		base = decodeURIComponent(base);
	} catch {
		// Keep the raw base when it is not valid percent-encoding.
	}
	return ensurePdfExtension(`${base.replace(/\.pdf$/i, '')}-signed`);
}
