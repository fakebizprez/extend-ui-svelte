// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Framework-free signature field model for the e-signature block: field
// geometry, the signature guide, status rules, and immutable field updates.
//
// Field boxes use upstream's layout space: a 612x792 reference page with the
// origin at the top-left corner. Overlays position fields as percentages of
// that page and the export scales them to the real page size, exactly like
// upstream's bboxToStyle and downloadSignedPdf.

/** Reference page width every field box is measured against (upstream PAGE_WIDTH). */
export const PAGE_WIDTH = 612;

/** Reference page height every field box is measured against (upstream PAGE_HEIGHT). */
export const PAGE_HEIGHT = 792;

/** Guide aspect ratio when a field box has no usable size (upstream). */
export const DEFAULT_SIGNATURE_ASPECT_RATIO = 3;

/** Padding between the dialog's drawing area and the signature guide, in px (upstream). */
export const SIGNATURE_PAD_PADDING = 8;

/** A field box in reference page units, measured from the top-left corner. */
export interface BoundingBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

/**
 * What a field collects. Upstream's block only has signatures; initials
 * follow upstream's PDF editor (drawn like a signature) and dates its
 * "Click to add today's date" tool.
 */
export type SignatureFieldType = 'signature' | 'initials' | 'date';

/** One field to complete on the document. Extends upstream's `SignatureField`. */
export interface SignatureField {
	id: string;
	label: string;
	/** 1-based page number. */
	page: number;
	bbox: BoundingBox;
	/** Port addition: what the field collects; defaults to 'signature'. */
	type?: SignatureFieldType;
	/** PNG (or JPEG) data URL of the drawn signature or initials. */
	imageDataUrl?: string;
	/** Port addition: the text of a date field. */
	value?: string;
	/** Port addition: ISO time the field was completed. */
	signedAt?: string;
	/** Port addition: id of the signer who completes the field; unset means anyone. */
	signerId?: string;
	/** Port addition: false marks the field optional; fields are required by default. */
	required?: boolean;
}

/** Field status shown in the fields panel. */
export type SignatureFieldStatus = 'signed' | 'pending';

/** Upstream's default field: "Signature" on page 1. */
export const INITIAL_FIELD: SignatureField = {
	id: 'signature-1',
	label: 'Signature',
	page: 1,
	bbox: { x: 300, y: 504, width: 250, height: 58 }
};

/** The fields to show: the given list, or upstream's single initial field. */
export function resolveFields(fields: SignatureField[] | undefined): SignatureField[] {
	return fields ?? [INITIAL_FIELD];
}

/** Rounds away float noise so percentages print cleanly. */
function percent(value: number, total: number): string {
	return `${Math.round((value / total) * 100 * 10000) / 10000}%`;
}

/** Inline style placing a field over its page, as percentages (upstream bboxToStyle). */
export function bboxToStyle(bbox: BoundingBox): string {
	return (
		`left: ${percent(bbox.x, PAGE_WIDTH)}; top: ${percent(bbox.y, PAGE_HEIGHT)}; ` +
		`width: ${percent(bbox.width, PAGE_WIDTH)}; height: ${percent(bbox.height, PAGE_HEIGHT)};`
	);
}

/** Width over height of the field, or the default for an empty box (upstream). */
export function getSignatureAspectRatio(bbox?: BoundingBox): number {
	if (!bbox || bbox.width <= 0 || bbox.height <= 0) return DEFAULT_SIGNATURE_ASPECT_RATIO;
	return bbox.width / bbox.height;
}

/** The largest guide with the field's aspect ratio inside the padded container (upstream). */
export function getSignatureGuideSize({
	containerWidth,
	containerHeight,
	aspectRatio
}: {
	containerWidth: number;
	containerHeight: number;
	aspectRatio: number;
}): { width: number; height: number } {
	const maxWidth = Math.max(containerWidth - SIGNATURE_PAD_PADDING * 2, 1);
	const maxHeight = Math.max(containerHeight - SIGNATURE_PAD_PADDING * 2, 1);
	if (maxWidth / maxHeight > aspectRatio) {
		return { width: maxHeight * aspectRatio, height: maxHeight };
	}
	return { width: maxWidth, height: maxWidth / aspectRatio };
}

/**
 * The field box in PDF points on a real page: scaled by pageWidth/612 and
 * pageHeight/792 and flipped to pdf-lib's bottom-left origin (upstream
 * downloadSignedPdf).
 */
export function fieldRectOnPage(
	bbox: BoundingBox,
	pageWidth: number,
	pageHeight: number
): BoundingBox {
	const scaleX = pageWidth / PAGE_WIDTH;
	const scaleY = pageHeight / PAGE_HEIGHT;
	return {
		x: bbox.x * scaleX,
		y: pageHeight - (bbox.y + bbox.height) * scaleY,
		width: bbox.width * scaleX,
		height: bbox.height * scaleY
	};
}

const FIELD_TYPE_LABELS: Record<SignatureFieldType, string> = {
	signature: 'Signature',
	initials: 'Initials',
	date: 'Date'
};

/** The field's type; fields without one are signatures, like upstream's. */
export function getFieldType(field: SignatureField): SignatureFieldType {
	return field.type ?? 'signature';
}

/** Placeholder label for a field type ("Signature", "Initials", "Date"). */
export function getFieldTypeLabel(type: SignatureFieldType): string {
	return FIELD_TYPE_LABELS[type];
}

/** Whether the field is drawn in the signature dialog (signatures and initials). */
export function isDrawnField(field: SignatureField): boolean {
	return getFieldType(field) !== 'date';
}

/**
 * Today's date as upstream's PDF editor writes it: `toLocaleDateString()`
 * in the runtime's locale.
 */
export function formatSignedDate(date: Date): string {
	return date.toLocaleDateString();
}

/** Whether the field holds its value: an image, or the text of a date field. */
export function isFieldComplete(field: SignatureField): boolean {
	if (!isDrawnField(field)) return Boolean(field.value?.trim());
	return Boolean(field.imageDataUrl);
}

/** Signed once complete, pending until then. */
export function getFieldStatus(field: SignatureField): SignatureFieldStatus {
	return isFieldComplete(field) ? 'signed' : 'pending';
}

/** Whether the field must be completed before export; only `required: false` opts out. */
export function isFieldRequired(field: SignatureField): boolean {
	return field.required !== false;
}

/**
 * Like upstream, the signed PDF exports once its fields are signed: every
 * required field complete, and at least one field complete (so a document
 * of optional fields alone still needs one signature).
 */
export function canExportSignedPdf(fields: readonly SignatureField[]): boolean {
	return (
		fields.some(isFieldComplete) &&
		fields.every((field) => !isFieldRequired(field) || isFieldComplete(field))
	);
}

/**
 * Port addition: where the whole document stands. 'pending' until a field
 * is signed, 'in-progress' while required fields remain, 'completed' once it
 * can be exported.
 */
export type DocumentStatus = 'pending' | 'in-progress' | 'completed';

const DOCUMENT_STATUS_LABELS: Record<DocumentStatus, string> = {
	pending: 'Awaiting signatures',
	'in-progress': 'Partially signed',
	completed: 'Completed'
};

/** The document status: completed exactly when the signed PDF can be exported. */
export function getDocumentStatus(fields: readonly SignatureField[]): DocumentStatus {
	if (canExportSignedPdf(fields)) return 'completed';
	return fields.some(isFieldComplete) ? 'in-progress' : 'pending';
}

/** Badge text for a document status. */
export function getDocumentStatusLabel(status: DocumentStatus): string {
	return DOCUMENT_STATUS_LABELS[status];
}

/** Required fields signed so far, out of all required fields. */
export function getSigningProgress(fields: readonly SignatureField[]): {
	signed: number;
	required: number;
} {
	const required = fields.filter(isFieldRequired);
	return { signed: required.filter(isFieldComplete).length, required: required.length };
}

/** Options for completing a field. */
export interface ApplyFieldOptions {
	/** Signing time; defaults to now. */
	now?: Date;
	/** Date field text; defaults to formatSignedDate. */
	formatDate?: (date: Date) => string;
}

function updateField(
	fields: SignatureField[],
	id: string,
	update: (field: SignatureField) => SignatureField
): SignatureField[] {
	const index = fields.findIndex((field) => field.id === id);
	if (index < 0) return fields;
	const next = fields.slice();
	next[index] = update(fields[index]);
	return next;
}

function datedField(
	field: SignatureField,
	now: Date,
	formatDate: (date: Date) => string
): SignatureField {
	return { ...field, value: formatDate(now), signedAt: now.toISOString() };
}

/**
 * A new list with the drawn image stored on one signature or initials field.
 * Signing also fills the same signer's empty date fields (unassigned ones
 * for an unassigned field) with the signing date, so a "Date signed" field
 * completes itself. Date fields take no drawing.
 */
export function applyFieldSignature(
	fields: SignatureField[],
	id: string,
	imageDataUrl: string,
	{ now = new Date(), formatDate = formatSignedDate }: ApplyFieldOptions = {}
): SignatureField[] {
	const target = fields.find((field) => field.id === id);
	if (!target || !isDrawnField(target)) return fields;
	return fields.map((field) => {
		if (field.id === id) return { ...field, imageDataUrl, signedAt: now.toISOString() };
		if (!isDrawnField(field) && !isFieldComplete(field) && field.signerId === target.signerId) {
			return datedField(field, now, formatDate);
		}
		return field;
	});
}

/** A new list with today's date written into one date field. */
export function applyFieldDate(
	fields: SignatureField[],
	id: string,
	{ now = new Date(), formatDate = formatSignedDate }: ApplyFieldOptions = {}
): SignatureField[] {
	return updateField(fields, id, (field) =>
		isDrawnField(field) ? field : datedField(field, now, formatDate)
	);
}

/** A new list with one field's box (and optionally its page) replaced. */
export function setFieldBounds(
	fields: SignatureField[],
	id: string,
	bbox: BoundingBox,
	page?: number
): SignatureField[] {
	return updateField(fields, id, (field) => ({ ...field, bbox, page: page ?? field.page }));
}

/** A new list with one field back to unsigned. */
export function clearFieldValue(fields: SignatureField[], id: string): SignatureField[] {
	return updateField(fields, id, (field) => {
		const { imageDataUrl: _image, value: _value, signedAt: _signedAt, ...rest } = field;
		return rest;
	});
}
