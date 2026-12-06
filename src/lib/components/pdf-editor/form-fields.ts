// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Framework-free AcroForm reader. Upstream fills forms through EmbedPDF's form
// plugin (PDFium); this port reads the fields with pdf-lib and shows them as
// HTML controls over the page. Values follow upstream's getFormValues():
// strings, with "Off" for an unchecked checkbox or an unselected radio group.
import type { PDFDocument, PDFPage } from 'pdf-lib';
import { pageViewTransform, pdfRectToPageRect, type Matrix } from './geometry.js';
import type {
	PdfEditorFormField,
	PdfEditorFormFieldType,
	PdfEditorFormValues,
	PdfEditorFormWidget
} from './types.js';

type PdfLib = typeof import('pdf-lib');

/** PDF.js's view box: the crop box clipped to the media box, as [x0, y0, x1, y1]. */
export function pageViewBox(page: PDFPage): [number, number, number, number] {
	const media = page.getMediaBox();
	const crop = page.getCropBox();
	const x0 = Math.max(media.x, crop.x);
	const y0 = Math.max(media.y, crop.y);
	const x1 = Math.min(media.x + media.width, crop.x + crop.width);
	const y1 = Math.min(media.y + media.height, crop.y + crop.height);
	return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : [media.x, media.y, media.x + media.width, media.y + media.height];
}

/** PDF user space -> page space transform of a page, like PDF.js's viewport at scale 1. */
export function pageMatrix(page: PDFPage): Matrix {
	return pageViewTransform(pageViewBox(page), page.getRotation().angle);
}

/** Map each widget dictionary to the 0-based index of the page that lists it. */
function widgetPages(pdf: PDFDocument, lib: PdfLib): Map<unknown, number> {
	const map = new Map<unknown, number>();
	pdf.getPages().forEach((page, index) => {
		const annots = page.node.Annots();
		if (!annots) return;
		for (let i = 0; i < annots.size(); i += 1) {
			const entry = annots.lookup(i);
			if (entry instanceof lib.PDFDict) map.set(entry, index);
		}
	});
	return map;
}

/** Read every AcroForm field of a loaded pdf-lib document. An unreadable form throws rather than reading as none. */
export function readFormFieldsFromDocument(pdf: PDFDocument, lib: PdfLib): PdfEditorFormField[] {
	const fields = pdf.getForm().getFields();
	const pages = pdf.getPages();
	const matrices = pages.map((page) => pageMatrix(page));
	const owners = widgetPages(pdf, lib);
	const result: PdfEditorFormField[] = [];
	for (const field of fields) {
		let type: PdfEditorFormFieldType;
		let value = '';
		let options: string[] = [];
		let multiline = false;
		let multiSelect = false;
		let maxLength: number | undefined;
		let exportValues: string[] = [];
		if (field instanceof lib.PDFTextField) {
			type = 'text';
			value = field.getText() ?? '';
			multiline = field.isMultiline();
			maxLength = field.getMaxLength();
		} else if (field instanceof lib.PDFCheckBox) {
			type = 'checkbox';
			const onValue = field.acroField.getOnValue()?.decodeText() ?? 'Yes';
			exportValues = [onValue];
			value = field.isChecked() ? onValue : 'Off';
		} else if (field instanceof lib.PDFRadioGroup) {
			type = 'radio';
			options = field.getOptions();
			exportValues = options;
			value = field.getSelected() ?? 'Off';
		} else if (field instanceof lib.PDFDropdown) {
			type = 'combobox';
			options = field.getOptions();
			value = field.getSelected()[0] ?? '';
		} else if (field instanceof lib.PDFOptionList) {
			type = 'listbox';
			options = field.getOptions();
			multiSelect = field.isMultiselect();
			value = field.getSelected().join('\n');
		} else if (field instanceof lib.PDFSignature) {
			type = 'signature';
		} else {
			type = 'button';
		}
		const widgets: PdfEditorFormWidget[] = [];
		field.acroField.getWidgets().forEach((widget, index) => {
			let pageIndex = owners.get(widget.dict);
			if (pageIndex === undefined) {
				const pageRef = widget.P();
				pageIndex = pageRef ? pages.findIndex((page) => page.ref === pageRef) : -1;
			}
			if (pageIndex === undefined || pageIndex < 0) return;
			const entry: PdfEditorFormWidget = {
				pageNumber: pageIndex + 1,
				rect: pdfRectToPageRect(matrices[pageIndex]!, widget.getRectangle())
			};
			const exportValue =
				type === 'radio' ? exportValues[index] : type === 'checkbox' ? exportValues[0] : undefined;
			if (exportValue !== undefined) entry.exportValue = exportValue;
			widgets.push(entry);
		});
		const entry: PdfEditorFormField = {
			name: field.getName(),
			type,
			value,
			readOnly: field.isReadOnly(),
			required: field.isRequired(),
			options,
			multiline,
			multiSelect,
			widgets
		};
		if (maxLength !== undefined) entry.maxLength = maxLength;
		result.push(entry);
	}
	return result;
}

/** Load PDF bytes with pdf-lib and read their AcroForm fields. */
export async function readFormFields(bytes: Uint8Array): Promise<PdfEditorFormField[]> {
	const lib = await import('pdf-lib');
	const pdf = await lib.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
	return readFormFieldsFromDocument(pdf, lib);
}

/** The values of `fields` as upstream's Record<string, string>. */
export function formValuesOf(fields: readonly PdfEditorFormField[]): PdfEditorFormValues {
	return Object.fromEntries(fields.map((field) => [field.name, field.value]));
}

/** The cleared value of a field, like upstream's Forms panel Clear. */
export function emptyFormValue(field: PdfEditorFormField): string {
	return field.type === 'checkbox' || field.type === 'radio' ? 'Off' : '';
}
