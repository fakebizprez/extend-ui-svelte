// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// SpreadsheetML package helpers shared by the formatting reader (viewer) and
// the editor's export patcher: XML parsing, A1 references, relationship
// parts, and the workbook's sheet parts in tab order. Browser-only like the
// rest of the engine: it uses DOMParser. jszip is passed in by the callers,
// which load it with a dynamic import.
import type JSZip from 'jszip';

/** The SpreadsheetML main namespace. */
export const SPREADSHEET_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

export function parseXml(text: string): Document {
	return new DOMParser().parseFromString(text, 'application/xml');
}

/** Direct children with a local name, in any namespace. */
export function children(parent: Element, name: string): Element[] {
	return Array.from(parent.children).filter((child) => child.localName === name);
}

export function child(parent: Element, name: string): Element | undefined {
	return children(parent, name)[0];
}

export function descendants(root: Document | Element, name: string): Element[] {
	return Array.from(root.getElementsByTagNameNS('*', name));
}

export function numberAttr(element: Element | undefined, name: string): number | undefined {
	const raw = element?.getAttribute(name);
	if (raw === null || raw === undefined || raw === '') return undefined;
	const value = Number(raw);
	return Number.isFinite(value) ? value : undefined;
}

/** Zero-based position of an A1 reference such as `AB12`, or null. */
export function decodeCellRef(ref: string): { row: number; col: number } | null {
	const match = /^\$?([A-Z]+)\$?(\d+)$/i.exec(ref.trim());
	if (!match) return null;
	let col = 0;
	for (const char of (match[1] as string).toUpperCase()) col = col * 26 + (char.charCodeAt(0) - 64);
	return { row: Number(match[2]) - 1, col: col - 1 };
}

/** The A1 reference of a zero-based position (row 0, col 27 is `AB1`). */
export function encodeCellRef(row: number, col: number): string {
	let letters = '';
	for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
		letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
	}
	return `${letters}${row + 1}`;
}

/** Resolves a relationship target against the folder of the part that owns it. */
export function resolveTarget(ownerPath: string, target: string): string {
	if (target.startsWith('/')) return target.slice(1);
	const parts = ownerPath.split('/').slice(0, -1);
	for (const segment of target.split('/')) {
		if (segment === '..') parts.pop();
		else if (segment && segment !== '.') parts.push(segment);
	}
	return parts.join('/');
}

/** The relationships part of a part: `xl/workbook.xml` → `xl/_rels/workbook.xml.rels`. */
export function relsPath(partPath: string): string {
	const slash = partPath.lastIndexOf('/');
	return `${partPath.slice(0, slash + 1)}_rels/${partPath.slice(slash + 1)}.rels`;
}

export interface Relationship {
	type: string;
	/** Package path of the target, resolved against the owning part. */
	target: string;
}

/** Internal relationships of a .rels part by id; external targets are skipped. */
export function parseRels(xml: string | null, ownerPath: string): Map<string, Relationship> {
	const rels = new Map<string, Relationship>();
	if (!xml) return rels;
	for (const rel of descendants(parseXml(xml), 'Relationship')) {
		const id = rel.getAttribute('Id');
		const target = rel.getAttribute('Target');
		if (!id || !target || rel.getAttribute('TargetMode') === 'External') continue;
		rels.set(id, {
			type: rel.getAttribute('Type') ?? '',
			target: resolveTarget(ownerPath, target)
		});
	}
	return rels;
}

/** Where a workbook's parts live inside its package. */
export interface WorkbookParts {
	workbookPath: string;
	workbookXml: string;
	/** Relationships of the workbook part, by id. */
	workbookRels: Map<string, Relationship>;
	/** Worksheets in tab order with their part paths. */
	sheets: { name: string; path: string }[];
	/** The first workbook relationship target whose type ends with `suffix` (e.g. `/styles`). */
	relOfType(suffix: string): string | undefined;
}

/** Reads a package part as text, or null when it is missing. */
export async function readPart(zip: JSZip, path: string | undefined): Promise<string | null> {
	return path ? ((await zip.file(path)?.async('string')) ?? null) : null;
}

/**
 * Finds the workbook part and its worksheets by following the package
 * relationships (part names are not fixed). Null when the package has no
 * workbook part, e.g. a zip that is not a workbook.
 */
export async function readWorkbookParts(zip: JSZip): Promise<WorkbookParts | null> {
	const rootRels = parseRels(await readPart(zip, '_rels/.rels'), '');
	const workbookPath =
		[...rootRels.values()].find((rel) => rel.type.endsWith('/officeDocument'))?.target ??
		'xl/workbook.xml';
	const workbookXml = await readPart(zip, workbookPath);
	if (!workbookXml) return null;
	const workbookRels = parseRels(await readPart(zip, relsPath(workbookPath)), workbookPath);
	const sheets: WorkbookParts['sheets'] = [];
	for (const sheet of descendants(parseXml(workbookXml), 'sheet')) {
		const name = sheet.getAttribute('name');
		const idAttr = Array.from(sheet.attributes).find(
			(attr) => attr.localName === 'id' && attr.namespaceURI?.endsWith('/relationships')
		);
		const target = idAttr ? workbookRels.get(idAttr.value)?.target : undefined;
		if (name && target) sheets.push({ name, path: target });
	}
	return {
		workbookPath,
		workbookXml,
		workbookRels,
		sheets,
		relOfType: (suffix) =>
			[...workbookRels.values()].find((rel) => rel.type.endsWith(suffix))?.target
	};
}
