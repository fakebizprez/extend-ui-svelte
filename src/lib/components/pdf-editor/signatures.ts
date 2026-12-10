// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Framework-free helpers for Sign mode: the saved-signature library in
// localStorage (upstream's persistSignatures), typed-signature rendering,
// cropping drawn signatures, and where a placed signature lands on the page.
// Upstream keeps the library in EmbedPDF's signature plugin.
import { createId } from './document-model.js';
import type { PdfEditorPoint, PdfEditorRect, PdfEditorSignatureEntry, PdfEditorSignatureImage } from './types.js';

/** Upstream's default localStorage key. */
export const DEFAULT_SIGNATURE_STORAGE_KEY = 'pdf-editor:signatures';

/** Upstream's default stylesheet for the typed-signature fonts. */
export const DEFAULT_SIGNATURE_FONTS_URL =
	'https://fonts.googleapis.com/css2?family=Caveat&family=Dancing+Script&family=Great+Vibes&family=Pacifico&display=swap';

/** Upstream's typed-signature fonts. */
export const SIGNATURE_FONTS: readonly { name: string; family: string }[] = [
	{ name: 'Dancing Script', family: "'Dancing Script', cursive" },
	{ name: 'Great Vibes', family: "'Great Vibes', cursive" },
	{ name: 'Pacifico', family: "'Pacifico', cursive" },
	{ name: 'Caveat', family: "'Caveat', cursive" }
];

/** Upstream's signature ink colors. */
export const SIGNATURE_COLORS: readonly { name: string; value: string }[] = [
	{ name: 'Black', value: '#111827' },
	{ name: 'Blue', value: '#1d4ed8' },
	{ name: 'Red', value: '#dc2626' }
];

export type PdfEditorSignatureKind = 'signature' | 'initials';

/** The largest box a placed signature or initials image starts in, in PDF points. */
export const SIGNATURE_PLACEMENT_BOX: Record<PdfEditorSignatureKind, { width: number; height: number }> = {
	signature: { width: 180, height: 60 },
	initials: { width: 72, height: 40 }
};

/** upstream persistSignatures: true for the default key, a string for a custom key, false for none. */
export function signatureStorageKey(persist: boolean | string | undefined): string | null {
	if (persist === false) return null;
	return typeof persist === 'string' && persist ? persist : DEFAULT_SIGNATURE_STORAGE_KEY;
}

const IMAGE_DATA_URL = /^data:image\/(png|jpeg);base64,/;

function isImage(value: unknown): value is PdfEditorSignatureImage {
	if (!value || typeof value !== 'object') return false;
	const image = value as Record<string, unknown>;
	return (
		typeof image.dataUrl === 'string' &&
		IMAGE_DATA_URL.test(image.dataUrl) &&
		typeof image.width === 'number' &&
		image.width > 0 &&
		typeof image.height === 'number' &&
		image.height > 0
	);
}

/** Read stored entries; anything malformed is dropped. */
export function parseSignatureEntries(raw: string | null): PdfEditorSignatureEntry[] {
	if (!raw) return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return [];
	}
	if (!Array.isArray(parsed)) return [];
	const entries: PdfEditorSignatureEntry[] = [];
	for (const value of parsed) {
		if (!value || typeof value !== 'object') continue;
		const item = value as Record<string, unknown>;
		if (typeof item.id !== 'string' || typeof item.createdAt !== 'number' || !isImage(item.signature)) continue;
		const entry: PdfEditorSignatureEntry = {
			id: item.id,
			createdAt: item.createdAt,
			signature: { dataUrl: item.signature.dataUrl, width: item.signature.width, height: item.signature.height }
		};
		if (isImage(item.initials)) {
			entry.initials = { dataUrl: item.initials.dataUrl, width: item.initials.width, height: item.initials.height };
		}
		entries.push(entry);
	}
	return entries;
}

/** Load the library; unavailable or corrupt storage reads as empty. */
export function loadSignatureEntries(storage: Storage, key: string): PdfEditorSignatureEntry[] {
	try {
		return parseSignatureEntries(storage.getItem(key));
	} catch {
		return [];
	}
}

/** Save the library; storage may be unavailable (private mode, quota). */
export function saveSignatureEntries(storage: Storage, key: string, entries: readonly PdfEditorSignatureEntry[]): void {
	try {
		storage.setItem(key, JSON.stringify(entries));
	} catch {
		// Keep working without persistence.
	}
}

export function createSignatureEntry(
	signature: PdfEditorSignatureImage,
	initials?: PdfEditorSignatureImage,
	now = Date.now()
): PdfEditorSignatureEntry {
	return { id: createId('signature'), createdAt: now, signature, ...(initials ? { initials } : {}) };
}

/** Where a signature placed with a click lands: fitted into the default box, centred, on the page. */
export function signaturePlacementRect(
	image: { width: number; height: number },
	point: PdfEditorPoint,
	kind: PdfEditorSignatureKind,
	page: { width: number; height: number }
): PdfEditorRect {
	const box = SIGNATURE_PLACEMENT_BOX[kind];
	const ratio = Math.min(box.width / image.width, box.height / image.height);
	const width = Math.round(image.width * ratio * 100) / 100;
	const height = Math.round(image.height * ratio * 100) / 100;
	return {
		x: Math.min(Math.max(point.x - width / 2, 0), Math.max(0, page.width - width)),
		y: Math.min(Math.max(point.y - height / 2, 0), Math.max(0, page.height - height)),
		width,
		height
	};
}

/** Bounding box of the pixels with any opacity in RGBA data, or null for a blank image. */
export function contentBounds(data: Uint8ClampedArray, width: number, height: number): PdfEditorRect | null {
	let minX = width;
	let minY = height;
	let maxX = -1;
	let maxY = -1;
	for (let y = 0; y < height; y += 1) {
		for (let x = 0; x < width; x += 1) {
			if (data[(y * width + x) * 4 + 3] === 0) continue;
			if (x < minX) minX = x;
			if (x > maxX) maxX = x;
			if (y < minY) minY = y;
			if (y > maxY) maxY = y;
		}
	}
	return maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export interface TypedSignatureStyle {
	fontFamily: string;
	color: string;
	/** CSS px; upstream's type pad uses 40. */
	fontSize?: number;
}

/** Device pixels per CSS pixel for signature images, so they stay sharp when scaled up. */
const IMAGE_RATIO = 2;

/** Render typed text as a transparent PNG sized to the text. */
export function renderTypedSignature(
	text: string,
	style: TypedSignatureStyle,
	createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')
): PdfEditorSignatureImage | null {
	const value = text.trim();
	if (!value) return null;
	const canvas = createCanvas();
	const context = canvas.getContext('2d');
	if (!context) return null;
	const fontSize = style.fontSize ?? 40;
	const font = `${fontSize}px ${style.fontFamily}`;
	context.font = font;
	const padding = fontSize * 0.25;
	const width = Math.ceil(context.measureText(value).width + padding * 2);
	const height = Math.ceil(fontSize * 1.5);
	canvas.width = width * IMAGE_RATIO;
	canvas.height = height * IMAGE_RATIO;
	// Resizing the canvas resets its state.
	context.scale(IMAGE_RATIO, IMAGE_RATIO);
	context.font = font;
	context.fillStyle = style.color;
	context.textBaseline = 'middle';
	context.fillText(value, padding, height / 2);
	return { dataUrl: canvas.toDataURL('image/png'), width, height };
}

/** Crop a drawn canvas to its ink, as a PNG; null when nothing is drawn. */
export function cropCanvas(
	canvas: HTMLCanvasElement,
	pixelRatio: number,
	createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')
): PdfEditorSignatureImage | null {
	const context = canvas.getContext('2d');
	if (!context || canvas.width === 0 || canvas.height === 0) return null;
	const bounds = contentBounds(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
	if (!bounds) return null;
	const margin = Math.ceil(4 * pixelRatio);
	const x = Math.max(0, bounds.x - margin);
	const y = Math.max(0, bounds.y - margin);
	const width = Math.min(canvas.width, bounds.x + bounds.width + margin) - x;
	const height = Math.min(canvas.height, bounds.y + bounds.height + margin) - y;
	const target = createCanvas();
	target.width = width;
	target.height = height;
	target.getContext('2d')?.drawImage(canvas, x, y, width, height, 0, 0, width, height);
	return { dataUrl: target.toDataURL('image/png'), width: width / pixelRatio, height: height / pixelRatio };
}

/** Read an uploaded image as a PNG or JPEG data URL with its natural size, converting other formats to PNG. */
export async function readSignatureFile(file: File): Promise<PdfEditorSignatureImage> {
	const dataUrl = await new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error ?? new Error('The image could not be read.'));
		reader.readAsDataURL(file);
	});
	const image = new Image();
	image.src = dataUrl;
	await image.decode();
	const width = image.naturalWidth;
	const height = image.naturalHeight;
	if (!width || !height) throw new Error('The image is empty.');
	if (IMAGE_DATA_URL.test(dataUrl)) return { dataUrl, width, height };
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d');
	if (!context) throw new Error('The image could not be converted.');
	context.drawImage(image, 0, 0);
	return { dataUrl: canvas.toDataURL('image/png'), width, height };
}
