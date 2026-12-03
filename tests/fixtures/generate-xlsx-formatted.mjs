// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Generates tests/fixtures/formatted.xlsx: a two-sheet workbook with a frozen
// header row and first column, column widths, row heights (a 24pt header
// row, a 30pt note row, 15pt default), number formats (currency,
// percent, date), fonts, fills (rgb and theme colors), borders, alignment and
// a merged cell. Written as raw SpreadsheetML with jszip because SheetJS
// Community Edition does not write styles. Also writes a served copy to
// static/fixtures/formatted.xlsx for the docs demo and Playwright.
// Usage: node tests/fixtures/generate-xlsx-formatted.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PKG_REL}">
  <Relationship Id="rId1" Type="${OFFICE_REL}/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

// Sheet order in the workbook is Revenue, Notes; the relationship ids and
// part names are deliberately out of step so readers must follow the rels.
const WORKBOOK = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${MAIN}" xmlns:r="${REL}">
  <sheets>
    <sheet name="Revenue" sheetId="1" r:id="rId2"/>
    <sheet name="Notes" sheetId="2" r:id="rId1"/>
  </sheets>
</workbook>`;

const WORKBOOK_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PKG_REL}">
  <Relationship Id="rId1" Type="${OFFICE_REL}/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId2" Type="${OFFICE_REL}/worksheet" Target="/xl/worksheets/sheet1.xml"/>
  <Relationship Id="rId3" Type="${OFFICE_REL}/styles" Target="styles.xml"/>
  <Relationship Id="rId4" Type="${OFFICE_REL}/theme" Target="theme/theme1.xml"/>
</Relationships>`;

// Style indexes (cellXfs order) used by the sheets below.
const S = {
	default: 0,
	header: 1, // bold white 12pt on dark blue, centered, thin bottom border
	currency: 2, // $#,##0.00
	total: 3, // bold currency, theme accent fill with tint
	percent: 4, // 0.0%
	negativePercent: 5, // 0.0% in red
	date: 6, // mmm d, yyyy
	region: 7, // bold
	note: 8, // italic, left, merged
	underline: 9,
	strike: 10,
	right: 11, // right aligned text with a yellow fill
	themeText: 12 // theme accent1 font color
};

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${MAIN}">
  <numFmts count="3">
    <numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/>
    <numFmt numFmtId="165" formatCode="0.0%"/>
    <numFmt numFmtId="166" formatCode="mmm d, yyyy"/>
  </numFmts>
  <fonts count="8">
    <font><sz val="11"/><color theme="1"/><name val="Calibri"/></font>
    <font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color theme="1"/><name val="Calibri"/></font>
    <font><sz val="11"/><color rgb="FFC00000"/><name val="Calibri"/></font>
    <font><i/><sz val="11"/><color rgb="FF595959"/><name val="Calibri"/></font>
    <font><u/><sz val="11"/><name val="Calibri"/></font>
    <font><strike/><sz val="11"/><name val="Calibri"/></font>
    <font><sz val="11"/><color theme="4"/><name val="Calibri"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1F4E79"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor theme="4" tint="0.79998168889431442"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left/><right/><top/><bottom style="thin"><color auto="1"/></bottom><diagonal/></border>
    <border><left/><right/><top style="thin"><color rgb="FF1F4E79"/></top><bottom style="double"><color rgb="FF1F4E79"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="13">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="164" fontId="2" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="165" fontId="3" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="6" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment horizontal="right"/></xf>
    <xf numFmtId="0" fontId="7" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`;

// The Office theme's color scheme. SpreadsheetML theme indexes swap the
// first pairs: 0 is lt1, 1 is dk1, 2 is lt2, 3 is dk2, then accent1 at 4.
const THEME = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office Theme">
  <a:themeElements>
    <a:clrScheme name="Office">
      <a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>
      <a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="44546A"/></a:dk2>
      <a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>
      <a:accent1><a:srgbClr val="4472C4"/></a:accent1>
      <a:accent2><a:srgbClr val="ED7D31"/></a:accent2>
      <a:accent3><a:srgbClr val="A5A5A5"/></a:accent3>
      <a:accent4><a:srgbClr val="FFC000"/></a:accent4>
      <a:accent5><a:srgbClr val="5B9BD5"/></a:accent5>
      <a:accent6><a:srgbClr val="70AD47"/></a:accent6>
      <a:hlink><a:srgbClr val="0563C1"/></a:hlink>
      <a:folHlink><a:srgbClr val="954F72"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="Office">
      <a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>
      <a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="Office">
      <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
      <a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
      <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
      <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`;

/** @param {number} index zero-based column */
const letter = (index) => {
	let out = '';
	for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
		out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
	}
	return out;
};

/** @param {string} value */
const esc = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * @param {string} ref @param {string} text @param {number} [style]
 */
const textCell = (ref, text, style = 0) =>
	`<c r="${ref}"${style ? ` s="${style}"` : ''} t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;

/**
 * @param {string} ref @param {number} value @param {number} [style] @param {string} [formula]
 */
const numberCell = (ref, value, style = 0, formula) =>
	`<c r="${ref}"${style ? ` s="${style}"` : ''}>${formula ? `<f>${esc(formula)}</f>` : ''}<v>${value}</v></c>`;

/** @param {number} r one-based row @param {string[]} cells @param {number} [height] points */
const row = (r, cells, height) =>
	`<row r="${r}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cells.join('')}</row>`;

const QUARTERS = ['Q1 2025', 'Q2 2025', 'Q3 2025', 'Q4 2025', 'Q1 2026', 'Q2 2026', 'Q3 2026', 'Q4 2026'];
const REGIONS = [
	'North',
	'South',
	'East',
	'West',
	'Central',
	'Pacific',
	'Mountain',
	'Atlantic',
	'Gulf',
	'Great Lakes',
	'Plains',
	'Delta',
	'Coastal',
	'Highlands',
	'Valley',
	'Desert',
	'Tundra',
	'Harbor',
	'Prairie',
	'Bayou',
	'Canyon',
	'Summit',
	'Riverside',
	'Lakeside',
	'Forest',
	'Metro',
	'Uptown',
	'Midtown',
	'Downtown',
	'Islands'
];

const headerCells = [
	textCell('A1', 'Region', S.header),
	...QUARTERS.map((quarter, index) => textCell(`${letter(index + 1)}1`, quarter, S.header)),
	textCell('J1', 'Total', S.header),
	textCell('K1', 'Growth', S.header),
	textCell('L1', 'Updated', S.header)
];

const bodyRows = REGIONS.map((region, index) => {
	const r = index + 2;
	// Deterministic revenue figures; the second year grows for most regions.
	const values = QUARTERS.map(
		(_, q) => Math.round((10000 + index * 731 + q * (index % 4 === 3 ? -150 : 420)) * 100) / 100 + 0.5
	);
	const first = values.slice(0, 4).reduce((sum, value) => sum + value, 0);
	const second = values.slice(4).reduce((sum, value) => sum + value, 0);
	const total = first + second;
	const growth = (second - first) / first;
	return row(r, [
		textCell(`A${r}`, region, S.region),
		...values.map((value, q) => numberCell(`${letter(q + 1)}${r}`, value, S.currency)),
		numberCell(`J${r}`, total, S.total, `SUM(B${r}:I${r})`),
		numberCell(
			`K${r}`,
			Math.round(growth * 10000) / 10000,
			growth < 0 ? S.negativePercent : S.percent,
			`(SUM(F${r}:I${r})-SUM(B${r}:E${r}))/SUM(B${r}:E${r})`
		),
		// 46037 is 2026-01-15; one day later per region.
		numberCell(`L${r}`, 46037 + index, S.date)
	]);
});

const noteRow = REGIONS.length + 3; // one blank row after the data
const sampleRow = noteRow + 1;

const SHEET1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${MAIN}" xmlns:r="${REL}">
  <dimension ref="A1:L${sampleRow}"/>
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>
      <selection pane="bottomRight" activeCell="B2" sqref="B2"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="15"/>
  <cols>
    <col min="1" max="1" width="18.7109375" customWidth="1"/>
    <col min="2" max="9" width="13.7109375" customWidth="1"/>
    <col min="10" max="10" width="15.7109375" customWidth="1"/>
    <col min="12" max="12" width="14.7109375" customWidth="1"/>
  </cols>
  <sheetData>
    ${row(1, headerCells, 24)}
    ${bodyRows.join('\n    ')}
    ${row(noteRow, [textCell(`A${noteRow}`, 'Figures are unaudited and rounded to the cent.', S.note)], 30)}
    ${row(sampleRow, [
			textCell(`A${sampleRow}`, 'Underlined', S.underline),
			textCell(`B${sampleRow}`, 'Struck', S.strike),
			textCell(`C${sampleRow}`, 'Right', S.right),
			textCell(`D${sampleRow}`, 'Accent', S.themeText)
		])}
  </sheetData>
  <mergeCells count="1"><mergeCell ref="A${noteRow}:F${noteRow}"/></mergeCells>
</worksheet>`;

const SHEET2 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${MAIN}" xmlns:r="${REL}">
  <dimension ref="A1:B3"/>
  <sheetData>
    ${row(1, [textCell('A1', 'Note', S.region), textCell('B1', 'Owner', S.region)])}
    ${row(2, [textCell('A2', 'North region target raised'), textCell('B2', 'Avery Chen')])}
    ${row(3, [textCell('A3', 'Review South pricing'), textCell('B3', 'Jordan Lee')])}
  </sheetData>
</worksheet>`;

const zip = new JSZip();
zip.file('[Content_Types].xml', CONTENT_TYPES);
zip.file('_rels/.rels', RELS);
zip.file('xl/workbook.xml', WORKBOOK);
zip.file('xl/_rels/workbook.xml.rels', WORKBOOK_RELS);
zip.file('xl/styles.xml', STYLES);
zip.file('xl/theme/theme1.xml', THEME);
zip.file('xl/worksheets/sheet1.xml', SHEET1);
zip.file('xl/worksheets/sheet2.xml', SHEET2);

const dir = dirname(fileURLToPath(import.meta.url));
const outPath = join(dir, 'formatted.xlsx');
const servedPath = join(dir, '..', '..', 'static', 'fixtures', 'formatted.xlsx');
const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
writeFileSync(outPath, buffer);
writeFileSync(servedPath, buffer);
console.log(`wrote ${outPath} (${buffer.length} bytes)`);
console.log(`wrote ${servedPath} (${buffer.length} bytes)`);
