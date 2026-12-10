// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	addField,
	addRadioOption,
	nextFieldName,
	removeField,
	renameField,
	setWidgetRect,
	toDesignFields,
	updateField
} from './form-design.js';
import type { PdfEditorFormField } from './types.js';

const source: PdfEditorFormField[] = [
	{
		name: 'name',
		type: 'text',
		value: 'Ada',
		readOnly: false,
		options: [],
		multiline: false,
		multiSelect: false,
		widgets: [{ pageNumber: 1, rect: { x: 10, y: 10, width: 100, height: 20 } }]
	},
	{
		name: 'person.age',
		type: 'text',
		value: '',
		readOnly: false,
		options: [],
		multiline: false,
		multiSelect: false,
		widgets: [{ pageNumber: 1, rect: { x: 10, y: 40, width: 100, height: 20 } }]
	}
];
const rect = { x: 0, y: 0, width: 10, height: 10 };

describe('form design', () => {
	it('links source fields and names new fields after their type', () => {
		const fields = toDesignFields(source);
		expect(fields[0]!.sourceName).toBe('name');
		const { fields: next, field } = addField(fields, 'checkbox', 2, rect);
		expect(field).toMatchObject({ name: 'Checkbox 1', value: 'Off', widgets: [{ pageNumber: 2, exportValue: 'Yes' }] });
		expect(field.sourceName).toBeUndefined();
		expect(nextFieldName(next, 'checkbox')).toBe('Checkbox 2');
	});

	it('adds radio options as more buttons of the group', () => {
		const { fields } = addField([], 'radio', 1, rect);
		const next = addRadioOption(fields, 'Radio button 1', 1, { ...rect, x: 20 });
		expect(next[0]!.options).toEqual(['Option 1', 'Option 2']);
		expect(next[0]!.widgets.map((widget) => widget.exportValue)).toEqual(['Option 1', 'Option 2']);
	});

	it('renames a field and moves its value, refusing taken, dotted and grouped names', () => {
		const fields = toDesignFields(source);
		const values = { name: 'Ada', 'person.age': '' };
		const result = renameField(fields, values, 'name', 'fullName');
		expect(result).toMatchObject({ values: { fullName: 'Ada', 'person.age': '' } });
		expect('fields' in result && result.fields[0]).toMatchObject({ name: 'fullName', sourceName: 'name' });
		expect(renameField(fields, values, 'name', 'person.age')).toEqual({ error: 'A field named "person.age" already exists.' });
		expect(renameField(fields, values, 'name', 'a.b')).toEqual({ error: 'Field names cannot contain dots.' });
		expect(renameField(fields, values, 'person.age', 'age')).toEqual({ error: 'Fields inside a group keep their name.' });
		expect(renameField(fields, values, 'name', '  ')).toEqual({ error: 'Enter a field name.' });
	});

	it('updates, moves and removes fields, keeping the list when nothing changes', () => {
		const fields = toDesignFields(source);
		expect(updateField(fields, 'name', { readOnly: false })).toBe(fields);
		expect(updateField(fields, 'name', { required: true, maxLength: 5 })[0]).toMatchObject({ required: true, maxLength: 5 });
		expect(setWidgetRect(fields, 'name', 0, rect)[0]!.widgets[0]!.rect).toEqual(rect);
		expect(removeField(fields, 'missing')).toBe(fields);
		expect(removeField(fields, 'name').map((field) => field.name)).toEqual(['person.age']);
	});
});
