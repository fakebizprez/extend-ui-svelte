// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Rubber stamp libraries, like upstream's EmbedPDF stamp plugin: a library is
// a PDF with one stamp per page plus its stamp list. Libraries come from
// manifests (upstream's format, e.g. @embedpdf/default-stamps), from an
// imported PDF, or from the editable custom library. pdf-lib loads lazily.
import type { PDFDocument } from 'pdf-lib';

/** Upstream's default library: EmbedPDF's standard stamps on jsDelivr. */
export const PDF_EDITOR_DEFAULT_STAMP_MANIFEST_URL =
	'https://cdn.jsdelivr.net/npm/@embedpdf/default-stamps/{locale}/manifest.json';
export const CUSTOM_STAMP_LIBRARY_ID = 'custom';

/** Upstream's StampDefinition. */
export interface PdfEditorStampDefinition {
	id: string;
	/** 0-based page of the library PDF. */
	pageIndex: number;
	name: string;
	subject: string;
	label?: string;
	categories?: string[];
}

export interface PdfEditorStampLibrary {
	id: string;
	name: string;
	/** The library PDF; empty for a custom library with no stamps yet. */
	pdf: Uint8Array;
	stamps: PdfEditorStampDefinition[];
	/** Page sizes of the library PDF in points, by page index. */
	sizes: { width: number; height: number }[];
	categories?: string[];
	readonly: boolean;
}

/** Upstream's StampManifest (the JSON file `stampManifests` point to). */
export interface PdfEditorStampManifest {
	id?: string;
	name: string;
	pdf: string;
	stamps: { id?: string; pageIndex: number; name?: string; subject: string; label?: string; categories?: string[] }[];
	categories?: string[];
}

/**
 * Manifest URLs to load, like upstream: its default library first, then each
 * of `stampManifests`. `{locale}` resolves to the fallback locale "en".
 */
// shortcut: the port has no i18n locale, so {locale} is always "en"; add a locale prop when the editor is localized.
export function stampManifestUrls(stampManifests: readonly string[] = []): string[] {
	return [PDF_EDITOR_DEFAULT_STAMP_MANIFEST_URL.replace('{locale}', 'en'), ...stampManifests];
}

/** Upstream's resolveManifestPdfUrl: a relative `pdf` sits next to the manifest. */
export function resolveManifestPdfUrl(manifestUrl: string, pdfPath: string): string {
	if (/^(https?:\/\/|\/)/.test(pdfPath)) return pdfPath;
	return manifestUrl.slice(0, manifestUrl.lastIndexOf('/') + 1) + pdfPath;
}

async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
	const { PDFDocument } = await import('pdf-lib');
	return bytes.length ? await PDFDocument.load(bytes, { ignoreEncryption: true }) : await PDFDocument.create();
}

function sizesOf(pdf: PDFDocument): { width: number; height: number }[] {
	return pdf.getPages().map((page) => ({ width: page.getWidth(), height: page.getHeight() }));
}

let generated = 0;
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(generated += 1)}`;

/** Fetch a manifest and its PDF into a read-only library. */
export async function loadStampManifest(url: string, fetchImpl: typeof fetch = fetch): Promise<PdfEditorStampLibrary> {
	try {
		const response = await fetchImpl(url);
		if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
		const manifest = (await response.json()) as PdfEditorStampManifest;
		const pdfResponse = await fetchImpl(resolveManifestPdfUrl(url, manifest.pdf));
		if (!pdfResponse.ok) throw new Error(`HTTP ${pdfResponse.status}: ${pdfResponse.statusText}`);
		const pdf = new Uint8Array(await pdfResponse.arrayBuffer());
		return {
			id: manifest.id ?? newId('library'),
			name: manifest.name,
			pdf,
			sizes: sizesOf(await loadPdf(pdf)),
			categories: manifest.categories,
			readonly: true,
			stamps: manifest.stamps.map((entry) => ({
				id: entry.id ?? newId('stamp'),
				pageIndex: entry.pageIndex,
				name: entry.name ?? 'Custom',
				subject: entry.subject,
				...(entry.label ? { label: entry.label } : {}),
				...(entry.categories ? { categories: entry.categories } : {})
			}))
		};
	} catch (cause) {
		throw new Error(`Failed to load stamp manifest: ${url}`, { cause });
	}
}

/** Upstream's default custom library, where new stamps go. */
export function createCustomLibrary(): PdfEditorStampLibrary {
	return {
		id: CUSTOM_STAMP_LIBRARY_ID,
		name: 'Custom stamps',
		pdf: new Uint8Array(),
		stamps: [],
		sizes: [],
		categories: ['custom', 'sidebar'],
		readonly: false
	};
}

/** Upstream's Import stamps from a PDF: every page becomes a stamp. */
export async function libraryFromPdf(name: string, bytes: Uint8Array): Promise<PdfEditorStampLibrary> {
	const pdf = await loadPdf(bytes);
	return {
		id: newId('library'),
		name,
		pdf: bytes,
		sizes: sizesOf(pdf),
		categories: ['sidebar'],
		readonly: false,
		stamps: pdf.getPageIndices().map((index) => ({
			id: `page-${index + 1}`,
			pageIndex: index,
			name: 'Custom',
			subject: `${name} ${index + 1}`
		}))
	};
}

/** Add one page to the library, drawn by `draw`, as a new stamp. */
async function appendStamp(
	library: PdfEditorStampLibrary,
	subject: string | undefined,
	draw: (pdf: PDFDocument) => Promise<void>
): Promise<PdfEditorStampLibrary> {
	const pdf = await loadPdf(library.pdf);
	await draw(pdf);
	const bytes = await pdf.save();
	const stamp = {
		id: newId('stamp'),
		pageIndex: pdf.getPageCount() - 1,
		name: 'Custom',
		subject: subject ?? `Custom stamp ${library.stamps.length + 1}`
	};
	return { ...library, pdf: bytes, sizes: sizesOf(pdf), stamps: [...library.stamps, stamp] };
}

/** A rubber stamp of `text`: bold capitals in a rounded border of `color`. */
export function addTextStamp(library: PdfEditorStampLibrary, text: string, color: string): Promise<PdfEditorStampLibrary> {
	return appendStamp(library, text.trim(), async (pdf) => {
		const { StandardFonts, rgb } = await import('pdf-lib');
		const font = await pdf.embedFont(StandardFonts.HelveticaBold);
		const value = text.trim().toUpperCase();
		const size = 24;
		const width = font.widthOfTextAtSize(value, size) + 32;
		const height = size + 24;
		const hex = Number.parseInt(color.replace('#', ''), 16) || 0;
		const ink = rgb(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
		const page = pdf.addPage([width, height]);
		page.drawRectangle({ x: 2, y: 2, width: width - 4, height: height - 4, borderColor: ink, borderWidth: 3 });
		page.drawText(value, { x: 16, y: 12 + size * 0.22, size, font, color: ink });
	});
}

/** A stamp of a PNG or JPEG at its pixel size in points. */
export function addImageStamp(
	library: PdfEditorStampLibrary,
	bytes: Uint8Array,
	mimeType: string
): Promise<PdfEditorStampLibrary> {
	return appendStamp(library, undefined, async (pdf) => {
		const image = /png/i.test(mimeType) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
		const page = pdf.addPage([image.width, image.height]);
		page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
	});
}

/**
 * A stamp from the first page of a PDF, optionally cropped to `crop` (top-left
 * page space). The editor saves a selected annotation this way.
 */
export function addPdfStamp(
	library: PdfEditorStampLibrary,
	bytes: Uint8Array,
	crop?: { x: number; y: number; width: number; height: number }
): Promise<PdfEditorStampLibrary> {
	return appendStamp(library, undefined, async (pdf) => {
		const [page] = await pdf.copyPages(await loadPdf(bytes), [0]);
		if (crop) {
			const bottom = page!.getHeight() - crop.y - crop.height;
			page!.setMediaBox(crop.x, bottom, crop.width, crop.height);
			page!.setCropBox(crop.x, bottom, crop.width, crop.height);
		}
		pdf.addPage(page);
	});
}

/** Upstream's removeStampFromLibrary: drop the stamp's page and renumber the pages after it. */
export async function removeStamp(library: PdfEditorStampLibrary, stampId: string): Promise<PdfEditorStampLibrary> {
	const stamp = library.stamps.find((item) => item.id === stampId);
	if (!stamp) return library;
	const pdf = await loadPdf(library.pdf);
	pdf.removePage(stamp.pageIndex);
	const stamps = library.stamps
		.filter((item) => item !== stamp)
		.map((item) => (item.pageIndex > stamp.pageIndex ? { ...item, pageIndex: item.pageIndex - 1 } : item));
	return { ...library, pdf: stamps.length ? await pdf.save() : new Uint8Array(), sizes: sizesOf(pdf), stamps };
}
