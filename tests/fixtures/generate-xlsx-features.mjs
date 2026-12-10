// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Generates tests/fixtures/features.xlsx: one "Pipeline" sheet with a hidden
// row (4) and column (F), conditional formats (cellIs, containsText, a color
// scale, a data bar, an icon set and a formula expression, each with dxf
// styles where Excel uses them), a rich
// text shared string, long text that spills into empty neighbours (left and
// right aligned), a wrapped cell in a row that stores no height, and
// formulas with cached values; and an "Orders" sheet holding an Excel table
// (A1:C5) whose header cells get the column sort menu. Written as raw SpreadsheetML with jszip
// because SheetJS Community Edition does not write styles. Also writes a
// served copy to static/fixtures/features.xlsx for the docs demo and Playwright.
// Usage: node tests/fixtures/generate-xlsx-features.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PKG_REL}">
  <Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

const WORKBOOK = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${MAIN}" xmlns:r="${REL}">
  <sheets><sheet name="Pipeline" sheetId="1" r:id="rId1"/><sheet name="Orders" sheetId="2" r:id="rId4"/></sheets>
</workbook>`;

const WORKBOOK_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PKG_REL}">
  <Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/>
  <Relationship Id="rId3" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/>
  <Relationship Id="rId4" Type="${REL}/worksheet" Target="worksheets/sheet2.xml"/>
</Relationships>`;

// cellXfs: 0 default, 1 bold header, 2 percent, 3 wrap (top-left), 4 right aligned.
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${MAIN}">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts>
  <fonts count="2">
    <font><sz val="11"/><color rgb="FF000000"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF000000"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="right"/></xf>
  </cellXfs>
  <dxfs count="2">
    <dxf><font><b/><color rgb="FF006100"/></font><fill><patternFill><bgColor rgb="FFC6EFCE"/></patternFill></fill></dxf>
    <dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf>
  </dxfs>
</styleSheet>`;

// Shared string 0 is rich text: "Bold" in bold, " and ", "red" in red, " runs".
const SHARED_STRINGS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="${MAIN}" count="1" uniqueCount="1">
  <si>
    <r><rPr><b/><sz val="11"/><rFont val="Calibri"/></rPr><t>Bold</t></r>
    <r><t xml:space="preserve"> and </t></r>
    <r><rPr><sz val="11"/><color rgb="FFFF0000"/><rFont val="Calibri"/></rPr><t>red</t></r>
    <r><t xml:space="preserve"> runs</t></r>
  </si>
</sst>`;

/** @param {string} value */
const esc = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** @param {string} ref @param {string} value @param {number} [style] */
const text = (ref, value, style = 0) =>
	`<c r="${ref}"${style ? ` s="${style}"` : ''} t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
/** @param {string} ref @param {number} value @param {number} [style] @param {string} [formula] */
const num = (ref, value, style = 0, formula) =>
	`<c r="${ref}"${style ? ` s="${style}"` : ''}>${formula ? `<f>${esc(formula)}</f>` : ''}<v>${value}</v></c>`;
/** @param {number} r @param {string[]} cells @param {string} [attrs] */
const row = (r, cells, attrs = '') => `<row r="${r}"${attrs}>${cells.join('')}</row>`;

const DATA = [
	// region, Q1, Q2, status, internal, score, pipeline
	['North', 1200, 1500, 'On track', 'n1', 92, 40],
	['South', 800, 760, 'Late', 's1', 55, 10],
	['Hidden', 500, 500, 'Paused', 'h1', 70, 25],
	['West', 950, 1100, 'Late again', 'w1', 74, 30],
	['Central', 640, 900, 'On track', 'c1', 81, 20]
];

const rows = [
	row(1, [
		text('A1', 'Region', 1),
		text('B1', 'Q1', 1),
		text('C1', 'Q2', 1),
		text('D1', 'Growth', 1),
		text('E1', 'Status', 1),
		text('F1', 'Internal', 1),
		text('G1', 'Score', 1),
		text('H1', 'Pipeline', 1)
	]),
	...DATA.map(([region, q1, q2, status, internal, score, pipeline], index) => {
		const r = index + 2;
		return row(
			r,
			[
				text(`A${r}`, String(region)),
				num(`B${r}`, Number(q1)),
				num(`C${r}`, Number(q2)),
				num(`D${r}`, Number(q2) / Number(q1) - 1, 2, `C${r}/B${r}-1`),
				text(`E${r}`, String(status)),
				text(`F${r}`, String(internal)),
				num(`G${r}`, Number(score)),
				num(`H${r}`, Number(pipeline))
			],
			region === 'Hidden' ? ' hidden="1"' : ''
		);
	}),
	row(7, [
		text('A7', 'Total', 1),
		num('B7', 4090, 0, 'SUM(B2:B6)'),
		num('C7', 4760, 0, 'SUM(C2:C6)')
	]),
	row(8, [text('A8', 'This note is long enough to spill across the empty cells to its right.')]),
	row(9, [text('H9', 'Right-aligned text spills to the left', 4)]),
	// No ht: the viewer grows this row to fit the wrapped text.
	row(10, [text('A10', 'Wrapped text grows its row to fit every line of this sentence.', 3)]),
	row(11, ['<c r="A11" t="s"><v>0</v></c>'])
];

const SHEET = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${MAIN}" xmlns:r="${REL}">
  <dimension ref="A1:H11"/>
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="15"/>
  <cols>
    <col min="1" max="1" width="18" customWidth="1"/>
    <col min="6" max="6" width="12" hidden="1" customWidth="1"/>
  </cols>
  <sheetData>${rows.join('')}</sheetData>
  <conditionalFormatting sqref="B2:C6"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>1000</formula></cfRule></conditionalFormatting>
  <conditionalFormatting sqref="E2:E6"><cfRule type="containsText" dxfId="1" priority="2" operator="containsText" text="Late"><formula>NOT(ISERROR(SEARCH("Late",E2)))</formula></cfRule></conditionalFormatting>
  <conditionalFormatting sqref="G2:G6"><cfRule type="colorScale" priority="3"><colorScale><cfvo type="min"/><cfvo type="max"/><color rgb="FFF8696B"/><color rgb="FF63BE7B"/></colorScale></cfRule></conditionalFormatting>
  <conditionalFormatting sqref="D2:D6"><cfRule type="iconSet" priority="5"><iconSet iconSet="3Arrows"><cfvo type="percent" val="0"/><cfvo type="percent" val="33"/><cfvo type="percent" val="67"/></iconSet></cfRule></conditionalFormatting>
  <conditionalFormatting sqref="A2:A6"><cfRule type="expression" dxfId="0" priority="6"><formula>$E2="On track"</formula></cfRule></conditionalFormatting>
  <conditionalFormatting sqref="H2:H6"><cfRule type="dataBar" priority="4"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar></cfRule></conditionalFormatting>
</worksheet>`;

const ORDERS = [
	['Order', 'Customer', 'Amount'],
	['SO-1', 'Cobalt', 320],
	['SO-2', 'Acme', 1250],
	['SO-3', 'Birch', 75],
	['SO-4', 'Delta', 980]
];
const ordersRows = ORDERS.map((cells, index) =>
	row(
		index + 1,
		cells.map((value, col) => {
			const ref = `${'ABC'[col]}${index + 1}`;
			return typeof value === 'number' ? num(ref, value) : text(ref, value, index === 0 ? 1 : 0);
		})
	)
);
const ORDERS_SHEET = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${MAIN}" xmlns:r="${REL}">
  <dimension ref="A1:C5"/>
  <sheetFormatPr defaultRowHeight="15"/>
  <sheetData>${ordersRows.join('')}</sheetData>
  <tableParts count="1"><tablePart r:id="rId1"/></tableParts>
</worksheet>`;
const ORDERS_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PKG_REL}">
  <Relationship Id="rId1" Type="${REL}/table" Target="../tables/table1.xml"/>
</Relationships>`;
const TABLE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<table xmlns="${MAIN}" id="1" name="Orders" displayName="Orders" ref="A1:C5" totalsRowShown="0">
  <autoFilter ref="A1:C5"/>
  <tableColumns count="3"><tableColumn id="1" name="Order"/><tableColumn id="2" name="Customer"/><tableColumn id="3" name="Amount"/></tableColumns>
  <tableStyleInfo name="TableStyleMedium2" showRowStripes="1"/>
</table>`;

const zip = new JSZip();
zip.file('[Content_Types].xml', CONTENT_TYPES);
zip.file('_rels/.rels', RELS);
zip.file('xl/workbook.xml', WORKBOOK);
zip.file('xl/_rels/workbook.xml.rels', WORKBOOK_RELS);
zip.file('xl/styles.xml', STYLES);
zip.file('xl/sharedStrings.xml', SHARED_STRINGS);
zip.file('xl/worksheets/sheet1.xml', SHEET);
zip.file('xl/worksheets/sheet2.xml', ORDERS_SHEET);
zip.file('xl/worksheets/_rels/sheet2.xml.rels', ORDERS_RELS);
zip.file('xl/tables/table1.xml', TABLE);

const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
const here = dirname(fileURLToPath(import.meta.url));
writeFileSync(join(here, 'features.xlsx'), bytes);
writeFileSync(join(here, '..', '..', 'static', 'fixtures', 'features.xlsx'), bytes);
console.log(`Wrote features.xlsx (${bytes.length} bytes)`);
