// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// readWorkbookFormatting reads each part on its own: one unreadable part must
// not blank the others. Runs in the jsdom (client) project for DOMParser.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { utils, write } from 'xlsx';
import { readWorkbookFormatting } from './formatting.js';

// Pass-through, so a test can make one part fail to read.
vi.mock('./package.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./package.js')>();
	return { ...actual, readPart: vi.fn(actual.readPart) };
});
const { readPart } = await import('./package.js');

function twoMergedSheets(): Uint8Array {
	const workbook = utils.book_new();
	for (const name of ['First', 'Second']) {
		const sheet = utils.aoa_to_sheet([
			['a', null],
			['b', 'c']
		]);
		sheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
		utils.book_append_sheet(workbook, sheet, name);
	}
	return new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('readWorkbookFormatting with an unreadable part', () => {
	it('keeps the other sheets and logs the failure', async () => {
		const actual = (await vi.importActual<typeof import('./package.js')>('./package.js')).readPart;
		vi.mocked(readPart).mockImplementation(async (zip, path) => {
			if (path === 'xl/worksheets/sheet2.xml') throw new Error('corrupt part');
			return actual(zip, path);
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const formatting = await readWorkbookFormatting(twoMergedSheets());
		expect(formatting.sheets.First?.merges).toEqual([
			{ startRow: 0, startCol: 0, endRow: 0, endCol: 1 }
		]);
		// The sheet that failed is absent, so callers know its formats are unknown.
		expect(formatting.sheets.Second).toBeUndefined();
		expect(formatting.styles.length).toBeGreaterThan(0);
		expect(warn).toHaveBeenCalled();
	});

	it('keeps the sheets when the styles part fails', async () => {
		const actual = (await vi.importActual<typeof import('./package.js')>('./package.js')).readPart;
		vi.mocked(readPart).mockImplementation(async (zip, path) => {
			if (path === 'xl/styles.xml') throw new Error('corrupt part');
			return actual(zip, path);
		});
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const formatting = await readWorkbookFormatting(twoMergedSheets());
		expect(formatting.styles).toEqual([]);
		expect(Object.keys(formatting.sheets)).toEqual(['First', 'Second']);
		expect(formatting.sheets.Second?.merges).toHaveLength(1);
	});
});
