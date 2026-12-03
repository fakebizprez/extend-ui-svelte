// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Framework-free pdf-lib export of the whole editor document. Upstream saves
// through EmbedPDF (PDFium); this port rewrites the source PDF with pdf-lib:
//
// - Pages: kept, reordered and rotated in place; deleted pages are cut from
//   the page tree and their objects dropped from the file.
// - Form values: written with pdf-lib's form API, appearances regenerated.
// - Annotations: real PDF annotations (Highlight, Underline, StrikeOut,
//   Squiggly, Ink, Square, Circle, Line, FreeText, Text, Stamp) with author
//   (/T), color, opacity, contents and an appearance stream, so any viewer
//   shows them and they stay editable.
// - Applied redactions (what is guaranteed): on every page with an applied
//   redaction, annotations and form fields that overlap a mark are removed,
//   the marks are painted black, and the page is then replaced by one image
//   of itself (rendered by `rasterize`). The saved page holds no text, fonts,
//   vector content, annotations or form fields any more; what was left of
//   them is flattened into the image. Objects nothing references any more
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
import { pageMatrix, pageViewBox } from './form-fields.js';
import {
	annotationBounds,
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
}

const MARKUP_SUBTYPES: Partial<Record<PdfEditorAnnotation['tool'], string>> = {
	highlight: 'Highlight',
	underline: 'Underline',
	strikeout: 'StrikeOut',
	squiggly: 'Squiggly'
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
	switch (item.tool) {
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
		case 'initials': {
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

async function writeAnnotation(ctx: WriteContext, item: PdfEditorAnnotation): Promise<void> {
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
	if (markup) {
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
				entries.Subtype = 'Stamp';
				entries.IT = 'StampImage';
				break;
		}
	}
	const ref = context.register(context.obj(entries as never));
	page.node.addAnnot(ref);
}

/* ---------------------------------------------------------------------------------------------- */
/* Forms                                                                                          */
/* ---------------------------------------------------------------------------------------------- */

function getForm(pdf: PDFDocument, lib: PdfLib): PDFForm | null {
	// getForm() would add an empty AcroForm to documents without one.
	if (!pdf.catalog.get(lib.PDFName.of('AcroForm'))) return null;
	try {
		return pdf.getForm();
	} catch {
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
	for (const [name, value] of Object.entries(values)) {
		const field = form.getFieldMaybe(name);
		if (!field || fieldValue(field, lib) === value) continue;
		try {
			if (field instanceof lib.PDFTextField) {
				const max = field.getMaxLength();
				const text = max !== undefined ? value.slice(0, max) : value;
				field.setText(text === '' ? undefined : text);
			} else if (field instanceof lib.PDFCheckBox) {
				if (value && value !== 'Off') field.check();
				else field.uncheck();
			} else if (field instanceof lib.PDFRadioGroup) {
				if (field.getOptions().includes(value)) field.select(value);
				else field.clear();
			} else if (field instanceof lib.PDFDropdown) {
				if (value) field.select(value);
				else field.clear();
			} else if (field instanceof lib.PDFOptionList) {
				const options = field.getOptions();
				const chosen = value.split('\n').filter((option) => options.includes(option));
				if (chosen.length) field.select(chosen);
				else field.clear();
			}
		} catch (failure) {
			console.warn(`pdf-editor: could not write form field "${name}".`, failure);
		}
	}
}

/** Regenerate field appearances one by one, so one unencodable value cannot fail the save. */
function updateAppearances(form: PDFForm, lib: PdfLib): void {
	let font: PDFFont;
	try {
		font = form.getDefaultFont();
	} catch {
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

	// Form values, then fields that would leave with deleted pages or sit under a mark.
	const form = getForm(pdf, lib);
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
	for (const item of doc.annotations) {
		if (!keptSources.has(item.pageNumber)) continue;
		if (overlapsMark(item.pageNumber, annotationPageBounds(item))) continue;
		await writeAnnotation(
			{ lib, pdf, page: sourcePages[item.pageNumber - 1]!, matrix: matrices[item.pageNumber - 1]!, font: loadFont },
			item
		);
	}

	// Paint the marks black, on top of the page content.
	for (const [pageNumber, rects] of marksByPage) {
		const page = sourcePages[pageNumber - 1]!;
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
	const firstPass = await saveCompact(pdf, lib, form);
	if (marksByPage.size === 0) return firstPass;

	// Replace each redacted page with an image of itself.
	const rasterize = options.rasterize!;
	const scale = options.rasterScale ?? DEFAULT_RASTER_SCALE;
	const redacted = kept.map((edit, index) => (marksByPage.has(edit.sourcePage) ? index : -1)).filter((index) => index >= 0);
	const second = await lib.PDFDocument.load(firstPass, { ignoreEncryption: true, updateMetadata: false });
	const secondPages = second.getPages();
	const secondForm = getForm(second, lib);
	const images: Array<{ index: number; image: PDFImage }> = [];
	for (const index of redacted) {
		const page = secondPages[index]!;
		const png = await rasterize(firstPass, index + 1, { rotation: -page.getRotation().angle, scale });
		images.push({ index, image: await second.embedPng(png) });
	}
	const owners = widgetPageIndex(secondPages, lib);
	const flattened = new Set(redacted);
	if (secondForm) {
		for (const field of secondForm.getFields()) {
			const onRedactedPage = field.acroField
				.getWidgets()
				.some((widget) => flattened.has(owners.get(widget.dict) ?? -1));
			if (onRedactedPage) removeField(secondForm, field);
		}
	}
	for (const { index, image } of images) {
		const page = secondPages[index]!;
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
	return await saveCompact(second, lib, secondForm);
}
