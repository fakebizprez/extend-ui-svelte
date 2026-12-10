// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Upstream's form design mode as plain data: the field list after adding,
// renaming, configuring, moving and deleting fields. Every function returns
// a new list (or the same list when nothing changed); export-pdf.ts writes
// the result with pdf-lib.
import type { PdfEditorFormField, PdfEditorFormFieldType, PdfEditorFormValues, PdfEditorRect } from './types.js';

/** A field in design: `sourceName` links it to the field it came from in the source PDF. */
export interface PdfEditorDesignField extends PdfEditorFormField {
	/** Name in the source PDF; unset for fields added in the editor. */
	sourceName?: string;
}

export type PdfEditorFieldPatch = Partial<
	Pick<PdfEditorFormField, 'readOnly' | 'required' | 'multiline' | 'multiSelect' | 'maxLength' | 'options'>
>;

/** Upstream's getFormFieldTypeLabel. */
export const FORM_FIELD_TYPE_LABELS: Record<PdfEditorFormFieldType, string> = {
	text: 'Text field',
	checkbox: 'Checkbox',
	radio: 'Radio button',
	combobox: 'Dropdown',
	listbox: 'List box',
	button: 'Button',
	signature: 'Signature field'
};

/** Size of a field dropped with a click, in page points. */
export const FORM_FIELD_SIZES: Record<PdfEditorFormFieldType, { width: number; height: number }> = {
	text: { width: 160, height: 22 },
	checkbox: { width: 14, height: 14 },
	radio: { width: 14, height: 14 },
	combobox: { width: 160, height: 22 },
	listbox: { width: 160, height: 60 },
	button: { width: 90, height: 24 },
	signature: { width: 180, height: 48 }
};

/** The source fields as design fields, each linked to its source name. */
export function toDesignFields(fields: readonly PdfEditorFormField[]): PdfEditorDesignField[] {
	return fields.map((field) => ({ ...field, sourceName: field.name }));
}

/** `<Type label> <n>`, with the first n no field uses yet. */
export function nextFieldName(fields: readonly PdfEditorFormField[], type: PdfEditorFormFieldType): string {
	const taken = new Set(fields.map((field) => field.name));
	for (let n = 1; ; n += 1) {
		const name = `${FORM_FIELD_TYPE_LABELS[type]} ${n}`;
		if (!taken.has(name)) return name;
	}
}

/** A new field with one widget, named after its type. */
export function addField(
	fields: readonly PdfEditorDesignField[],
	type: PdfEditorFormFieldType,
	pageNumber: number,
	rect: PdfEditorRect
): { fields: PdfEditorDesignField[]; field: PdfEditorDesignField } {
	const choice = type === 'combobox' || type === 'listbox';
	const field: PdfEditorDesignField = {
		name: nextFieldName(fields, type),
		type,
		value: type === 'checkbox' || type === 'radio' ? 'Off' : '',
		readOnly: false,
		required: false,
		options: choice ? ['Option 1', 'Option 2'] : type === 'radio' ? ['Option 1'] : [],
		multiline: false,
		multiSelect: false,
		widgets: [
			{
				pageNumber,
				rect,
				...(type === 'checkbox' ? { exportValue: 'Yes' } : type === 'radio' ? { exportValue: 'Option 1' } : {})
			}
		]
	};
	return { fields: [...fields, field], field };
}

/** Another button of a radio group, with the next free option value. */
export function addRadioOption(
	fields: readonly PdfEditorDesignField[],
	name: string,
	pageNumber: number,
	rect: PdfEditorRect
): PdfEditorDesignField[] {
	return fields.map((field) => {
		if (field.name !== name || field.type !== 'radio') return field;
		let n = field.options.length + 1;
		while (field.options.includes(`Option ${n}`)) n += 1;
		const value = `Option ${n}`;
		return {
			...field,
			options: [...field.options, value],
			widgets: [...field.widgets, { pageNumber, rect, exportValue: value }]
		};
	});
}

export function updateField(
	fields: readonly PdfEditorDesignField[],
	name: string,
	patch: PdfEditorFieldPatch
): PdfEditorDesignField[] {
	const index = fields.findIndex((field) => field.name === name);
	if (index < 0) return fields as PdfEditorDesignField[];
	const current = fields[index]!;
	const keys = Object.keys(patch) as (keyof PdfEditorFieldPatch)[];
	if (keys.every((key) => JSON.stringify(current[key]) === JSON.stringify(patch[key]))) {
		return fields as PdfEditorDesignField[];
	}
	const next = [...fields];
	next[index] = { ...current, ...patch };
	return next;
}

/**
 * Upstream's rename: a field cannot take a name another field has. Names
 * with dots are refused, since a dot nests fields in the AcroForm. The
 * field's value moves to the new name.
 */
export function renameField(
	fields: readonly PdfEditorDesignField[],
	values: PdfEditorFormValues,
	from: string,
	to: string
): { fields: PdfEditorDesignField[]; values: PdfEditorFormValues } | { error: string } {
	const name = to.trim();
	if (!name) return { error: 'Enter a field name.' };
	if (name === from) return { fields: fields as PdfEditorDesignField[], values };
	if (fields.some((field) => field.name === name)) return { error: `A field named "${name}" already exists.` };
	if (name.includes('.')) return { error: 'Field names cannot contain dots.' };
	const field = fields.find((item) => item.name === from);
	if (!field) return { error: `There is no field named "${from}".` };
	if (field.sourceName?.includes('.')) return { error: 'Fields inside a group keep their name.' };
	const { [from]: value, ...rest } = values;
	return {
		fields: fields.map((item) => (item.name === from ? { ...item, name } : item)),
		values: value === undefined ? rest : { ...rest, [name]: value }
	};
}

export function removeField(fields: readonly PdfEditorDesignField[], name: string): PdfEditorDesignField[] {
	const next = fields.filter((field) => field.name !== name);
	return next.length === fields.length ? (fields as PdfEditorDesignField[]) : next;
}

/** Move or resize one widget of a field. */
export function setWidgetRect(
	fields: readonly PdfEditorDesignField[],
	name: string,
	index: number,
	rect: PdfEditorRect
): PdfEditorDesignField[] {
	return fields.map((field) =>
		field.name === name && field.widgets[index]
			? { ...field, widgets: field.widgets.map((widget, i) => (i === index ? { ...widget, rect } : widget)) }
			: field
	);
}
