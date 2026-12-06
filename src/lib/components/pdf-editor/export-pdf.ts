// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Framework-free pdf-lib export of the whole editor document. Upstream saves
// through EmbedPDF (PDFium); this port rewrites the source PDF with pdf-lib:
//
// - Pages: kept, reordered and rotated in place; deleted pages are cut from
//   the page tree, every outline, link, named destination, open action and
//   structure-tree reference to them is removed, and their objects are
//   dropped from the file.
// - Form values: written with pdf-lib's form API, appearances regenerated.
//   A value that cannot be written fails the export, naming the field.
// - Annotations: real PDF annotations (Highlight, Underline, StrikeOut,
//   Squiggly, Ink, Square, Circle, Line, FreeText, Text, Stamp) with author
//   (/T), color, opacity, contents and an appearance stream, so any viewer
//   shows them and they stay editable.
// - Applied redactions (what is guaranteed): on every page with an applied
//   redaction, annotations and form fields that overlap a mark are removed,
//   the marks are painted black, and the page is then replaced by one image
//   of itself (rendered by `rasterize`). The saved page holds no text, fonts,
//   vector content, annotations or form fields any more; what was left of
//   them is flattened into the image (a field with widgets on other pages
//   keeps those widgets and its value). Objects nothing references any more
//   (old content streams, removed fields and their appearances, deleted
//   pages) are dropped before saving. Not covered: text outside the page
//   content, such as document metadata, outline titles or structure-tree alt
//   text, and resources another page still shows.
//
// pdf-lib loads lazily so this module stays safe to import during SSR.
import type {
	PDFDict,
	PDFDocument,
	PDFField,
	PDFFont,
	PDFForm,
	PDFImage,
	PDFObject,
	PDFOperator,
	PDFPage,
	PDFRef
} from 'pdf-lib';
import type { PdfEditorDocumentState } from './document-model.js';
import type { PdfEditorDesignField } from './form-design.js';
import { pageMatrix, pageViewBox } from './form-fields.js';
import {
	annotationBounds,
	caretPoints,
	caretRect,
	inflateRect,
	pageRectToPdfRect,
	pageToPdfPoint,
	pdfRectToPageRect,
	rectsIntersect,
	type Matrix
} from './geometry.js';
import type { PdfEditorAnnotation, PdfEditorFormValues, PdfEditorPoint, PdfEditorRect } from './types.js';

type PdfLib = typeof import('pdf-lib');

export interface PdfEditorRasterizeOptions {
	/** Extra clockwise rotation to render with: minus the page's /Rotate, so the image is unrotated. */
	rotation: number;
	/** Render scale; 1 is 72 dpi. */
	scale: number;
	/** False leaves out the page's annotations and form fields (print without annotations). */
	annotations?: boolean;
}

export interface PdfEditorExportOptions {
	/**
	 * Render page `pageNumber` (1-based) of `bytes` to PNG bytes. Required when
	 * the document has applied redactions: the redacted pages are replaced by
	 * their image. The component renders with PDF.js.
	 */
	rasterize?: (bytes: Uint8Array, pageNumber: number, options: PdfEditorRasterizeOptions) => Promise<Uint8Array>;
	/** Render scale for redacted pages. Defaults to 2 (144 dpi). */
	rasterScale?: number;
	/**
	 * False renders redacted pages without the file's annotations and form fields
	 * (print without annotations): the image would otherwise keep them as pixels.
	 * Defaults to true.
	 */
	annotations?: boolean;
}

/** Default resolution of redacted pages: 144 dpi. */
export const DEFAULT_RASTER_SCALE = 2;

const DEFAULT_STROKE_WIDTH = 2;
const DEFAULT_FONT_SIZE = 14;

/* ---------------------------------------------------------------------------------------------- */
/* Small helpers                                                                                  */
/* ---------------------------------------------------------------------------------------------- */

/** '#rrggbb' or '#rgb' -> [r, g, b] in 0-1. */
export function hexToRgb(hex: string): [number, number, number] {
	let value = hex.trim().replace(/^#/, '');
	if (value.length === 3) value = [...value].map((c) => c + c).join('');
	const number = Number.parseInt(value.slice(0, 6), 16);
	if (!/^[0-9a-f]{6}/i.test(value) || Number.isNaN(number)) return [0, 0, 0];
	return [((number >> 16) & 255) / 255, ((number >> 8) & 255) / 255, (number & 255) / 255];
}

/** ISO date -> PDF date string (D:YYYYMMDDHHmmSSZ). */
export function toPdfDate(iso: string): string {
	const date = new Date(iso);
	const valid = Number.isNaN(date.getTime()) ? new Date(0) : date;
	const pad = (value: number) => String(value).padStart(2, '0');
	return `D:${valid.getUTCFullYear()}${pad(valid.getUTCMonth() + 1)}${pad(valid.getUTCDate())}${pad(
		valid.getUTCHours()
	)}${pad(valid.getUTCMinutes())}${pad(valid.getUTCSeconds())}Z`;
}

/** Decode a base64 data URL into its MIME type and bytes. */
export function dataUrlToBytes(dataUrl: string): { mimeType: string; bytes: Uint8Array } {
	const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
	if (!match) throw new Error('Expected a data URL.');
	const [, mimeType = 'application/octet-stream', base64, payload = ''] = match;
	const binary = base64 ? atob(payload) : decodeURIComponent(payload);
	return { mimeType, bytes: Uint8Array.from(binary, (char) => char.charCodeAt(0)) };
}

function invert(matrix: Matrix): Matrix {
	const [a, b, c, d, e, f] = matrix;
	const det = a * d - b * c;
	return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** Matrix that applies `first`, then `second`. */
function compose(first: Matrix, second: Matrix): Matrix {
	const [a1, b1, c1, d1, e1, f1] = first;
	const [a2, b2, c2, d2, e2, f2] = second;
	return [
		a2 * a1 + c2 * b1,
		b2 * a1 + d2 * b1,
		a2 * c1 + c2 * d1,
		b2 * c1 + d2 * d1,
		a2 * e1 + c2 * f1 + e2,
		b2 * e1 + d2 * f1 + f2
	];
}

function round(value: number): number {
	const rounded = Math.round(value * 1000) / 1000;
	return Object.is(rounded, -0) ? 0 : rounded;
}

/** PDF rect array [x1, y1, x2, y2]. */
function rectArray(rect: PdfEditorRect): number[] {
	return [round(rect.x), round(rect.y), round(rect.x + rect.width), round(rect.y + rect.height)];
}

/* ---------------------------------------------------------------------------------------------- */
/* Annotations                                                                                    */
/* ---------------------------------------------------------------------------------------------- */

interface WriteContext {
	lib: PdfLib;
	pdf: PDFDocument;
	page: PDFPage;
	/** PDF user space -> page space of this page. */
	matrix: Matrix;
	font: () => Promise<PDFFont>;
	/** The page object of a kept source page, for link destinations. */
	pageRef?: (sourcePage: number) => PDFRef | null;
	/** The written annotation an id became, for replies. */
	annotRef?: (id: string) => PDFRef | undefined;
}

const MARKUP_SUBTYPES: Partial<Record<PdfEditorAnnotation['tool'], string>> = {
	highlight: 'Highlight',
	underline: 'Underline',
	strikeout: 'StrikeOut',
	squiggly: 'Squiggly',
	replaceText: 'StrikeOut'
};

function toPdf(ctx: WriteContext, point: PdfEditorPoint): PdfEditorPoint {
	return pageToPdfPoint(ctx.matrix, point);
}

function strokeOps(lib: PdfLib, color: [number, number, number], width: number): PDFOperator[] {
	return [
		lib.setStrokingRgbColor(...color),
		lib.setLineWidth(width),
		lib.setLineCap(lib.LineCapStyle.Round),
		lib.setLineJoin(lib.LineJoinStyle.Round)
	];
}

function polylineOps(lib: PdfLib, points: PdfEditorPoint[]): PDFOperator[] {
	const [first, ...rest] = points;
	if (!first) return [];
	const ops = [lib.moveTo(round(first.x), round(first.y))];
	// A single tap still leaves a dot.
	if (rest.length === 0) ops.push(lib.lineTo(round(first.x) + 0.01, round(first.y)));
	for (const point of rest) ops.push(lib.lineTo(round(point.x), round(point.y)));
	return ops;
}

function ellipseOps(lib: PdfLib, rect: PdfEditorRect): PDFOperator[] {
	const kappa = 0.5522847498;
	const rx = rect.width / 2;
	const ry = rect.height / 2;
	const cx = rect.x + rx;
	const cy = rect.y + ry;
	const ox = rx * kappa;
	const oy = ry * kappa;
	return [
		lib.moveTo(cx - rx, cy),
		lib.appendBezierCurve(cx - rx, cy + oy, cx - ox, cy + ry, cx, cy + ry),
		lib.appendBezierCurve(cx + ox, cy + ry, cx + rx, cy + oy, cx + rx, cy),
		lib.appendBezierCurve(cx + rx, cy - oy, cx + ox, cy - ry, cx, cy - ry),
		lib.appendBezierCurve(cx - ox, cy - ry, cx - rx, cy - oy, cx - rx, cy),
		lib.closePath()
	];
}

/** Split text into lines that fit `width` at `size`, honouring explicit line breaks. */
function wrapText(text: string, font: PDFFont, size: number, width: number): string[] {
	const lines: string[] = [];
	for (const paragraph of text.split(/\r?\n/)) {
		let line = '';
		for (const word of paragraph.split(/(\s+)/)) {
			const next = line + word;
			if (line && font.widthOfTextAtSize(next.trimEnd(), size) > width) {
				lines.push(line.trimEnd());
				line = word.trimStart();
			} else {
				line = next;
			}
		}
		lines.push(line.trimEnd());
	}
	return lines;
}

/** Keep only characters the standard Helvetica font can encode. */
function encodable(font: PDFFont, text: string): string {
	let result = '';
	for (const char of text) {
		try {
			font.encodeText(char);
			result += char;
		} catch {
			result += '?';
		}
	}
	return result;
}

interface Appearance {
	ops: PDFOperator[];
	resources?: Record<string, unknown>;
}

async function annotationAppearance(
	ctx: WriteContext,
	item: PdfEditorAnnotation,
	pdfRect: PdfEditorRect,
	color: [number, number, number]
): Promise<Appearance> {
	const { lib } = ctx;
	const width = item.strokeWidth ?? DEFAULT_STROKE_WIDTH;
	const gs = (blend?: string) => ({
		ExtGState: { GS0: { CA: item.opacity, ca: item.opacity, ...(blend ? { BM: blend } : {}) } }
	});
	const withAlpha = (ops: PDFOperator[]) => [lib.pushGraphicsState(), lib.setGraphicsState('GS0'), ...ops, lib.popGraphicsState()];
	// Replies and link areas draw nothing.
	if (item.inReplyTo || item.tool === 'link') return { ops: [] };
	const caretOps = (rect: PdfEditorRect) => [
		...strokeOps(lib, color, 1.25),
		...polylineOps(lib, caretPoints(rect).map((point) => toPdf(ctx, point))),
		lib.stroke()
	];
	switch (item.tool) {
		case 'polyline':
		case 'polygon': {
			const ops = [...strokeOps(lib, color, width), ...polylineOps(lib, (item.vertices ?? []).map((point) => toPdf(ctx, point)))];
			ops.push(item.tool === 'polygon' ? lib.closePath() : lib.stroke());
			if (item.tool === 'polygon') ops.push(lib.stroke());
			return { ops: withAlpha(ops), resources: gs() };
		}
		case 'insertText':
			return { ops: withAlpha(caretOps(item.rect)), resources: gs() };
		case 'replaceText': {
			const ops: PDFOperator[] = [];
			for (const rect of item.rects ?? [item.rect]) {
				const y = rect.y + rect.height / 2;
				ops.push(
					...strokeOps(lib, color, Math.max(1, rect.height * 0.07)),
					...polylineOps(lib, [toPdf(ctx, { x: rect.x, y }), toPdf(ctx, { x: rect.x + rect.width, y })]),
					lib.stroke()
				);
			}
			return { ops: withAlpha(ops), resources: gs() };
		}
		case 'highlight': {
			const ops: PDFOperator[] = [lib.setFillingRgbColor(...color)];
			for (const rect of item.rects ?? [item.rect]) {
				const r = pageRectToPdfRect(ctx.matrix, rect);
				ops.push(lib.rectangle(round(r.x), round(r.y), round(r.width), round(r.height)), lib.fill());
			}
			return { ops: withAlpha(ops), resources: gs('Multiply') };
		}
		case 'underline':
		case 'strikeout':
		case 'squiggly': {
			const ops: PDFOperator[] = [];
			for (const rect of item.rects ?? [item.rect]) {
				const thickness = Math.max(1, rect.height * 0.07);
				ops.push(...strokeOps(lib, color, thickness));
				if (item.tool === 'squiggly') {
					const amplitude = Math.max(1, rect.height * 0.08);
					const step = amplitude * 2;
					const base = rect.y + rect.height - amplitude;
					const points: PdfEditorPoint[] = [];
					for (let x = rect.x, up = true; x <= rect.x + rect.width; x += step, up = !up) {
						points.push(toPdf(ctx, { x, y: base + (up ? -amplitude : amplitude) * 0.5 }));
					}
					ops.push(...polylineOps(lib, points), lib.stroke());
				} else {
					const y = item.tool === 'underline' ? rect.y + rect.height - thickness : rect.y + rect.height / 2;
					ops.push(
						...polylineOps(lib, [toPdf(ctx, { x: rect.x, y }), toPdf(ctx, { x: rect.x + rect.width, y })]),
						lib.stroke()
					);
				}
			}
			return { ops: withAlpha(ops), resources: gs() };
		}
		case 'ink':
		case 'inkHighlighter': {
			const ops = [...strokeOps(lib, color, width)];
			for (const path of item.paths ?? []) {
				ops.push(...polylineOps(lib, path.map((point) => toPdf(ctx, point))), lib.stroke());
			}
			return { ops: withAlpha(ops), resources: gs(item.tool === 'inkHighlighter' ? 'Multiply' : undefined) };
		}
		case 'square':
		case 'circle': {
			const inner = inflateRect(pdfRect, -width / 2);
			const shape =
				item.tool === 'square'
					? [lib.rectangle(round(inner.x), round(inner.y), round(inner.width), round(inner.height))]
					: ellipseOps(lib, inner);
			return { ops: withAlpha([...strokeOps(lib, color, width), ...shape, lib.stroke()]), resources: gs() };
		}
		case 'line':
		case 'lineArrow': {
			const [start, end] = item.points ?? [
				{ x: item.rect.x, y: item.rect.y },
				{ x: item.rect.x + item.rect.width, y: item.rect.y + item.rect.height }
			];
			const a = toPdf(ctx, start);
			const b = toPdf(ctx, end);
			const ops = [...strokeOps(lib, color, width), ...polylineOps(lib, [a, b]), lib.stroke()];
			if (item.tool === 'lineArrow') {
				const angle = Math.atan2(b.y - a.y, b.x - a.x);
				const size = Math.max(8, width * 4);
				const wing = (offset: number) => ({
					x: b.x - size * Math.cos(angle + offset),
					y: b.y - size * Math.sin(angle + offset)
				});
				ops.push(...polylineOps(lib, [wing(Math.PI / 6), b, wing(-Math.PI / 6)]), lib.stroke());
			}
			return { ops: withAlpha(ops), resources: gs() };
		}
		case 'freeText': {
			const font = await ctx.font();
			const size = item.fontSize ?? DEFAULT_FONT_SIZE;
			const padding = 2;
			const lines = wrapText(encodable(font, item.contents), font, size, Math.max(1, item.rect.width - padding * 2));
			const ops: PDFOperator[] = [lib.beginText(), lib.setFillingRgbColor(...color), lib.setFontAndSize('Helv', size)];
			lines.forEach((line, index) => {
				// Upright text in page space, carried into PDF user space.
				const baseline = item.rect.y + padding + size * 0.85 + index * size * 1.2;
				const textMatrix = compose([1, 0, 0, -1, item.rect.x + padding, baseline], invert(ctx.matrix));
				ops.push(lib.setTextMatrix(...(textMatrix.map(round) as Matrix)), lib.showText(font.encodeText(line)));
			});
			ops.push(lib.endText());
			return { ops: withAlpha(ops), resources: { ...gs(), Font: { Helv: font.ref } } };
		}
		case 'textComment': {
			const r = inflateRect(pdfRect, -1);
			const ops: PDFOperator[] = [
				lib.setFillingRgbColor(...color),
				lib.setStrokingRgbColor(0.2, 0.2, 0.2),
				lib.setLineWidth(0.75),
				lib.rectangle(round(r.x), round(r.y), round(r.width), round(r.height)),
				lib.fillAndStroke(),
				lib.setStrokingRgbColor(1, 1, 1),
				lib.setLineWidth(1)
			];
			for (const fraction of [0.3, 0.5, 0.7]) {
				const y = r.y + r.height * fraction;
				ops.push(lib.moveTo(round(r.x + r.width * 0.2), round(y)), lib.lineTo(round(r.x + r.width * 0.8), round(y)), lib.stroke());
			}
			return { ops: withAlpha(ops), resources: gs() };
		}
		case 'signature':
		case 'initials':
		case 'stamp': {
			if (!item.imageDataUrl) return { ops: [] };
			const { mimeType, bytes } = dataUrlToBytes(item.imageDataUrl);
			const image: PDFImage = /jpe?g/i.test(mimeType) ? await ctx.pdf.embedJpg(bytes) : await ctx.pdf.embedPng(bytes);
			// The unit square, upright in page space, carried into PDF user space.
			const { x, y, width: w, height: h } = item.rect;
			const placement = compose([w, 0, 0, -h, x, y + h], invert(ctx.matrix));
			return {
				ops: withAlpha([lib.concatTransformationMatrix(...(placement.map(round) as Matrix)), lib.drawObject('Img0')]),
				resources: { ...gs(), XObject: { Img0: image.ref } }
			};
		}
	}
}

/** Bounding box of an annotation in page space, grown by its stroke. */
function annotationPageBounds(item: PdfEditorAnnotation): PdfEditorRect {
	return annotationBounds(item, DEFAULT_STROKE_WIDTH);
}

async function writeAnnotation(ctx: WriteContext, item: PdfEditorAnnotation): Promise<PDFRef> {
	const { lib, pdf, page } = ctx;
	const { context } = pdf;
	const pdfRect = pageRectToPdfRect(ctx.matrix, annotationPageBounds(item));
	const color = hexToRgb(item.color);
	const appearance = await annotationAppearance(ctx, item, pdfRect, color);
	const apRef = context.register(
		context.formXObject(appearance.ops, {
			BBox: rectArray(pdfRect),
			...(appearance.resources ? { Resources: appearance.resources as never } : {})
		})
	);
	const date = lib.PDFString.of(toPdfDate(item.modifiedAt));
	const entries: Record<string, unknown> = {
		Type: 'Annot',
		Rect: rectArray(pdfRect),
		C: color.map(round),
		CA: item.opacity,
		F: 4,
		P: page.ref,
		NM: lib.PDFHexString.fromText(item.id),
		T: lib.PDFHexString.fromText(item.author),
		Contents: lib.PDFHexString.fromText(item.contents),
		M: date,
		CreationDate: lib.PDFString.of(toPdfDate(item.createdAt)),
		AP: { N: apRef }
	};
	const markup = MARKUP_SUBTYPES[item.tool];
	const parent = item.inReplyTo ? ctx.annotRef?.(item.inReplyTo) : undefined;
	if (item.inReplyTo) {
		// A reply: a Text annotation pointing at the comment it answers (Acrobat's IRT).
		entries.Subtype = 'Text';
		entries.Name = 'Comment';
		entries.Open = false;
		if (parent) entries.IRT = parent;
	} else if (markup) {
		entries.Subtype = markup;
		entries.QuadPoints = (item.rects ?? [item.rect]).flatMap((rect) => {
			const r = pageRectToPdfRect(ctx.matrix, rect);
			const [x1, y1, x2, y2] = rectArray(r) as [number, number, number, number];
			// Acrobat's order: top-left, top-right, bottom-left, bottom-right.
			return [x1, y2, x2, y2, x1, y1, x2, y1];
		});
	} else {
		const border = { W: item.strokeWidth ?? DEFAULT_STROKE_WIDTH };
		switch (item.tool) {
			case 'ink':
			case 'inkHighlighter':
				entries.Subtype = 'Ink';
				entries.BS = border;
				entries.InkList = (item.paths ?? []).map((path) =>
					path.flatMap((point) => {
						const p = toPdf(ctx, point);
						return [round(p.x), round(p.y)];
					})
				);
				if (item.tool === 'inkHighlighter') entries.IT = 'InkHighlight';
				break;
			case 'square':
			case 'circle':
				entries.Subtype = item.tool === 'square' ? 'Square' : 'Circle';
				entries.BS = border;
				break;
			case 'line':
			case 'lineArrow': {
				entries.Subtype = 'Line';
				entries.BS = border;
				const [start, end] = item.points ?? [
					{ x: item.rect.x, y: item.rect.y },
					{ x: item.rect.x + item.rect.width, y: item.rect.y + item.rect.height }
				];
				const a = toPdf(ctx, start);
				const b = toPdf(ctx, end);
				entries.L = [round(a.x), round(a.y), round(b.x), round(b.y)];
				if (item.tool === 'lineArrow') {
					entries.LE = ['None', 'OpenArrow'];
					entries.IT = 'LineArrow';
				}
				break;
			}
			case 'freeText': {
				const [r, g, b] = color.map(round);
				entries.Subtype = 'FreeText';
				entries.DA = lib.PDFString.of(`/Helv ${item.fontSize ?? DEFAULT_FONT_SIZE} Tf ${r} ${g} ${b} rg`);
				break;
			}
			case 'textComment':
				entries.Subtype = 'Text';
				entries.Name = 'Comment';
				entries.Open = false;
				break;
			case 'signature':
			case 'initials':
			case 'stamp':
				entries.Subtype = 'Stamp';
				entries.IT = 'StampImage';
				break;
			case 'polyline':
			case 'polygon':
				entries.Subtype = item.tool === 'polyline' ? 'PolyLine' : 'Polygon';
				entries.BS = border;
				entries.Vertices = (item.vertices ?? []).flatMap((point) => {
					const p = toPdf(ctx, point);
					return [round(p.x), round(p.y)];
				});
				break;
			case 'link': {
				entries.Subtype = 'Link';
				entries.Border = [0, 0, 0];
				delete entries.AP;
				if (item.uri) {
					entries.A = { Type: 'Action', S: 'URI', URI: lib.PDFString.of(item.uri) };
				} else if (item.targetPage) {
					// A link to a deleted page keeps its area but goes nowhere.
					const target = ctx.pageRef?.(item.targetPage);
					if (target) entries.Dest = [target, 'Fit'];
				}
				break;
			}
			case 'insertText':
				entries.Subtype = 'Caret';
				entries.Sy = 'None';
				break;
		}
	}
	const ref = context.register(context.obj(entries as never));
	page.node.addAnnot(ref);
	if (item.tool === 'replaceText' && !item.inReplyTo) {
		// Acrobat's replace mark: the strikeout plus a caret grouped with it.
		const caret = caretRect(item.rects ?? [item.rect]);
		const caretPdf = pageRectToPdfRect(ctx.matrix, inflateRect(caret, 1));
		const caretAp = context.register(
			context.formXObject(
				[
					lib.pushGraphicsState(),
					...strokeOps(lib, color, 1.25),
					...polylineOps(lib, caretPoints(caret).map((point) => toPdf(ctx, point))),
					lib.stroke(),
					lib.popGraphicsState()
				],
				{ BBox: rectArray(caretPdf) }
			)
		);
		const caretRef = context.register(
			context.obj({
				Type: 'Annot',
				Subtype: 'Caret',
				Rect: rectArray(caretPdf),
				C: color.map(round),
				F: 4,
				P: page.ref,
				T: lib.PDFHexString.fromText(item.author),
				M: date,
				IRT: ref,
				RT: 'Group',
				Sy: 'None',
				AP: { N: caretAp }
			} as never)
		);
		page.node.addAnnot(caretRef);
	}
	return ref;
}

/* ---------------------------------------------------------------------------------------------- */
/* Forms                                                                                          */
/* ---------------------------------------------------------------------------------------------- */

/**
 * The document's form, or null without one. An unreadable form throws with `mustRead`'s
 * reason: when values must be written, or when redaction must remove fields (kept, they
 * would leave their values reachable from /AcroForm).
 */
function getForm(pdf: PDFDocument, lib: PdfLib, mustRead: string | null = null): PDFForm | null {
	// getForm() would add an empty AcroForm to documents without one.
	if (!pdf.catalog.get(lib.PDFName.of('AcroForm'))) return null;
	try {
		return pdf.getForm();
	} catch (failure) {
		if (mustRead) throw new Error(`The PDF form could not be read, so ${mustRead}`, { cause: failure });
		console.warn('pdf-editor: the PDF form could not be read; its fields are saved as they are.', failure);
		return null;
	}
}

function fieldValue(field: PDFField, lib: PdfLib): string {
	if (field instanceof lib.PDFTextField) return field.getText() ?? '';
	if (field instanceof lib.PDFCheckBox) {
		return field.isChecked() ? (field.acroField.getOnValue()?.decodeText() ?? 'Yes') : 'Off';
	}
	if (field instanceof lib.PDFRadioGroup) return field.getSelected() ?? 'Off';
	if (field instanceof lib.PDFDropdown) return field.getSelected()[0] ?? '';
	if (field instanceof lib.PDFOptionList) return field.getSelected().join('\n');
	return '';
}

/** Write the values that differ from the document's own, like upstream's form plugin. */
function fillForm(form: PDFForm, lib: PdfLib, values: PdfEditorFormValues): void {
	const failed: Array<{ name: string; failure: unknown }> = [];
	for (const [name, value] of Object.entries(values)) {
		const field = form.getFieldMaybe(name);
		if (!field || fieldValue(field, lib) === value) continue;
		try {
			if (field instanceof lib.PDFTextField) {
				const max = field.getMaxLength();
				const text = max !== undefined ? value.slice(0, max) : value;
				field.setText(text === '' ? undefined : text);
			} else if (field instanceof lib.PDFCheckBox) {
				if (value && value !== 'Off') {
					field.check();
					// pdf-lib skips check() on a box without an on-value.
					if (!field.isChecked()) throw new Error('The checkbox has no checked state.');
				} else field.uncheck();
			} else if (field instanceof lib.PDFRadioGroup) {
				if (value === '' || value === 'Off') field.clear();
				else if (field.getOptions().includes(value)) field.select(value);
				else throw new Error(`"${value}" is not one of the field's options.`);
			} else if (field instanceof lib.PDFDropdown) {
				// pdf-lib would make a non-editable dropdown editable to take an unknown value.
				if (!value) field.clear();
				else if (field.isEditable() || field.getOptions().includes(value)) field.select(value);
				else throw new Error(`"${value}" is not one of the field's options.`);
			} else if (field instanceof lib.PDFOptionList) {
				const options = field.getOptions();
				const chosen = value ? value.split('\n') : [];
				const unknown = chosen.find((option) => !options.includes(option));
				if (unknown !== undefined) throw new Error(`"${unknown}" is not one of the field's options.`);
				if (chosen.length) field.select(chosen);
				else field.clear();
			}
		} catch (failure) {
			failed.push({ name, failure });
		}
	}
	if (failed.length) {
		const names = failed.map(({ name }) => `"${name}"`).join(', ');
		throw new Error(`Could not write form field${failed.length > 1 ? 's' : ''} ${names}.`, {
			cause: failed.length > 1 ? failed.map(({ failure }) => failure) : failed[0]!.failure
		});
	}
}

/** Regenerate field appearances one by one, so one unencodable value cannot fail the save. */
function updateAppearances(form: PDFForm, lib: PdfLib): void {
	let font: PDFFont;
	try {
		font = form.getDefaultFont();
	} catch {
		form.acroForm.dict.set(lib.PDFName.of('NeedAppearances'), lib.PDFBool.True);
		return;
	}
	let failed = false;
	for (const field of form.getFields()) {
		const updatable = field as PDFField & {
			needsAppearancesUpdate?: () => boolean;
			defaultUpdateAppearances?: (font: PDFFont) => void;
		};
		try {
			if (updatable.needsAppearancesUpdate?.()) updatable.defaultUpdateAppearances?.(font);
		} catch {
			failed = true;
		}
	}
	// Let viewers draw what pdf-lib could not.
	if (failed) form.acroForm.dict.set(lib.PDFName.of('NeedAppearances'), lib.PDFBool.True);
}

/** Flags and choices of a designed field onto its pdf-lib field. */
function configureField(field: PDFField, design: PdfEditorDesignField, lib: PdfLib): void {
	if (design.readOnly) field.enableReadOnly();
	else field.disableReadOnly();
	if (design.required) field.enableRequired();
	else field.disableRequired();
	if (field instanceof lib.PDFTextField) {
		field.setMaxLength(design.maxLength || undefined);
		if (design.multiline) field.enableMultiline();
		else field.disableMultiline();
	} else if (field instanceof lib.PDFDropdown || field instanceof lib.PDFOptionList) {
		if (JSON.stringify(field.getOptions()) !== JSON.stringify(design.options)) field.setOptions(design.options);
		if (field instanceof lib.PDFOptionList) {
			if (design.multiSelect) field.enableMultiselect();
			else field.disableMultiselect();
		}
	}
}

/**
 * Upstream's form design, written with pdf-lib: delete the fields design
 * removed, rename, configure and move the rest, and create the new ones.
 * Widgets on deleted pages are not created.
 */
function applyFieldDesign(
	pdf: PDFDocument,
	lib: PdfLib,
	fields: readonly PdfEditorDesignField[],
	sourcePages: PDFPage[],
	matrices: Matrix[],
	keptSources: Set<number>
): void {
	const form = pdf.getForm();
	const kept = new Set(fields.map((field) => field.sourceName).filter((name) => name !== undefined));
	for (const field of form.getFields()) {
		if (!kept.has(field.getName())) removeField(form, field);
	}
	const box = (pageNumber: number, rect: PdfEditorRect) => pageRectToPdfRect(matrices[pageNumber - 1]!, rect);
	// pdf-lib grows the widget by its border width, so shrink the box by as much.
	const options = (pageNumber: number, rect: PdfEditorRect) => ({
		...box(pageNumber, inflateRect(rect, -0.5)),
		borderWidth: 1,
		borderColor: lib.rgb(0.6, 0.6, 0.6)
	});
	for (const design of fields) {
		const widgets = design.widgets.filter((widget) => keptSources.has(widget.pageNumber));
		if (design.sourceName !== undefined) {
			const field = form.getFieldMaybe(design.sourceName);
			if (!field) continue;
			field.acroField.getWidgets().forEach((widget, index) => {
				const moved = design.widgets[index];
				if (moved && keptSources.has(moved.pageNumber)) widget.setRectangle(box(moved.pageNumber, moved.rect));
			});
			if (field instanceof lib.PDFRadioGroup) {
				// Buttons added to a source group in design.
				design.widgets.slice(field.acroField.getWidgets().length).forEach((widget) => {
					if (!keptSources.has(widget.pageNumber)) return;
					field.addOptionToPage(widget.exportValue ?? 'Off', sourcePages[widget.pageNumber - 1]!, options(widget.pageNumber, widget.rect));
				});
			}
			if (design.name !== design.sourceName) field.acroField.setPartialName(design.name);
			configureField(field, design, lib);
			continue;
		}
		if (widgets.length === 0) continue;
		const page = (pageNumber: number) => sourcePages[pageNumber - 1]!;
		const first = widgets[0]!;
		let field: PDFField;
		switch (design.type) {
			case 'text': {
				const text = form.createTextField(design.name);
				text.addToPage(page(first.pageNumber), options(first.pageNumber, first.rect));
				field = text;
				break;
			}
			case 'checkbox': {
				const box = form.createCheckBox(design.name);
				box.addToPage(page(first.pageNumber), options(first.pageNumber, first.rect));
				field = box;
				break;
			}
			case 'radio': {
				const group = form.createRadioGroup(design.name);
				for (const widget of widgets) {
					group.addOptionToPage(widget.exportValue ?? 'Off', page(widget.pageNumber), options(widget.pageNumber, widget.rect));
				}
				field = group;
				break;
			}
			case 'combobox': {
				const dropdown = form.createDropdown(design.name);
				dropdown.setOptions(design.options);
				dropdown.addToPage(page(first.pageNumber), options(first.pageNumber, first.rect));
				field = dropdown;
				break;
			}
			case 'listbox': {
				const list = form.createOptionList(design.name);
				list.setOptions(design.options);
				list.addToPage(page(first.pageNumber), options(first.pageNumber, first.rect));
				field = list;
				break;
			}
			case 'button': {
				const button = form.createButton(design.name);
				button.addToPage(design.name, page(first.pageNumber), options(first.pageNumber, first.rect));
				field = button;
				break;
			}
			case 'signature': {
				// pdf-lib has no createSignature: an unsigned /Sig field merged with its widget.
				const target = page(first.pageNumber);
				const ref = pdf.context.register(
					pdf.context.obj({
						FT: 'Sig',
						T: lib.PDFHexString.fromText(design.name),
						Type: 'Annot',
						Subtype: 'Widget',
						Rect: rectArray(box(first.pageNumber, first.rect)),
						F: 4,
						P: target.ref,
						MK: { BC: [0.6, 0.6, 0.6] }
					} as never)
				);
				target.node.addAnnot(ref);
				form.acroForm.addField(ref);
				field = form.getField(design.name);
				break;
			}
		}
		configureField(field, design, lib);
	}
}

/** 0-based page index of every widget dictionary, from the pages' /Annots. */
function widgetPageIndex(pages: PDFPage[], lib: PdfLib): Map<unknown, number> {
	const map = new Map<unknown, number>();
	pages.forEach((page, index) => {
		const annots = page.node.Annots();
		if (!annots) return;
		for (let i = 0; i < annots.size(); i += 1) {
			const entry = annots.lookup(i);
			if (entry instanceof lib.PDFDict) map.set(entry, index);
		}
	});
	return map;
}

/**
 * Drop the widgets flagged in `drop` from a field's /Kids, keeping the field and
 * its other widgets. A button's /Opt lists one export value per widget, in /Kids
 * order, so the matching entries go too. The dropped widgets stay in their page's
 * /Annots for the caller to clear; nothing else references them.
 */
function detachWidgets(field: PDFField, drop: boolean[], lib: PdfLib): void {
	const opt = field.acroField.dict.lookup(lib.PDFName.of('Opt'));
	const options = opt instanceof lib.PDFArray && opt.size() === drop.length ? opt : null;
	for (let index = drop.length - 1; index >= 0; index -= 1) {
		if (!drop[index]) continue;
		field.acroField.removeWidget(index);
		options?.remove(index);
	}
}

function removeField(form: PDFForm, field: PDFField): void {
	try {
		form.removeField(field);
	} catch {
		// Widgets without a findable page: drop the field from the AcroForm only.
		form.acroForm.removeField(field.acroField);
	}
}

/* ---------------------------------------------------------------------------------------------- */
/* Document structure                                                                             */
/* ---------------------------------------------------------------------------------------------- */

const INHERITABLE = ['Resources', 'MediaBox', 'CropBox', 'Rotate'] as const;

/** Replace the page tree with one flat node listing `pages` in order. */
function rebuildPageTree(pdf: PDFDocument, lib: PdfLib, pages: PDFPage[]): void {
	const { context } = pdf;
	for (const page of pages) {
		for (const key of INHERITABLE) {
			const name = lib.PDFName.of(key);
			if (page.node.get(name)) continue;
			const inherited = page.node.getInheritableAttribute(name);
			if (inherited) page.node.set(name, inherited);
		}
	}
	const treeRef = context.register(
		context.obj({ Type: 'Pages', Kids: pages.map((page) => page.ref), Count: pages.length })
	);
	for (const page of pages) page.node.set(lib.PDFName.of('Parent'), treeRef);
	pdf.catalog.set(lib.PDFName.of('Pages'), treeRef);
}

/**
 * Remove every reference to a deleted page reachable from the trailer: keys
 * that point at the page (/P, /Pg, /Parent) or at a destination on it (/Dest,
 * /D, /OpenAction, /Dests entries) go, array entries become null. Nothing then
 * keeps the page, its content or the old page tree in the file.
 */
function unlinkPages(pdf: PDFDocument, lib: PdfLib, deleted: Set<PDFRef>): void {
	if (deleted.size === 0) return;
	const { context } = pdf;
	const isDeleted = (value: PDFObject | undefined) => value instanceof lib.PDFRef && deleted.has(value);
	const pointsAtDeleted = (value: PDFObject) => {
		if (isDeleted(value)) return true;
		// A destination: [page /XYZ ...], direct or indirect.
		const target = value instanceof lib.PDFRef ? context.lookup(value) : value;
		return target instanceof lib.PDFArray && target.size() > 0 && isDeleted(target.get(0));
	};
	const seen = new Set<PDFObject>();
	const { Root, Info } = context.trailerInfo;
	const stack: PDFObject[] = [Root, Info].filter((entry): entry is PDFObject => entry !== undefined);
	while (stack.length) {
		const entry = stack.pop()!;
		const object = entry instanceof lib.PDFRef ? context.lookup(entry) : entry;
		if (!object || seen.has(object)) continue;
		seen.add(object);
		if (object instanceof lib.PDFDict) {
			for (const [key, value] of object.entries()) {
				if (pointsAtDeleted(value)) object.delete(key);
				else stack.push(value);
			}
		} else if (object instanceof lib.PDFArray) {
			for (let index = 0; index < object.size(); index += 1) {
				const value = object.get(index);
				if (pointsAtDeleted(value)) object.set(index, lib.PDFNull);
				else stack.push(value);
			}
		} else if (object instanceof lib.PDFStream) {
			stack.push(object.dict);
		}
	}
}

/** Delete every indirect object the trailer cannot reach. */
function collectGarbage(pdf: PDFDocument, lib: PdfLib): void {
	const { context } = pdf;
	const reachable = new Set<PDFRef>();
	const info = context.trailerInfo;
	const stack: PDFObject[] = [info.Root, info.Info, info.Encrypt, info.ID].filter(
		(entry): entry is PDFObject => entry !== undefined
	);
	while (stack.length) {
		const object = stack.pop()!;
		if (object instanceof lib.PDFRef) {
			if (reachable.has(object)) continue;
			reachable.add(object);
			const target = context.lookup(object);
			if (target) stack.push(target);
		} else if (object instanceof lib.PDFDict) {
			for (const [, value] of object.entries()) stack.push(value);
		} else if (object instanceof lib.PDFArray) {
			stack.push(...object.asArray());
		} else if (object instanceof lib.PDFStream) {
			stack.push(object.dict);
		}
	}
	for (const [ref] of context.enumerateIndirectObjects()) {
		if (!reachable.has(ref)) context.delete(ref);
	}
}

/** Page-space bounds of an existing annotation dictionary. */
function annotPageRect(annot: PDFDict, matrix: Matrix, lib: PdfLib): PdfEditorRect | null {
	const rect = annot.lookupMaybe(lib.PDFName.of('Rect'), lib.PDFArray);
	if (!rect || rect.size() < 4) return null;
	const [x1, y1, x2, y2] = rect.asArray().map((entry) => (entry instanceof lib.PDFNumber ? entry.asNumber() : 0)) as [
		number,
		number,
		number,
		number
	];
	return pdfRectToPageRect(matrix, {
		x: Math.min(x1, x2),
		y: Math.min(y1, y2),
		width: Math.abs(x2 - x1),
		height: Math.abs(y2 - y1)
	});
}

/** The decoded text of content streams: a page's /Contents (one stream or an array) or a form's. */
function contentText(contents: PDFObject | undefined, pdf: PDFDocument, lib: PdfLib): string {
	const object = contents instanceof lib.PDFRef ? pdf.context.lookup(contents) : contents;
	if (object instanceof lib.PDFArray) return object.asArray().map((item) => contentText(item, pdf, lib)).join('\n');
	if (!(object instanceof lib.PDFRawStream)) return '';
	return bytesToText(lib.decodePDFRawStream(object).decode());
}

/**
 * Bytes as a string of one character per byte, with each code equal to its
 * byte. TextDecoder('latin1') is Windows-1252, which remaps 0x80-0x9F.
 * Exported for tests.
 */
export function bytesToText(bytes: Uint8Array): string {
	let text = '';
	for (let at = 0; at < bytes.length; at += 0x8000) {
		text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
	}
	return text;
}

/**
 * The index just past a JPEG's end-of-image marker, walking its segments by
 * their declared lengths (as PDF.js does) so bytes inside metadata or
 * stuffed entropy data are never taken for the end; -1 if it is malformed.
 */
function jpegEnd(content: string, start: number): number {
	const byte = (at: number) => content.charCodeAt(at);
	if (byte(start) !== 0xff || byte(start + 1) !== 0xd8) return -1;
	let at = start + 2;
	while (at + 1 < content.length) {
		if (byte(at) !== 0xff) return -1;
		while (byte(at + 1) === 0xff) at += 1;
		const marker = byte(at + 1);
		at += 2;
		if (marker === 0xd9) return at;
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
		if (at + 1 >= content.length) return -1;
		at += (byte(at) << 8) | byte(at + 1);
		if (marker !== 0xda) continue;
		// Entropy-coded data runs to the next marker: FF not followed by a stuffed 00 or a restart.
		while (at + 1 < content.length && !(byte(at) === 0xff && byte(at + 1) !== 0 && (byte(at + 1) < 0xd0 || byte(at + 1) > 0xd7))) {
			at += 1;
		}
	}
	return -1;
}

/** The index just past an `EI` that starts, after optional whitespace, at `from`; -1 if there is none. */
function endMarkerAt(content: string, from: number): number {
	const match = /^[\0\t\n\f\r ]*EI(?=[\0\t\n\f\r ]|$)/.exec(content.slice(from, from + 64));
	return match ? from + match[0].length : -1;
}

const WHITESPACE = '\0\t\n\f\r ';
const DELIMITERS = '()<>[]{}/%';

/**
 * Reads an inline image's dictionary as tokens, from just after BI to its ID
 * operator: comments, strings (an indexed colour table can be one) and nested
 * dictionaries are skipped, so only top-level entries count. Returns them by
 * full key name, and where the image data starts (after ID and one space).
 */
function inlineImageHeader(content: string, begin: number): { entries: Map<string, string[]>; start: number } {
	const FULL: Record<string, string> = {
		BPC: 'BitsPerComponent', CS: 'ColorSpace', D: 'Decode', DP: 'DecodeParms', F: 'Filter',
		H: 'Height', IM: 'ImageMask', I: 'Interpolate', L: 'Length', W: 'Width'
	};
	const entries = new Map<string, string[]>();
	let key: string | undefined;
	let values: string[] = [];
	let depth = 0;
	const push = (raw: string) => {
		// Names may escape characters as #xx: /F#69lter is /Filter.
		const token = raw.startsWith('/')
			? raw.replace(/#([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
			: raw;
		if (depth === 0 && key === undefined) {
			if (token.startsWith('/')) key = token.slice(1);
			return;
		}
		values.push(token);
		if (depth === 0 && key !== undefined) {
			entries.set(FULL[key] ?? key, values);
			key = undefined;
			values = [];
		}
	};
	let at = begin;
	while (at < content.length) {
		const char = content[at]!;
		if (WHITESPACE.includes(char)) at += 1;
		else if (char === '%') {
			while (at < content.length && content[at] !== '\n' && content[at] !== '\r') at += 1;
		} else if (char === '(') {
			let nesting = 0;
			const from = at;
			for (; at < content.length; at += 1) {
				if (content[at] === '\\') at += 1;
				else if (content[at] === '(') nesting += 1;
				else if (content[at] === ')' && --nesting === 0) break;
			}
			at += 1;
			push(content.slice(from, at));
		} else if (content.startsWith('<<', at) || char === '[') {
			// An array or dictionary value starts with its bracket, so it never passes for a single number.
			if (key !== undefined && depth === 0) values = [char === '[' ? '[' : '<<'];
			depth += 1;
			at += char === '[' ? 1 : 2;
		} else if (content.startsWith('>>', at) || char === ']') {
			depth -= 1;
			at += char === ']' ? 1 : 2;
			if (depth === 0 && key !== undefined) {
				entries.set(FULL[key] ?? key, values);
				key = undefined;
				values = [];
			}
		} else if (char === '<') {
			const close = content.indexOf('>', at);
			if (close < 0) break;
			push(content.slice(at, close + 1));
			at = close + 1;
		} else {
			const from = at;
			at += 1;
			while (at < content.length && !WHITESPACE.includes(content[at]!) && !DELIMITERS.includes(content[at]!)) at += 1;
			const token = content.slice(from, at);
			if (token === 'ID' && depth === 0 && WHITESPACE.includes(content[at] ?? '')) return { entries, start: at + 1 };
			push(token);
		}
	}
	throw new Error('Cannot redact: an inline image on a kept page has no data.');
}

/** Components per pixel of an inline image's colour space, when it is a device or indexed one. */
function inlineComponents(entries: Map<string, string[]>): number | undefined {
	if (entries.get('ImageMask')?.[0] === 'true') return 1;
	const space = entries.get('ColorSpace')?.find((value) => value.startsWith('/')) ?? '';
	return { '/G': 1, '/DeviceGray': 1, '/I': 1, '/Indexed': 1, '/RGB': 3, '/DeviceRGB': 3, '/CMYK': 4, '/DeviceCMYK': 4 }[
		space
	];
}

/**
 * Where an inline image's data ends: the index just past its EI. The data has
 * no delimiter, so this uses only what states its end: the /L length, the
 * first filter's own end marker (ASCIIHex, ASCII85, a JPEG's segments) or the
 * size of unfiltered data, each followed by EI. Anything else (compressed
 * data without /L) throws, so a redacted export never depends on a guess.
 */
function inlineImageEnd(content: string, begin: number): number {
	const { entries, start } = inlineImageHeader(content, begin);
	const number = (name: string) => {
		const value = entries.get(name);
		return value?.length === 1 && /^\d+$/.test(value[0]!) ? Number(value[0]) : NaN;
	};
	const length = number('Length');
	const filter = entries.get('Filter')?.find((value) => value.startsWith('/'))?.slice(1);
	let candidate = -1;
	if (Number.isInteger(length)) candidate = endMarkerAt(content, start + length);
	else if (filter === 'AHx' || filter === 'ASCIIHexDecode') {
		const close = content.indexOf('>', start);
		if (close >= 0) candidate = endMarkerAt(content, close + 1);
	} else if (filter === 'A85' || filter === 'ASCII85Decode') {
		const close = content.indexOf('~>', start);
		if (close >= 0) candidate = endMarkerAt(content, close + 2);
	} else if (filter === 'DCT' || filter === 'DCTDecode') {
		const end = jpegEnd(content, start);
		if (end >= 0) candidate = endMarkerAt(content, end);
	} else if (filter === undefined) {
		const width = number('Width');
		const height = number('Height');
		const bits = entries.get('ImageMask')?.[0] === 'true' ? 1 : number('BitsPerComponent');
		const components = inlineComponents(entries);
		if (components && width >= 0 && height >= 0 && bits > 0) {
			candidate = endMarkerAt(content, start + Math.ceil((width * components * bits) / 8) * height);
		}
	}
	if (candidate >= 0) return candidate;
	throw new Error('Cannot redact: the end of an inline image on a kept page cannot be found.');
}

/** A content stream with its inline images, comments and literal strings blanked out, so only operators and operands remain. */
function withoutCommentsAndStrings(content: string): string {
	let out = '';
	let depth = 0;
	for (let index = 0; index < content.length; index += 1) {
		const char = content[index]!;
		if (depth > 0) {
			if (char === '\\') index += 1;
			else if (char === '(') depth += 1;
			else if (char === ')') depth -= 1;
			if (depth === 0) out += ' ';
		} else if (char === '(') depth = 1;
		else if (
			char === 'B' &&
			content[index + 1] === 'I' &&
			/^[\s/<[%]?$/.test(content[index + 2] ?? '') &&
			/^[\s)\]>]?$/.test(content[index - 1] ?? '')
		) {
			index = inlineImageEnd(content, index + 2) - 1;
			out += ' ';
		} else if (char === '%') {
			while (index < content.length && content[index] !== '\n' && content[index] !== '\r') index += 1;
			out += ' ';
		} else out += char;
	}
	return out;
}

/** Names a content stream draws with the Do operator. Exported for tests. */
export function drawnNames(content: string): string[] {
	return Array.from(withoutCommentsAndStrings(content).matchAll(/\/([^\s/[\]()<>{}%]+)\s+Do\b/g), (match) => `/${match[1]}`);
}

/**
 * A page that keeps its content can share a resource dictionary with a
 * redacted page, and so still list the redacted page's original images. Each
 * such page gets its own copy of the dictionary without the shared entries it
 * never draws, following its Do operators into the forms it draws that use
 * the page's resources, so the originals are not saved with it. Images are
 * never decoded; a content stream that cannot be decoded fails the export.
 */
function pruneSharedXObjects(pages: PDFPage[], redactedXObjects: ReadonlySet<PDFObject>, lib: PdfLib): void {
	const { PDFDict, PDFName, PDFRawStream } = lib;
	for (const page of pages) {
		const resources = page.node.Resources();
		const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
		if (!resources || !xobjects) continue;
		const shared = xobjects.entries().filter(([, value]) => redactedXObjects.has(value));
		if (!shared.length) continue;
		const pdf = page.doc;
		const drawn = new Set<string>();
		const pending = drawnNames(contentText(page.node.Contents(), pdf, lib));
		for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
			if (drawn.has(name)) continue;
			drawn.add(name);
			const form = pdf.context.lookup(xobjects.get(PDFName.of(name.slice(1))));
			const isForm = form instanceof PDFRawStream && form.dict.get(PDFName.of('Subtype')) === PDFName.of('Form');
			// A form with its own resources draws from those, not the page's.
			if (isForm && !form.dict.has(PDFName.of('Resources'))) pending.push(...drawnNames(contentText(form, pdf, lib)));
		}
		const unused = shared.filter(([name]) => !drawn.has(name.asString()));
		if (!unused.length) continue;
		const own = xobjects.clone();
		for (const [name] of unused) own.delete(name);
		const ownResources = resources.clone();
		ownResources.set(PDFName.of('XObject'), own);
		page.node.set(PDFName.of('Resources'), ownResources);
	}
}

async function saveCompact(pdf: PDFDocument, lib: PdfLib, form: PDFForm | null): Promise<Uint8Array> {
	if (form) updateAppearances(form, lib);
	collectGarbage(pdf, lib);
	return await pdf.save({ updateFieldAppearances: false });
}

/* ---------------------------------------------------------------------------------------------- */
/* Export                                                                                         */
/* ---------------------------------------------------------------------------------------------- */

/**
 * Write the editor document into a copy of the source PDF: page order and
 * rotation, form values, annotations, and applied redactions. See the module
 * header for what redaction guarantees.
 */
export async function exportEditorPdf(
	sourceBytes: Uint8Array,
	doc: PdfEditorDocumentState,
	options: PdfEditorExportOptions = {}
): Promise<Uint8Array> {
	const lib = await import('pdf-lib');
	const pdf = await lib.PDFDocument.load(sourceBytes, { ignoreEncryption: true, updateMetadata: false });
	const sourcePages = pdf.getPages();
	const matrices = sourcePages.map((page) => pageMatrix(page));
	const kept = doc.pages.filter((page) => page.sourcePage >= 1 && page.sourcePage <= sourcePages.length);
	const keptSources = new Set(kept.map((page) => page.sourcePage));
	const marks = doc.appliedRedactions.filter((mark) => keptSources.has(mark.pageNumber));
	const marksByPage = new Map<number, PdfEditorRect[]>();
	for (const mark of marks) {
		marksByPage.set(mark.pageNumber, [...(marksByPage.get(mark.pageNumber) ?? []), ...mark.rects]);
	}
	if (marksByPage.size > 0 && !options.rasterize) {
		throw new Error('Applied redactions need a rasterize function to render the redacted pages.');
	}
	const overlapsMark = (pageNumber: number, rect: PdfEditorRect | null) =>
		!!rect && (marksByPage.get(pageNumber) ?? []).some((mark) => rectsIntersect(mark, rect));

	// Form design, values, then fields that would leave with deleted pages or sit under a mark.
	if (doc.fields) applyFieldDesign(pdf, lib, doc.fields, sourcePages, matrices, keptSources);
	const REDACT_FORM = 'the redacted form fields cannot be removed.';
	const form = getForm(
		pdf,
		lib,
		Object.keys(doc.formValues).length > 0
			? 'the form values cannot be saved.'
			: doc.appliedRedactions.length > 0
				? REDACT_FORM
				: null
	);
	if (form) {
		fillForm(form, lib, doc.formValues);
		const owners = widgetPageIndex(sourcePages, lib);
		for (const field of form.getFields()) {
			const widgets = field.acroField.getWidgets();
			const pages = widgets.map((widget) => owners.get(widget.dict));
			const allDeleted = widgets.length > 0 && pages.every((index) => index === undefined || !keptSources.has(index + 1));
			const underMark = widgets.some((widget, i) => {
				const index = pages[i];
				return index !== undefined && overlapsMark(index + 1, pdfRectToPageRect(matrices[index]!, widget.getRectangle()));
			});
			if (allDeleted || underMark) removeField(form, field);
		}
	}

	// Existing annotations under a mark go too.
	for (const [pageNumber] of marksByPage) {
		const page = sourcePages[pageNumber - 1]!;
		const annots = page.node.Annots();
		if (!annots) continue;
		for (let index = annots.size() - 1; index >= 0; index -= 1) {
			const annot = annots.lookup(index);
			if (annot instanceof lib.PDFDict && overlapsMark(pageNumber, annotPageRect(annot, matrices[pageNumber - 1]!, lib))) {
				annots.remove(index);
			}
		}
	}

	// New annotations, skipping deleted pages and anything under a mark.
	let font: Promise<PDFFont> | null = null;
	const loadFont = () => (font ??= pdf.embedFont(lib.StandardFonts.Helvetica));
	const written = new Map<string, PDFRef>();
	const pageRef = (sourcePage: number) => (keptSources.has(sourcePage) ? (sourcePages[sourcePage - 1]?.ref ?? null) : null);
	// Replies after the comments they answer, so their IRT can point at them.
	const ordered = [...doc.annotations.filter((item) => !item.inReplyTo), ...doc.annotations.filter((item) => item.inReplyTo)];
	for (const item of ordered) {
		if (!keptSources.has(item.pageNumber)) continue;
		if (item.inReplyTo && !written.has(item.inReplyTo)) continue;
		if (overlapsMark(item.pageNumber, annotationPageBounds(item))) continue;
		const ref = await writeAnnotation(
			{
				lib,
				pdf,
				page: sourcePages[item.pageNumber - 1]!,
				matrix: matrices[item.pageNumber - 1]!,
				font: loadFont,
				pageRef,
				annotRef: (id) => written.get(id)
			},
			item
		);
		written.set(item.id, ref);
	}

	// Paint the marks black, on top of the page content.
	for (const [pageNumber, rects] of marksByPage) {
		const page = sourcePages[pageNumber - 1]!;
		// Inside q/Q, so a transform or clip the page's own content leaves set cannot move or hide the marks.
		page.node.normalize();
		page.node.wrapContentStreams(
			pdf.context.register(pdf.context.contentStream([lib.pushGraphicsState()])),
			pdf.context.register(pdf.context.contentStream([lib.popGraphicsState()]))
		);
		for (const rect of rects) {
			const r = pageRectToPdfRect(matrices[pageNumber - 1]!, rect);
			page.drawRectangle({ x: r.x, y: r.y, width: r.width, height: r.height, color: lib.rgb(0, 0, 0) });
		}
	}

	// Page order and rotation.
	const output = kept.map((edit) => {
		const page = sourcePages[edit.sourcePage - 1]!;
		if (edit.rotation !== 0) {
			page.setRotation(lib.degrees((((page.getRotation().angle + edit.rotation) % 360) + 360) % 360));
		}
		return page;
	});
	rebuildPageTree(pdf, lib, output);
	unlinkPages(pdf, lib, new Set(sourcePages.filter((page) => !output.includes(page)).map((page) => page.ref)));
	const firstPass = await saveCompact(pdf, lib, form);
	if (marksByPage.size === 0) return firstPass;

	// Replace each redacted page with an image of itself.
	const rasterize = options.rasterize!;
	const scale = options.rasterScale ?? DEFAULT_RASTER_SCALE;
	const redacted = kept.map((edit, index) => (marksByPage.has(edit.sourcePage) ? index : -1)).filter((index) => index >= 0);
	const second = await lib.PDFDocument.load(firstPass, { ignoreEncryption: true, updateMetadata: false });
	const secondPages = second.getPages();
	const secondForm = getForm(second, lib, REDACT_FORM);
	const images: Array<{ index: number; image: PDFImage }> = [];
	for (const index of redacted) {
		const page = secondPages[index]!;
		const png = await rasterize(firstPass, index + 1, {
			rotation: -page.getRotation().angle,
			scale,
			annotations: options.annotations !== false
		});
		images.push({ index, image: await second.embedPng(png) });
	}
	const owners = widgetPageIndex(secondPages, lib);
	const flattened = new Set(redacted);
	if (secondForm) {
		for (const field of secondForm.getFields()) {
			const widgets = field.acroField.getWidgets();
			const onFlattened = widgets.map((widget) => flattened.has(owners.get(widget.dict) ?? -1));
			if (!onFlattened.includes(true)) continue;
			// Only on flattened pages: the field goes. Otherwise it keeps its widgets on the other pages.
			if (!onFlattened.includes(false)) removeField(secondForm, field);
			else detachWidgets(field, onFlattened, lib);
		}
	}
	// Images and forms the redacted pages drew; pages that keep their content may share them.
	const redactedXObjects = new Set<PDFObject>();
	for (const { index, image } of images) {
		const page = secondPages[index]!;
		const drawn = page.node.Resources()?.lookupMaybe(lib.PDFName.of('XObject'), lib.PDFDict);
		for (const [, value] of drawn?.entries() ?? []) redactedXObjects.add(value);
		const [x0, y0, x1, y1] = pageViewBox(page);
		const { context } = second;
		const content = context.register(
			context.contentStream([
				lib.pushGraphicsState(),
				lib.concatTransformationMatrix(x1 - x0, 0, 0, y1 - y0, x0, y0),
				lib.drawObject('Img0'),
				lib.popGraphicsState()
			])
		);
		page.node.set(lib.PDFName.of('Contents'), content);
		page.node.set(lib.PDFName.of('Resources'), context.obj({ XObject: { Img0: image.ref } }));
		for (const key of ['Annots', 'Thumb', 'PieceInfo', 'Metadata', 'Group']) page.node.delete(lib.PDFName.of(key));
	}
	pruneSharedXObjects(
		secondPages.filter((_, index) => !flattened.has(index)),
		redactedXObjects,
		lib
	);
	return await saveCompact(second, lib, secondForm);
}
