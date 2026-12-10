// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Bookmark outline and embedded attachments of a PDF.js document, in plain
// shapes for the PDF editor's Outline and Attachments panels.

/** A bookmark: where it goes (a page and top, or a web address) and its children. */
export interface PdfOutlineItem {
	title: string;
	/** 1-based page in the document, or null when the bookmark has no page. */
	pageNumber: number | null;
	/** The destination's top in PDF points (bottom-up), when it names one. */
	top: number | null;
	url: string | null;
	items: PdfOutlineItem[];
}

/** An embedded file. Read its bytes with getAttachmentContent(id). */
export interface PdfAttachment {
	id: string;
	name: string;
	description: string;
	/** Size in bytes, when PDF.js already holds the content. */
	size: number | null;
}

/** The PDF.js document calls these helpers use. */
export interface PdfDocumentInfoSource {
	getDestination(id: string): Promise<unknown[] | null>;
	getPageIndex(ref: never): Promise<number>;
	getAttachments(): Promise<Map<string, { filename: string; description?: string; content?: Uint8Array | null }> | null>;
	getAttachmentContent?(id: string): Promise<Uint8Array | null>;
	getMetadata?(): Promise<{ info: unknown }>;
}

/** The document has an Encrypt dictionary: PDF.js reports its filter, even when no password was needed. */
export async function readEncrypted(doc: PdfDocumentInfoSource): Promise<boolean> {
	const info = (await doc.getMetadata?.())?.info as { EncryptFilterName?: string | null } | undefined;
	return info?.EncryptFilterName != null;
}

export interface PdfRawOutlineItem {
	title: string;
	dest: string | unknown[] | null;
	url: string | null;
	items: PdfRawOutlineItem[];
}

async function resolveDestination(
	doc: PdfDocumentInfoSource,
	dest: PdfRawOutlineItem['dest']
): Promise<{ pageNumber: number | null; top: number | null }> {
	try {
		const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
		if (!Array.isArray(explicit) || explicit.length === 0) return { pageNumber: null, top: null };
		const [target, kind] = explicit;
		const index =
			typeof target === 'number' ? target : target && typeof target === 'object' ? await doc.getPageIndex(target as never) : null;
		const mode = (kind as { name?: string } | undefined)?.name;
		const top = mode === 'XYZ' ? explicit[3] : mode === 'FitH' || mode === 'FitBH' ? explicit[2] : null;
		return { pageNumber: index === null ? null : index + 1, top: typeof top === 'number' ? top : null };
	} catch {
		return { pageNumber: null, top: null };
	}
}

/** Resolve PDF.js outline items (named or explicit destinations) to pages. */
export async function resolveOutline(
	doc: PdfDocumentInfoSource,
	items: readonly PdfRawOutlineItem[] | null
): Promise<PdfOutlineItem[]> {
	return Promise.all(
		(items ?? []).map(async (item) => ({
			title: item.title,
			...(await resolveDestination(doc, item.dest)),
			url: item.url ?? null,
			items: await resolveOutline(doc, item.items)
		}))
	);
}

/** The document's embedded files, in name-tree order. */
export async function readAttachments(doc: PdfDocumentInfoSource): Promise<PdfAttachment[]> {
	const attachments = await doc.getAttachments();
	if (!attachments) return [];
	return [...attachments].map(([id, item]) => ({
		id,
		name: item.filename,
		description: item.description ?? '',
		size: item.content ? item.content.byteLength : null
	}));
}

/** One embedded file's bytes. */
export async function readAttachmentContent(doc: PdfDocumentInfoSource, id: string): Promise<Uint8Array> {
	const item = (await doc.getAttachments())?.get(id);
	const content = item?.content ?? (await doc.getAttachmentContent?.(id));
	if (!content) throw new Error(`PdfEngine.getAttachmentContent: no attachment ${id}.`);
	return content;
}
