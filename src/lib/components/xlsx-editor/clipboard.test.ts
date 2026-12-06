// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	coercePastedText,
	parseClipboardPayload,
	parseClipboardText,
	quoteClipboardField,
	toClipboardHtml,
	toClipboardText,
	type ClipboardPayload
} from './clipboard.js';

describe('editor clipboard text', () => {
	it('writes tab-separated rows, quoting fields with tabs, newlines or quotes', () => {
		expect(quoteClipboardField('plain')).toBe('plain');
		expect(quoteClipboardField('say "hi"')).toBe('"say ""hi"""');
		expect(quoteClipboardField('two\nlines')).toBe('"two\nlines"');
		expect(
			toClipboardText([
				['SKU', 'Note'],
				['A-1', 'tab\there']
			])
		).toBe('SKU\tNote\nA-1\t"tab\there"');
	});

	it('reads what spreadsheets put on the clipboard, like upstream parseClipboardText', () => {
		// Excel ends every row, the last included, with CRLF.
		expect(parseClipboardText('Lane\tLoads\r\nReno\t4\r\n')).toEqual([
			['Lane', 'Loads'],
			['Reno', '4']
		]);
		expect(parseClipboardText('"two\nlines"\t"say ""hi"""\nnext')).toEqual([
			['two\nlines', 'say "hi"'],
			['next']
		]);
		expect(parseClipboardText('a\t\tc')).toEqual([['a', '', 'c']]);
		expect(parseClipboardText('a\t')).toEqual([['a', '']]);
		expect(parseClipboardText('single')).toEqual([['single']]);
		expect(parseClipboardText('')).toEqual([]);
		// A quote that does not close a field is text.
		expect(parseClipboardText('6" pipe\tx')).toEqual([['6" pipe', 'x']]);
	});

	it('round-trips its own text', () => {
		const rows = [
			['a"b', 'c\td'],
			['', 'e\nf']
		];
		expect(parseClipboardText(toClipboardText(rows))).toEqual(rows);
	});

	it('writes an HTML table for apps that prefer it, escaping the text', () => {
		expect(toClipboardHtml([['<b>', 'a & b']])).toBe(
			'<table style="border-collapse:collapse"><tr><td>&lt;b&gt;</td><td>a &amp; b</td></tr></table>'
		);
	});
});

describe('pasted values', () => {
	it('turns pasted text into numbers, booleans, formulas or text, like upstream', () => {
		expect(coercePastedText('42')).toEqual({ value: 42 });
		expect(coercePastedText(' -1.5e3 ')).toEqual({ value: -1500 });
		expect(coercePastedText('1,234.50')).toEqual({ value: 1234.5 });
		expect(coercePastedText('TRUE')).toEqual({ value: true });
		expect(coercePastedText('false')).toEqual({ value: false });
		expect(coercePastedText('=SUM(A1:A3)')).toEqual({ value: null, formula: 'SUM(A1:A3)' });
		expect(coercePastedText('=')).toEqual({ value: '=' });
		expect(coercePastedText('')).toEqual({ value: null });
		expect(coercePastedText('A-9001')).toEqual({ value: 'A-9001' });
		expect(coercePastedText('12 kg')).toEqual({ value: '12 kg' });
	});

	it('reads back only well-formed payloads', () => {
		const payload: ClipboardPayload = {
			id: 'copy-1',
			rows: 1,
			cols: 2,
			cells: [
				{ rowOffset: 0, colOffset: 0, value: 7, formula: 'SUM(C3:C5)' },
				{ rowOffset: 0, colOffset: 1, value: { error: '#N/A' } }
			]
		};
		expect(parseClipboardPayload(JSON.stringify(payload))).toEqual(payload);
		expect(parseClipboardPayload('')).toBeNull();
		expect(parseClipboardPayload('not json')).toBeNull();
		expect(parseClipboardPayload('{"rows":1}')).toBeNull();
		expect(parseClipboardPayload('{"id":"x","rows":1,"cols":1,"cells":[{"rowOffset":"0"}]}')).toBeNull();
	});

	it('keeps the copy origin, and drops a malformed one', () => {
		const cells = [{ rowOffset: 0, colOffset: 0, value: 7, formula: 'SUM(C3:C5)' }];
		const payload: ClipboardPayload = { id: 'x', rows: 1, cols: 1, cells, origin: { row: 5, col: 2 } };
		expect(parseClipboardPayload(JSON.stringify(payload))).toEqual(payload);
		expect(
			parseClipboardPayload(JSON.stringify({ ...payload, origin: { row: '5', col: 2 } }))
		).toEqual({ id: 'x', rows: 1, cols: 1, cells });
	});
});
