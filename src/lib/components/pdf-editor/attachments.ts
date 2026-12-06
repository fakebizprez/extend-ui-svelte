// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Upstream's Attach file and Remove (EmbedPDF's addAttachment and
// removeAttachment). The edits wait in the editor and are written with
// pdf-lib when the document is saved: an added file gets a file specification
// like PDFDocument.attach writes, under a name tree key of its own; a removed
// file leaves the /Names /EmbeddedFiles tree, and its file specification, its
// data and the FileAttachment annotations that point to it are deleted.
import type { PDFDict, PDFDocument, PDFObject } from 'pdf-lib';
import type { PdfAttachment } from '../../engines/pdf/index.js';

export interface PdfEditorAttachmentFile {
	id: string;
	name: string;
	description: string;
	mimeType: string;
	data: Uint8Array;
}

export interface PdfEditorAttachmentEdits {
	added: readonly PdfEditorAttachmentFile[];
	/** Ids (name tree keys, as PDF.js reports them) of the file's attachments to remove. */
	removed: readonly string[];
}

export type PdfEditorAttachmentItem = PdfAttachment & { mimeType?: string };

/** Upstream's formatBytes: a file size in B, KB or MB. */
export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The Attachments panel's list: the file's attachments without removed ones, then the added ones. */
export function listAttachments(source: readonly PdfAttachment[], edits: PdfEditorAttachmentEdits): PdfEditorAttachmentItem[] {
	return [
		...source.filter((item) => !edits.removed.includes(item.id)),
		...edits.added.map(({ id, name, description, mimeType, data }) => ({ id, name, description, mimeType, size: data.byteLength }))
	];
}

type PdfLib = typeof import('pdf-lib');

function removeEmbeddedFiles(lib: PdfLib, doc: PDFDocument, ids: ReadonlySet<string>): void {
	const { PDFArray, PDFDict, PDFHexString, PDFName, PDFRef, PDFString } = lib;
	const context = doc.context;
	const tree = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
	if (!tree) return;
	const specs: PDFObject[] = [];
	const deleteObject = (value: PDFObject | undefined) => value instanceof PDFRef && context.delete(value);

	const walk = (node: PDFDict) => {
		const names = node.lookupMaybe(PDFName.of('Names'), PDFArray);
		for (let i = (names?.size() ?? 0) - 2; i >= 0; i -= 2) {
			const key = names!.lookup(i);
			if (!((key instanceof PDFString || key instanceof PDFHexString) && ids.has(key.decodeText()))) continue;
			specs.push(names!.get(i + 1));
			names!.remove(i + 1);
			names!.remove(i);
		}
		for (const kid of node.lookupMaybe(PDFName.of('Kids'), PDFArray)?.asArray() ?? []) {
			const child = context.lookup(kid);
			if (child instanceof PDFDict) walk(child);
		}
	};
	walk(tree);

	const specDicts = specs.map((spec) => context.lookup(spec));
	const isRemoved = (value: PDFObject | undefined) => value !== undefined && specDicts.includes(context.lookup(value));
	for (const page of doc.getPages()) {
		const annots = page.node.Annots();
		for (let i = (annots?.size() ?? 0) - 1; i >= 0; i--) {
			const annot = annots!.lookup(i);
			if (!(annot instanceof PDFDict) || annot.get(PDFName.of('Subtype')) !== PDFName.of('FileAttachment')) continue;
			if (!isRemoved(annot.get(PDFName.of('FS')))) continue;
			deleteObject(annots!.get(i));
			annots!.remove(i);
		}
	}
	const associated = doc.catalog.lookupMaybe(PDFName.of('AF'), PDFArray);
	for (let i = (associated?.size() ?? 0) - 1; i >= 0; i--) {
		if (isRemoved(associated!.get(i))) associated!.remove(i);
	}
	specs.forEach((spec, index) => {
		const dict = specDicts[index];
		const files = dict instanceof PDFDict ? dict.lookupMaybe(PDFName.of('EF'), PDFDict) : undefined;
		for (const [, file] of files?.entries() ?? []) deleteObject(file);
		deleteObject(spec);
	});
}

/**
 * pdf-lib's attach adds to the root /Names of the /EmbeddedFiles tree, which
 * readers ignore beside /Kids: move every leaf's entries to the root first.
 */
function flattenEmbeddedFiles(lib: PdfLib, doc: PDFDocument): void {
	const { PDFArray, PDFDict, PDFName } = lib;
	const tree = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
	if (!tree?.has(PDFName.of('Kids'))) return;
	const entries = doc.context.obj([]);
	// Leaves are in key order, so their entries stay sorted.
	const collect = (node: PDFDict) => {
		for (const item of node.lookupMaybe(PDFName.of('Names'), PDFArray)?.asArray() ?? []) entries.push(item);
		for (const kid of node.lookupMaybe(PDFName.of('Kids'), PDFArray)?.asArray() ?? []) {
			const child = doc.context.lookup(kid);
			if (child instanceof PDFDict) collect(child);
		}
	};
	collect(tree);
	tree.delete(PDFName.of('Kids'));
	tree.delete(PDFName.of('Limits'));
	tree.set(PDFName.of('Names'), entries);
}

/**
 * A name tree key for `name` that no other file uses: `report.txt`, then
 * `report (2).txt`, `report (3).txt`. PDF.js and the Remove button find a
 * file by its key, so two files under one key would show and go as one.
 */
export function uniqueAttachmentKey(name: string, taken: ReadonlySet<string>): string {
	if (!taken.has(name)) return name;
	const dot = name.lastIndexOf('.');
	const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
	for (let copy = 2; ; copy += 1) {
		const key = `${stem} (${copy})${extension}`;
		if (!taken.has(key)) return key;
	}
}

/**
 * Embed `files` as PDFDocument.attach does (a file specification in the root
 * /Names of the /EmbeddedFiles tree and in the catalog's /AF), but under keys
 * of their own. The specification's /F and /UF keep the file's own name.
 * Run after flattenEmbeddedFiles, so the root holds every key.
 */
async function embedFiles(lib: PdfLib, doc: PDFDocument, files: readonly PdfEditorAttachmentFile[]): Promise<void> {
	const { FileEmbedder, PDFArray, PDFDict, PDFHexString, PDFName, PDFString } = lib;
	const { catalog, context } = doc;
	const dictIn = (parent: PDFDict, key: string): PDFDict =>
		parent.lookupMaybe(PDFName.of(key), PDFDict) ?? (parent.set(PDFName.of(key), context.obj({})), parent.lookup(PDFName.of(key), PDFDict));
	const arrayIn = (parent: PDFDict, key: string) =>
		parent.lookupMaybe(PDFName.of(key), PDFArray) ?? (parent.set(PDFName.of(key), context.obj([])), parent.lookup(PDFName.of(key), PDFArray));
	const names = arrayIn(dictIn(dictIn(catalog, 'Names'), 'EmbeddedFiles'), 'Names');
	const associated = arrayIn(catalog, 'AF');

	const taken = new Set<string>();
	for (let i = 0; i < names.size(); i += 2) {
		const key = names.lookup(i);
		if (key instanceof PDFString || key instanceof PDFHexString) taken.add(key.decodeText());
	}
	for (const file of files) {
		const key = uniqueAttachmentKey(file.name, taken);
		taken.add(key);
		const embedder = FileEmbedder.for(file.data, file.name, { mimeType: file.mimeType, description: file.description || undefined });
		const spec = await embedder.embedIntoContext(context);
		names.push(PDFHexString.fromText(key));
		names.push(spec);
		associated.push(spec);
	}
}

/** Write the Attachments panel's edits into `bytes`. */
export async function applyAttachmentEdits(bytes: Uint8Array, edits: PdfEditorAttachmentEdits): Promise<Uint8Array> {
	if (!edits.added.length && !edits.removed.length) return bytes;
	const lib = await import('pdf-lib');
	const doc = await lib.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
	removeEmbeddedFiles(lib, doc, new Set(edits.removed));
	if (edits.added.length) {
		flattenEmbeddedFiles(lib, doc);
		await embedFiles(lib, doc, edits.added);
	}
	return doc.save({ updateFieldAppearances: false });
}
