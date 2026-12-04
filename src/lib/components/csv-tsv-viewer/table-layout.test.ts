// MIT License — Svelte 5 port of Extend UI csv-viewer. Upstream: extend-hq/ui (MIT).
// Pure zoom, column width and download-name rules (no DOM): Vitest node project.
import { describe, expect, it } from 'vitest';
import { unparseDelimitedText } from './parse.js';
import {
	clampColumnWidth,
	CSV_ZOOM_OPTIONS,
	csvDownloadName,
	defaultColumnWidth,
	downloadFormat,
	ensureCsvExtension,
	isCsvZoom,
	MAX_COLUMN_WIDTH,
	MIN_COLUMN_WIDTH,
	rowNumberColumnWidth,
	scaleSize,
	stepCsvZoom
} from './table-layout.js';

describe('zoom', () => {
	it('has upstream zoom options and steps between them, stopping at the ends', () => {
		expect(CSV_ZOOM_OPTIONS).toEqual([0.75, 1, 1.25, 1.5, 2]);
		expect(stepCsvZoom(1, 1)).toBe(1.25);
		expect(stepCsvZoom(1, -1)).toBe(0.75);
		expect(stepCsvZoom(2, 1)).toBe(2);
		expect(stepCsvZoom(0.75, -1)).toBe(0.75);
		expect(isCsvZoom(1.5)).toBe(true);
		expect(isCsvZoom(1.1)).toBe(false);
	});

	it('scales sizes and rounds them, as upstream scale()', () => {
		expect(scaleSize(34, 1.25)).toBe(43);
		expect(scaleSize(13, 0.75)).toBe(10);
		expect(scaleSize(160, 2)).toBe(320);
	});
});

describe('columns', () => {
	it('starts columns at upstream widths', () => {
		expect(defaultColumnWidth(0)).toBe(180);
		expect(defaultColumnWidth(1)).toBe(160);
		expect(defaultColumnWidth(9)).toBe(160);
	});

	it('keeps a resized width within limits', () => {
		expect(clampColumnWidth(10)).toBe(MIN_COLUMN_WIDTH);
		expect(clampColumnWidth(5000)).toBe(MAX_COLUMN_WIDTH);
		expect(clampColumnWidth(200.4)).toBe(200);
		expect(clampColumnWidth(Number.NaN)).toBe(MIN_COLUMN_WIDTH);
	});

	it('widens the row-number column with the row count, as glide row markers', () => {
		expect(rowNumberColumnWidth(5)).toBe(32);
		expect(rowNumberColumnWidth(101)).toBe(36);
		expect(rowNumberColumnWidth(1001)).toBe(44);
		expect(rowNumberColumnWidth(10001)).toBe(48);
	});
});

describe('download', () => {
	it('names the download like upstream', () => {
		expect(csvDownloadName(null)).toBe('data.csv');
		expect(csvDownloadName('loads.csv')).toBe('loads.csv');
		expect(csvDownloadName('loads.TSV')).toBe('loads.TSV');
		expect(ensureCsvExtension('export')).toBe('export.csv');
		expect(ensureCsvExtension('export.txt')).toBe('export.txt.csv');
	});

	it('writes tab-separated text for a .tsv name, CSV otherwise', () => {
		expect(downloadFormat('pairs.tsv')).toEqual({
			delimiter: '\t',
			type: 'text/tab-separated-values;charset=utf-8'
		});
		expect(downloadFormat('data.csv')).toEqual({ delimiter: ',', type: 'text/csv;charset=utf-8' });
	});

	it('unparses headers and rows, quoting where needed', async () => {
		const text = await unparseDelimitedText(['name', 'note'], [['Ada', 'likes, commas']]);
		expect(text.split(/\r?\n/)).toEqual(['name,note', 'Ada,"likes, commas"']);
		expect(await unparseDelimitedText(['a', 'b'], [['1', '2']], '\t')).toBe('a\tb\r\n1\t2');
	});

	it('quotes embedded delimiters, quotes and line breaks, and keeps the data verbatim', async () => {
		const headers = ['q', 'nl', 'comma'];
		const rows = [
			['say "hi"', 'two\r\nlines', 'a,b'],
			['=SUM(A1)', 'tab\there', 'plain']
		];
		expect(await unparseDelimitedText(headers, rows)).toBe(
			'q,nl,comma\r\n"say ""hi""","two\r\nlines","a,b"\r\n=SUM(A1),tab\there,plain'
		);
		// TSV quotes tabs rather than commas; formulas round-trip untouched (no escapeFormulae).
		expect(await unparseDelimitedText(headers, rows, '\t')).toBe(
			'q\tnl\tcomma\r\n"say ""hi"""\t"two\r\nlines"\ta,b\r\n=SUM(A1)\t"tab\there"\tplain'
		);
	});
});
