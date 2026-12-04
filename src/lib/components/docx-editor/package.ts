// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Opens a .docx package for editing: reads word/document.xml into the editor
// model (./model.ts) and the parts the toolbar needs (styles, numbering, theme
// fonts, page size, images). The original zip stays attached so the exporter
// can patch only the parts that change. jszip (MIT) loads through a dynamic
// import(); DOMParser makes this browser-only (jsdom in tests).

import {
	A_NS,
	childElements,
	firstChild,
	parseBlocks,
	parseRunStyle,
	W_NS,
	wAttr,
	type BlockNode,
	type ParseContext,
	type RunStyle,
	type ThemeFonts
} from './model.js';

export const RELATIONSHIPS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
export const CONTENT_TYPES_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';
export const OFFICE_DOCUMENT_REL =
	'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';
export const REL_TYPE_BASE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** The parts of a JSZip instance this module and the exporter use. */
export interface ZipFile {
	async(type: 'string'): Promise<string>;
	async(type: 'base64'): Promise<string>;
	async(type: 'uint8array'): Promise<Uint8Array>;
}
export interface ZipArchive {
	file(path: string): ZipFile | null;
	file(path: string, data: string | Uint8Array, options?: Record<string, unknown>): ZipArchive;
	files: Record<string, { dir: boolean; name: string; date?: Date }>;
	generateAsync(options: { type: 'uint8array'; compression?: string }): Promise<Uint8Array>;
}

export interface Relationship {
	id: string;
	type: string;
	target: string;
	external: boolean;
}

export interface ParagraphStyleInfo {
	id: string;
	name: string;
	isDefault: boolean;
	/** Shown in Word's style gallery (w:qFormat). */
	quick: boolean;
	/** Run formatting from the style and its basedOn chain (not docDefaults). */
	runStyle: RunStyle;
	/** 1-9 for heading styles. */
	headingLevel?: number;
}

export interface DocxStyles {
	paragraphStyles: ParagraphStyleInfo[];
	byId: Map<string, ParagraphStyleInfo>;
	defaultStyleId?: string;
	/** Run defaults from w:docDefaults, theme fonts resolved. */
	defaults: RunStyle;
}

export interface NumberingInfo {
	kindOf(numId: string, ilvl: number): 'bullet' | 'number' | undefined;
	/** A w:num whose first level is a bullet, when the document has one. */
	bulletNumId?: string;
	/** A w:num whose first level is numbered, when the document has one. */
	numberNumId?: string;
}

export interface PageLayout {
	widthPx: number;
	heightPx: number;
	margins: { top: number; right: number; bottom: number; left: number };
}

/** A section's newspaper columns (w:cols), when it has more than one. */
export interface SectionColumns {
	count: number;
	/** Space between columns in CSS pixels. */
	gapPx: number;
}

/** A Word comment from the comments part. */
export interface DocxEditorComment {
	/** The w:id the body's commentRangeStart / commentReference point at. */
	id: string;
	author: string;
	initials?: string;
	/** ISO date, when present. */
	date?: string;
	/** Plain text of the comment body. */
	text: string;
	/** w14:paraId of the comment's last paragraph, which commentsExtended refers to. */
	paraId?: string;
	/** Id of the comment this one replies to (commentsExtended threading). */
	parentId?: string;
	/** True when the thread is marked done in commentsExtended. */
	resolved: boolean;
}

export interface DocxPackage {
	zip: ZipArchive;
	/** Zip path of the main document part, normally word/document.xml. */
	documentPath: string;
	/** Zip path of its relationships part. */
	relsPath: string;
	/** The main document part as read, for an unedited export. */
	documentXml: string;
	/** The parsed main document; the exporter patches a copy of it. */
	xml: XMLDocument;
	blocks: BlockNode[];
	/** The body's final w:sectPr, kept as is. */
	sectPr?: Element;
	rels: Map<string, Relationship>;
	styles: DocxStyles;
	numbering: NumberingInfo;
	theme: ThemeFonts;
	layout: PageLayout;
	/** Comments from the comments part, in file order (kept as is on export). */
	comments: DocxEditorComment[];
	/** Highest numeric w:id of an existing w:ins / w:del, for new change ids. */
	maxChangeId: number;
}

export class DocxPackageError extends Error {
	constructor(message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = 'DocxPackageError';
	}
}

function parseXml(text: string, part: string): XMLDocument {
	const xml = new DOMParser().parseFromString(text, 'application/xml');
	if (xml.getElementsByTagName('parsererror').length > 0) {
		throw new DocxPackageError(`${part} is not well-formed XML.`);
	}
	return xml;
}

async function readText(zip: ZipArchive, path: string): Promise<string | null> {
	return (await zip.file(path)?.async('string')) ?? null;
}

/** Resolves a relationship target against the folder of its source part. */
export function resolvePartPath(sourcePart: string, target: string): string {
	if (target.startsWith('/')) return target.slice(1);
	const parts = sourcePart.split('/').slice(0, -1);
	for (const segment of target.split('/')) {
		if (segment === '..') parts.pop();
		else if (segment !== '.' && segment !== '') parts.push(segment);
	}
	return parts.join('/');
}

/** The relationships part of a part: word/document.xml -> word/_rels/document.xml.rels. */
export function relsPathFor(part: string): string {
	const slash = part.lastIndexOf('/');
	return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`;
}

export function parseRelationships(xmlText: string | null): Map<string, Relationship> {
	const rels = new Map<string, Relationship>();
	if (!xmlText) return rels;
	const xml = parseXml(xmlText, 'Relationships');
	for (const element of Array.from(xml.getElementsByTagNameNS(RELATIONSHIPS_NS, 'Relationship'))) {
		const id = element.getAttribute('Id');
		if (!id) continue;
		rels.set(id, {
			id,
			type: element.getAttribute('Type') ?? '',
			target: element.getAttribute('Target') ?? '',
			external: element.getAttribute('TargetMode') === 'External'
		});
	}
	return rels;
}

const IMAGE_MIME: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	gif: 'image/gif',
	bmp: 'image/bmp',
	svg: 'image/svg+xml',
	webp: 'image/webp'
};

export function imageMimeType(path: string): string | undefined {
	return IMAGE_MIME[path.split('.').pop()?.toLowerCase() ?? ''];
}

function readTheme(xmlText: string | null): ThemeFonts {
	if (!xmlText) return {};
	const xml = parseXml(xmlText, 'Theme');
	const latin = (name: string) => {
		const font = xml.getElementsByTagNameNS(A_NS, name)[0];
		const typeface = font && firstChild(font, 'latin', A_NS)?.getAttribute('typeface');
		return typeface || undefined;
	};
	return { major: latin('majorFont'), minor: latin('minorFont') };
}

const HEADING_NAME = /^heading\s*([1-9])$/i;

function displayStyleName(name: string): string {
	return name.replace(/^heading(\s*\d)$/i, 'Heading$1').replace(/^./, (c) => c.toUpperCase());
}

export function readStyles(xmlText: string | null, theme: ThemeFonts): DocxStyles {
	const styles: DocxStyles = { paragraphStyles: [], byId: new Map(), defaults: {} };
	if (!xmlText) return styles;
	const xml = parseXml(xmlText, 'Styles');
	const root = xml.documentElement;
	const docDefaults = firstChild(root, 'docDefaults');
	const rPrDefault = firstChild(firstChild(docDefaults, 'rPrDefault'), 'rPr');
	styles.defaults = parseRunStyle(rPrDefault, theme);

	interface Raw {
		id: string;
		name: string;
		isDefault: boolean;
		quick: boolean;
		basedOn?: string;
		own: RunStyle;
		outline?: number;
	}
	const raw = new Map<string, Raw>();
	for (const element of childElements(root, 'style')) {
		if (wAttr(element, 'type') !== 'paragraph') continue;
		const id = wAttr(element, 'styleId');
		if (!id) continue;
		const outline = wAttr(firstChild(firstChild(element, 'pPr'), 'outlineLvl'), 'val');
		raw.set(id, {
			id,
			name: wAttr(firstChild(element, 'name'), 'val') ?? id,
			isDefault: ['1', 'true', 'on'].includes(wAttr(element, 'default') ?? ''),
			quick: Boolean(firstChild(element, 'qFormat')),
			basedOn: wAttr(firstChild(element, 'basedOn'), 'val') ?? undefined,
			own: parseRunStyle(firstChild(element, 'rPr'), theme),
			outline: outline !== null ? Number(outline) : undefined
		});
	}
	const resolve = (id: string, depth: number): { run: RunStyle; level?: number } => {
		const style = raw.get(id);
		if (!style) return { run: {} };
		const parent = style.basedOn && depth < 10 ? resolve(style.basedOn, depth + 1) : { run: {} };
		const named = HEADING_NAME.exec(style.name);
		const level =
			style.outline !== undefined && style.outline >= 0 && style.outline < 9
				? style.outline + 1
				: named
					? Number(named[1])
					: (parent as { level?: number }).level;
		return { run: { ...parent.run, ...style.own }, level };
	};
	for (const style of raw.values()) {
		const { run, level } = resolve(style.id, 0);
		const info: ParagraphStyleInfo = {
			id: style.id,
			name: displayStyleName(style.name),
			isDefault: style.isDefault,
			quick: style.quick,
			runStyle: run,
			...(level !== undefined ? { headingLevel: level } : {})
		};
		styles.paragraphStyles.push(info);
		styles.byId.set(style.id, info);
		if (style.isDefault && !styles.defaultStyleId) styles.defaultStyleId = style.id;
	}
	return styles;
}

export function readNumbering(xmlText: string | null): NumberingInfo {
	const kinds = new Map<string, Map<number, 'bullet' | 'number'>>();
	const info: NumberingInfo = { kindOf: (numId, ilvl) => kinds.get(numId)?.get(ilvl) };
	if (!xmlText) return info;
	const xml = parseXml(xmlText, 'Numbering');
	const root = xml.documentElement;
	const abstract = new Map<string, Map<number, 'bullet' | 'number'>>();
	for (const element of childElements(root, 'abstractNum')) {
		const levels = new Map<number, 'bullet' | 'number'>();
		for (const lvl of childElements(element, 'lvl')) {
			const format = wAttr(firstChild(lvl, 'numFmt'), 'val');
			levels.set(Number(wAttr(lvl, 'ilvl')) || 0, format === 'bullet' ? 'bullet' : 'number');
		}
		abstract.set(wAttr(element, 'abstractNumId') ?? '', levels);
	}
	for (const num of childElements(root, 'num')) {
		const numId = wAttr(num, 'numId');
		const levels = abstract.get(wAttr(firstChild(num, 'abstractNumId'), 'val') ?? '');
		if (!numId || !levels) continue;
		kinds.set(numId, levels);
		const first = levels.get(0);
		if (first === 'bullet' && !info.bulletNumId) info.bulletNumId = numId;
		if (first === 'number' && !info.numberNumId) info.numberNumId = numId;
	}
	return info;
}

const TWIPS_PER_PX = 15;

export function readLayout(sectPr: Element | undefined): PageLayout {
	const size = firstChild(sectPr, 'pgSz');
	const margin = firstChild(sectPr, 'pgMar');
	const px = (element: Element | undefined, name: string, fallback: number) => {
		const value = Number(wAttr(element, name));
		return Math.round((Number.isFinite(value) && value > 0 ? value : fallback) / TWIPS_PER_PX);
	};
	return {
		widthPx: px(size, 'w', 12240),
		heightPx: px(size, 'h', 15840),
		margins: {
			top: px(margin, 'top', 1440),
			right: px(margin, 'right', 1440),
			bottom: px(margin, 'bottom', 1440),
			left: px(margin, 'left', 1440)
		}
	};
}

/** Columns of a section, like upstream's parseToolbarSectionColumns: undefined for one column. */
export function readColumns(sectPr: Element | undefined): SectionColumns | undefined {
	const cols = firstChild(sectPr, 'cols');
	const count = Number(wAttr(cols, 'num') ?? 1);
	if (!cols || !Number.isFinite(count) || count <= 1) return undefined;
	const space = Number(wAttr(cols, 'space') ?? 720);
	return { count: Math.round(count), gapPx: Math.max(0, Math.round((Number.isFinite(space) ? space : 720) / TWIPS_PER_PX)) };
}

/**
 * Columns of the section a top-level block belongs to: a section ends at the
 * first paragraph whose w:pPr holds a w:sectPr; the last one uses the body's.
 */
export function sectionColumnsAt(
	blocks: readonly BlockNode[],
	index: number,
	bodySectPr: Element | undefined
): SectionColumns | undefined {
	for (let at = Math.max(0, index); at < blocks.length; at += 1) {
		const block = blocks[at];
		const sectPr = block.type === 'paragraph' ? firstChild(block.pPr, 'sectPr') : undefined;
		if (sectPr) return readColumns(sectPr);
	}
	return readColumns(bodySectPr);
}

export const W14_NS = 'http://schemas.microsoft.com/office/word/2010/wordml';
export const W15_NS = 'http://schemas.microsoft.com/office/word/2012/wordml';
export const COMMENTS_EXTENDED_REL = 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended';

/**
 * Reads the comments part, and from commentsExtended (keyed by the w14:paraId
 * of each comment's last paragraph) which comment replies to which and which
 * threads are done.
 */
export function readComments(xmlText: string | null, extendedText: string | null = null): DocxEditorComment[] {
	if (!xmlText) return [];
	const xml = parseXml(xmlText, 'Comments');
	const extended = new Map<string, { parent?: string; done: boolean }>();
	if (extendedText) {
		const ex = parseXml(extendedText, 'Comments extended');
		for (const entry of Array.from(ex.getElementsByTagNameNS(W15_NS, 'commentEx'))) {
			const paraId = entry.getAttributeNS(W15_NS, 'paraId');
			if (!paraId) continue;
			const done = entry.getAttributeNS(W15_NS, 'done');
			const parent = entry.getAttributeNS(W15_NS, 'paraIdParent');
			extended.set(paraId, { ...(parent ? { parent } : {}), done: done === '1' || done === 'true' });
		}
	}
	const comments = childElements(xml.documentElement, 'comment').map((element) => {
		const ps = Array.from(element.getElementsByTagNameNS(W_NS, 'p'));
		const paragraphs = ps.map((p) =>
			Array.from(p.getElementsByTagNameNS(W_NS, 't'))
				.map((t) => t.textContent ?? '')
				.join('')
		);
		const initials = wAttr(element, 'initials');
		const date = wAttr(element, 'date');
		const paraId = ps.at(-1)?.getAttributeNS(W14_NS, 'paraId') || undefined;
		return {
			id: wAttr(element, 'id') ?? '',
			author: wAttr(element, 'author') ?? '',
			...(initials ? { initials } : {}),
			...(date ? { date } : {}),
			text: paragraphs.join('\n').trim(),
			...(paraId ? { paraId } : {}),
			resolved: Boolean(paraId && extended.get(paraId)?.done)
		} as DocxEditorComment;
	});
	const idByParaId = new Map(comments.filter((c) => c.paraId).map((c) => [c.paraId!, c.id]));
	return comments.map((comment) => {
		const parent = comment.paraId ? extended.get(comment.paraId)?.parent : undefined;
		const parentId = parent ? idByParaId.get(parent) : undefined;
		return parentId ? { ...comment, parentId } : comment;
	});
}

function maxChangeId(xml: XMLDocument): number {
	let max = 0;
	for (const name of ['ins', 'del']) {
		for (const element of Array.from(xml.getElementsByTagNameNS(W_NS, name))) {
			const id = Number(wAttr(element, 'id'));
			if (Number.isFinite(id) && id > max) max = id;
		}
	}
	return max;
}

async function loadZip(bytes: ArrayBuffer | Uint8Array): Promise<ZipArchive> {
	const { default: JSZip } = await import('jszip');
	try {
		return (await JSZip.loadAsync(bytes)) as unknown as ZipArchive;
	} catch (error) {
		throw new DocxPackageError('The file is not a valid .docx package.', { cause: error });
	}
}

/** Opens a .docx for editing. Browser-only (DOMParser). */
export async function openDocxPackage(bytes: ArrayBuffer | Uint8Array): Promise<DocxPackage> {
	const zip = await loadZip(bytes);
	const packageRels = parseRelationships(await readText(zip, '_rels/.rels'));
	const main = [...packageRels.values()].find((rel) => rel.type === OFFICE_DOCUMENT_REL);
	const documentPath = main ? resolvePartPath('', main.target) : 'word/document.xml';
	const documentXml = await readText(zip, documentPath);
	if (documentXml === null) throw new DocxPackageError('The package has no main document part.');
	const xml = parseXml(documentXml, 'The main document');
	const body = firstChild(xml.documentElement, 'body');
	if (!body) throw new DocxPackageError('The main document has no body.');

	const relsPath = relsPathFor(documentPath);
	const rels = parseRelationships(await readText(zip, relsPath));
	const partOfType = (type: string) => {
		const rel = [...rels.values()].find((entry) => entry.type === `${REL_TYPE_BASE}/${type}`);
		return rel && !rel.external ? resolvePartPath(documentPath, rel.target) : null;
	};
	const readPart = async (type: string) => {
		const path = partOfType(type);
		return path ? readText(zip, path) : null;
	};
	const theme = readTheme(await readPart('theme'));
	const styles = readStyles(await readPart('styles'), theme);
	const numbering = readNumbering(await readPart('numbering'));
	const extendedRel = [...rels.values()].find((rel) => rel.type === COMMENTS_EXTENDED_REL && !rel.external);
	const comments = readComments(
		await readPart('comments'),
		extendedRel ? await readText(zip, resolvePartPath(documentPath, extendedRel.target)) : null
	);

	// Images referenced by pictures, as data: URLs for display.
	const images = new Map<string, string>();
	for (const blip of Array.from(xml.getElementsByTagNameNS(A_NS, 'blip'))) {
		const relId = blip.getAttributeNS(
			'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
			'embed'
		);
		const rel = relId ? rels.get(relId) : undefined;
		if (!relId || !rel || rel.external || images.has(relId)) continue;
		const path = resolvePartPath(documentPath, rel.target);
		const mime = imageMimeType(path);
		const data = mime ? await zip.file(path)?.async('base64') : undefined;
		images.set(relId, mime && data ? `data:${mime};base64,${data}` : '');
	}

	const context: ParseContext = {
		theme,
		relTarget: (relId) => rels.get(relId)?.target,
		imageSrc: (relId) => images.get(relId),
		listKind: (numId, ilvl) => numbering.kindOf(numId, ilvl) ?? numbering.kindOf(numId, 0)
	};
	const sectPr = childElements(body, 'sectPr').pop();
	return {
		zip,
		documentPath,
		relsPath,
		documentXml,
		xml,
		blocks: parseBlocks(body, context),
		...(sectPr ? { sectPr } : {}),
		rels,
		styles,
		numbering,
		theme,
		layout: readLayout(sectPr),
		comments,
		maxChangeId: maxChangeId(xml)
	};
}
