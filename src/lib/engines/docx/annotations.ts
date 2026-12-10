// MIT License — Svelte 5 port of Extend UI docx-viewer engine. Upstream: extend-hq/ui (MIT).
// Comments, tracked changes and the heading outline for the DOCX viewer.
//
// Upstream reads these through @extend-ai/react-docx, which is React-only. Here
// they come from docx-preview's parsed document model: before rendering, each
// comment range, tracked change and heading gets a marker element (rendered by
// docx-preview as an empty <span id>), and after rendering the markers become
// data attributes on the elements they belong to:
//   - comment text:   <span class="docx-comment-anchor" data-docx-comment="ID ...">
//   - comment point:  <span class="docx-comment-ref" data-docx-comment-ref="ID">
//   - tracked change: <ins|del data-docx-change="change-N">
//   - heading:        <p data-docx-outline="heading-N">
// docx-preview's own comment rendering (hover popovers and a page-global CSS
// highlight whose ranges collapse once the nodes move) stays off.

/** A Word comment, with the text it is anchored to. */
export interface DocxComment {
	/** The comment's w:id from the file. */
	id: string;
	author: string;
	initials?: string;
	/** ISO date string from the file, when present. */
	date?: string;
	/** Plain text of the comment body. */
	text: string;
	/** Plain text of the commented range; empty for a point comment. */
	anchorText: string;
	/** The comment this one replies to (Word 2013+ comment threads). */
	parentId?: string;
	/** True when the comment (thread) is marked done. */
	resolved: boolean;
	/** Position in document order, shared with tracked changes. */
	order: number;
}

/** A tracked insertion or deletion. */
export interface DocxTrackedChange {
	/** Stable id within one render: "change-N". */
	id: string;
	kind: 'insertion' | 'deletion';
	author: string;
	date?: string;
	/** Plain text inserted or removed. */
	text: string;
	/** Position in document order, shared with comments. */
	order: number;
}

/** One heading of the document outline. */
export interface DocxOutlineItem {
	/** Stable id within one render: "heading-N". */
	id: string;
	/** Outline level, 1 (top) to 9. */
	level: number;
	text: string;
}

export interface DocxAnnotations {
	comments: DocxComment[];
	changes: DocxTrackedChange[];
	outline: DocxOutlineItem[];
}

export const EMPTY_DOCX_ANNOTATIONS: DocxAnnotations = Object.freeze({
	comments: [],
	changes: [],
	outline: []
}) as DocxAnnotations;

export const COMMENT_ANCHOR_CLASS = 'docx-comment-anchor';
export const COMMENT_REF_CLASS = 'docx-comment-ref';

// docx-preview's document model is untyped ("WordDocument = any"); these are
// the few fields read here.
interface ModelNode {
	type?: string;
	children?: ModelNode[];
	[key: string]: unknown;
}

interface ModelStyle {
	id?: string | null;
	name?: string | null;
	basedOn?: string | null;
	paragraphProps?: { outlineLevel?: number } | null;
}

interface ModelComment {
	id?: string;
	author?: string;
	initials?: string;
	date?: string;
	children?: ModelNode[];
}

/** The parts of docx-preview's WordDocument this module reads. */
export interface DocxModel {
	documentPart?: { body?: ModelNode } | null;
	stylesPart?: { styles?: ModelStyle[] } | null;
	commentsPart?: { path?: string; comments?: ModelComment[] } | null;
	commentsExtendedPart?: {
		comments?: { paraId?: string; paraIdParent?: string; done?: boolean }[];
	} | null;
}

/** What prepareDocxAnnotations found, waiting for the rendered DOM. */
export interface PreparedDocxAnnotations {
	comments: DocxComment[];
	changes: DocxTrackedChange[];
	outline: DocxOutlineItem[];
}

const MARKER_PREFIX = '__extend-docx-marker__';
type MarkerKind = 'cs' | 'ce' | 'cr' | 'ch' | 'h';

function markerName(kind: MarkerKind, value: string): string {
	return `${MARKER_PREFIX}${kind}:${encodeURIComponent(value)}`;
}

function marker(kind: MarkerKind, value: string): ModelNode {
	// Rendered by docx-preview's renderBookmarkStart as <span id={name}>.
	return { type: 'bookmarkStart', name: markerName(kind, value) };
}

function parseMarker(id: string): { kind: MarkerKind; value: string } | null {
	if (!id.startsWith(MARKER_PREFIX)) return null;
	const rest = id.slice(MARKER_PREFIX.length);
	const colon = rest.indexOf(':');
	if (colon < 0) return null;
	return {
		kind: rest.slice(0, colon) as MarkerKind,
		value: decodeURIComponent(rest.slice(colon + 1))
	};
}

/** Collapses whitespace runs and trims. */
function tidy(text: string): string {
	return text.replace(/\s+/g, ' ').trim();
}

/** Plain text of a model subtree; deleted text only when asked. */
function modelText(nodes: readonly ModelNode[] | undefined, deleted = false): string {
	let text = '';
	for (const node of nodes ?? []) {
		if (node.type === 'text' || (deleted && node.type === 'deletedText')) {
			text += typeof node.text === 'string' ? node.text : '';
		} else if (node.type === 'paragraph') {
			text += ` ${modelText(node.children, deleted)} `;
		} else if (node.type !== 'deleted' || deleted) {
			text += modelText(node.children, deleted);
		}
	}
	return text;
}

const HEADING_NAME = /^heading\s*([1-9])$/i;

/** Outline level (1-9) of each paragraph style, following basedOn chains. */
function styleLevels(styles: readonly ModelStyle[] | undefined): (styleId: string) => number | null {
	const byId = new Map<string, ModelStyle>();
	for (const style of styles ?? []) if (style.id) byId.set(style.id, style);
	const cache = new Map<string, number | null>();
	const resolve = (styleId: string, depth: number): number | null => {
		if (cache.has(styleId)) return cache.get(styleId) ?? null;
		const style = byId.get(styleId);
		let level: number | null = null;
		const outline = style?.paragraphProps?.outlineLevel;
		if (typeof outline === 'number') {
			level = outline >= 0 && outline < 9 ? outline + 1 : null;
		} else {
			const named = HEADING_NAME.exec(style?.name ?? '') ?? HEADING_NAME.exec(styleId);
			if (named) level = Number(named[1]);
			else if (style?.basedOn && depth < 10) level = resolve(style.basedOn, depth + 1);
		}
		cache.set(styleId, level);
		return level;
	};
	return (styleId) => resolve(styleId, 0);
}

/**
 * Walks docx-preview's parsed document, records comments, tracked changes and
 * headings, and puts a marker element where each one is anchored. Call it
 * between parseAsync and renderDocument; render with renderChanges: true so
 * deletions reach the DOM.
 */
export function prepareDocxAnnotations(model: DocxModel): PreparedDocxAnnotations {
	const body = model.documentPart?.body;
	const levelOf = styleLevels(model.stylesPart?.styles);
	const changes: DocxTrackedChange[] = [];
	const outline: DocxOutlineItem[] = [];
	const commentOrder = new Map<string, number>();
	let order = 0;

	const visit = (node: ModelNode): void => {
		const children = node.children;
		if (!Array.isArray(children)) return;
		for (let index = 0; index < children.length; index += 1) {
			const child = children[index];
			if (!child || typeof child !== 'object') continue;
			switch (child.type) {
				case 'commentRangeStart':
				case 'commentRangeEnd':
				case 'commentReference': {
					const id = String(child.id ?? '');
					const kind = child.type === 'commentRangeStart' ? 'cs' : child.type === 'commentRangeEnd' ? 'ce' : 'cr';
					if (kind !== 'ce' && !commentOrder.has(id)) commentOrder.set(id, order++);
					children[index] = marker(kind, id);
					continue;
				}
				case 'inserted':
				case 'deleted': {
					const id = `change-${changes.length}`;
					changes.push({
						id,
						kind: child.type === 'inserted' ? 'insertion' : 'deletion',
						author: tidy(String(child.author ?? '')),
						date: typeof child.date === 'string' && child.date ? child.date : undefined,
						text: tidy(modelText(child.children, true)),
						order: order++
					});
					visit(child);
					child.children = [marker('ch', id), ...(child.children ?? [])];
					continue;
				}
				case 'paragraph': {
					const direct = typeof child.outlineLevel === 'number' ? child.outlineLevel : null;
					const level =
						direct !== null
							? direct >= 0 && direct < 9
								? direct + 1
								: null
							: typeof child.styleName === 'string'
								? levelOf(child.styleName)
								: null;
					const text = level !== null ? tidy(modelText(child.children)) : '';
					visit(child);
					if (level !== null && text) {
						const id = `heading-${outline.length}`;
						outline.push({ id, level, text });
						child.children = [marker('h', id), ...(child.children ?? [])];
					}
					continue;
				}
				default:
					visit(child);
			}
		}
	};
	if (body) visit(body);

	const comments: DocxComment[] = [];
	for (const comment of model.commentsPart?.comments ?? []) {
		const id = String(comment.id ?? '');
		comments.push({
			id,
			author: tidy(comment.author ?? ''),
			initials: comment.initials || undefined,
			date: comment.date || undefined,
			text: tidy(modelText(comment.children)),
			anchorText: '',
			resolved: false,
			// Comments with no anchor in the body go last.
			order: commentOrder.get(id) ?? Number.MAX_SAFE_INTEGER
		});
	}
	comments.sort((left, right) => left.order - right.order);
	return { comments, changes, outline };
}

const W14_NS = 'http://schemas.microsoft.com/office/word/2010/wordml';
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/**
 * Fills in replies and resolved state from word/commentsExtended.xml. That
 * part keys threads by the w14:paraId of each comment's last paragraph,
 * which docx-preview does not keep, so the comments part is read again here.
 */
export function applyCommentThreads(
	comments: DocxComment[],
	model: DocxModel,
	commentsXml: string | null
): void {
	const extended = model.commentsExtendedPart?.comments;
	if (!extended?.length || !commentsXml || typeof DOMParser === 'undefined') return;
	const xml = new DOMParser().parseFromString(commentsXml, 'application/xml');
	const idByParaId = new Map<string, string>();
	for (const element of Array.from(xml.getElementsByTagNameNS(W_NS, 'comment'))) {
		const id = element.getAttributeNS(W_NS, 'id') ?? element.getAttribute('w:id');
		const paragraphs = element.getElementsByTagNameNS(W_NS, 'p');
		const last = paragraphs[paragraphs.length - 1];
		const paraId = last?.getAttributeNS(W14_NS, 'paraId') ?? last?.getAttribute('w14:paraId');
		if (id !== null && paraId) idByParaId.set(paraId, id);
	}
	const byId = new Map(comments.map((comment) => [comment.id, comment]));
	for (const entry of extended) {
		const comment = byId.get(idByParaId.get(entry.paraId ?? '') ?? '');
		if (!comment) continue;
		comment.resolved = entry.done === true;
		const parentId = idByParaId.get(entry.paraIdParent ?? '');
		if (parentId !== undefined && parentId !== comment.id) comment.parentId = parentId;
	}
}

/** Wraps every non-blank text node strictly between two marker elements. */
function wrapCommentRange(start: Element, end: Element, id: string): string {
	const doc = start.ownerDocument;
	const range = doc.createRange();
	range.setStartAfter(start);
	range.setEndBefore(end);
	const anchorText = range.collapsed ? '' : tidy(range.toString());
	if (range.collapsed) return anchorText;
	const walker = doc.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
	const texts: Text[] = [];
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		if (range.intersectsNode(node) && (node as Text).data.trim()) texts.push(node as Text);
	}
	for (const text of texts) {
		const parent = text.parentElement;
		if (parent?.classList.contains(COMMENT_ANCHOR_CLASS) && parent.childNodes.length === 1) {
			const ids = new Set((parent.dataset.docxComment ?? '').split(' ').filter(Boolean));
			ids.add(id);
			parent.dataset.docxComment = [...ids].join(' ');
			continue;
		}
		const span = doc.createElement('span');
		span.className = COMMENT_ANCHOR_CLASS;
		span.dataset.docxComment = id;
		text.parentNode?.insertBefore(span, text);
		span.appendChild(text);
	}
	return anchorText;
}

/**
 * Turns the rendered markers into data attributes (see the module comment),
 * wraps commented text, and returns the annotations whose anchors made it
 * into the DOM. Comments keep their place even without an anchor.
 */
export function applyDocxAnnotations(
	root: ParentNode,
	prepared: PreparedDocxAnnotations
): DocxAnnotations {
	const markers = new Map<string, Element>();
	for (const element of Array.from(root.querySelectorAll(`span[id^="${MARKER_PREFIX}"]`))) {
		const parsed = parseMarker(element.id);
		if (!parsed || markers.has(`${parsed.kind}:${parsed.value}`)) {
			element.remove();
			continue;
		}
		markers.set(`${parsed.kind}:${parsed.value}`, element);
	}
	const take = (kind: MarkerKind, value: string): Element | null => {
		const element = markers.get(`${kind}:${value}`) ?? null;
		markers.delete(`${kind}:${value}`);
		return element;
	};

	const outline = prepared.outline.filter((item) => {
		const element = take('h', item.id);
		const paragraph = element?.parentElement?.closest('p') ?? element?.parentElement;
		element?.remove();
		if (!paragraph) return false;
		paragraph.setAttribute('data-docx-outline', item.id);
		return true;
	});

	const changes = prepared.changes.filter((change) => {
		const element = take('ch', change.id);
		const container = element?.parentElement?.closest('ins, del');
		element?.remove();
		if (!container) return false;
		container.setAttribute('data-docx-change', change.id);
		return true;
	});

	const comments = prepared.comments.map((comment) => {
		const start = take('cs', comment.id);
		const end = take('ce', comment.id);
		const ref = take('cr', comment.id);
		let anchorText = '';
		if (start && end) anchorText = wrapCommentRange(start, end, comment.id);
		start?.remove();
		end?.remove();
		if (ref) {
			ref.removeAttribute('id');
			ref.className = COMMENT_REF_CLASS;
			ref.setAttribute('data-docx-comment-ref', comment.id);
		}
		return { ...comment, anchorText };
	});

	// Markers for comments missing from the comments part.
	for (const element of markers.values()) element.remove();
	return { comments, changes, outline };
}

/** Elements a comment is anchored to: its highlighted text, else its reference point. */
export function commentTargets(root: ParentNode, id: string): HTMLElement[] {
	const escaped = cssEscape(id);
	const anchors = Array.from(
		root.querySelectorAll<HTMLElement>(`[data-docx-comment~="${escaped}"]`)
	);
	if (anchors.length) return anchors;
	return Array.from(root.querySelectorAll<HTMLElement>(`[data-docx-comment-ref="${escaped}"]`));
}

/** Elements a tracked change rendered to. */
export function changeTargets(root: ParentNode, id: string): HTMLElement[] {
	return Array.from(root.querySelectorAll<HTMLElement>(`[data-docx-change="${cssEscape(id)}"]`));
}

function cssEscape(value: string): string {
	if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value);
	return value.replace(/["\\]/g, '\\$&');
}
