// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, degrees } from 'pdf-lib';
import { emptyFormValue, formValuesOf, readFormFields } from './form-fields.js';

async function formPdf(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	const first = doc.addPage([612, 792]);
	const second = doc.addPage([612, 792]);
	const form = doc.getForm();

	const name = form.createTextField('name');
	name.setText('Ada');
	name.addToPage(first, { x: 72, y: 692, width: 200, height: 20 });

	const notes = form.createTextField('notes');
	notes.enableMultiline();
	notes.setMaxLength(200);
	notes.addToPage(second, { x: 72, y: 500, width: 300, height: 80 });

	const agree = form.createCheckBox('agree');
	agree.addToPage(first, { x: 72, y: 640, width: 14, height: 14 });

	const plan = form.createRadioGroup('plan');
	plan.addOptionToPage('basic', first, { x: 72, y: 600, width: 14, height: 14 });
	plan.addOptionToPage('pro', first, { x: 120, y: 600, width: 14, height: 14 });
	plan.select('pro');

	const country = form.createDropdown('country');
	country.addOptions(['Canada', 'France']);
	country.select('France');
	country.addToPage(first, { x: 72, y: 560, width: 120, height: 20 });

	const colors = form.createOptionList('colors');
	colors.addOptions(['Red', 'Green', 'Blue']);
	colors.enableMultiselect();
	colors.select(['Red', 'Blue']);
	colors.addToPage(first, { x: 72, y: 480, width: 120, height: 60 });

	const locked = form.createTextField('locked');
	locked.enableReadOnly();
	locked.addToPage(first, { x: 300, y: 692, width: 100, height: 20 });

	return await doc.save();
}

describe('readFormFields', () => {
	it('reads every AcroForm field with its type, value and options', async () => {
		const fields = await readFormFields(await formPdf());
		const byName = Object.fromEntries(fields.map((field) => [field.name, field]));
		expect(fields.map((field) => field.name)).toEqual([
			'name',
			'notes',
			'agree',
			'plan',
			'country',
			'colors',
			'locked'
		]);
		expect(byName.name).toMatchObject({ type: 'text', value: 'Ada', readOnly: false, multiline: false });
		expect(byName.notes).toMatchObject({ type: 'text', value: '', multiline: true, maxLength: 200 });
		expect(byName.agree).toMatchObject({ type: 'checkbox', value: 'Off' });
		expect(byName.agree?.widgets[0]?.exportValue).toBe('Yes');
		expect(byName.plan).toMatchObject({ type: 'radio', value: 'pro', options: ['basic', 'pro'] });
		expect(byName.plan?.widgets.map((widget) => widget.exportValue)).toEqual(['basic', 'pro']);
		expect(byName.country).toMatchObject({ type: 'combobox', value: 'France', options: ['Canada', 'France'] });
		expect(byName.colors).toMatchObject({ type: 'listbox', value: 'Red\nBlue', multiSelect: true });
		expect(byName.locked?.readOnly).toBe(true);
	});

	it('places widgets in page space (top-left origin) on their page', async () => {
		const fields = await readFormFields(await formPdf());
		const name = fields.find((field) => field.name === 'name');
		const notes = fields.find((field) => field.name === 'notes');
		// pdf-lib grows each widget by half its 1pt border on every side.
		expect(name?.widgets).toEqual([{ pageNumber: 1, rect: { x: 71.5, y: 79.5, width: 201, height: 21 } }]);
		expect(notes?.widgets[0]?.pageNumber).toBe(2);
	});

	it('follows a page /Rotate like the engine page sizes', async () => {
		const doc = await PDFDocument.load(await formPdf());
		doc.getPage(0).setRotation(degrees(90));
		const fields = await readFormFields(await doc.save());
		const name = fields.find((field) => field.name === 'name');
		// Turned 90°: PDF x runs down the view, PDF y runs right.
		expect(name?.widgets[0]?.rect).toEqual({ x: 691.5, y: 71.5, width: 21, height: 201 });
	});

	it('fails, instead of reporting no fields, when the form cannot be read', async () => {
		const bytes = await formPdf();
		const spy = vi.spyOn(PDFDocument.prototype, 'getForm').mockImplementation(() => {
			throw new Error('broken AcroForm');
		});
		try {
			await expect(readFormFields(bytes)).rejects.toThrow('broken AcroForm');
		} finally {
			spy.mockRestore();
		}
	});

	it('returns no fields for a document without a form', async () => {
		const doc = await PDFDocument.create();
		doc.addPage();
		expect(await readFormFields(await doc.save())).toEqual([]);
	});
});

describe('form values', () => {
	it('maps fields to upstream-style string values', async () => {
		const fields = await readFormFields(await formPdf());
		expect(formValuesOf(fields)).toEqual({
			name: 'Ada',
			notes: '',
			agree: 'Off',
			plan: 'pro',
			country: 'France',
			colors: 'Red\nBlue',
			locked: ''
		});
	});

	it('clears checkboxes and radios to Off and the rest to empty, like upstream', async () => {
		const fields = await readFormFields(await formPdf());
		const byName = Object.fromEntries(fields.map((field) => [field.name, field]));
		expect(emptyFormValue(byName.agree!)).toBe('Off');
		expect(emptyFormValue(byName.plan!)).toBe('Off');
		expect(emptyFormValue(byName.name!)).toBe('');
	});
});
