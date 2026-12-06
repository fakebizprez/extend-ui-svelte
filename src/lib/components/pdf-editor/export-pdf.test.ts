// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it, vi } from 'vitest';
import {
	PDFArray,
	PDFDict,
	PDFDocument,
	PDFForm,
	PDFName,
	PDFNumber,
	PDFRawStream,
	PDFString,
	PDFHexString,
	StandardFonts,
	decodePDFRawStream
} from 'pdf-lib';
import {
	addAnnotation,
	addRedaction,
	applyRedactions,
	createAnnotation,
	createDocumentState,
	setFormValues,
	withPages,
	type PdfEditorDocumentState
} from './document-model.js';
import { bytesToText, drawnNames, exportEditorPdf } from './export-pdf.js';
import { readFormFields } from './form-fields.js';
import {
	addField,
	addRadioOption,
	removeField,
	renameField,
	setWidgetRect,
	toDesignFields,
	updateField
} from './form-design.js';
import { deleteEditPage, moveEditPage, rotateEditPage } from './page-model.js';
import type { PdfEditorAnnotation } from './types.js';

// A 1x1 black PNG stands in for the rendered page in the node tests.
const PIXEL_PNG = Uint8Array.from(
	atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
	(char) => char.charCodeAt(0)
);
const PIXEL_DATA_URL = `data:image/png;base64,${btoa(String.fromCharCode(...PIXEL_PNG))}`;

async function sourcePdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const font = await doc.embedFont(StandardFonts.Helvetica);
	for (let page = 1; page <= 3; page += 1) {
		const pdfPage = doc.addPage([600 + page, 800]);
		pdfPage.drawText(`Page ${page} secret number 4111`, { x: 72, y: 700, size: 14, font });
		pdfPage.drawText(`Public line ${page}`, { x: 72, y: 400, size: 14, font });
	}
	const form = doc.getForm();
	const name = form.createTextField('name');
	name.addToPage(doc.getPage(0), { x: 72, y: 600, width: 200, height: 20 });
	const agree = form.createCheckBox('agree');
	agree.addToPage(doc.getPage(0), { x: 72, y: 560, width: 14, height: 14 });
	const plan = form.createRadioGroup('plan');
	plan.addOptionToPage('basic', doc.getPage(1), { x: 72, y: 600, width: 14, height: 14 });
	plan.addOptionToPage('pro', doc.getPage(1), { x: 120, y: 600, width: 14, height: 14 });
	const country = form.createDropdown('country');
	country.addOptions(['Canada', 'France']);
	country.addToPage(doc.getPage(1), { x: 72, y: 500, width: 120, height: 20 });
	const colors = form.createOptionList('colors');
	colors.addOptions(['Red', 'Green', 'Blue']);
	colors.enableMultiselect();
	colors.addToPage(doc.getPage(1), { x: 72, y: 300, width: 120, height: 60 });
	return await doc.save();
}

async function textOf(bytes: Uint8Array): Promise<string[]> {
	const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
	const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
	try {
		const pdf = await task.promise;
		const pages: string[] = [];
		for (let index = 1; index <= pdf.numPages; index += 1) {
			const content = await (await pdf.getPage(index)).getTextContent();
			pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
		}
		return pages;
	} finally {
		await task.destroy();
	}
}

function annots(pdf: PDFDocument, pageIndex: number): PDFDict[] {
	const list = pdf.getPage(pageIndex).node.Annots();
	if (!list) return [];
	return list.asArray().map((entry) => pdf.context.lookup(entry, PDFDict));
}

function subtype(annot: PDFDict): string {
	return annot.lookup(PDFName.of('Subtype'), PDFName).decodeText();
}

function numbers(annot: PDFDict, key: string): number[] {
	return annot
		.lookup(PDFName.of(key), PDFArray)
		.asArray()
		.map((entry) => (entry as PDFNumber).asNumber());
}

function text(annot: PDFDict, key: string): string | undefined {
	const value = annot.lookup(PDFName.of(key));
	return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : undefined;
}

function userAnnots(pdf: PDFDocument, pageIndex: number): PDFDict[] {
	return annots(pdf, pageIndex).filter((annot) => subtype(annot) !== 'Widget');
}

const NOW = '2026-03-04T05:06:07.000Z';

function annotation(overrides: Partial<PdfEditorAnnotation> & Pick<PdfEditorAnnotation, 'tool'>): PdfEditorAnnotation {
	return createAnnotation({
		pageNumber: 1,
		rect: { x: 72, y: 72, width: 100, height: 20 },
		color: '#e11d48',
		author: 'Ada Lovelace',
		now: NOW,
		...overrides
	});
}

async function exported(doc: PdfEditorDocumentState, rasterize = async () => PIXEL_PNG) {
	const bytes = await exportEditorPdf(await sourcePdf(), doc, { rasterize });
	return { bytes, pdf: await PDFDocument.load(bytes) };
}

describe('exportEditorPdf: pages', () => {
	it('writes pages in the edited order with rotations, leaving deleted pages out', async () => {
		let doc = createDocumentState(3);
		doc = withPages(doc, rotateEditPage(doc, 0, 'clockwise'));
		doc = withPages(doc, moveEditPage(doc, 2, 0));
		doc = withPages(doc, deleteEditPage(doc, 2));
		const { pdf } = await exported(doc);
		expect(pdf.getPages().map((page) => page.getWidth())).toEqual([603, 601]);
		expect(pdf.getPages().map((page) => page.getRotation().angle)).toEqual([0, 90]);
	});

	it('drops deleted pages from the file, not only from the page tree', async () => {
		let doc = createDocumentState(3);
		doc = withPages(doc, deleteEditPage(doc, 1));
		const { pdf } = await exported(doc);
		const pageObjects = pdf.context
			.enumerateIndirectObjects()
			.filter(([, object]) => object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Page'));
		expect(pageObjects).toHaveLength(2);
	});

	it('removes form fields that only lived on deleted pages', async () => {
		let doc = createDocumentState(3);
		doc = withPages(doc, deleteEditPage(doc, 1));
		const { bytes } = await exported(doc);
		expect((await readFormFields(bytes)).map((field) => field.name)).toEqual(['name', 'agree']);
	});
	it('leaves no trace of a deleted page that outlines, links, named dests and the structure tree point at', async () => {
		const MARKER = 'DELETED-PAGE-MARKER-7731';
		const source = await PDFDocument.create();
		const kept = source.addPage([600, 800]);
		const gone = source.addPage([600, 800]);
		const { context } = source;
		// Uncompressed, so the marker would show in the saved bytes if the page survived.
		gone.node.set(PDFName.of('Contents'), context.register(context.stream(`BT /F1 12 Tf 72 700 Td (${MARKER}) Tj ET`)));
		const dest = () => context.obj([gone.ref, PDFName.of('Fit')]);
		const outlines = context.nextRef();
		const item = context.register(context.obj({ Title: PDFString.of('Gone'), Parent: outlines, Dest: dest() }));
		context.assign(outlines, context.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }));
		source.catalog.set(PDFName.of('Outlines'), outlines);
		source.catalog.set(PDFName.of('Names'), context.obj({ Dests: context.obj({ Names: [PDFString.of('gone'), dest()] }) }));
		source.catalog.set(PDFName.of('OpenAction'), dest());
		const link = context.register(
			context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: { S: 'GoTo', D: dest() } })
		);
		kept.node.set(PDFName.of('Annots'), context.obj([link]));
		const root = context.nextRef();
		const element = context.register(context.obj({ S: 'P', P: root, Pg: gone.ref, K: 0 }));
		context.assign(root, context.obj({ Type: 'StructTreeRoot', K: [element] }));
		source.catalog.set(PDFName.of('StructTreeRoot'), root);
		const sourceBytes = await source.save();
		expect(new TextDecoder('latin1').decode(sourceBytes)).toContain(MARKER);

		let doc = createDocumentState(2);
		doc = withPages(doc, deleteEditPage(doc, 1));
		const bytes = await exportEditorPdf(sourceBytes, doc);
		expect(new TextDecoder('latin1').decode(bytes)).not.toContain(MARKER);
		const pdf = await PDFDocument.load(bytes);
		expect(pdf.getPageCount()).toBe(1);
		const pageObjects = pdf.context
			.enumerateIndirectObjects()
			.filter(([, object]) => object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Page'));
		expect(pageObjects).toHaveLength(1);
		expect(await textOf(bytes)).toHaveLength(1);
	});
});

describe('exportEditorPdf: form values', () => {
	it('writes text, checkbox, radio, dropdown and list values with pdf-lib', async () => {
		const doc = setFormValues(createDocumentState(3), {
			name: 'Grace Hopper',
			agree: 'Yes',
			plan: 'pro',
			country: 'France',
			colors: 'Red\nBlue'
		});
		const { bytes } = await exported(doc);
		const values = Object.fromEntries((await readFormFields(bytes)).map((field) => [field.name, field.value]));
		expect(values).toEqual({ name: 'Grace Hopper', agree: 'Yes', plan: 'pro', country: 'France', colors: 'Red\nBlue' });
	});

	it('clears values set back to empty', async () => {
		const filled = await exportEditorPdf(
			await sourcePdf(),
			setFormValues(createDocumentState(3), { name: 'Ada', agree: 'Yes', plan: 'basic' }),
			{}
		);
		const cleared = await exportEditorPdf(
			filled,
			setFormValues(createDocumentState(3), { name: '', agree: 'Off', plan: 'Off' }),
			{}
		);
		const values = Object.fromEntries((await readFormFields(cleared)).map((field) => [field.name, field.value]));
		expect(values).toMatchObject({ name: '', agree: 'Off', plan: 'Off' });
	});

	it('fails the save, naming the field, when a typed value cannot be written', async () => {
		const source = await PDFDocument.load(await sourcePdf());
		source.getForm().createCheckBox('ghost'); // no widget, so no on-value: check() cannot tick it
		const doc = setFormValues(createDocumentState(3), { name: 'Ada', ghost: 'Yes' });
		await expect(exportEditorPdf(await source.save(), doc)).rejects.toThrow(/"ghost"/);
	});

	it('fails the save when the form cannot be read but values were typed', async () => {
		const source = await sourcePdf();
		const spy = vi.spyOn(PDFDocument.prototype, 'getForm').mockImplementation(() => {
			throw new Error('broken AcroForm');
		});
		try {
			const doc = setFormValues(createDocumentState(3), { name: 'Ada' });
			await expect(exportEditorPdf(source, doc)).rejects.toThrow(/form/i);
		} finally {
			spy.mockRestore();
		}
	});

	it('fails the save, naming the field, when a choice value is not one of its options', async () => {
		for (const values of [{ plan: 'enterprise' }, { country: 'Germany' }, { colors: 'Red\nPurple' }] as Record<string, string>[]) {
			const doc = setFormValues(createDocumentState(3), values);
			await expect(exportEditorPdf(await sourcePdf(), doc)).rejects.toThrow(`"${Object.keys(values)[0]}"`);
		}
	});

	it('asks viewers to draw appearances when the default font cannot be loaded', async () => {
		const source = await sourcePdf();
		const spy = vi.spyOn(PDFForm.prototype, 'getDefaultFont').mockImplementation(() => {
			throw new Error('no font');
		});
		try {
			const bytes = await exportEditorPdf(source, setFormValues(createDocumentState(3), { name: 'Ada' }));
			const pdf = await PDFDocument.load(bytes);
			const acroForm = pdf.catalog.lookup(PDFName.of('AcroForm'), PDFDict);
			expect(String(acroForm.get(PDFName.of('NeedAppearances')))).toBe('true');
		} finally {
			spy.mockRestore();
		}
	});
});

describe('exportEditorPdf: form design', () => {
	const rect = (x: number, y: number, width = 120, height = 20) => ({ x, y, width, height });

	it('adds every field type, including signature and button fields', async () => {
		const source = toDesignFields(await readFormFields(await sourcePdf()));
		let fields = source;
		for (const [type, y] of [
			['text', 300],
			['checkbox', 330],
			['radio', 360],
			['combobox', 390],
			['listbox', 420],
			['button', 480],
			['signature', 520]
		] as const) {
			fields = addField(fields, type, 2, rect(72, y)).fields;
		}
		fields = addRadioOption(fields, 'Radio button 1', 2, rect(200, 360, 14, 14));
		const doc = setFormValues({ ...createDocumentState(3), fields }, { 'Text field 1': 'typed', 'Radio button 1': 'Option 2' });
		const { bytes, pdf } = await exported(doc);
		const read = await readFormFields(bytes);
		const added = read.filter((field) => !source.some((item) => item.name === field.name));
		expect(added.map((field) => [field.name, field.type])).toEqual([
			['Text field 1', 'text'],
			['Checkbox 1', 'checkbox'],
			['Radio button 1', 'radio'],
			['Dropdown 1', 'combobox'],
			['List box 1', 'listbox'],
			['Button 1', 'button'],
			['Signature field 1', 'signature']
		]);
		expect(added[0]).toMatchObject({ value: 'typed', widgets: [{ pageNumber: 2, rect: rect(72, 300) }] });
		expect(added[2]).toMatchObject({ value: 'Option 2', options: ['Option 1', 'Option 2'] });
		expect(added[3]!.options).toEqual(['Option 1', 'Option 2']);
		expect(pdf.getForm().getSignature('Signature field 1').acroField.getWidgets()).toHaveLength(1);
	});

	it('renames, configures, moves and deletes source fields', async () => {
		let fields = toDesignFields(await readFormFields(await sourcePdf()));
		let doc = createDocumentState(3);
		const renamed = renameField(fields, { name: 'Ada' }, 'name', 'fullName');
		if ('error' in renamed) throw new Error(renamed.error);
		fields = updateField(renamed.fields, 'fullName', { required: true, readOnly: true, maxLength: 12, multiline: true });
		fields = setWidgetRect(fields, 'fullName', 0, rect(100, 100, 200, 30));
		fields = updateField(fields, 'country', { options: ['Spain', 'Peru'] });
		fields = removeField(fields, 'agree');
		doc = { ...setFormValues(doc, renamed.values), fields };
		const { bytes } = await exported(doc);
		const read = await readFormFields(bytes);
		expect(read.map((field) => field.name)).not.toContain('agree');
		expect(read.map((field) => field.name)).not.toContain('name');
		expect(read.find((field) => field.name === 'fullName')).toMatchObject({
			value: 'Ada',
			required: true,
			readOnly: true,
			maxLength: 12,
			multiline: true,
			widgets: [{ rect: rect(100, 100, 200, 30) }]
		});
		expect(read.find((field) => field.name === 'country')!.options).toEqual(['Spain', 'Peru']);
	});
});

describe('exportEditorPdf: annotations', () => {
	it('writes text markup as annotations with quad points, color, author and an appearance', async () => {
		const highlight = annotation({
			tool: 'highlight',
			rects: [
				{ x: 72, y: 72, width: 100, height: 20 },
				{ x: 72, y: 100, width: 50, height: 20 }
			],
			rect: { x: 72, y: 72, width: 100, height: 48 },
			opacity: 0.5,
			contents: 'Check this'
		});
		const { pdf } = await exported(addAnnotation(createDocumentState(3), highlight));
		const [annot] = userAnnots(pdf, 0);
		expect(subtype(annot!)).toBe('Highlight');
		// Page 1 is 601 x 800; page y 72 is PDF y 728.
		expect(numbers(annot!, 'Rect')).toEqual([72, 680, 172, 728]);
		expect(numbers(annot!, 'QuadPoints')).toEqual([72, 728, 172, 728, 72, 708, 172, 708, 72, 700, 122, 700, 72, 680, 122, 680]);
		expect(numbers(annot!, 'C').map((value) => Math.round(value * 255))).toEqual([225, 29, 72]);
		expect(annot!.lookup(PDFName.of('CA'), PDFNumber).asNumber()).toBe(0.5);
		expect(text(annot!, 'T')).toBe('Ada Lovelace');
		expect(text(annot!, 'Contents')).toBe('Check this');
		expect(text(annot!, 'NM')).toBe(highlight.id);
		expect(annot!.lookup(PDFName.of('AP'), PDFDict).get(PDFName.of('N'))).toBeDefined();
	});

	it('writes every tool as its PDF annotation subtype', async () => {
		let doc = createDocumentState(3);
		const items: PdfEditorAnnotation[] = [
			annotation({ tool: 'underline', rects: [{ x: 72, y: 72, width: 10, height: 10 }] }),
			annotation({ tool: 'strikeout', rects: [{ x: 72, y: 72, width: 10, height: 10 }] }),
			annotation({ tool: 'squiggly', rects: [{ x: 72, y: 72, width: 10, height: 10 }] }),
			annotation({ tool: 'ink', strokeWidth: 2, paths: [[{ x: 72, y: 72 }, { x: 100, y: 90 }]] }),
			annotation({ tool: 'inkHighlighter', strokeWidth: 12, opacity: 0.4, paths: [[{ x: 72, y: 72 }, { x: 100, y: 72 }]] }),
			annotation({ tool: 'square', strokeWidth: 2 }),
			annotation({ tool: 'circle', strokeWidth: 2 }),
			annotation({ tool: 'line', points: [{ x: 72, y: 72 }, { x: 172, y: 92 }] }),
			annotation({ tool: 'lineArrow', points: [{ x: 72, y: 72 }, { x: 172, y: 92 }] }),
			annotation({ tool: 'freeText', contents: 'Hello PDF', fontSize: 14 }),
			annotation({ tool: 'textComment', rect: { x: 72, y: 72, width: 20, height: 20 }, contents: 'A note' }),
			annotation({ tool: 'signature', imageDataUrl: PIXEL_DATA_URL })
		];
		for (const item of items) doc = addAnnotation(doc, item);
		const { pdf } = await exported(doc);
		const written = userAnnots(pdf, 0);
		expect(written.map(subtype)).toEqual([
			'Underline',
			'StrikeOut',
			'Squiggly',
			'Ink',
			'Ink',
			'Square',
			'Circle',
			'Line',
			'Line',
			'FreeText',
			'Text',
			'Stamp'
		]);
		for (const annot of written) {
			expect(annot.lookup(PDFName.of('AP'), PDFDict).get(PDFName.of('N'))).toBeDefined();
		}
		const [, , , ink, marker, , , line, arrow, freeText, note, stamp] = written;
		const inkList = ink!.lookup(PDFName.of('InkList'), PDFArray).lookup(0, PDFArray);
		expect(inkList.asArray().map((entry) => (entry as PDFNumber).asNumber())).toEqual([72, 728, 100, 710]);
		expect(marker!.lookup(PDFName.of('IT'), PDFName).decodeText()).toBe('InkHighlight');
		expect(numbers(line!, 'L')).toEqual([72, 728, 172, 708]);
		expect(arrow!.lookup(PDFName.of('LE'), PDFArray).asArray().map(String)).toEqual(['/None', '/OpenArrow']);
		expect(arrow!.lookup(PDFName.of('IT'), PDFName).decodeText()).toBe('LineArrow');
		expect(text(freeText!, 'Contents')).toBe('Hello PDF');
		expect(text(freeText!, 'DA')).toContain('14 Tf');
		expect(text(note!, 'Contents')).toBe('A note');
		const stampAp = stamp!.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N')) as PDFRawStream;
		const xobjects = stampAp.dict.lookup(PDFName.of('Resources'), PDFDict).lookup(PDFName.of('XObject'), PDFDict);
		expect(xobjects.keys()).toHaveLength(1);
	});

	it('keeps annotations on their page when pages move, and drops those of deleted pages', async () => {
		let doc = createDocumentState(3);
		doc = addAnnotation(doc, annotation({ tool: 'square', pageNumber: 1 }));
		doc = addAnnotation(doc, annotation({ tool: 'circle', pageNumber: 3 }));
		doc = addAnnotation(doc, annotation({ tool: 'ink', pageNumber: 2, paths: [[{ x: 1, y: 1 }]] }));
		doc = withPages(doc, moveEditPage(doc, 2, 0));
		doc = withPages(doc, deleteEditPage(doc, 2));
		const { pdf } = await exported(doc);
		expect(userAnnots(pdf, 0).map(subtype)).toEqual(['Circle']);
		expect(userAnnots(pdf, 1).map(subtype)).toEqual(['Square']);
	});
});

describe('exportEditorPdf: redactions', () => {
	function redacted(doc: PdfEditorDocumentState) {
		// Page 1: "Page 1 secret number 4111" sits at PDF y 700, page y 100 (top of glyphs ~86).
		return applyRedactions(
			addRedaction(doc, {
				id: 'r1',
				kind: 'area',
				pageNumber: 1,
				rect: { x: 60, y: 80, width: 300, height: 30 },
				rects: [{ x: 60, y: 80, width: 300, height: 30 }]
			})
		);
	}

	it('removes the text of a page with an applied redaction and keeps other pages', async () => {
		const before = await textOf(await sourcePdf());
		expect(before[0]).toContain('secret number 4111');
		const { bytes } = await exported(redacted(createDocumentState(3)));
		const after = await textOf(bytes);
		expect(after[0]).not.toContain('4111');
		expect(after[0]).not.toContain('Public line 1');
		expect(after[1]).toContain('Page 2 secret number 4111');
	});

	it('replaces the redacted page content with one image and no fonts', async () => {
		const { pdf } = await exported(redacted(createDocumentState(3)));
		const resources = pdf.getPage(0).node.Resources()!;
		expect(resources.get(PDFName.of('Font'))).toBeUndefined();
		expect(resources.lookup(PDFName.of('XObject'), PDFDict).keys()).toHaveLength(1);
	});

	it('drops overlapping annotations and flattens fields on the redacted page', async () => {
		let doc = createDocumentState(3);
		doc = addAnnotation(doc, annotation({ tool: 'freeText', rect: { x: 70, y: 85, width: 100, height: 20 }, contents: 'secret' }));
		doc = setFormValues(doc, { name: 'Ada' });
		const { pdf, bytes } = await exported(redacted(doc));
		expect(annots(pdf, 0)).toEqual([]);
		expect((await readFormFields(bytes)).map((field) => field.name)).toEqual(['plan', 'country', 'colors']);
	});

	it('renders the redacted page at the given scale without its rotation', async () => {
		const calls: Array<{ pageNumber: number; rotation: number; scale: number }> = [];
		let doc = redacted(createDocumentState(3));
		doc = withPages(doc, rotateEditPage(doc, 0, 'clockwise'));
		await exportEditorPdf(await sourcePdf(), doc, {
			rasterScale: 3,
			rasterize: async (_bytes, pageNumber, options) => {
				calls.push({ pageNumber, ...options });
				return PIXEL_PNG;
			}
		});
		expect(calls).toEqual([{ pageNumber: 1, rotation: -90, scale: 3, annotations: true }]);
	});

	it("renders the redacted page without the file's annotations and fields when asked (print without annotations)", async () => {
		const calls: Array<{ annotations?: boolean }> = [];
		await exportEditorPdf(await sourcePdf(), redacted(createDocumentState(3)), {
			annotations: false,
			rasterize: async (_bytes, _pageNumber, options) => {
				calls.push(options);
				return PIXEL_PNG;
			}
		});
		expect(calls.map((options) => options.annotations)).toEqual([false]);
	});

	it('keeps a field whose widget on another page survives when one of its pages is redacted', async () => {
		const source = await PDFDocument.create();
		source.addPage([600, 800]);
		source.addPage([600, 800]);
		const form = source.getForm();
		const shared = form.createTextField('name');
		shared.setText('Ada');
		shared.addToPage(source.getPage(0), { x: 72, y: 600, width: 200, height: 20 });
		shared.addToPage(source.getPage(1), { x: 72, y: 600, width: 200, height: 20 });
		const plan = form.createRadioGroup('plan');
		plan.addOptionToPage('basic', source.getPage(0), { x: 72, y: 500, width: 14, height: 14 });
		plan.addOptionToPage('pro', source.getPage(1), { x: 72, y: 500, width: 14, height: 14 });
		plan.select('pro');
		// Away from every widget on page 1.
		const doc = applyRedactions(
			addRedaction(createDocumentState(2), {
				id: 'r1',
				kind: 'area',
				pageNumber: 1,
				rect: { x: 300, y: 600, width: 100, height: 50 },
				rects: [{ x: 300, y: 600, width: 100, height: 50 }]
			})
		);
		const bytes = await exportEditorPdf(await source.save(), doc, { rasterize: async () => PIXEL_PNG });
		const pdf = await PDFDocument.load(bytes);

		const saved = pdf.getForm();
		expect(saved.getFields().map((field) => field.getName())).toEqual(['name', 'plan']);
		expect(saved.getTextField('name').getText()).toBe('Ada');
		expect(saved.getRadioGroup('plan').getOptions()).toEqual(['pro']);
		expect(saved.getRadioGroup('plan').getSelected()).toBe('pro');
		// The flattened page has no widgets; page 2's widgets resolve and belong to the surviving fields.
		expect(pdf.getPage(0).node.Annots()).toBeUndefined();
		const pageTwo = pdf.getPage(1).node.Annots()!;
		const widgets = pageTwo.asArray().map((entry) => pdf.context.lookup(entry));
		expect(widgets.every((widget) => widget instanceof PDFDict)).toBe(true);
		const kids = saved.getFields().flatMap((field) => field.acroField.getWidgets().map((widget) => widget.dict));
		expect(kids).toHaveLength(2);
		expect(widgets).toEqual(expect.arrayContaining(kids));
	});

	it('does not burn in pending marks', async () => {
		const doc = addRedaction(createDocumentState(3), {
			id: 'pending',
			kind: 'area',
			pageNumber: 1,
			rect: { x: 60, y: 80, width: 300, height: 30 },
			rects: [{ x: 60, y: 80, width: 300, height: 30 }]
		});
		const { bytes } = await exported(doc);
		expect((await textOf(bytes))[0]).toContain('4111');
	});

	it("paints the marks outside the page's own graphics state", async () => {
		let firstPass: Uint8Array | undefined;
		await exportEditorPdf(await sourcePdf(), redacted(createDocumentState(3)), {
			rasterize: async (bytes) => {
				firstPass = bytes;
				return PIXEL_PNG;
			}
		});
		const page = (await PDFDocument.load(firstPass!)).getPage(0);
		const streams = page.node.Contents() as PDFArray;
		const text = (index: number) =>
			new TextDecoder().decode(decodePDFRawStream(page.doc.context.lookup(streams.get(index)) as PDFRawStream).decode()).trim();
		// q, the page's own content, Q, then the marks.
		expect(text(0)).toBe('q');
		expect(text(streams.size() - 2)).toBe('Q');
		expect(text(streams.size() - 1)).toContain('0 0 0 rg');
	});

	it("does not keep the redacted page's images in a resource dictionary another page shares", async () => {
		const source = await PDFDocument.create();
		const { context } = source;
		const image = (marker: string) =>
			context.register(
				context.stream(marker, { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })
			);
		// A JPEG the scan must not try to decode, and a form (unused by page 2) that draws the redacted image.
		const jpeg = context.register(
			context.stream('not really a jpeg', { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, Filter: 'DCTDecode' })
		);
		const form = context.register(context.stream('/Im1 Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1] }));
		const resources = context.register(
			context.obj({ XObject: { Im1: image('REDACTED-IMAGE'), Im2: image('KEPT-IMAGE'), Jp: jpeg, Fm: form } })
		);
		for (const name of ['Im1', 'Im2']) {
			const page = source.addPage([612, 792]);
			page.node.set(PDFName.of('Resources'), resources);
			// Page 2 names the redacted image only in a comment and a string, and draws its own across a comment.
			// It also has an inline image whose data holds an open parenthesis.
			const content =
				name === 'Im1'
					? '/Im1 Do'
					: '% /Im1 Do BI\n(/Im1 Do, see BI report) Tj BI/W 1 /H 1 /CS /G /BPC 8 ID ( EI q 100 0 0 100 0 0 cm /Im2 % note\n Do Q BI /W 1 /H 1 /CS /G /BPC 8 ID x EI';
			page.node.set(PDFName.of('Contents'), context.register(context.stream(content)));
		}
		const doc = applyRedactions(
			addRedaction(createDocumentState(2), {
				id: 'r1',
				kind: 'area',
				pageNumber: 1,
				rect: { x: 0, y: 0, width: 612, height: 792 },
				rects: [{ x: 0, y: 0, width: 612, height: 792 }]
			})
		);
		const bytes = await exportEditorPdf(await source.save({ useObjectStreams: false }), doc, { rasterize: async () => PIXEL_PNG });
		const text = new TextDecoder('latin1').decode(bytes);
		expect(text).not.toContain('REDACTED-IMAGE');
		expect(text).toContain('KEPT-IMAGE');
	});

	it('fails a redacted export when the form cannot be read, rather than keep its fields and values', async () => {
		const source = await sourcePdf();
		const spy = vi.spyOn(PDFDocument.prototype, 'getForm').mockImplementation(() => {
			throw new Error('broken AcroForm');
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			await expect(
				exportEditorPdf(source, redacted(createDocumentState(3)), { rasterize: async () => PIXEL_PNG })
			).rejects.toThrow(/form could not be read/i);
		} finally {
			spy.mockRestore();
			warn.mockRestore();
		}
	});

	it('refuses to export applied redactions without a rasterizer', async () => {
		await expect(exportEditorPdf(await sourcePdf(), redacted(createDocumentState(3)), {})).rejects.toThrow(
			/rasteri/i
		);
	});
});

describe('drawnNames inline images', () => {
	// Each image's data holds " EI (" or " EI /Im1 Do": a first-EI reader would stop
	// there and then either swallow the real /Im2 Do in a string or count /Im1 as drawn.
	const after = ' EI /Im2 Do';

	it('ends unfiltered data at its computed size', () => {
		expect(drawnNames(`BI /W 6 /H 1 /CS /G /BPC 8 ID  EI (\xff${after}`)).toEqual(['/Im2']);
		expect(drawnNames(`BI /W 1 /H 2 /CS /RGB /BPC 8 ID  EI (\xff${after}`)).toEqual(['/Im2']);
	});

	it('ends data at its /L length', () => {
		expect(drawnNames(`BI /W 9 /H 9 /F /Fl /L 5 ID  EI (${after}`)).toEqual(['/Im2']);
	});

	it("ends ASCII85 and JPEG data at their own end markers", () => {
		expect(drawnNames(`BI /W 9 /H 9 /F /A85 ID a EI (b~>${after}`)).toEqual(['/Im2']);
		// The JPEG's APP0 segment and stuffed entropy bytes hold FF D9-like bytes that are not its end.
		const jpeg = '\xff\xd8\xff\xe0\x00\x09\xff\xd9 EI (\xff\xda\x00\x02x\xff\x00 EI (\xff\xd9';
		expect(drawnNames(`BI /W 9 /H 9 /F [/DCT] ID ${jpeg}${after}`)).toEqual(['/Im2']);
		expect(drawnNames(`BI% note\n/W 1 /H 1 /CS /G /BPC 8 ID (${after}`)).toEqual(['/Im2']);
	});

	it('reads only real top-level header entries and the real ID', () => {
		// An /L in a comment, an ID inside an indexed colour table string, and an /L in DecodeParms do not count.
		expect(drawnNames(`BI /W 6 /H 1 /CS /G /BPC 8 % /L 0\n ID  EI (\xff${after}`)).toEqual(['/Im2']);
		expect(drawnNames(`BI /W 6 /H 1 /CS [/I /G 1 ( ID x)] /BPC 8 ID  EI (\xff${after}`)).toEqual(['/Im2']);
		expect(drawnNames(`BI /W 6 /H 1 /CS /G /BPC 8 /DP << /L 0 >> ID  EI (\xff${after}`)).toEqual(['/Im2']);
		// An escaped /Filter name is still a filter, and a length in an array is not a length.
		expect(() => drawnNames(`BI /W 6 /H 1 /CS /G /BPC 8 /F#69lter /Fl ID  EI (\xff${after}`)).toThrow(/inline image/);
		expect(() => drawnNames(`BI /F /Fl /L [5] ID  EI (${after}`)).toThrow(/inline image/);
	});

	it('reads stream bytes 0x80-0x9F as themselves, not as Windows-1252', () => {
		expect(Array.from(bytesToText(new Uint8Array([0x80, 0x9c, 0xff, 0x41])), (char) => char.charCodeAt(0))).toEqual([
			0x80, 0x9c, 0xff, 0x41
		]);
	});

	it('fails rather than guess when the end cannot be found', () => {
		// Compressed data without /L has no stated end, even when an EI looks plausible.
		expect(() => drawnNames(`BI /W 9 /H 9 /F /Fl ID x EI /Im1 Do${after}`)).toThrow(/inline image/);
		expect(() => drawnNames(`BI /W 9 /H 9 /F /DCT ID \xff\xd8 EI (${after}`)).toThrow(/inline image/);
		expect(() => drawnNames('BI /W 1 /H 1 /CS /G /BPC 8')).toThrow(/inline image/);
	});
});
