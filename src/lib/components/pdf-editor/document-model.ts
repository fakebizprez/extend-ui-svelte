// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Framework-free editor document: page edits, annotations, form values and
// redaction marks in one immutable value, so a single history stack can undo
// any edit. Every function returns a new state, or the same state when
// nothing changed.
import type { PdfEditorDesignField } from './form-design.js';
import { annotationBounds, rectsIntersect } from './geometry.js';
import { createEditState, type EditedPdfPage, type PdfEditState } from './page-model.js';
import type {
	PdfEditorAnnotation,
	PdfEditorAnnotationEvent,
	PdfEditorAnnotationTool,
	PdfEditorFormValues,
	PdfEditorPoint,
	PdfEditorRect,
	PdfEditorRedaction
} from './types.js';

export interface PdfEditorDocumentState extends PdfEditState {
	pages: EditedPdfPage[];
	annotations: PdfEditorAnnotation[];
	formValues: PdfEditorFormValues;
	/** Pending redaction marks: still editable. */
	redactions: PdfEditorRedaction[];
	/** Applied redactions: burned into the saved PDF, never undone. */
	appliedRedactions: PdfEditorRedaction[];
	/** The form fields after form design; unset until a field is designed. */
	fields?: PdfEditorDesignField[];
}

export function createDocumentState(
	pageCount: number,
	formValues: PdfEditorFormValues = {}
): PdfEditorDocumentState {
	return {
		...createEditState(pageCount),
		annotations: [],
		formValues: { ...formValues },
		redactions: [],
		appliedRedactions: []
	};
}

/** Apply a page-model result (rotate, move, delete, reset) to the document. */
export function withPages(doc: PdfEditorDocumentState, next: PdfEditState): PdfEditorDocumentState {
	return next.pages === doc.pages ? doc : { ...doc, pages: next.pages };
}

let idCounter = 0;

/** A unique id for annotations, marks and signatures. */
export function createId(prefix: string): string {
	const random = globalThis.crypto?.randomUUID?.();
	idCounter += 1;
	return `${prefix}-${random ?? `${Date.now().toString(36)}-${idCounter}`}`;
}

export interface CreateAnnotationInput {
	id?: string;
	tool: PdfEditorAnnotationTool;
	pageNumber: number;
	rect: PdfEditorRect;
	color: string;
	author: string;
	opacity?: number;
	contents?: string;
	strokeWidth?: number;
	fontSize?: number;
	rects?: PdfEditorRect[];
	paths?: PdfEditorPoint[][];
	points?: [PdfEditorPoint, PdfEditorPoint];
	text?: string;
	imageDataUrl?: string;
	vertices?: PdfEditorPoint[];
	uri?: string;
	targetPage?: number;
	inReplyTo?: string;
	/** ISO timestamp; defaults to now. */
	now?: string;
}

export function createAnnotation(input: CreateAnnotationInput): PdfEditorAnnotation {
	const { id, now, opacity, contents, ...rest } = input;
	const timestamp = now ?? new Date().toISOString();
	const annotation: PdfEditorAnnotation = {
		...rest,
		id: id ?? createId('annotation'),
		opacity: opacity ?? 1,
		contents: contents ?? '',
		createdAt: timestamp,
		modifiedAt: timestamp
	};
	// Drop unset optional fields so annotations stay clean, comparable JSON.
	for (const key of Object.keys(annotation) as (keyof PdfEditorAnnotation)[]) {
		if (annotation[key] === undefined) delete annotation[key];
	}
	return annotation;
}

export function addAnnotation(
	doc: PdfEditorDocumentState,
	annotation: PdfEditorAnnotation
): PdfEditorDocumentState {
	return { ...doc, annotations: [...doc.annotations, annotation] };
}

export type PdfEditorAnnotationPatch = Partial<
	Omit<PdfEditorAnnotation, 'id' | 'tool' | 'pageNumber' | 'createdAt' | 'modifiedAt'>
>;

export function updateAnnotation(
	doc: PdfEditorDocumentState,
	id: string,
	patch: PdfEditorAnnotationPatch,
	now: string = new Date().toISOString()
): PdfEditorDocumentState {
	const index = doc.annotations.findIndex((item) => item.id === id);
	if (index < 0) return doc;
	const annotations = [...doc.annotations];
	annotations[index] = { ...annotations[index]!, ...patch, modifiedAt: now };
	return { ...doc, annotations };
}

export function removeAnnotations(
	doc: PdfEditorDocumentState,
	ids: readonly string[]
): PdfEditorDocumentState {
	const drop = new Set(ids);
	// Replies go with the comment they answer.
	const annotations = doc.annotations.filter((item) => !drop.has(item.id) && !(item.inReplyTo && drop.has(item.inReplyTo)));
	return annotations.length === doc.annotations.length ? doc : { ...doc, annotations };
}

/** Map every point of an annotation's geometry. */
function mapGeometry(
	annotation: PdfEditorAnnotation,
	rect: PdfEditorRect,
	point: (value: PdfEditorPoint) => PdfEditorPoint,
	box: (value: PdfEditorRect) => PdfEditorRect
): PdfEditorAnnotation {
	const next: PdfEditorAnnotation = { ...annotation, rect };
	if (annotation.rects) next.rects = annotation.rects.map(box);
	if (annotation.paths) next.paths = annotation.paths.map((path) => path.map(point));
	if (annotation.points) next.points = [point(annotation.points[0]), point(annotation.points[1])];
	if (annotation.vertices) next.vertices = annotation.vertices.map(point);
	return next;
}

export function translateAnnotation(
	doc: PdfEditorDocumentState,
	id: string,
	dx: number,
	dy: number,
	now: string = new Date().toISOString()
): PdfEditorDocumentState {
	if (dx === 0 && dy === 0) return doc;
	const index = doc.annotations.findIndex((item) => item.id === id);
	if (index < 0) return doc;
	const current = doc.annotations[index]!;
	const moved = mapGeometry(
		current,
		{ ...current.rect, x: current.rect.x + dx, y: current.rect.y + dy },
		(p) => ({ x: p.x + dx, y: p.y + dy }),
		(r) => ({ ...r, x: r.x + dx, y: r.y + dy })
	);
	const annotations = [...doc.annotations];
	annotations[index] = { ...moved, modifiedAt: now };
	return { ...doc, annotations };
}

export function resizeAnnotation(
	doc: PdfEditorDocumentState,
	id: string,
	rect: PdfEditorRect,
	now: string = new Date().toISOString()
): PdfEditorDocumentState {
	const index = doc.annotations.findIndex((item) => item.id === id);
	if (index < 0) return doc;
	const current = doc.annotations[index]!;
	const from = current.rect;
	const sx = from.width > 0 ? rect.width / from.width : 1;
	const sy = from.height > 0 ? rect.height / from.height : 1;
	const point = (p: PdfEditorPoint) => ({
		x: rect.x + (p.x - from.x) * sx,
		y: rect.y + (p.y - from.y) * sy
	});
	const resized = mapGeometry(current, { ...rect }, point, (r) => {
		const start = point({ x: r.x, y: r.y });
		return { x: start.x, y: start.y, width: r.width * sx, height: r.height * sy };
	});
	const annotations = [...doc.annotations];
	annotations[index] = { ...resized, modifiedAt: now };
	return { ...doc, annotations };
}

/** Annotations on pages that are still in the document, in creation order. */
export function visibleAnnotations(doc: PdfEditorDocumentState): PdfEditorAnnotation[] {
	const pages = new Set(doc.pages.map((page) => page.sourcePage));
	return doc.annotations.filter((item) => pages.has(item.pageNumber));
}

/** Annotations of one source page, in creation (paint) order. */
export function pageAnnotations(doc: PdfEditorDocumentState, pageNumber: number): PdfEditorAnnotation[] {
	return visibleAnnotations(doc).filter((item) => item.pageNumber === pageNumber);
}

/** Upstream-style annotation events that turn `before` into `after`. */
export function diffAnnotations(
	before: readonly PdfEditorAnnotation[],
	after: readonly PdfEditorAnnotation[]
): PdfEditorAnnotationEvent[] {
	if (before === after) return [];
	const previous = new Map(before.map((item) => [item.id, item]));
	const events: PdfEditorAnnotationEvent[] = [];
	const event = (type: PdfEditorAnnotationEvent['type'], annotation: PdfEditorAnnotation) =>
		events.push({ type, annotation, pageIndex: annotation.pageNumber - 1, committed: true });
	for (const item of after) {
		const old = previous.get(item.id);
		if (!old) event('create', item);
		else if (old !== item) event('update', item);
		previous.delete(item.id);
	}
	for (const item of previous.values()) event('delete', item);
	return events;
}

export function setFormValue(
	doc: PdfEditorDocumentState,
	name: string,
	value: string
): PdfEditorDocumentState {
	if (doc.formValues[name] === value) return doc;
	return { ...doc, formValues: { ...doc.formValues, [name]: value } };
}

export function setFormValues(
	doc: PdfEditorDocumentState,
	values: PdfEditorFormValues
): PdfEditorDocumentState {
	const changed = Object.entries(values).some(([name, value]) => doc.formValues[name] !== value);
	return changed ? { ...doc, formValues: { ...doc.formValues, ...values } } : doc;
}

export function addRedaction(
	doc: PdfEditorDocumentState,
	mark: PdfEditorRedaction
): PdfEditorDocumentState {
	return { ...doc, redactions: [...doc.redactions, mark] };
}

export function removeRedaction(doc: PdfEditorDocumentState, id: string): PdfEditorDocumentState {
	const redactions = doc.redactions.filter((item) => item.id !== id);
	return redactions.length === doc.redactions.length ? doc : { ...doc, redactions };
}

export function clearRedactions(doc: PdfEditorDocumentState): PdfEditorDocumentState {
	return doc.redactions.length === 0 ? doc : { ...doc, redactions: [] };
}

/** Move pending marks (all, or the given ids) to the applied list. */
export function applyRedactions(
	doc: PdfEditorDocumentState,
	ids?: readonly string[]
): PdfEditorDocumentState {
	const chosen = ids ? new Set(ids) : null;
	const applying = doc.redactions.filter((item) => !chosen || chosen.has(item.id));
	if (applying.length === 0) return doc;
	return {
		...doc,
		redactions: doc.redactions.filter((item) => !applying.includes(item)),
		appliedRedactions: [...doc.appliedRedactions, ...applying]
	};
}

/** True when an annotation overlaps one of the marks on its page. */
export function isUnderRedaction(annotation: PdfEditorAnnotation, marks: readonly PdfEditorRedaction[]): boolean {
	const bounds = annotationBounds(annotation);
	return marks.some(
		(mark) => mark.pageNumber === annotation.pageNumber && mark.rects.some((rect) => rectsIntersect(rect, bounds))
	);
}

/**
 * Make `marks` applied in a stored state: pending copies go, the marks join
 * the applied list, and annotations under them are removed (the saved PDF
 * drops them too). Run on every history state, so undo and redo never bring
 * redacted content back.
 */
export function withAppliedRedactions(
	doc: PdfEditorDocumentState,
	marks: readonly PdfEditorRedaction[]
): PdfEditorDocumentState {
	if (marks.length === 0) return doc;
	const ids = new Set(marks.map((mark) => mark.id));
	const redactions = doc.redactions.filter((item) => !ids.has(item.id));
	const appliedRedactions = [...doc.appliedRedactions.filter((item) => !ids.has(item.id)), ...marks];
	const kept = doc.annotations.filter((item) => !isUnderRedaction(item, marks));
	const annotations = kept.length === doc.annotations.length ? doc.annotations : kept;
	return { ...doc, redactions, appliedRedactions, annotations };
}

const sameItems = <T>(a: readonly T[], b: readonly T[]) =>
	a === b || (a.length === b.length && a.every((item, index) => item === b[index]));

const sameIds = (a: readonly { id: string }[], b: readonly { id: string }[]) =>
	a.length === b.length && a.every((item, index) => item.id === b[index]!.id);

function sameValues(a: PdfEditorFormValues, b: PdfEditorFormValues): boolean {
	if (a === b) return true;
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/**
 * Whether two states hold the same document. Pages and annotations are
 * immutable, so they compare item by item; redaction marks by id.
 */
export function sameDocumentState(a: PdfEditorDocumentState, b: PdfEditorDocumentState): boolean {
	return (
		sameItems(a.pages, b.pages) &&
		sameItems(a.annotations, b.annotations) &&
		sameValues(a.formValues, b.formValues) &&
		a.fields === b.fields &&
		sameIds(a.redactions, b.redactions) &&
		sameIds(a.appliedRedactions, b.appliedRedactions)
	);
}
