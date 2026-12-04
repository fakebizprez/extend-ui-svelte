// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Cell formatting reader. Runs in the jsdom (client) project for DOMParser;
// the integration tests read tests/fixtures/formatted.xlsx.
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { SSF, utils, write } from 'xlsx';
import {
	applyTint,
	cellStyleIndex,
	columnWidthToPixels,
	decodeCellRef,
	EMPTY_XLSX_FORMATTING,
	parseDifferentialStyles,
	parseSharedStrings,
	parseSheetFormatting,
	parseStylesXml,
	parseThemeColors,
	readWorkbookFormatting
} from './formatting.js';
import { loadWorkbookFromBytes, sheetToGrid } from './xlsx.js';

const fixture = () => new Uint8Array(readFileSync('tests/fixtures/formatted.xlsx'));

async function fixturePart(path: string): Promise<string> {
	const zip = await JSZip.loadAsync(fixture());
	return (await zip.file(path)?.async('string')) ?? '';
}

describe('formatting helpers', () => {
	it('decodes A1 references to zero-based positions', () => {
		expect(decodeCellRef('A1')).toEqual({ row: 0, col: 0 });
		expect(decodeCellRef('$AB$12')).toEqual({ row: 11, col: 27 });
		expect(decodeCellRef('not a ref')).toBeNull();
	});

	it('converts column widths to pixels like Excel', () => {
		// 9.140625 is how Excel stores its default 8.43-character column (64 px).
		expect(columnWidthToPixels(9.140625)).toBe(64);
		expect(columnWidthToPixels(18.7109375)).toBe(131);
	});

	it('applies tints in HSL space', () => {
		expect(applyTint('4472C4', 0)).toBe('4472C4');
		expect(applyTint('000000', 0.5)).toBe('808080');
		expect(applyTint('FFFFFF', -0.5)).toBe('808080');
		// Excel's "Blue, Accent 1, Lighter 80%".
		expect(applyTint('4472C4', 0.79998168889431442)).toBe('DAE3F3');
	});

	it('orders theme colors the way SpreadsheetML indexes them', async () => {
		const colors = parseThemeColors(await fixturePart('xl/theme/theme1.xml'));
		// 0 is lt1 and 1 is dk1: the first two pairs are swapped.
		expect(colors.slice(0, 5)).toEqual(['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4']);
		expect(parseThemeColors(null)).toEqual([]);
	});
});

describe('parseStylesXml', () => {
	it('resolves fonts, fills, borders and alignment for every cellXfs entry', async () => {
		const styles = parseStylesXml(
			await fixturePart('xl/styles.xml'),
			await fixturePart('xl/theme/theme1.xml')
		);
		expect(styles).toHaveLength(13);
		expect(styles[0]).toEqual({ fontSize: 11, fontName: 'Calibri', color: '#000000' });
		expect(styles[1]).toMatchObject({
			bold: true,
			fontSize: 12,
			color: '#FFFFFF',
			fill: '#1F4E79',
			horizontal: 'center',
			vertical: 'center',
			border: { bottom: { style: 'thin', color: undefined } }
		});
		expect(styles[3]).toMatchObject({
			bold: true,
			fill: '#DAE3F3',
			border: {
				top: { style: 'thin', color: '#1F4E79' },
				bottom: { style: 'double', color: '#1F4E79' }
			}
		});
		expect(styles[5]?.color).toBe('#C00000');
		expect(styles[8]).toMatchObject({
			italic: true,
			color: '#595959',
			horizontal: 'left',
			vertical: 'top',
			wrap: true
		});
		expect(styles[9]?.underline).toBe('single');
		expect(styles[10]?.strike).toBe(true);
		expect(styles[11]).toMatchObject({ fill: '#FFF2CC', horizontal: 'right' });
		expect(styles[12]?.color).toBe('#4472C4');
	});

	it("records each cell format's number format code, resolving built-in ids", async () => {
		const xml = await fixturePart('xl/styles.xml');
		const styles = parseStylesXml(xml, null, SSF.get_table() as Record<number, string>);
		expect(styles[0]?.numberFormat).toBeUndefined();
		expect(styles[2]?.numberFormat).toBe('"$"#,##0.00');
		expect(styles[4]?.numberFormat).toBe('0.0%');
		// readWorkbookFormatting resolves built-in ids itself.
		const formatting = await readWorkbookFormatting(fixture());
		expect(formatting.styles.map((style) => style.numberFormat)).toEqual(
			styles.map((style) => style.numberFormat)
		);
	});

	it('drops theme colors without a theme and ignores unreadable parts', async () => {
		const styles = parseStylesXml(await fixturePart('xl/styles.xml'));
		expect(styles[12]?.color).toBeUndefined();
		expect(styles[3]?.fill).toBeUndefined();
		expect(parseStylesXml('<not-styles/>')).toEqual([]);
		expect(parseStylesXml('')).toEqual([]);
	});

	it('reads indexed colors, custom palettes, booleans and double underlines', () => {
		const xml = `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
			<colors><indexedColors><rgbColor rgb="FF112233"/></indexedColors></colors>
			<fonts>
				<font><b val="0"/><u val="double"/><color indexed="0"/></font>
				<font><color indexed="10"/></font>
			</fonts>
			<fills><fill><patternFill patternType="solid"><fgColor indexed="64"/></patternFill></fill></fills>
			<borders><border><left style="medium"><color rgb="FF00FF00"/></left></border></borders>
			<cellXfs>
				<xf fontId="0" fillId="0" borderId="0"><alignment indent="2"/></xf>
				<xf fontId="1" fillId="0" borderId="0"/>
			</cellXfs>
		</styleSheet>`;
		const [first, second] = parseStylesXml(xml);
		expect(first).toEqual({
			underline: 'double',
			color: '#112233',
			border: { left: { style: 'medium', color: '#00FF00' } },
			indent: 2
		});
		expect(second?.color).toBe('#FF0000');
	});
});

describe('parseSheetFormatting', () => {
	it('reads the frozen pane, column widths, merges and cell styles', async () => {
		const sheet = parseSheetFormatting(await fixturePart('xl/worksheets/sheet1.xml'));
		expect(sheet.frozenRows).toBe(1);
		expect(sheet.frozenColumns).toBe(1);
		expect(sheet.columnWidths[0]).toBe(131);
		expect(sheet.columnWidths[1]).toBe(96);
		expect(sheet.columnWidths[8]).toBe(96);
		expect(sheet.columnWidths[10]).toBeUndefined();
		// defaultRowHeight is in points: 15pt is 20px.
		expect(sheet.defaultRowHeight).toBe(20);
		expect(sheet.merges).toEqual([{ startRow: 32, startCol: 0, endRow: 32, endCol: 5 }]);
		expect(sheet.cellStyles['0:0']).toBe(1);
		expect(sheet.cellStyles['1:1']).toBe(2);
		expect(sheet.cellStyles['1:9']).toBe(3);
	});

	it('ignores split panes that are not frozen and falls back to row and column styles', () => {
		const sheet = parseSheetFormatting(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
			<sheetViews><sheetView><pane xSplit="2" ySplit="3" state="split"/></sheetView></sheetViews>
			<sheetFormatPr baseColWidth="10"/>
			<cols><col min="2" max="16384" style="4"/></cols>
			<sheetData>
				<row r="2" s="5" customFormat="1"><c r="A2" s="6"/><c/></row>
			</sheetData>
		</worksheet>`);
		expect(sheet.frozenRows).toBe(0);
		expect(sheet.frozenColumns).toBe(0);
		expect(sheet.defaultColumnWidth).toBe(78);
		expect(sheet.defaultRowHeight).toBeUndefined();
		// A cell without a reference follows the previous one.
		expect(sheet.cellStyles).toEqual({ '1:0': 6 });
		expect(cellStyleIndex(sheet, 1, 0)).toBe(6);
		expect(cellStyleIndex(sheet, 1, 3)).toBe(5);
		expect(cellStyleIndex(sheet, 4, 3)).toBe(4);
		expect(cellStyleIndex(sheet, 4, 0)).toBe(0);
	});
});

describe('parseSheetFormatting row heights', () => {
	it('converts the default row height from points to pixels', () => {
		const sheet = parseSheetFormatting(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
			<sheetFormatPr defaultRowHeight="14.4" customHeight="1"/>
			<sheetData/>
		</worksheet>`);
		expect(sheet.defaultRowHeight).toBeCloseTo(19.2);
	});
});

describe('readWorkbookFormatting', () => {
	it('maps every sheet by name through the workbook relationships', async () => {
		const formatting = await readWorkbookFormatting(fixture());
		expect(Object.keys(formatting.sheets)).toEqual(['Revenue', 'Notes']);
		expect(formatting.sheets.Revenue?.frozenRows).toBe(1);
		expect(formatting.sheets.Notes?.frozenRows).toBe(0);
		expect(formatting.sheets.Notes?.cellStyles['0:0']).toBe(7);
		expect(formatting.styles[1]?.fill).toBe('#1F4E79');
	});

	it('comes back empty for files that are not SpreadsheetML', async () => {
		const csv = new TextEncoder().encode('Region,Total\nNorth,10\n');
		expect(await readWorkbookFormatting(csv)).toBe(EMPTY_XLSX_FORMATTING);
		expect(await readWorkbookFormatting(new Uint8Array([1, 2, 3]))).toBe(EMPTY_XLSX_FORMATTING);
	});

	it('works on SheetJS-written workbooks, which carry no styles', async () => {
		const workbook = utils.book_new();
		utils.book_append_sheet(workbook, utils.aoa_to_sheet([['a', 1]]), 'Plain');
		const bytes = new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
		const formatting = await readWorkbookFormatting(bytes);
		expect(formatting.sheets.Plain).toMatchObject({ frozenRows: 0, frozenColumns: 0, merges: [] });
	});
});

describe('hidden rows and columns, conditional formats, rich text and tables', () => {
	const features = () => new Uint8Array(readFileSync('tests/fixtures/features.xlsx'));
	const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';

	it('reads hidden rows and columns', () => {
		const sheet = parseSheetFormatting(`<worksheet ${NS}>
			<cols><col min="2" max="3" width="10" hidden="1"/><col min="5" max="5" hidden="0"/></cols>
			<sheetData><row r="1"/><row r="3" hidden="1"/><row hidden="true"/></sheetData>
		</worksheet>`);
		expect(sheet.hiddenRows).toEqual({ 2: true, 3: true });
		expect(sheet.hiddenColumns).toEqual({ 1: true, 2: true });
	});

	it('reads differential (dxf) styles, where a solid fill keeps its color in bgColor', () => {
		const dxfs = parseDifferentialStyles(`<styleSheet ${NS}><dxfs count="2">
			<dxf><font><b/><color rgb="FF006100"/></font><fill><patternFill><bgColor rgb="FFC6EFCE"/></patternFill></fill></dxf>
			<dxf><border><bottom style="thin"><color rgb="FF0000FF"/></bottom></border></dxf>
		</dxfs></styleSheet>`);
		expect(dxfs).toEqual([
			{ bold: true, color: '#006100', fill: '#C6EFCE' },
			{ border: { bottom: { style: 'thin', color: '#0000FF' } } }
		]);
		expect(parseDifferentialStyles(null)).toEqual([]);
	});

	it('reads conditional formatting rules with their ranges and dxf styles', () => {
		const sheet = parseSheetFormatting(
			`<worksheet ${NS}><sheetData/>
				<conditionalFormatting sqref="B2:C6 E1"><cfRule type="cellIs" dxfId="0" priority="2" operator="between" stopIfTrue="1"><formula>1</formula><formula>"x"</formula></cfRule></conditionalFormatting>
				<conditionalFormatting sqref="G2:G6"><cfRule type="colorScale" priority="1"><colorScale><cfvo type="min"/><cfvo type="percentile" val="50"/><cfvo type="max"/><color rgb="FFF8696B"/><color rgb="FFFFEB84"/><color rgb="FF63BE7B"/></colorScale></cfRule></conditionalFormatting>
				<conditionalFormatting sqref="A1"><cfRule type="top10" dxfId="0" priority="3" rank="2" percent="1" bottom="1"/><cfRule type="aboveAverage" dxfId="0" priority="4" aboveAverage="0"/></conditionalFormatting>
			</worksheet>`,
			{ dxfs: [{ bold: true }] }
		);
		expect(sheet.conditionalFormats).toEqual([
			{
				type: 'cellIs',
				priority: 2,
				ranges: [
					{ startRow: 1, startCol: 1, endRow: 5, endCol: 2 },
					{ startRow: 0, startCol: 4, endRow: 0, endCol: 4 }
				],
				style: { bold: true },
				operator: 'between',
				stopIfTrue: true,
				formulas: ['1', '"x"']
			},
			{
				type: 'colorScale',
				priority: 1,
				ranges: [{ startRow: 1, startCol: 6, endRow: 5, endCol: 6 }],
				formulas: [],
				thresholds: [{ type: 'min' }, { type: 'percentile', value: '50' }, { type: 'max' }],
				colors: ['#F8696B', '#FFEB84', '#63BE7B']
			},
			{
				type: 'top10',
				priority: 3,
				ranges: [{ startRow: 0, startCol: 0, endRow: 0, endCol: 0 }],
				style: { bold: true },
				formulas: [],
				rank: 2,
				percent: true,
				bottom: true
			},
			{
				type: 'aboveAverage',
				priority: 4,
				ranges: [{ startRow: 0, startCol: 0, endRow: 0, endCol: 0 }],
				style: { bold: true },
				formulas: [],
				aboveAverage: false
			}
		]);
	});

	it('reads icon sets and time period rules', () => {
		const sheet = parseSheetFormatting(
			`<worksheet ${NS}><sheetData/>
				<conditionalFormatting sqref="A1:A5"><cfRule type="iconSet" priority="1"><iconSet iconSet="3Arrows" reverse="1" showValue="0"><cfvo type="percent" val="0"/><cfvo type="percent" val="33"/><cfvo type="num" val="50" gte="0"/></iconSet></cfRule></conditionalFormatting>
				<conditionalFormatting sqref="B1:B5"><cfRule type="timePeriod" dxfId="0" priority="2" timePeriod="last7Days"><formula>AND(TODAY()-FLOOR(B1,1)&lt;=6,FLOOR(B1,1)&lt;=TODAY())</formula></cfRule></conditionalFormatting>
			</worksheet>`,
			{ dxfs: [{ bold: true }] }
		);
		expect(sheet.conditionalFormats[0]).toEqual({
			type: 'iconSet',
			priority: 1,
			ranges: [{ startRow: 0, startCol: 0, endRow: 4, endCol: 0 }],
			formulas: [],
			thresholds: [
				{ type: 'percent', value: '0' },
				{ type: 'percent', value: '33' },
				{ type: 'num', value: '50', gte: false }
			],
			colors: [],
			iconSet: '3Arrows',
			reverse: true,
			showValue: false
		});
		expect(sheet.conditionalFormats[1]).toMatchObject({
			type: 'timePeriod',
			timePeriod: 'last7Days',
			style: { bold: true }
		});
	});

	it('reads rich text runs from shared strings and inline strings', () => {
		const shared = parseSharedStrings(`<sst ${NS}>
			<si><t>plain</t></si>
			<si><r><rPr><b/><rFont val="Arial"/></rPr><t>Bold</t></r><r><t xml:space="preserve"> rest</t></r></si>
		</sst>`);
		expect(shared).toEqual([
			undefined,
			[{ text: 'Bold', font: { bold: true, fontName: 'Arial' } }, { text: ' rest' }]
		]);
		const sheet = parseSheetFormatting(
			`<worksheet ${NS}><sheetData><row r="1">
				<c r="A1" t="s"><v>1</v></c><c r="B1" t="s"><v>0</v></c>
				<c r="C1" t="inlineStr"><is><r><rPr><i/></rPr><t>In</t></r><r><t>line</t></r></is></c>
			</row></sheetData></worksheet>`,
			{ richStrings: shared }
		);
		expect(sheet.richText).toEqual({
			'0:0': [{ text: 'Bold', font: { bold: true, fontName: 'Arial' } }, { text: ' rest' }],
			'0:2': [{ text: 'In', font: { italic: true } }, { text: 'line' }]
		});
	});

	it('reads it all, and Excel tables, from a workbook', async () => {
		const formatting = await readWorkbookFormatting(features());
		const pipeline = formatting.sheets.Pipeline;
		expect(pipeline?.hiddenRows).toEqual({ 3: true });
		expect(pipeline?.hiddenColumns).toEqual({ 5: true });
		expect(pipeline?.conditionalFormats.map((rule) => rule.type)).toEqual([
			'cellIs',
			'containsText',
			'colorScale',
			'iconSet',
			'expression',
			'dataBar'
		]);
		expect(pipeline?.conditionalFormats[1]).toMatchObject({
			text: 'Late',
			style: { color: '#9C0006', fill: '#FFC7CE' }
		});
		expect(pipeline?.richText['10:0']).toEqual([
			{ text: 'Bold', font: { bold: true, fontSize: 11, fontName: 'Calibri' } },
			{ text: ' and ' },
			{ text: 'red', font: { fontSize: 11, color: '#FF0000', fontName: 'Calibri' } },
			{ text: ' runs' }
		]);
		expect(pipeline?.tables).toEqual([]);
		expect(formatting.sheets.Orders?.tables).toEqual([
			{
				name: 'Orders',
				range: { startRow: 0, startCol: 0, endRow: 4, endCol: 2 },
				headerRowCount: 1,
				totalsRowCount: 0,
				columns: ['Order', 'Customer', 'Amount']
			}
		]);
	});
});

describe('sheetToGrid number-format text', () => {
	it('reports formatted text for numbers and dates that display differently', async () => {
		const workbook = await loadWorkbookFromBytes(fixture());
		const grid = await sheetToGrid(workbook, 'Revenue');
		expect(grid.values[1]?.[1]).toBe(10000.5);
		expect(grid.formatted['1:1']).toBe('$10,000.50');
		expect(grid.formatted['1:10']).toBe('15.8%');
		expect(grid.formatted['4:10']).toBe('-5.0%');
		expect(grid.formatted['1:11']).toBe('Jan 15, 2026');
		// Text cells show their value, so they are left out.
		expect(grid.formatted['1:0']).toBeUndefined();
	});
});
