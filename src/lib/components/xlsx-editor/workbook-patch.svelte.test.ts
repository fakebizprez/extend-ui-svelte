// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Export patcher: edits are written into the original package so every part
// the editor did not touch (styles, theme, column widths, merges, frozen
// panes, sheet order) survives. Runs in the jsdom (client) project for
// DOMParser; round-trips tests/fixtures/formatted.xlsx.
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { read } from 'xlsx';
import { readWorkbookFormatting } from '../../engines/xlsx/formatting.js';
import { XlsxCellError } from '../../engines/xlsx/xlsx.js';
import { patchWorkbookBytes } from './workbook-patch.js';

const fixture = () => new Uint8Array(readFileSync('tests/fixtures/formatted.xlsx'));
const REVENUE = 'xl/worksheets/sheet1.xml';
const NOTES = 'xl/worksheets/sheet2.xml';

async function parts(bytes: Uint8Array): Promise<Record<string, string>> {
	const zip = await JSZip.loadAsync(bytes);
	const out: Record<string, string> = {};
	for (const path of Object.keys(zip.files).sort()) {
		if (!zip.files[path]?.dir) out[path] = (await zip.file(path)?.async('string')) ?? '';
	}
	return out;
}

/** The `<c>` element of one cell in a sheet part, as text. */
function cellXml(sheetXml: string, ref: string): string | undefined {
	return new RegExp(`<c r="${ref}"(?:[^>]*/>|[^>]*>.*?</c>)`).exec(sheetXml)?.[0];
}

/** A one-sheet package written by hand, for SpreadsheetML features the fixture lacks. */
async function minimalPackage(
	sheetData: string,
	{ calcChain = false, extraSheet = '' }: { calcChain?: boolean; extraSheet?: string } = {}
): Promise<Uint8Array> {
	const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
	const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
	const zip = new JSZip();
	zip.file(
		'[Content_Types].xml',
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${
			calcChain
				? '<Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/>'
				: ''
		}</Types>`
	);
	zip.file(
		'_rels/.rels',
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`
	);
	zip.file(
		'xl/workbook.xml',
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="Total">Data!$B$1</definedName></definedNames><extLst/></workbook>`
	);
	zip.file(
		'xl/_rels/workbook.xml.rels',
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/>${
			calcChain ? `<Relationship Id="rId9" Type="${rel}/calcChain" Target="calcChain.xml"/>` : ''
		}</Relationships>`
	);
	zip.file(
		'xl/worksheets/sheet1.xml',
		`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${main}"><dimension ref="A1:B3"/><sheetData>${sheetData}</sheetData>${extraSheet}</worksheet>`
	);
	if (calcChain) {
		zip.file(
			'xl/calcChain.xml',
			`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<calcChain xmlns="${main}"><c r="B1" i="1"/></calcChain>`
		);
	}
	return zip.generateAsync({ type: 'uint8array' });
}

describe('patchWorkbookBytes', () => {
	it('returns the original package when nothing changed', async () => {
		const original = fixture();
		const out = await patchWorkbookBytes(original, [{ name: 'Revenue', cells: [] }]);
		expect(await parts(out)).toEqual(await parts(original));
	});

	it("keeps a value edit's number format and every part it did not touch", async () => {
		const original = fixture();
		const out = await patchWorkbookBytes(original, [
			{ name: 'Revenue', cells: [{ row: 1, col: 1, content: { value: 12345.25 } }] }
		]);
		const before = await parts(original);
		const after = await parts(out);

		// Same parts; only the edited sheet and the workbook (recalc flag) differ.
		expect(Object.keys(after)).toEqual(Object.keys(before));
		for (const path of ['xl/styles.xml', 'xl/theme/theme1.xml', NOTES, '[Content_Types].xml']) {
			expect(after[path], path).toBe(before[path]);
		}
		// B2 keeps style 2 (currency) and its neighbors are byte-identical.
		expect(cellXml(after[REVENUE] ?? '', 'B2')).toBe('<c r="B2" s="2"><v>12345.25</v></c>');
		for (const ref of ['A2', 'C2', 'J2', 'K2', 'L2', 'A1', 'A33']) {
			expect(cellXml(after[REVENUE] ?? '', ref), ref).toBe(cellXml(before[REVENUE] ?? '', ref));
		}
		// Frozen pane, column widths and merges are untouched.
		for (const part of ['<sheetViews>', '<cols>', '<mergeCells']) {
			const slice = (xml: string) => xml.slice(xml.indexOf(part), xml.indexOf(part) + 400);
			expect(slice(after[REVENUE] ?? ''), part).toBe(slice(before[REVENUE] ?? ''));
		}
		// The whole formatting model (styles, widths, merges, panes) reads back equal.
		expect(await readWorkbookFormatting(out)).toEqual(await readWorkbookFormatting(original));
		const workbook = read(out, { type: 'array' });
		expect(workbook.SheetNames).toEqual(['Revenue', 'Notes']);
		expect(workbook.Sheets.Revenue?.B2).toMatchObject({ t: 'n', v: 12345.25, w: '$12,345.25' });
	});

	it('asks spreadsheet apps to recalculate on open', async () => {
		const out = await patchWorkbookBytes(fixture(), [
			{ name: 'Revenue', cells: [{ row: 1, col: 1, content: { value: 1 } }] }
		]);
		const workbook = (await parts(out))['xl/workbook.xml'] ?? '';
		expect(workbook).toMatch(/<calcPr fullCalcOnLoad="1"\/>\s*<\/workbook>/);
		expect(workbook).toContain('<sheet name="Revenue" sheetId="1" r:id="rId2"/>');
	});

	it('writes formulas with their saved result and keeps the style', async () => {
		const out = await patchWorkbookBytes(fixture(), [
			{
				name: 'Revenue',
				cells: [
					{ row: 1, col: 9, content: { value: 42, formula: 'SUM(B2:E2)' } },
					{ row: 2, col: 9, content: { value: 'n/a', formula: 'IF(B3>0,"n/a","")' } },
					{ row: 3, col: 9, content: { value: new XlsxCellError('#DIV/0!'), formula: '1/0' } },
					{ row: 4, col: 9, content: { value: true, formula: '1=1' } }
				]
			}
		]);
		const sheet = (await parts(out))[REVENUE] ?? '';
		expect(cellXml(sheet, 'J2')).toBe('<c r="J2" s="3"><f>SUM(B2:E2)</f><v>42</v></c>');
		expect(cellXml(sheet, 'J3')).toBe(
			'<c r="J3" s="3" t="str"><f>IF(B3&gt;0,"n/a","")</f><v>n/a</v></c>'
		);
		expect(cellXml(sheet, 'J4')).toBe('<c r="J4" s="3" t="e"><f>1/0</f><v>#DIV/0!</v></c>');
		expect(cellXml(sheet, 'J5')).toBe('<c r="J5" s="3" t="b"><f>1=1</f><v>1</v></c>');
		const revenue = read(out, { type: 'array' }).Sheets.Revenue;
		expect(revenue?.J2).toMatchObject({ v: 42, f: 'SUM(B2:E2)' });
		expect(revenue?.J4).toMatchObject({ t: 'e', w: '#DIV/0!' });
	});

	it('writes text, booleans and errors with their types', async () => {
		const out = await patchWorkbookBytes(fixture(), [
			{
				name: 'Notes',
				cells: [
					{ row: 1, col: 0, content: { value: '  spaced & <tagged>  ' } },
					{ row: 1, col: 1, content: { value: false } },
					{ row: 2, col: 1, content: { value: new XlsxCellError('#N/A') } },
					{ row: 2, col: 0, content: { value: '=not a formula' } }
				]
			}
		]);
		const notes = read(out, { type: 'array' }).Sheets.Notes;
		expect(notes?.A2).toMatchObject({ t: 's', v: '  spaced & <tagged>  ' });
		expect(notes?.B2).toMatchObject({ t: 'b', v: false });
		expect(notes?.B3).toMatchObject({ t: 'e', w: '#N/A' });
		expect(notes?.A3).toMatchObject({ t: 's', v: '=not a formula' });
		expect(notes?.A3?.f).toBeUndefined();
	});

	it('adds new cells and rows in order and widens the dimension', async () => {
		const out = await patchWorkbookBytes(fixture(), [
			{
				name: 'Revenue',
				cells: [
					{ row: 1, col: 12, content: { value: 'note' } },
					{ row: 39, col: 0, content: { value: 7 } },
					{ row: 32, col: 7, content: { value: 'after merge' } }
				]
			}
		]);
		const sheet = (await parts(out))[REVENUE] ?? '';
		expect(sheet).toContain('<dimension ref="A1:M40"/>');
		// M2 goes after L2; row 40 after row 34; H33 after the merged A33.
		expect(sheet).toMatch(/<c r="L2" [^>]*>.*?<\/c><c r="M2" t="inlineStr"><is><t xml:space="preserve">note<\/t><\/is><\/c><\/row>/);
		expect(sheet).toMatch(/<row r="34">.*?<\/row>\s*<row r="40"><c r="A40"><v>7<\/v><\/c><\/row>/s);
		expect(sheet).toMatch(/<c r="A33" s="8".*?<\/c><c r="H33" t="inlineStr">/);
		const revenue = read(out, { type: 'array' }).Sheets.Revenue;
		expect(revenue?.M2?.v).toBe('note');
		expect(revenue?.A40?.v).toBe(7);
		expect(revenue?.['!ref']).toBe('A1:M40');
	});

	it('widens the dimension toward cells edited above or left of it', async () => {
		const zip = await JSZip.loadAsync(await minimalPackage('<row r="3"><c r="C3"><v>1</v></c></row>'));
		const sheetXml = (await zip.file('xl/worksheets/sheet1.xml')?.async('string')) ?? '';
		zip.file('xl/worksheets/sheet1.xml', sheetXml.replace('A1:B3', 'C3:D4'));
		const out = await patchWorkbookBytes(await zip.generateAsync({ type: 'uint8array' }), [
			{ name: 'Data', cells: [{ row: 0, col: 0, content: { value: 2, formula: '1+1' } }] }
		]);
		expect((await parts(out))['xl/worksheets/sheet1.xml']).toContain('<dimension ref="A1:D4"/>');
		expect(read(out, { type: 'array', cellFormula: true }).Sheets.Data?.A1).toMatchObject({ v: 2, f: '1+1' });
	});

	it('creates a stylesheet for style edits to a workbook that has none', async () => {
		const out = await patchWorkbookBytes(await minimalPackage('<row r="1"><c r="A1"><v>1</v></c></row>'), [
			{ name: 'Data', cells: [{ row: 0, col: 0, style: { bold: true, fill: '#ff0000' } }] }
		]);
		const after = await parts(out);
		expect(after['xl/styles.xml']).toContain('<b/>');
		expect(after['xl/styles.xml']).toContain('rgb="FFFF0000"');
		expect(after['xl/_rels/workbook.xml.rels']).toMatch(/Type="[^"]*\/styles" Target="styles.xml"/);
		expect(after['[Content_Types].xml']).toContain(
			'<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
		);
		expect(cellXml(after['xl/worksheets/sheet1.xml'] ?? '', 'A1')).toBe('<c r="A1" s="1"><v>1</v></c>');
		const formatting = await readWorkbookFormatting(out);
		expect(JSON.stringify(formatting)).toMatch(/bold/i);
	});

	it('clears a cell but keeps its format, and drops unformatted blanks', async () => {
		const out = await patchWorkbookBytes(fixture(), [
			{
				name: 'Revenue',
				cells: [{ row: 32, col: 0, content: { value: null } }]
			},
			{ name: 'Notes', cells: [{ row: 1, col: 1, content: { value: null } }] }
		]);
		const all = await parts(out);
		expect(cellXml(all[REVENUE] ?? '', 'A33')).toBe('<c r="A33" s="8"/>');
		expect(all[REVENUE]).toContain('<mergeCell ref="A33:F33"/>');
		expect(cellXml(all[NOTES] ?? '', 'B2')).toBeUndefined();
		expect(read(out, { type: 'array' }).Sheets.Notes?.B2).toBeUndefined();
	});

	it('gives a cell the format sort or fill moved there, with toolbar edits over it', async () => {
		const original = fixture();
		const before = await readWorkbookFormatting(original);
		const out = await patchWorkbookBytes(original, [
			{
				name: 'Revenue',
				cells: [
					{ row: 0, col: 0, base: 2 },
					{ row: 1, col: 0, base: 2, style: { bold: true } }
				]
			}
		]);
		const formatting = await readWorkbookFormatting(out);
		expect(formatting.sheets.Revenue?.cellStyles['0:0']).toBe(2);
		// The General format (0) moved over a formatted cell is written, not left to the row's.
		const general = await patchWorkbookBytes(original, [{ name: 'Revenue', cells: [{ row: 1, col: 1, base: 0 }] }]);
		expect(cellXml((await parts(general))[REVENUE] ?? '', 'B2')).toContain('s="0"');
		expect((await readWorkbookFormatting(general)).sheets.Revenue?.cellStyles['1:1']).toBe(0);
		expect(formatting.styles[formatting.sheets.Revenue?.cellStyles['1:0'] ?? 0]).toEqual({
			...before.styles[2],
			bold: true
		});
	});

	it('writes bold, alignment and fill edits as new cell formats over the old one', async () => {
		const original = fixture();
		const out = await patchWorkbookBytes(original, [
			{
				name: 'Revenue',
				cells: [
					{ row: 1, col: 1, style: { bold: true } },
					{ row: 2, col: 1, style: { bold: true } },
					{ row: 1, col: 0, style: { align: 'center', fill: '#ff0000' } },
					{ row: 0, col: 0, style: { bold: false } }
				]
			}
		]);
		const formatting = await readWorkbookFormatting(out);
		const before = await readWorkbookFormatting(original);
		// Existing formats are untouched; edits append new ones.
		expect(formatting.styles.slice(0, before.styles.length)).toEqual(before.styles);
		const revenue = formatting.sheets.Revenue;
		const b2 = revenue?.cellStyles['1:1'] ?? 0;
		expect(b2).toBeGreaterThanOrEqual(before.styles.length);
		// Same edit over the same format reuses one new entry.
		expect(revenue?.cellStyles['2:1']).toBe(b2);
		expect(formatting.styles[b2]).toEqual({ ...before.styles[2], bold: true });
		const a2 = formatting.styles[revenue?.cellStyles['1:0'] ?? 0];
		expect(a2).toEqual({ ...before.styles[7], horizontal: 'center', fill: '#FF0000' });
		const a1 = formatting.styles[revenue?.cellStyles['0:0'] ?? 0];
		expect(a1?.bold).toBeUndefined();
		expect(a1?.fill).toBe(before.styles[1]?.fill);
		// The number format comes along with the cloned format.
		expect(read(out, { type: 'array' }).Sheets.Revenue?.B2?.w).toBe('$10,000.50');
	});

	it('writes font, color, vertical alignment and wrap edits', async () => {
		const original = fixture();
		const out = await patchWorkbookBytes(original, [
			{
				name: 'Revenue',
				cells: [
					{
						row: 1,
						col: 1,
						style: {
							italic: true,
							underline: true,
							strike: true,
							fontName: 'Georgia',
							fontSize: 14,
							color: '#ff0000',
							vertical: 'top',
							wrap: true
						}
					},
					// Turning off what the file's own font has.
					{ row: 32, col: 0, style: { italic: false, wrap: false } }
				]
			}
		]);
		const formatting = await readWorkbookFormatting(out);
		const before = await readWorkbookFormatting(original);
		const b2 = formatting.styles[formatting.sheets.Revenue?.cellStyles['1:1'] ?? 0];
		expect(b2).toEqual({
			...before.styles[2],
			italic: true,
			underline: 'single',
			strike: true,
			fontName: 'Georgia',
			fontSize: 14,
			color: '#FF0000',
			vertical: 'top',
			wrap: true
		});
		const a33 = formatting.styles[formatting.sheets.Revenue?.cellStyles['32:0'] ?? 0];
		expect(a33?.italic).toBeUndefined();
		expect(a33?.wrap).toBeUndefined();
		expect(a33?.vertical).toBe('top');
		expect(read(out, { type: 'array' }).Sheets.Revenue?.B2?.w).toBe('$10,000.50');
	});

	it('writes borders, removes fills and borders, and sets number formats', async () => {
		const original = fixture();
		const out = await patchWorkbookBytes(original, [
			{
				name: 'Revenue',
				cells: [
					{ row: 1, col: 1, style: { border: { top: { style: 'thin', color: '#111827' }, left: { style: 'thick' } } } },
					// A1 has a fill and a bottom border in the file.
					{ row: 0, col: 0, style: { fill: null, border: { bottom: null } } },
					{ row: 2, col: 1, style: { numberFormat: '0.00%' } },
					{ row: 3, col: 1, style: { numberFormat: 'General' } },
					{ row: 4, col: 1, style: { numberFormat: '0.00%' } }
				]
			}
		]);
		const formatting = await readWorkbookFormatting(out);
		const revenue = formatting.sheets.Revenue;
		const b2 = formatting.styles[revenue?.cellStyles['1:1'] ?? 0];
		expect(b2?.border).toEqual({ top: { style: 'thin', color: '#111827' }, left: { style: 'thick' } });
		const a1 = formatting.styles[revenue?.cellStyles['0:0'] ?? 0];
		expect(a1?.fill).toBeUndefined();
		expect(a1?.border?.bottom).toBeUndefined();
		expect(a1?.bold).toBe(true);
		const sheet = read(out, { type: 'array', cellNF: true }).Sheets.Revenue;
		expect(sheet?.B3?.z).toBe('0.00%');
		expect(sheet?.B4?.z ?? 'General').toBe('General');
		// One number format entry serves every cell that uses the code.
		const styles = (await parts(out))['xl/styles.xml'] ?? '';
		expect(styles.match(/formatCode="0\.00%"/g)).toHaveLength(1);
	});

	it('replaces the merged ranges of a sheet, in schema order', async () => {
		const out = await patchWorkbookBytes(fixture(), [
			{
				name: 'Revenue',
				cells: [],
				merges: [
					{ startRow: 0, startCol: 0, endRow: 0, endCol: 2 },
					{ startRow: 32, startCol: 0, endRow: 32, endCol: 5 }
				]
			},
			{ name: 'Notes', cells: [], merges: [{ startRow: 1, startCol: 1, endRow: 2, endCol: 1 }] }
		]);
		const formatting = await readWorkbookFormatting(out);
		expect(formatting.sheets.Revenue?.merges).toEqual([
			{ startRow: 0, startCol: 0, endRow: 0, endCol: 2 },
			{ startRow: 32, startCol: 0, endRow: 32, endCol: 5 }
		]);
		expect(formatting.sheets.Notes?.merges).toEqual([{ startRow: 1, startCol: 1, endRow: 2, endCol: 1 }]);
		const notes = (await parts(out))[NOTES] ?? '';
		// mergeCells follows sheetData and comes before pageMargins and the rest.
		expect(notes.indexOf('<mergeCells')).toBeGreaterThan(notes.indexOf('</sheetData>'));
		const after = /<(pageMargins|pageSetup|headerFooter|drawing|tableParts|extLst)\b/.exec(notes);
		if (after) expect(notes.indexOf('<mergeCells')).toBeLessThan(after.index);

		const unmerged = await patchWorkbookBytes(out, [{ name: 'Revenue', cells: [], merges: [] }]);
		expect((await parts(unmerged))[REVENUE]).not.toContain('mergeCell');
	});

	it('adds and removes sheets to match the given sheet list', async () => {
		const out = await patchWorkbookBytes(
			fixture(),
			[{ name: 'Plan', cells: [{ row: 0, col: 0, content: { value: 'Budget' } }, { row: 1, col: 1, content: { value: 5 } }] }],
			{ sheetNames: ['Revenue', 'Plan'] }
		);
		const workbook = read(out, { type: 'array' });
		expect(workbook.SheetNames).toEqual(['Revenue', 'Plan']);
		expect(workbook.Sheets.Plan?.A1?.v).toBe('Budget');
		expect(workbook.Sheets.Plan?.B2?.v).toBe(5);
		expect(workbook.Sheets.Revenue?.B2?.v).toBe(10000.5);
		const all = await parts(out);
		// Notes is gone; Plan's new part reuses the free part name, with one content type and relationship.
		expect(Object.values(all).some((xml) => xml.includes('Avery Chen'))).toBe(false);
		const worksheets = Object.keys(all).filter((path) => /^xl\/worksheets\/[^/]+\.xml$/.test(path));
		expect(worksheets).toHaveLength(2);
		expect(all['[Content_Types].xml']?.match(/worksheet\+xml/g)).toHaveLength(2);
		expect(all['xl/_rels/workbook.xml.rels']?.match(/\/worksheet"/g)).toHaveLength(2);
		expect((await readWorkbookFormatting(out)).sheets.Revenue).toEqual(
			(await readWorkbookFormatting(fixture())).sheets.Revenue
		);
	});

	it('writes resized column widths, splitting the ranges they fall in', async () => {
		const out = await patchWorkbookBytes(fixture(), [
			// B sits in the file's B:I range; K has no width; L has its own.
			{ name: 'Revenue', cells: [], columnWidths: { 1: 200, 10: 150, 11: 64 } }
		]);
		const before = (await readWorkbookFormatting(fixture())).sheets.Revenue?.columnWidths ?? {};
		const after = (await readWorkbookFormatting(out)).sheets.Revenue?.columnWidths ?? {};
		expect(after).toEqual({ ...before, 1: 200, 10: 150, 11: 64 });
		const xml = (await parts(out))[REVENUE] ?? '';
		expect(xml.indexOf('<cols>')).toBeLessThan(xml.indexOf('<sheetData'));

		const notes = await patchWorkbookBytes(fixture(), [{ name: 'Notes', cells: [], columnWidths: { 0: 300 } }]);
		const notesXml = (await parts(notes))[NOTES] ?? '';
		expect(notesXml.indexOf('<cols>')).toBeGreaterThan(-1);
		expect(notesXml.indexOf('<cols>')).toBeLessThan(notesXml.indexOf('<sheetData'));
		expect((await readWorkbookFormatting(notes)).sheets.Notes?.columnWidths).toEqual({ 0: 300 });
	});

	it('gives a new cell the format of its row or column, as spreadsheets do', async () => {
		const bytes = await minimalPackage(
			'<row r="1"><c r="A1"><v>1</v></c></row><row r="2" s="1" customFormat="1"><c r="A2" s="1"><v>2</v></c></row>',
			{ extraSheet: '' }
		);
		const zip = await JSZip.loadAsync(bytes);
		const sheet = (await zip.file('xl/worksheets/sheet1.xml')?.async('string')) ?? '';
		zip.file(
			'xl/worksheets/sheet1.xml',
			sheet.replace('<sheetData>', '<cols><col min="3" max="3" width="9" style="2"/></cols><sheetData>')
		);
		const withCols = await zip.generateAsync({ type: 'uint8array' });
		const out = await patchWorkbookBytes(withCols, [
			{
				name: 'Data',
				cells: [
					{ row: 1, col: 1, content: { value: 3 } },
					{ row: 0, col: 2, content: { value: 4 } }
				]
			}
		]);
		const xml = (await parts(out))['xl/worksheets/sheet1.xml'] ?? '';
		expect(cellXml(xml, 'B2')).toBe('<c r="B2" s="1"><v>3</v></c>');
		expect(cellXml(xml, 'C1')).toBe('<c r="C1" s="2"><v>4</v></c>');
	});

	it('rewrites cells that shared an edited formula as their own formulas', async () => {
		const bytes = await minimalPackage(
			'<row r="1"><c r="A1"><v>1</v></c><c r="B1"><f t="shared" ref="B1:B3" si="0">A1*2</f><v>2</v></c></row>' +
				'<row r="2"><c r="A2"><v>2</v></c><c r="B2"><f t="shared" si="0"/><v>4</v></c></row>' +
				'<row r="3"><c r="A3"><v>3</v></c><c r="B3"><f t="shared" si="0"/><v>6</v></c></row>'
		);
		const out = await patchWorkbookBytes(bytes, [
			{
				name: 'Data',
				cells: [{ row: 0, col: 1, content: { value: 5 } }],
				formulas: { '1:1': 'A2*2', '2:1': 'A3*2' }
			}
		]);
		const xml = (await parts(out))['xl/worksheets/sheet1.xml'] ?? '';
		expect(cellXml(xml, 'B1')).toBe('<c r="B1"><v>5</v></c>');
		expect(cellXml(xml, 'B2')).toBe('<c r="B2"><f>A2*2</f><v>4</v></c>');
		expect(cellXml(xml, 'B3')).toBe('<c r="B3"><f>A3*2</f><v>6</v></c>');
	});

	it('drops the calculation chain, which lists formula cells that may be gone', async () => {
		const bytes = await minimalPackage(
			'<row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>A1*2</f><v>2</v></c></row>',
			{ calcChain: true }
		);
		const out = await patchWorkbookBytes(bytes, [
			{ name: 'Data', cells: [{ row: 0, col: 1, content: { value: 9 } }] }
		]);
		const all = await parts(out);
		expect(all['xl/calcChain.xml']).toBeUndefined();
		expect(all['xl/_rels/workbook.xml.rels']).not.toContain('calcChain');
		expect(all['[Content_Types].xml']).not.toContain('calcChain');
		// calcPr goes before extLst, where the schema wants it.
		expect(all['xl/workbook.xml']).toContain(
			'</definedNames><calcPr fullCalcOnLoad="1"/><extLst/></workbook>'
		);
	});

	describe('when sheets are removed or added', () => {
		/** The fixture with a calculation chain, as Excel writes one. */
		async function fixtureWithCalcChain(): Promise<Uint8Array> {
			const zip = await JSZip.loadAsync(fixture());
			const rels = (await zip.file('xl/_rels/workbook.xml.rels')?.async('string')) ?? '';
			const types = (await zip.file('[Content_Types].xml')?.async('string')) ?? '';
			zip.file(
				'xl/_rels/workbook.xml.rels',
				rels.replace(
					'</Relationships>',
					'<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain" Target="calcChain.xml"/></Relationships>'
				)
			);
			zip.file(
				'[Content_Types].xml',
				types.replace(
					'</Types>',
					'<Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/></Types>'
				)
			);
			zip.file(
				'xl/calcChain.xml',
				'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<calcChain xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><c r="B1" i="2"/></calcChain>'
			);
			return zip.generateAsync({ type: 'uint8array' });
		}

		it('drops the calculation chain and asks for a recalculation when a sheet is deleted', async () => {
			// The chain may list the deleted sheet's cells, and formulas that read it hold stale results.
			const out = await patchWorkbookBytes(await fixtureWithCalcChain(), [], { sheetNames: ['Revenue'] });
			const all = await parts(out);
			expect(all['xl/calcChain.xml']).toBeUndefined();
			expect(all['xl/_rels/workbook.xml.rels']).not.toContain('calcChain');
			expect(all['[Content_Types].xml']).not.toContain('calcChain');
			expect(all['xl/workbook.xml']).toContain('fullCalcOnLoad="1"');
		});

		it('keeps the calculation chain when sheets are only added or reordered', async () => {
			const out = await patchWorkbookBytes(await fixtureWithCalcChain(), [], {
				sheetNames: ['Notes', 'Revenue', 'Plan']
			});
			const all = await parts(out);
			expect(all['xl/calcChain.xml']).toContain('<c r="B1" i="2"/>');
			expect(all['xl/_rels/workbook.xml.rels']).toContain('calcChain');
			expect(all['xl/workbook.xml']).not.toContain('fullCalcOnLoad');
		});
	});

	it('numbers rows and cells that the file left implicit before inserting', async () => {
		const bytes = await minimalPackage(
			'<row><c><v>1</v></c><c><v>2</v></c></row><row><c><v>3</v></c></row>'
		);
		const out = await patchWorkbookBytes(bytes, [
			{ name: 'Data', cells: [{ row: 1, col: 1, content: { value: 4 } }] }
		]);
		const data = read(out, { type: 'array' }).Sheets.Data;
		expect([data?.A1?.v, data?.B1?.v, data?.A2?.v, data?.B2?.v]).toEqual([1, 2, 3, 4]);
	});

	it('rejects bytes that are not an .xlsx package', async () => {
		await expect(patchWorkbookBytes(new Uint8Array([1, 2, 3]), [])).rejects.toThrow();
		const zip = new JSZip();
		zip.file('hello.txt', 'hi');
		const notWorkbook = await zip.generateAsync({ type: 'uint8array' });
		await expect(
			patchWorkbookBytes(notWorkbook, [{ name: 'X', cells: [{ row: 0, col: 0, content: { value: 1 } }] }])
		).rejects.toThrow('not an .xlsx workbook');
	});

	it('rejects a sheet name the workbook does not have', async () => {
		await expect(
			patchWorkbookBytes(fixture(), [
				{ name: 'Missing', cells: [{ row: 0, col: 0, content: { value: 1 } }] }
			])
		).rejects.toThrow('Missing');
	});
});
