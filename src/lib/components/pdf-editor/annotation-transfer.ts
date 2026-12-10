// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Upstream's serializeAnnotationItems / deserializeAnnotationItems: a JSON
// file format for exportAnnotations() and importAnnotations(). Upstream's
// items carry EmbedPDF binary context as base64 `ctx`; this port's
// annotations are already JSON-safe (images are data URLs), so items hold
// only `annotation`.
import type { PdfEditorAnnotation } from './types.js';

export interface SerializedAnnotationItem {
	annotation: PdfEditorAnnotation;
}

export interface SerializedAnnotations {
	format: 'extend-ui/pdf-editor-annotations';
	version: 1;
	exportedAt: string;
	annotations: SerializedAnnotationItem[];
}

export function serializeAnnotationItems(items: PdfEditorAnnotation[]): SerializedAnnotations {
	return {
		format: 'extend-ui/pdf-editor-annotations',
		version: 1,
		exportedAt: new Date().toISOString(),
		annotations: items.map((annotation) => ({ annotation }))
	};
}

/** Accepts the export object or a bare list of its items; throws on anything else, like upstream. */
export function deserializeAnnotationItems(payload: unknown): PdfEditorAnnotation[] {
	const list = Array.isArray(payload)
		? payload
		: payload && typeof payload === 'object' && Array.isArray((payload as { annotations?: unknown }).annotations)
			? (payload as { annotations: unknown[] }).annotations
			: null;
	if (!list) throw new Error('Unrecognized annotation export.');
	return list.map((entry) => {
		const item = entry as Partial<SerializedAnnotationItem> | null;
		if (!item || typeof item !== 'object' || !item.annotation) throw new Error('Unrecognized annotation export.');
		return item.annotation;
	});
}
