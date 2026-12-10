// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Unit tests for the workbook export helper: run in the Vitest node project.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { read, utils } from 'xlsx';
import { XlsxCellError } from '../../engines/xlsx/index.js';
import { downloadXlsxBytes, sheetsToXlsxBytes } from './workbook-export.js';

describe('sheetsToXlsxBytes', () => {
	it('writes edited grids back to a readable workbook', async () => {
		const bytes = await sheetsToXlsxBytes([
			{
				name: 'Inventory',
				grid: [
					['SKU', 'Item', 'Qty'],
					['A-9001', 'Resistor kit (edited)', 120],
					['A-9002', 'Capacitor set', 85]
				]
			}
		]);

		expect(bytes).toBeInstanceOf(Uint8Array);
		expect(bytes.byteLength).toBeGreaterThan(0);

		const workbook = read(bytes, { type: 'array' });
		expect(workbook.SheetNames).toEqual(['Inventory']);
		const rows = utils.sheet_to_json(workbook.Sheets['Inventory'], { header: 1 });
		expect(rows[1]).toEqual(['A-9001', 'Resistor kit (edited)', 120]);
	});

	it('preserves every sheet in order', async () => {
		const bytes = await sheetsToXlsxBytes([
			{ name: 'First', grid: [['a', 1]] },
			{ name: 'Second', grid: [['b', 2]] }
		]);

		const workbook = read(bytes, { type: 'array' });
		expect(workbook.SheetNames).toEqual(['First', 'Second']);
	});

	it('writes column widths, in pixels at 100% zoom, as custom <col> widths', async () => {
		const bytes = await sheetsToXlsxBytes([
			{ name: 'Wide', grid: [['a', 'b', 'c']], columnWidths: { 0: 140, 2: 70 } }
		]);
		const { default: JSZip } = await import('jszip');
		const xml = (await (await JSZip.loadAsync(bytes)).file('xl/worksheets/sheet1.xml')?.async('string')) ?? '';
		expect(xml).toContain('<col min="1" max="1" customWidth="1" width="20"/>');
		expect(xml).toContain('<col min="3" max="3" customWidth="1" width="10"/>');
		expect(xml).not.toContain('min="2"');
	});

	it('writes merged ranges', async () => {
		const bytes = await sheetsToXlsxBytes([
			{
				name: 'Merged',
				grid: [['Title', null, null]],
				merges: [{ startRow: 0, startCol: 0, endRow: 0, endCol: 2 }]
			}
		]);
		const sheet = read(bytes, { type: 'array' }).Sheets['Merged'];
		expect(sheet?.['!merges']).toEqual([{ s: { r: 0, c: 0 }, e: { r: 0, c: 2 } }]);
	});

	it('writes formula cells with their result, and =text as text', async () => {
		const bytes = await sheetsToXlsxBytes([
			{
				name: 'Math',
				grid: [['Qty'], [10], [20], [30], ['=abc']],
				formulas: { '3:0': 'SUM(A2:A3)' }
			}
		]);

		const sheet = read(bytes, { type: 'array' }).Sheets['Math'];
		expect(sheet['A4']).toMatchObject({ t: 'n', v: 30, f: 'SUM(A2:A3)' });
		expect(sheet['A5']).toMatchObject({ t: 's', v: '=abc' });
		expect(sheet['A5'].f).toBeUndefined();
	});

	it('keeps boolean and error types for literals and formula results', async () => {
		const bytes = await sheetsToXlsxBytes([
			{
				name: 'Types',
				grid: [[true, new XlsxCellError('#N/A'), false, new XlsxCellError('#DIV/0!')]],
				formulas: { '0:2': '1=2', '0:3': '1/0' }
			}
		]);

		const sheet = read(bytes, { type: 'array' }).Sheets['Types'];
		expect(sheet['A1']).toMatchObject({ t: 'b', v: true });
		expect(sheet['B1']).toMatchObject({ t: 'e', w: '#N/A' });
		expect(sheet['C1']).toMatchObject({ t: 'b', v: false, f: '1=2' });
		expect(sheet['D1']).toMatchObject({ t: 'e', w: '#DIV/0!', f: '1/0' });
	});

	it('keeps numbers numeric and blanks blank', async () => {
		const bytes = await sheetsToXlsxBytes([
			{ name: 'Types', grid: [['n', 'blank'], [42, null]] }
		]);

		const workbook = read(bytes, { type: 'array' });
		const rows = utils.sheet_to_json<unknown[]>(workbook.Sheets['Types'], { header: 1 });
		expect(rows[1]?.[0]).toBe(42);
	});

	it('rejects an empty sheet list with a clear error', async () => {
		await expect(sheetsToXlsxBytes([])).rejects.toThrow('at least one sheet');
	});
});

describe('downloadXlsxBytes', () => {
	it('reports false outside a browser DOM', () => {
		expect(downloadXlsxBytes(new Uint8Array([1, 2, 3]), 'out.xlsx')).toBe(false);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('revokes the object URL after the click has been handled, not during it', () => {
		vi.useFakeTimers();
		const anchor = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
		vi.stubGlobal('document', {
			createElement: () => anchor,
			body: { appendChild: vi.fn() }
		});
		vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:workbook');
		const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
		expect(downloadXlsxBytes(new Uint8Array([1, 2, 3]), 'out.xlsx')).toBe(true);
		expect(anchor.click).toHaveBeenCalledTimes(1);
		expect(revoke).not.toHaveBeenCalled();
		vi.runAllTimers();
		expect(revoke).toHaveBeenCalledWith('blob:workbook');
	});
});
