// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// .docx export.
//
// exportDocxPackage (what the editor uses) patches the edited body into the
// package it was opened from: every part it does not change (styles,
// numbering, headers, footers, footnotes, comments, settings, theme, custom
// XML, media) is copied byte for byte, and inside word/document.xml untouched
// blocks are written back verbatim. Edited paragraphs keep their unknown
// properties and opaque content (see ./model.ts). It needs DOMParser and
// XMLSerializer, so it runs in the browser (jsdom in tests).
//
// blocksToDocumentXml / buildDocxParts / exportDocxBytes are the earlier
// DOM-free builder of a minimal package from plain blocks, kept for callers
// that build documents from scratch. jszip (MIT) loads through a dynamic
// import() so importing this module has no side effects.

import {
	A_NS,
	childElements,
	firstChild,
	canTrackChange,
	isPristine,
	listParagraphs,
	PIC_NS,
	R_NS,
	stripXmlIllegal,
	W_NS,
	wAttr,
	WP_NS,
	XML_NS,
	type BlockNode,
	type BorderSet,
	type BorderSide,
	type ChangeMark,
	type ImageData,
	type Inline,
	type LinkMark,
	type ParagraphNode,
	type ListProps,
	type ParagraphProps,
	type RunStyle,
	type TableCell,
	type TableNode,
	type TableRow
} from './model.js';
import { DEFAULT_HEADING_PREVIEW_RUN_STYLES, FALLBACK_PARAGRAPH_STYLES } from './formatting.js';
import {
	COMMENTS_EXTENDED_REL,
	CONTENT_TYPES_NS,
	REL_TYPE_BASE,
	RELATIONSHIPS_NS,
	resolvePartPath,
	W14_NS,
	W15_NS,
	type DocxEditorComment,
	type DocxPackage,
	type ZipArchive
} from './package.js';

/** One styled text run inside an editor block. */
export interface DocxEditorRun {
	text: string;
	bold?: boolean;
	italic?: boolean;
}

/** Block kinds the editor round-trips: paragraphs, headings, and list items. */
export type DocxEditorBlockType =
	| 'paragraph'
	| 'heading1'
	| 'heading2'
	| 'heading3'
	| 'bullet'
	| 'number';

/** One editor block: a block kind plus its styled runs. */
export interface DocxEditorBlock {
	type: DocxEditorBlockType;
	runs: DocxEditorRun[];
}

export const DOCX_MIME_TYPE =
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Escapes the five XML special characters in run text and drops characters XML 1.0 forbids. */
export function escapeXml(text: string): string {
	return stripXmlIllegal(text)
		.replace(/[\v\f]/g, '\n')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

/** Word paragraph style for a block kind, or null for the default style. */
function styleForBlock(type: DocxEditorBlockType): string | null {
	switch (type) {
		case 'heading1':
			return 'Heading1';
		case 'heading2':
			return 'Heading2';
		case 'heading3':
			return 'Heading3';
		default:
			return null;
	}
}

/** Numbering id for list blocks: 1 is the bullet list, 2 the numbered list. */
function numberingIdForBlock(type: DocxEditorBlockType): number | null {
	if (type === 'bullet') return 1;
	if (type === 'number') return 2;
	return null;
}

/** Serializes one styled run to WordprocessingML. */
function runToXml(run: DocxEditorRun): string {
	let properties = '';
	if (run.bold) properties += '<w:b/>';
	if (run.italic) properties += '<w:i/>';
	const props = properties ? `<w:rPr>${properties}</w:rPr>` : '';
	return `<w:r>${props}<w:t xml:space="preserve">${escapeXml(run.text)}</w:t></w:r>`;
}

/** Serializes one editor block to a w:p element. */
function blockToXml(block: DocxEditorBlock): string {
	let paragraphProps = '';
	const style = styleForBlock(block.type);
	if (style) paragraphProps += `<w:pStyle w:val="${style}"/>`;
	const numberingId = numberingIdForBlock(block.type);
	if (numberingId !== null) {
		paragraphProps += `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numberingId}"/></w:numPr>`;
	}
	const props = paragraphProps ? `<w:pPr>${paragraphProps}</w:pPr>` : '';
	const runs = block.runs.length > 0 ? block.runs.map(runToXml).join('') : '<w:r></w:r>';
	return `<w:p>${props}${runs}</w:p>`;
}

/**
 * Serializes editor blocks to word/document.xml. An empty block list still
 * yields a valid body with one empty paragraph so Word opens the export.
 */
export function blocksToDocumentXml(blocks: DocxEditorBlock[]): string {
	const paragraphs =
		blocks.length > 0 ? blocks.map(blockToXml).join('') : '<w:p><w:r></w:r></w:p>';
	return (
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
		'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">\n' +
		`  <w:body>${paragraphs}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body>\n` +
		'</w:document>'
	);
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/></w:style>
</w:styles>`;

const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#x2022;"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`;

const DOCUMENT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
</Relationships>`;

const CORE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>Document edited with extend-ui-svelte</dc:title>
</cp:coreProperties>`;

const APP = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>extend-ui-svelte docx-editor</Application>
</Properties>`;

/**
 * Builds every part of a minimal .docx package for the given document.xml.
 * Pure and DOM-free; the map keys are zip paths.
 */
export function buildDocxParts(documentXml: string): Record<string, string> {
	return {
		'[Content_Types].xml': CONTENT_TYPES,
		'_rels/.rels': RELS,
		'word/document.xml': documentXml,
		'word/styles.xml': STYLES,
		'word/numbering.xml': NUMBERING,
		'word/_rels/document.xml.rels': DOCUMENT_RELS,
		'docProps/core.xml': CORE,
		'docProps/app.xml': APP
	};
}

/**
 * Exports editor blocks as .docx bytes. jszip is browser-safe and loads here
 * through a dynamic import() so importing this module stays side-effect free.
 */
export async function exportDocxBytes(blocks: DocxEditorBlock[]): Promise<Uint8Array> {
	const { default: JSZip } = await import('jszip');
	const zip = new JSZip();
	const parts = buildDocxParts(blocksToDocumentXml(blocks));
	for (const [path, content] of Object.entries(parts)) {
		zip.file(path, content);
	}
	return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ---------------------------------------------------------------------------
// Plain blocks <-> HTML, for the minimal builder (the editor itself no longer
// uses these; kept for callers of the earlier API).

const BLOCK_SELECTOR = 'h1,h2,h3,h4,h5,h6,p,li,div';

function isBoldElement(element: Element): boolean {
	const tag = element.tagName.toLowerCase();
	if (tag === 'strong' || tag === 'b') return true;
	const weight = (element as HTMLElement).style?.fontWeight ?? '';
	return weight === 'bold' || (Number(weight) >= 600 && weight !== '');
}

function isItalicElement(element: Element): boolean {
	const tag = element.tagName.toLowerCase();
	if (tag === 'em' || tag === 'i') return true;
	const style = (element as HTMLElement).style?.fontStyle ?? '';
	return style === 'italic' || style === 'oblique';
}

function collectRuns(block: Element): DocxEditorRun[] {
	const runs: DocxEditorRun[] = [];
	const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const text = node.textContent ?? '';
		if (text === '') continue;
		let bold = false;
		let italic = false;
		for (let ancestor = node.parentElement; ancestor && ancestor !== block.parentElement; ancestor = ancestor.parentElement) {
			if (!bold && isBoldElement(ancestor)) bold = true;
			if (!italic && isItalicElement(ancestor)) italic = true;
			if (ancestor === block) break;
		}
		runs.push({ text, bold, italic });
	}
	return runs;
}

function blockTypeForElement(element: Element): DocxEditorBlockType {
	const tag = element.tagName.toLowerCase();
	if (tag === 'h1') return 'heading1';
	if (tag === 'h2') return 'heading2';
	if (tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') return 'heading3';
	if (tag === 'li') return element.closest('ol') ? 'number' : 'bullet';
	return 'paragraph';
}

/**
 * Extracts plain blocks from rendered HTML. Only leaf block elements become
 * blocks, so wrapper divs are never duplicated as paragraphs.
 */
export function elementToBlocks(root: HTMLElement): DocxEditorBlock[] {
	const blocks: DocxEditorBlock[] = [];
	for (const candidate of Array.from(root.querySelectorAll(BLOCK_SELECTOR))) {
		if (candidate.querySelector(BLOCK_SELECTOR)) continue;
		blocks.push({ type: blockTypeForElement(candidate), runs: collectRuns(candidate) });
	}
	return blocks;
}

function runToEditorHtml(run: DocxEditorRun): string {
	let html = escapeXml(run.text);
	if (run.italic) html = `<em>${html}</em>`;
	if (run.bold) html = `<strong>${html}</strong>`;
	return html;
}

/** Serializes plain blocks to HTML, grouping consecutive list items. */
export function blocksToEditorHtml(blocks: DocxEditorBlock[]): string {
	let html = '';
	let openList: 'ul' | 'ol' | null = null;
	const closeList = (): void => {
		if (openList) html += openList === 'ul' ? '</ul>' : '</ol>';
		openList = null;
	};
	for (const block of blocks) {
		const inner = block.runs.map(runToEditorHtml).join('');
		if (block.type === 'bullet' || block.type === 'number') {
			const list = block.type === 'bullet' ? 'ul' : 'ol';
			if (openList !== list) {
				closeList();
				html += list === 'ul' ? '<ul>' : '<ol>';
				openList = list;
			}
			html += `<li>${inner}</li>`;
			continue;
		}
		closeList();
		if (block.type === 'heading1') html += `<h1>${inner}</h1>`;
		else if (block.type === 'heading2') html += `<h2>${inner}</h2>`;
		else if (block.type === 'heading3') html += `<h3>${inner}</h3>`;
		else html += `<p>${inner}</p>`;
	}
	closeList();
	return html;
}

// ---------------------------------------------------------------------------
// Patching export

const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
const IMAGE_REL = `${REL_TYPE_BASE}/image`;
const HYPERLINK_REL = `${REL_TYPE_BASE}/hyperlink`;
const NUMBERING_REL = `${REL_TYPE_BASE}/numbering`;
const NUMBERING_CONTENT_TYPE =
	'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml';
const STYLES_REL = `${REL_TYPE_BASE}/styles`;
const STYLES_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml';

// Child order of w:pPr, w:rPr and w:tcPr (ECMA-376 Part 1, 17.3.1.26, 17.3.2.28,
// 17.4.70); new properties are inserted where Word expects them.
const PPR_ORDER = [
	'pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr',
	'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap',
	'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd',
	'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc',
	'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr',
	'sectPr', 'pPrChange'
];
const RPR_ORDER = [
	'ins', 'del', 'moveFrom', 'moveTo', 'rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps',
	'smallCaps', 'strike', 'dstrike', 'outline', 'shadow', 'emboss', 'imprint', 'noProof',
	'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs',
	'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang',
	'eastAsianLayout', 'specVanish', 'oMath', 'rPrChange'
];
const TCPR_ORDER = [
	'cnfStyle', 'tcW', 'gridSpan', 'hMerge', 'vMerge', 'tcBorders', 'shd', 'noWrap', 'tcMar',
	'textDirection', 'tcFitText', 'vAlign', 'hideMark', 'headers', 'cellIns', 'cellDel',
	'cellMerge', 'tcPrChange'
];

// Children of w:tblPr (17.4.60) and of a border container (pBdr, tblBorders, tcBorders).
const TBLPR_ORDER = [
	'tblStyle', 'tblpPr', 'tblOverlap', 'bidiVisual', 'tblStyleRowBandSize', 'tblStyleColBandSize',
	'tblW', 'jc', 'tblCellSpacing', 'tblInd', 'tblBorders', 'shd', 'tblLayout', 'tblCellMar', 'tblLook',
	'tblCaption', 'tblDescription', 'tblPrChange'
];
const BORDER_ORDER = [
	'top', 'start', 'left', 'bottom', 'end', 'right', 'insideH', 'insideV', 'tl2br', 'tr2bl', 'between', 'bar'
];

interface NewImage {
	relId: string;
	/** Zip path, e.g. word/media/image2.png. */
	path: string;
	/** Relationship target relative to the main document part. */
	target: string;
	bytes: Uint8Array;
	contentType: string;
	extension: string;
}

/** State of one export run. */
interface Writer {
	pkg: DocxPackage;
	doc: XMLDocument;
	/** w:numId for new lists, by newListKey. */
	numIds: Partial<Record<string, string>>;
	newImages: Map<string, NewImage>;
	/** Relationship ids of links made in the editor, by address. */
	newLinks: Map<string, string>;
	takenPaths: Set<string>;
	takenRelIds: Set<string>;
	nextRelNumber: number;
	nextDocPrId: number;
}

// --- XML helpers ------------------------------------------------------------

function wEl(doc: Document, name: string, attrs: Record<string, string> = {}, children: Node[] = []): Element {
	const element = doc.createElementNS(W_NS, `w:${name}`);
	for (const [key, value] of Object.entries(attrs)) element.setAttributeNS(W_NS, `w:${key}`, value);
	for (const child of children) element.appendChild(child);
	return element;
}

function setW(element: Element, name: string, value: string): void {
	element.setAttributeNS(W_NS, `w:${name}`, value);
}

function removeW(element: Element, name: string): void {
	element.removeAttributeNS(W_NS, name);
}

function copyAttributes(from: Element, to: Element): void {
	for (const attr of Array.from(from.attributes)) {
		if (attr.namespaceURI) to.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
		else to.setAttribute(attr.name, attr.value);
	}
}

/** Inserts a w: child at its schema position (before the first later sibling). */
function insertOrdered(parent: Element, child: Element, order: readonly string[]): Element {
	const rank = order.indexOf(child.localName);
	for (let node = parent.firstElementChild; node; node = node.nextElementSibling) {
		if (node.namespaceURI === W_NS && order.indexOf(node.localName) > rank) {
			parent.insertBefore(child, node);
			return child;
		}
	}
	parent.appendChild(child);
	return child;
}

function ensureChild(parent: Element, name: string, order: readonly string[]): Element {
	return firstChild(parent, name) ?? insertOrdered(parent, wEl(parent.ownerDocument, name), order);
}

function removeChildren(parent: Element, name: string): void {
	for (const child of childElements(parent, name)) child.remove();
}

function parseXmlText(text: string): XMLDocument {
	return new DOMParser().parseFromString(text, 'application/xml');
}

/** The XML declaration (and the whitespace after it) a part starts with. */
function declarationOf(text: string | null): string {
	return /^\s*<\?xml[^?]*\?>\s*/.exec(text ?? '')?.[0] ?? XML_DECLARATION;
}

function serializeXml(doc: Document, declaration: string): string {
	const xml = new XMLSerializer().serializeToString(doc);
	return xml.startsWith('<?xml') ? xml : declaration + xml;
}

// --- Paragraph and run properties --------------------------------------------

/** Which numbering definition a list without a w:numId gets: one per editor list, else one per kind. */
function newListKey(list: ListProps): string {
	return list.listKey ? `list:${list.listKey}` : list.kind;
}

function sameList(a: ParagraphProps['list'], b: ParagraphProps['list']): boolean {
	if (!a || !b) return a === b;
	return a.kind === b.kind && a.numId === b.numId && a.ilvl === b.ilvl && a.listKey === b.listKey;
}

function patchParagraphProps(writer: Writer, pPr: Element, props: ParagraphProps, base: ParagraphProps): void {
	if (props.styleId !== base.styleId) {
		if (props.styleId) setW(ensureChild(pPr, 'pStyle', PPR_ORDER), 'val', props.styleId);
		else removeChildren(pPr, 'pStyle');
	}
	if (props.align !== base.align) {
		if (props.align) setW(ensureChild(pPr, 'jc', PPR_ORDER), 'val', props.align === 'justify' ? 'both' : props.align);
		else removeChildren(pPr, 'jc');
	}
	if (!sameList(props.list, base.list)) {
		removeChildren(pPr, 'numPr');
		const numId = props.list && (props.list.numId ?? writer.numIds[newListKey(props.list)]);
		if (props.list && numId) {
			const doc = pPr.ownerDocument;
			insertOrdered(
				pPr,
				wEl(doc, 'numPr', {}, [wEl(doc, 'ilvl', { val: String(props.list.ilvl) }), wEl(doc, 'numId', { val: numId })]),
				PPR_ORDER
			);
		}
	}
	patchBorders(pPr, 'pBdr', PPR_ORDER, props.borders, base.borders, false);
	if (props.lineSpacing !== base.lineSpacing) {
		if (props.lineSpacing) {
			const spacing = ensureChild(pPr, 'spacing', PPR_ORDER);
			setW(spacing, 'line', String(Math.round(props.lineSpacing * 240)));
			setW(spacing, 'lineRule', 'auto');
		} else {
			const spacing = firstChild(pPr, 'spacing');
			if (spacing) {
				removeW(spacing, 'line');
				removeW(spacing, 'lineRule');
				if (spacing.attributes.length === 0) spacing.remove();
			}
		}
	}
}

function sameBorders(a: BorderSet | undefined, b: BorderSet | undefined): boolean {
	const sides = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]) as Set<BorderSide>;
	return [...sides].every((side) => a?.[side] === b?.[side]);
}

/**
 * Rewrites the sides of a w:pBdr / w:tblBorders / w:tcBorders that differ
 * from `base`. A new line is single, 1/2 pt, automatic color. A removed side
 * is written as w:val="nil" when `explicitNone` (so a table style's border
 * does not show through), otherwise its element is dropped.
 */
function patchBorders(
	parent: Element,
	name: string,
	order: readonly string[],
	borders: BorderSet | undefined,
	base: BorderSet | undefined,
	explicitNone: boolean
): void {
	if (sameBorders(borders, base)) return;
	const doc = parent.ownerDocument;
	let container = firstChild(parent, name);
	for (const [side, value] of Object.entries(borders ?? {}) as [BorderSide, boolean][]) {
		if (value === base?.[side]) continue;
		const names = side === 'left' ? ['left', 'start'] : side === 'right' ? ['right', 'end'] : [side];
		let element = container ? names.map((n) => firstChild(container, n)).find(Boolean) : undefined;
		if (!value && !explicitNone) {
			element?.remove();
			continue;
		}
		container ??= insertOrdered(parent, wEl(doc, name), order);
		element ??= insertOrdered(container, wEl(doc, side), BORDER_ORDER);
		if (value) {
			const current = wAttr(element, 'val');
			if (!current || current === 'none' || current === 'nil') setW(element, 'val', 'single');
			if (wAttr(element, 'sz') === null) setW(element, 'sz', '4');
			if (wAttr(element, 'space') === null) setW(element, 'space', name === 'pBdr' ? '1' : '0');
			if (wAttr(element, 'color') === null) setW(element, 'color', 'auto');
		} else {
			for (const attr of Array.from(element.attributes)) element.removeAttributeNode(attr);
			setW(element, 'val', 'nil');
		}
	}
	if (container && !container.firstElementChild) container.remove();
}

function setFlag(rPr: Element, name: string, value: boolean | undefined): void {
	if (value === undefined) {
		removeChildren(rPr, name);
		return;
	}
	const element = ensureChild(rPr, name, RPR_ORDER);
	if (value) removeW(element, 'val');
	else setW(element, 'val', '0');
}

function setValue(rPr: Element, name: string, value: string | undefined): Element | undefined {
	if (value === undefined) {
		removeChildren(rPr, name);
		return undefined;
	}
	const element = ensureChild(rPr, name, RPR_ORDER);
	setW(element, 'val', value);
	return element;
}

/** Rewrites only the run properties whose value differs from `base`. */
function patchRunStyle(rPr: Element, style: RunStyle, base: RunStyle): void {
	if (style.bold !== base.bold) setFlag(rPr, 'b', style.bold);
	if (style.italic !== base.italic) setFlag(rPr, 'i', style.italic);
	if (style.strike !== base.strike) setFlag(rPr, 'strike', style.strike);
	if (style.underline !== base.underline) {
		if (style.underline === undefined) removeChildren(rPr, 'u');
		else {
			const u = ensureChild(rPr, 'u', RPR_ORDER);
			const current = wAttr(u, 'val');
			if (!style.underline) setW(u, 'val', 'none');
			else if (!current || current === 'none') setW(u, 'val', 'single');
		}
	}
	if (style.verticalAlign !== base.verticalAlign) setValue(rPr, 'vertAlign', style.verticalAlign);
	if (style.fontFamily !== base.fontFamily) {
		const fonts = firstChild(rPr, 'rFonts');
		for (const name of ['asciiTheme', 'hAnsiTheme', 'cstheme']) if (fonts) removeW(fonts, name);
		if (style.fontFamily) {
			const element = fonts ?? ensureChild(rPr, 'rFonts', RPR_ORDER);
			for (const name of ['ascii', 'hAnsi', 'cs']) setW(element, name, style.fontFamily);
		} else if (fonts) {
			for (const name of ['ascii', 'hAnsi', 'cs']) removeW(fonts, name);
			if (fonts.attributes.length === 0) fonts.remove();
		}
	}
	if (style.fontSizePt !== base.fontSizePt) {
		const halfPoints = style.fontSizePt === undefined ? undefined : String(Math.round(style.fontSizePt * 2));
		setValue(rPr, 'sz', halfPoints);
		setValue(rPr, 'szCs', halfPoints);
	}
	if (style.color !== base.color) {
		const color = setValue(rPr, 'color', style.color?.replace('#', '').toUpperCase());
		for (const name of ['themeColor', 'themeTint', 'themeShade']) if (color) removeW(color, name);
	}
	if (style.highlight !== base.highlight) setValue(rPr, 'highlight', style.highlight);
}

function runProperties(writer: Writer, inline: Inline): Element | null {
	const rPr = inline.rPr
		? (writer.doc.importNode(inline.rPr, true) as Element)
		: wEl(writer.doc, 'rPr');
	patchRunStyle(rPr, inline.style, inline.baseStyle ?? {});
	return rPr.firstElementChild || rPr.attributes.length > 0 ? rPr : null;
}

// --- Inline content ----------------------------------------------------------

const SPECIAL_CHARS: Record<string, string> = {
	'\t': 'tab',
	'\n': 'br',
	'\v': 'br',
	'‑': 'noBreakHyphen',
	'­': 'softHyphen'
};

function appendText(doc: Document, run: Element, text: string, deleted: boolean): void {
	for (const piece of stripXmlIllegal(text).split(/([\t\n\v\f‑­])/)) {
		if (!piece) continue;
		if (piece === '\f') {
			run.appendChild(wEl(doc, 'br', { type: 'page' }));
			continue;
		}
		const special = SPECIAL_CHARS[piece];
		if (special) {
			run.appendChild(wEl(doc, special));
			continue;
		}
		const t = wEl(doc, deleted ? 'delText' : 't');
		if (/^\s|\s$/.test(piece)) t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
		t.textContent = piece;
		run.appendChild(t);
	}
}

function patchExtent(drawing: Element, image: ImageData): void {
	const cx = String(image.widthEmu);
	const cy = String(image.heightEmu);
	const extent = drawing.getElementsByTagNameNS(WP_NS, 'extent')[0];
	if (!extent || (extent.getAttribute('cx') === cx && extent.getAttribute('cy') === cy)) return;
	extent.setAttribute('cx', cx);
	extent.setAttribute('cy', cy);
	for (const ext of Array.from(drawing.getElementsByTagNameNS(A_NS, 'ext'))) {
		if (ext.parentElement?.localName === 'xfrm') {
			ext.setAttribute('cx', cx);
			ext.setAttribute('cy', cy);
			break;
		}
	}
}

function allocateRelId(writer: Writer): string {
	let id: string;
	do id = `rId${writer.nextRelNumber++}`;
	while (writer.takenRelIds.has(id));
	writer.takenRelIds.add(id);
	return id;
}

function documentFolder(pkg: DocxPackage): string {
	return pkg.documentPath.slice(0, pkg.documentPath.lastIndexOf('/') + 1);
}

/** Relationship and media part for an image inserted in the editor (one per image). */
function registerImage(writer: Writer, image: ImageData): NewImage | null {
	const existing = writer.newImages.get(image.key);
	if (existing) return existing;
	if (!image.bytes) return null;
	const extension = (image.extension ?? image.contentType?.split('/')[1] ?? 'png').toLowerCase().replace('+xml', '');
	const folder = documentFolder(writer.pkg);
	let index = 1;
	while (writer.takenPaths.has(`${folder}media/image${index}.${extension}`)) index += 1;
	const target = `media/image${index}.${extension}`;
	const entry: NewImage = {
		relId: allocateRelId(writer),
		path: `${folder}${target}`,
		target,
		bytes: image.bytes,
		contentType: image.contentType ?? `image/${extension}`,
		extension
	};
	writer.takenPaths.add(entry.path);
	writer.newImages.set(image.key, entry);
	return entry;
}

function newDrawing(writer: Writer, image: ImageData, relId: string): Element {
	const id = writer.nextDocPrId++;
	const name = escapeXml(image.name || `Picture ${id}`);
	const description = image.description ? ` descr="${escapeXml(image.description)}"` : '';
	const cx = Math.round(image.widthEmu);
	const cy = Math.round(image.heightEmu);
	const xml =
		`<w:drawing xmlns:w="${W_NS}" xmlns:wp="${WP_NS}" xmlns:a="${A_NS}" xmlns:pic="${PIC_NS}" xmlns:r="${R_NS}">` +
		`<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
		`<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="${name}"${description}/>` +
		`<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
		`<a:graphic><a:graphicData uri="${PIC_NS}"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="${name}"/>` +
		`<pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/>` +
		`</a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/>` +
		`</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData>` +
		`</a:graphic></wp:inline></w:drawing>`;
	return writer.doc.importNode(parseXmlText(xml).documentElement, true) as Element;
}

function writeRun(writer: Writer, inline: Exclude<Inline, { type: 'opaque'; level: 'paragraph' }>): Element | null {
	const { doc } = writer;
	const run = wEl(doc, 'r');
	const rPr = runProperties(writer, inline);
	if (rPr) run.appendChild(rPr);
	if (inline.type === 'text') {
		appendText(doc, run, inline.text, inline.change?.kind === 'deletion');
	} else if (inline.type === 'image') {
		const { image } = inline;
		if (image.drawing) {
			const drawing = doc.importNode(image.drawing, true) as Element;
			patchExtent(drawing, image);
			run.appendChild(drawing);
		} else {
			const entry = registerImage(writer, image);
			if (!entry) return null;
			run.appendChild(newDrawing(writer, image, entry.relId));
		}
	} else {
		run.appendChild(doc.importNode(inline.element, true));
	}
	return run;
}

function changeElement(doc: Document, change: ChangeMark): Element {
	return wEl(doc, change.kind === 'insertion' ? 'ins' : 'del', {
		id: change.id,
		author: change.author,
		...(change.date ? { date: change.date } : {})
	});
}

/** The w:hyperlink for a link: the original one, or a new one with an external relationship. */
function linkElement(writer: Writer, link: LinkMark): Element {
	if (link.element) return writer.doc.importNode(link.element, false) as Element;
	const element = wEl(writer.doc, 'hyperlink', { history: '1' });
	if (link.href) {
		let relId = writer.newLinks.get(link.href);
		if (!relId) {
			relId = allocateRelId(writer);
			writer.newLinks.set(link.href, relId);
		}
		// Declared on the root so the serializer writes r:id rather than an invented prefix.
		const root = writer.doc.documentElement;
		if (!root.hasAttribute('xmlns:r')) root.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:r', R_NS);
		element.setAttributeNS(R_NS, 'r:id', relId);
	}
	if (link.anchor) setW(element, 'anchor', link.anchor);
	return element;
}

/** Writes inlines, regrouping runs into w:hyperlink > w:ins|w:del > w:r. */
function writeInlines(writer: Writer, paragraph: Element, inlines: readonly Inline[]): void {
	const { doc } = writer;
	let linkKey: string | undefined;
	let link: Element | null = null;
	let changeKey: string | undefined;
	let change: Element | null = null;
	for (const inline of inlines) {
		if (inline.link?.key !== linkKey) {
			linkKey = inline.link?.key;
			changeKey = undefined;
			change = null;
			link = inline.link ? linkElement(writer, inline.link) : null;
			if (link) paragraph.appendChild(link);
		}
		// w:ins and w:del hold run content only: paragraph-level fields and the like stay outside.
		const tracked = inline.change && canTrackChange(inline) ? inline.change : undefined;
		const key = tracked ? `${tracked.kind}:${tracked.id}:${tracked.author}` : undefined;
		if (key !== changeKey) {
			changeKey = key;
			change = tracked ? changeElement(doc, tracked) : null;
			if (change) (link ?? paragraph).appendChild(change);
		}
		const container = change ?? link ?? paragraph;
		if (inline.type === 'opaque' && inline.level === 'paragraph') {
			container.appendChild(doc.importNode(inline.element, true));
		} else {
			const run = writeRun(writer, inline as Exclude<Inline, { type: 'opaque'; level: 'paragraph' }>);
			if (run) container.appendChild(run);
		}
	}
}

// --- Blocks ------------------------------------------------------------------

/** Writes a tracked paragraph mark as w:pPr/w:rPr/w:ins or w:del, replacing the one read from the file. */
function syncParagraphMark(doc: Document, pPr: Element, mark: ChangeMark | undefined): void {
	const rPr = firstChild(pPr, 'rPr');
	if (rPr) {
		removeChildren(rPr, 'ins');
		removeChildren(rPr, 'del');
		if (!mark && !rPr.firstElementChild && rPr.attributes.length === 0) rPr.remove();
	}
	if (mark) insertOrdered(ensureChild(pPr, 'rPr', PPR_ORDER), changeElement(doc, mark), RPR_ORDER);
}

function writeParagraph(writer: Writer, paragraph: ParagraphNode): Element {
	const { doc } = writer;
	const p = wEl(doc, 'p');
	if (paragraph.source) copyAttributes(paragraph.source, p);
	const pPr = paragraph.pPr ? (doc.importNode(paragraph.pPr, true) as Element) : wEl(doc, 'pPr');
	patchParagraphProps(writer, pPr, paragraph.props, paragraph.baseProps ?? {});
	syncParagraphMark(doc, pPr, paragraph.mark);
	if (pPr.firstElementChild || pPr.attributes.length > 0) p.appendChild(pPr);
	writeInlines(writer, p, paragraph.inlines);
	return p;
}

function defaultTableProperties(doc: Document): Element {
	const border = (side: string) => wEl(doc, side, { val: 'single', sz: '4', space: '0', color: 'auto' });
	return wEl(doc, 'tblPr', {}, [
		wEl(doc, 'tblW', { w: '0', type: 'auto' }),
		wEl(doc, 'tblBorders', {}, ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border)),
		wEl(doc, 'tblLook', {
			val: '04A0',
			firstRow: '1',
			lastRow: '0',
			firstColumn: '1',
			lastColumn: '0',
			noHBand: '0',
			noVBand: '1'
		})
	]);
}

function writeCell(writer: Writer, grid: readonly number[], cell: TableCell, column: number, gridChanged: boolean): Element {
	const { doc } = writer;
	const tc = wEl(doc, 'tc');
	if (cell.source) copyAttributes(cell.source, tc);
	const tcPr = cell.tcPr ? (doc.importNode(cell.tcPr, true) as Element) : wEl(doc, 'tcPr');
	const width = grid.slice(column, column + cell.gridSpan).reduce((sum, value) => sum + value, 0);
	const tcW = firstChild(tcPr, 'tcW');
	// A text edit keeps the cell's own width; a new grid or span sets it from the grid.
	const loadedSpan = Number(wAttr(firstChild(cell.tcPr, 'gridSpan'), 'val')) || 1;
	const resized = !tcW || gridChanged || loadedSpan !== cell.gridSpan;
	if (width > 0 && resized && (!tcW || (wAttr(tcW, 'type') ?? 'dxa') === 'dxa')) {
		const element = tcW ?? ensureChild(tcPr, 'tcW', TCPR_ORDER);
		setW(element, 'w', String(width));
		setW(element, 'type', 'dxa');
	}
	if (cell.gridSpan > 1) setW(ensureChild(tcPr, 'gridSpan', TCPR_ORDER), 'val', String(cell.gridSpan));
	else removeChildren(tcPr, 'gridSpan');
	removeChildren(tcPr, 'vMerge');
	if (cell.vMerge) {
		const merge = insertOrdered(tcPr, wEl(doc, 'vMerge'), TCPR_ORDER);
		if (cell.vMerge === 'restart') setW(merge, 'val', 'restart');
	}
	patchBorders(tcPr, 'tcBorders', TCPR_ORDER, cell.borders, cell.baseBorders, false);
	tc.appendChild(tcPr);
	for (const block of cell.blocks) tc.appendChild(writeBlock(writer, block));
	// A cell must end with a paragraph.
	if (cell.blocks[cell.blocks.length - 1]?.type !== 'paragraph') tc.appendChild(wEl(doc, 'p'));
	return tc;
}

function writeRow(writer: Writer, grid: readonly number[], row: TableRow, gridChanged: boolean): Element {
	const { doc } = writer;
	const tr = wEl(doc, 'tr');
	if (row.source) copyAttributes(row.source, tr);
	if (row.tblPrEx) tr.appendChild(doc.importNode(row.tblPrEx, true));
	if (row.trPr) tr.appendChild(doc.importNode(row.trPr, true));
	let column = Number(wAttr(firstChild(row.trPr, 'gridBefore'), 'val')) || 0;
	for (const cell of row.cells) {
		tr.appendChild(
			isPristine(cell) && cell.source
				? doc.importNode(cell.source, true)
				: writeCell(writer, grid, cell, column, gridChanged)
		);
		column += cell.gridSpan;
	}
	return tr;
}

function writeTable(writer: Writer, table: TableNode): Element {
	const { doc } = writer;
	const tbl = wEl(doc, 'tbl');
	if (table.source) copyAttributes(table.source, tbl);
	const tblPr = table.tblPr ? (doc.importNode(table.tblPr, true) as Element) : defaultTableProperties(doc);
	patchBorders(tblPr, 'tblBorders', TBLPR_ORDER, table.borders, table.baseBorders, true);
	tbl.appendChild(tblPr);
	const originalGrid = table.source ? firstChild(table.source, 'tblGrid') : undefined;
	const originalWidths = originalGrid ? childElements(originalGrid, 'gridCol').map((col) => Number(wAttr(col, 'w')) || 0) : [];
	const gridChanged = !originalGrid || originalWidths.join() !== table.grid.join();
	if (originalGrid && !gridChanged) {
		tbl.appendChild(doc.importNode(originalGrid, true));
	} else {
		tbl.appendChild(wEl(doc, 'tblGrid', {}, table.grid.map((width) => wEl(doc, 'gridCol', { w: String(width) }))));
	}
	for (const row of table.rows) {
		tbl.appendChild(isPristine(row) && row.source ? doc.importNode(row.source, true) : writeRow(writer, table.grid, row, gridChanged));
	}
	return tbl;
}

function writeBlock(writer: Writer, block: BlockNode): Node {
	const { doc } = writer;
	if (block.type === 'opaque') return doc.importNode(block.element, true);
	if (isPristine(block) && block.source) return doc.importNode(block.source, true);
	return block.type === 'paragraph' ? writeParagraph(writer, block) : writeTable(writer, block);
}

// --- Package parts -------------------------------------------------------------

async function readPart(zip: ZipArchive, path: string): Promise<string | null> {
	return (await zip.file(path)?.async('string')) ?? null;
}

function maxNumericAttr(elements: Element[], name: string): number {
	let max = 0;
	for (const element of elements) {
		const value = Number(wAttr(element, name));
		if (Number.isFinite(value) && value > max) max = value;
	}
	return max;
}

function numberingLevel(doc: Document, kind: 'bullet' | 'number', level: number): Element {
	const bullets = ['•', '◦', '▪'];
	const formats = ['decimal', 'lowerLetter', 'lowerRoman'];
	return wEl(doc, 'lvl', { ilvl: String(level) }, [
		wEl(doc, 'start', { val: '1' }),
		wEl(doc, 'numFmt', { val: kind === 'bullet' ? 'bullet' : formats[level % 3] }),
		wEl(doc, 'lvlText', { val: kind === 'bullet' ? bullets[level % 3] : `%${level + 1}.` }),
		wEl(doc, 'lvlJc', { val: 'left' }),
		wEl(doc, 'pPr', {}, [wEl(doc, 'ind', { left: String(720 * (level + 1)), hanging: '360' })])
	]);
}

/** Adds an abstractNum + num for a list kind; returns the new w:numId. */
function addNumberingDefinition(numbering: XMLDocument, kind: 'bullet' | 'number'): string {
	const root = numbering.documentElement;
	const nums = childElements(root, 'num');
	const abstractId = String(maxNumericAttr(childElements(root, 'abstractNum'), 'abstractNumId') + 1);
	const numId = String(maxNumericAttr(nums, 'numId') + 1);
	const abstract = wEl(numbering, 'abstractNum', { abstractNumId: abstractId }, [
		wEl(numbering, 'multiLevelType', { val: 'hybridMultilevel' }),
		...Array.from({ length: 9 }, (_, level) => numberingLevel(numbering, kind, level))
	]);
	const before = nums[0] ?? firstChild(root, 'numIdMacAtCleanup');
	root.insertBefore(abstract, before ?? null);
	const num = wEl(numbering, 'num', { numId }, [wEl(numbering, 'abstractNumId', { val: abstractId })]);
	root.insertBefore(num, firstChild(root, 'numIdMacAtCleanup') ?? null);
	return numId;
}

interface PartEdits {
	parts: Map<string, string | Uint8Array>;
	relationships: { id: string; type: string; target: string; external?: boolean }[];
	overrides: { partName: string; contentType: string }[];
	defaults: { extension: string; contentType: string }[];
}

/** Creates numbering definitions for lists that do not have a w:numId yet. */
async function prepareNumbering(writer: Writer, blocks: readonly BlockNode[], edits: PartEdits): Promise<void> {
	// One definition (abstractNum and num) per new list, so each counts from 1.
	const lists = new Map<string, 'bullet' | 'number'>();
	for (const ref of listParagraphs(blocks)) {
		const list = ref.paragraph.props.list;
		if (list && !list.numId) lists.set(newListKey(list), list.kind);
	}
	if (lists.size === 0) return;
	const { pkg } = writer;
	const rel = [...pkg.rels.values()].find((entry) => entry.type === NUMBERING_REL && !entry.external);
	// An unreferenced numbering.xml is not the document's: add a new part instead.
	const path = rel ? resolvePartPath(pkg.documentPath, rel.target) : freePartPath(writer, 'numbering', 'xml');
	const text = rel ? await readPart(pkg.zip, path) : null;
	const numbering = parseXmlText(text ?? `<w:numbering xmlns:w="${W_NS}"/>`);
	for (const [key, kind] of lists) writer.numIds[key] = addNumberingDefinition(numbering, kind);
	edits.parts.set(path, serializeXml(numbering, declarationOf(text)));
	if (!rel) {
		const target = path.slice(documentFolder(pkg).length);
		edits.relationships.push({ id: allocateRelId(writer), type: NUMBERING_REL, target });
	}
	if (text === null) edits.overrides.push({ partName: `/${path}`, contentType: NUMBERING_CONTENT_TYPE });
}

/** Word's built-in look for a heading style the document does not define. */
function headingStyle(doc: Document, level: number, baseId: string): Element {
	const rPr = wEl(doc, 'rPr');
	patchRunStyle(rPr, DEFAULT_HEADING_PREVIEW_RUN_STYLES[level] ?? DEFAULT_HEADING_PREVIEW_RUN_STYLES[1], {});
	return wEl(doc, 'style', { type: 'paragraph', styleId: `Heading${level}` }, [
		wEl(doc, 'name', { val: `heading ${level}` }),
		wEl(doc, 'basedOn', { val: baseId }),
		wEl(doc, 'next', { val: baseId }),
		wEl(doc, 'uiPriority', { val: '9' }),
		wEl(doc, 'qFormat'),
		wEl(doc, 'pPr', {}, [
			wEl(doc, 'keepNext'),
			wEl(doc, 'spacing', { before: level === 1 ? '240' : '40', after: '0' }),
			wEl(doc, 'outlineLvl', { val: String(level - 1) })
		]),
		rPr
	]);
}

/**
 * Defines the toolbar's fallback headings (Heading 1-3) in styles.xml when a
 * paragraph uses one the document lacks; otherwise Word would show it as body
 * text. The document's own styles are never changed.
 */
async function prepareStyles(writer: Writer, blocks: readonly BlockNode[], edits: PartEdits): Promise<void> {
	const { pkg } = writer;
	const missing = new Set<number>();
	for (const ref of listParagraphs(blocks)) {
		const id = ref.paragraph.props.styleId;
		if (!id || pkg.styles.byId.has(id)) continue;
		const level = FALLBACK_PARAGRAPH_STYLES.find((option) => option.id === id)?.headingLevel;
		if (level) missing.add(level);
	}
	if (missing.size === 0) return;
	const rel = [...pkg.rels.values()].find((entry) => entry.type === STYLES_REL && !entry.external);
	// Without a relationship, a word/styles.xml in the zip is not the document's
	// (Word ignores it): leave it alone and add a new part next to it.
	const path = rel ? resolvePartPath(pkg.documentPath, rel.target) : freePartPath(writer, 'styles', 'xml');
	const text = rel ? await readPart(pkg.zip, path) : null;
	const styles = parseXmlText(text ?? `<w:styles xmlns:w="${W_NS}"/>`);
	const root = styles.documentElement;
	const baseId = pkg.styles.defaultStyleId ?? 'Normal';
	if (!pkg.styles.byId.has(baseId)) {
		root.appendChild(
			wEl(styles, 'style', { type: 'paragraph', default: '1', styleId: baseId }, [
				wEl(styles, 'name', { val: 'Normal' }),
				wEl(styles, 'qFormat')
			])
		);
	}
	for (const level of [...missing].sort()) root.appendChild(headingStyle(styles, level, baseId));
	edits.parts.set(path, serializeXml(styles, declarationOf(text)));
	if (!rel) {
		const target = path.slice(documentFolder(pkg).length);
		edits.relationships.push({ id: allocateRelId(writer), type: STYLES_REL, target });
	}
	if (text === null) edits.overrides.push({ partName: `/${path}`, contentType: STYLES_CONTENT_TYPE });
}

/** word/<name>.<ext>, or word/<name>N.<ext> when that path is taken. */
function freePartPath(writer: Writer, name: string, extension: string): string {
	const folder = documentFolder(writer.pkg);
	let path = `${folder}${name}.${extension}`;
	for (let n = 1; writer.takenPaths.has(path); n += 1) path = `${folder}${name}${n}.${extension}`;
	writer.takenPaths.add(path);
	return path;
}

async function writeRelationships(writer: Writer, edits: PartEdits): Promise<void> {
	if (edits.relationships.length === 0) return;
	const { pkg } = writer;
	const text = await readPart(pkg.zip, pkg.relsPath);
	const rels = parseXmlText(text ?? `<Relationships xmlns="${RELATIONSHIPS_NS}"/>`);
	for (const rel of edits.relationships) {
		const element = rels.createElementNS(RELATIONSHIPS_NS, 'Relationship');
		element.setAttribute('Id', rel.id);
		element.setAttribute('Type', rel.type);
		element.setAttribute('Target', rel.target);
		if (rel.external) element.setAttribute('TargetMode', 'External');
		rels.documentElement.appendChild(element);
	}
	edits.parts.set(pkg.relsPath, serializeXml(rels, declarationOf(text)));
}

async function writeContentTypes(writer: Writer, edits: PartEdits): Promise<void> {
	if (edits.defaults.length === 0 && edits.overrides.length === 0) return;
	const path = '[Content_Types].xml';
	const text = await readPart(writer.pkg.zip, path);
	const types = parseXmlText(text ?? `<Types xmlns="${CONTENT_TYPES_NS}"/>`);
	const root = types.documentElement;
	const children = Array.from(root.children);
	const known = new Set(
		children
			.filter((child) => child.localName === 'Default')
			.map((child) => child.getAttribute('Extension')?.toLowerCase())
	);
	const lastDefault = children.filter((child) => child.localName === 'Default').pop();
	let anchor: Element | null = lastDefault ? lastDefault.nextElementSibling : root.firstElementChild;
	for (const entry of edits.defaults) {
		if (known.has(entry.extension)) continue;
		known.add(entry.extension);
		const element = types.createElementNS(CONTENT_TYPES_NS, 'Default');
		element.setAttribute('Extension', entry.extension);
		element.setAttribute('ContentType', entry.contentType);
		root.insertBefore(element, anchor);
		anchor = element.nextElementSibling;
	}
	for (const entry of edits.overrides) {
		const element = types.createElementNS(CONTENT_TYPES_NS, 'Override');
		element.setAttribute('PartName', entry.partName);
		element.setAttribute('ContentType', entry.contentType);
		root.appendChild(element);
	}
	edits.parts.set(path, serializeXml(types, declarationOf(text)));
}

// --- Comments ----------------------------------------------------------------

const COMMENTS_REL = `${REL_TYPE_BASE}/comments`;
const COMMENTS_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml';
const COMMENTS_EXTENDED_CONTENT_TYPE =
	'application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml';
const XMLNS_NS = 'http://www.w3.org/2000/xmlns/';

interface CommentChanges {
	added: DocxEditorComment[];
	/** Comments from the package whose resolved state changed. */
	resolved: DocxEditorComment[];
}

function commentChanges(pkg: DocxPackage, comments: readonly DocxEditorComment[]): CommentChanges | null {
	const original = new Map(pkg.comments.map((comment) => [comment.id, comment]));
	const added = comments.filter((comment) => !original.has(comment.id));
	const resolved = comments.filter((comment) => {
		const before = original.get(comment.id);
		return before !== undefined && before.resolved !== comment.resolved;
	});
	return added.length || resolved.length ? { added, resolved } : null;
}

/** The part a relationship of `type` points at, or a free word/<name>.xml with its new relationship. */
async function commentPart(
	writer: Writer,
	edits: PartEdits,
	type: string,
	name: string,
	contentType: string,
	emptyXml: string
): Promise<{ xml: XMLDocument; save: () => void }> {
	const { pkg } = writer;
	const rel = [...pkg.rels.values()].find((entry) => entry.type === type && !entry.external);
	const path = rel ? resolvePartPath(pkg.documentPath, rel.target) : freePartPath(writer, name, 'xml');
	const text = rel ? await readPart(pkg.zip, path) : null;
	const xml = parseXmlText(text ?? emptyXml);
	return {
		xml,
		save: () => {
			edits.parts.set(path, serializeXml(xml, declarationOf(text)));
			if (!rel) edits.relationships.push({ id: allocateRelId(writer), type, target: path.slice(documentFolder(pkg).length) });
			if (text === null) edits.overrides.push({ partName: `/${path}`, contentType });
		}
	};
}

/**
 * Writes new comments into the comments part and resolved state into
 * commentsExtended (w15:commentEx w15:done, keyed by the w14:paraId of the
 * comment's last paragraph), as Word and upstream do. Comments already in the
 * package keep their XML; one that is resolved without a paragraph id gets one.
 */
async function writeComments(writer: Writer, changes: CommentChanges, edits: PartEdits): Promise<void> {
	const comments = await commentPart(
		writer,
		edits,
		COMMENTS_REL,
		'comments',
		COMMENTS_CONTENT_TYPE,
		`<w:comments xmlns:w="${W_NS}" xmlns:w14="${W14_NS}"/>`
	);
	const doc = comments.xml;
	const root = doc.documentElement;
	const taken = new Set(
		[doc, writer.pkg.xml].flatMap((part) =>
			Array.from(part.getElementsByTagNameNS(W_NS, 'p')).map((p) => p.getAttributeNS(W14_NS, 'paraId') ?? '')
		)
	);
	let counter = 1;
	const nextParaId = () => {
		let id = '';
		do id = (counter++).toString(16).toUpperCase().padStart(8, '0');
		while (taken.has(id));
		taken.add(id);
		return id;
	};
	const declareW14 = () => {
		if (!root.hasAttribute('xmlns:w14')) root.setAttributeNS(XMLNS_NS, 'xmlns:w14', W14_NS);
	};
	const paragraph = (text: string, first: boolean) => {
		const p = wEl(doc, 'p');
		p.setAttributeNS(W14_NS, 'w14:paraId', nextParaId());
		p.setAttributeNS(W14_NS, 'w14:textId', '77777777');
		if (first) p.appendChild(wEl(doc, 'r', {}, [wEl(doc, 'annotationRef')]));
		const t = wEl(doc, 't');
		t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
		t.textContent = text;
		p.appendChild(wEl(doc, 'r', {}, [t]));
		return p;
	};

	const extendedEntries: { paraId: string; done: boolean }[] = [];
	let commentsEdited = false;
	for (const comment of changes.added) {
		declareW14();
		const element = wEl(doc, 'comment', {
			id: comment.id,
			author: comment.author,
			...(comment.date ? { date: comment.date } : {}),
			...(comment.initials ? { initials: comment.initials } : {})
		});
		stripXmlIllegal(comment.text).split(/[\n\v\f]/).forEach((line, index) => element.appendChild(paragraph(line, index === 0)));
		root.appendChild(element);
		const last = element.lastElementChild!.getAttributeNS(W14_NS, 'paraId')!;
		extendedEntries.push({ paraId: last, done: comment.resolved });
		commentsEdited = true;
	}
	for (const comment of changes.resolved) {
		let paraId = comment.paraId;
		if (!paraId) {
			const element = childElements(root, 'comment').find((entry) => wAttr(entry, 'id') === comment.id);
			const last = element ? childElements(element, 'p').at(-1) : undefined;
			if (!last) continue;
			declareW14();
			paraId = nextParaId();
			last.setAttributeNS(W14_NS, 'w14:paraId', paraId);
			commentsEdited = true;
		}
		extendedEntries.push({ paraId, done: comment.resolved });
	}
	if (commentsEdited) comments.save();

	const extended = await commentPart(
		writer,
		edits,
		COMMENTS_EXTENDED_REL,
		'commentsExtended',
		COMMENTS_EXTENDED_CONTENT_TYPE,
		`<w15:commentsEx xmlns:w15="${W15_NS}"/>`
	);
	const exRoot = extended.xml.documentElement;
	const byParaId = new Map(
		Array.from(exRoot.getElementsByTagNameNS(W15_NS, 'commentEx')).map((entry) => [
			entry.getAttributeNS(W15_NS, 'paraId'),
			entry
		])
	);
	for (const { paraId, done } of extendedEntries) {
		let entry = byParaId.get(paraId);
		if (!entry) {
			entry = extended.xml.createElementNS(W15_NS, 'w15:commentEx');
			entry.setAttributeNS(W15_NS, 'w15:paraId', paraId);
			exRoot.appendChild(entry);
		}
		entry.setAttributeNS(W15_NS, 'w15:done', done ? '1' : '0');
	}
	if (extendedEntries.length) extended.save();
}

function unchanged(pkg: DocxPackage, blocks: readonly BlockNode[]): boolean {
	return blocks.length === pkg.blocks.length && blocks.every((block, index) => block === pkg.blocks[index]);
}

/**
 * The parts an export rewrites (zip path -> content): word/document.xml when
 * the body changed, plus relationships, content types, media, numbering and
 * styles when new images, lists or fallback headings need them, and the
 * comment parts when `comments` (the document's comments as edited) adds or
 * resolves one. Every other part stays as it was.
 */
export async function patchDocxParts(
	pkg: DocxPackage,
	blocks: readonly BlockNode[],
	comments: readonly DocxEditorComment[] = pkg.comments
): Promise<Map<string, string | Uint8Array>> {
	const edits: PartEdits = { parts: new Map(), relationships: [], overrides: [], defaults: [] };
	const bodyChanged = !unchanged(pkg, blocks);
	const changedComments = commentChanges(pkg, comments);
	if (!bodyChanged && !changedComments) return edits.parts;

	const relNumbers = [...pkg.rels.keys()].map((id) => Number(/^rId(\d+)$/.exec(id)?.[1] ?? 0));
	const docPrIds = Array.from(pkg.xml.getElementsByTagNameNS(WP_NS, 'docPr')).map((element) =>
		Number(element.getAttribute('id')) || 0
	);
	const doc = pkg.xml.cloneNode(true) as XMLDocument;
	const writer: Writer = {
		pkg,
		doc,
		numIds: {},
		newImages: new Map(),
		newLinks: new Map(),
		takenPaths: new Set(Object.keys(pkg.zip.files)),
		takenRelIds: new Set(pkg.rels.keys()),
		nextRelNumber: Math.max(0, ...relNumbers) + 1,
		nextDocPrId: Math.max(0, ...docPrIds) + 1
	};
	if (bodyChanged) {
		await prepareNumbering(writer, blocks, edits);
		await prepareStyles(writer, blocks, edits);
		const body = firstChild(doc.documentElement, 'body');
		if (!body) throw new Error('The main document has no body.');
		const sectPr = childElements(body, 'sectPr').pop();
		while (body.firstChild) body.removeChild(body.firstChild);
		for (const block of blocks) body.appendChild(writeBlock(writer, block));
		if (sectPr) body.appendChild(sectPr);
		edits.parts.set(pkg.documentPath, serializeXml(doc, declarationOf(pkg.documentXml)));
	}
	if (changedComments) await writeComments(writer, changedComments, edits);

	for (const image of writer.newImages.values()) {
		edits.parts.set(image.path, image.bytes);
		edits.relationships.push({ id: image.relId, type: IMAGE_REL, target: image.target });
		edits.defaults.push({ extension: image.extension, contentType: image.contentType });
	}
	for (const [href, relId] of writer.newLinks) {
		edits.relationships.push({ id: relId, type: HYPERLINK_REL, target: href, external: true });
	}
	await writeRelationships(writer, edits);
	await writeContentTypes(writer, edits);
	return edits.parts;
}

/**
 * Exports the edited document as .docx bytes: the original package with only
 * the parts that changed rewritten (see patchDocxParts). Browser-only.
 */
export async function exportDocxPackage(
	pkg: DocxPackage,
	blocks: readonly BlockNode[],
	comments: readonly DocxEditorComment[] = pkg.comments
): Promise<Uint8Array> {
	const parts = await patchDocxParts(pkg, blocks, comments);
	const { default: JSZip } = await import('jszip');
	const out = new JSZip();
	for (const [name, entry] of Object.entries(pkg.zip.files)) {
		if (entry.dir) continue;
		const data = parts.get(name) ?? (await pkg.zip.file(name)?.async('uint8array'));
		if (data === undefined) continue;
		out.file(name, data, { createFolders: false, ...(entry.date ? { date: entry.date } : {}) });
	}
	for (const [name, data] of parts) {
		if (!(name in pkg.zip.files)) out.file(name, data, { createFolders: false });
	}
	return await out.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
