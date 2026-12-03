// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Generates the two-page AcroForm fixture used by the PDF editor tests and
// the docs page: text, multiline text, checkbox, radio, dropdown and list
// fields, plus a line of sensitive text to redact.
// Usage: node tests/fixtures/generate-pdf-form.mjs
//
// Writes tests/fixtures/form.pdf and a served copy to static/fixtures/form.pdf.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');

async function main() {
	const doc = await PDFDocument.create();
	doc.setTitle('Account application');
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const bold = await doc.embedFont(StandardFonts.HelveticaBold);
	const form = doc.getForm();
	/**
	 * @param {import('pdf-lib').PDFPage} page
	 * @param {string} value
	 * @param {number} x
	 * @param {number} y
	 */
	const text = (page, value, x, y, size = 12, face = font) =>
		page.drawText(value, { x, y, size, font: face, color: rgb(0.1, 0.1, 0.1) });

	const first = doc.addPage([612, 792]);
	text(first, 'Account application', 72, 720, 20, bold);
	text(first, 'Full name', 72, 676);
	const fullName = form.createTextField('fullName');
	fullName.addToPage(first, { x: 180, y: 670, width: 260, height: 22 });

	text(first, 'Account number: 4111 1111 1111 1111', 72, 630);
	text(first, 'Routing number: 021000021', 72, 610);

	const agree = form.createCheckBox('agree');
	agree.addToPage(first, { x: 72, y: 566, width: 14, height: 14 });
	text(first, 'I agree to the terms', 94, 568);

	text(first, 'Plan', 72, 530);
	const plan = form.createRadioGroup('plan');
	plan.addOptionToPage('basic', first, { x: 180, y: 526, width: 14, height: 14 });
	text(first, 'Basic', 200, 528);
	plan.addOptionToPage('pro', first, { x: 260, y: 526, width: 14, height: 14 });
	text(first, 'Pro', 280, 528);

	text(first, 'Country', 72, 490);
	const country = form.createDropdown('country');
	country.addOptions(['Canada', 'France', 'Germany', 'Japan']);
	country.addToPage(first, { x: 180, y: 484, width: 160, height: 22 });

	const second = doc.addPage([612, 792]);
	text(second, 'Additional details', 72, 720, 16, bold);
	text(second, 'Notes', 72, 676);
	const notes = form.createTextField('notes');
	notes.enableMultiline();
	notes.addToPage(second, { x: 180, y: 600, width: 300, height: 90 });

	text(second, 'Favourite colors', 72, 560);
	const colors = form.createOptionList('colors');
	colors.addOptions(['Red', 'Green', 'Blue']);
	colors.enableMultiselect();
	colors.addToPage(second, { x: 180, y: 500, width: 140, height: 66 });

	text(second, 'Sign here:', 72, 300);
	second.drawLine({ start: { x: 150, y: 296 }, end: { x: 400, y: 296 }, thickness: 1, color: rgb(0.4, 0.4, 0.4) });

	const bytes = await doc.save();
	const targets = [
		join(repoRoot, 'tests', 'fixtures', 'form.pdf'),
		join(repoRoot, 'static', 'fixtures', 'form.pdf')
	];
	for (const target of targets) {
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, bytes);
		console.log(`wrote ${target} (2 pages, ${bytes.length} bytes)`);
	}
}

await main();
