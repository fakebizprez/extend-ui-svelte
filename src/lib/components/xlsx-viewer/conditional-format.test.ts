// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import type { XlsxConditionalRule } from '../../engines/xlsx/formatting.js';
import { evaluateConditionalFormats } from './conditional-format.js';

const range = (startRow: number, startCol: number, endRow = startRow, endCol = startCol) => ({
	startRow,
	startCol,
	endRow,
	endCol
});
const HIT = { bold: true };

function evaluate(values: unknown[][], rules: Partial<XlsxConditionalRule>[]) {
	const full = rules.map((rule, index) => ({
		type: 'cellIs',
		priority: index + 1,
		ranges: [range(0, 0, values.length - 1, (values[0]?.length ?? 1) - 1)],
		formulas: [],
		style: HIT,
		...rule
	})) as XlsxConditionalRule[];
	const width = Math.max(...values.map((row) => row.length));
	return evaluateConditionalFormats(full, (row, col) => values[row]?.[col] ?? null, values.length, width);
}

const hits = (result: ReturnType<typeof evaluate>) =>
	[...result.entries()].filter(([, format]) => format.style?.bold).map(([key]) => key);

describe('evaluateConditionalFormats', () => {
	it('compares cells with cellIs operators, treating blanks as zero and text above numbers', () => {
		const values = [[5, 15, null, 'abc']];
		expect(hits(evaluate(values, [{ operator: 'greaterThan', formulas: ['10'] }]))).toEqual([
			'0:1',
			'0:3'
		]);
		expect(hits(evaluate(values, [{ operator: 'lessThan', formulas: ['1'] }]))).toEqual(['0:2']);
		expect(hits(evaluate(values, [{ operator: 'between', formulas: ['20', '4'] }]))).toEqual([
			'0:0',
			'0:1'
		]);
		expect(hits(evaluate(values, [{ operator: 'notBetween', formulas: ['4', '20'] }]))).toEqual([
			'0:2',
			'0:3'
		]);
		expect(hits(evaluate(values, [{ operator: 'equal', formulas: ['"ABC"'] }]))).toEqual(['0:3']);
		// Formulas that are not constants (references, functions) are not evaluated.
		expect(hits(evaluate(values, [{ operator: 'equal', formulas: ['$A$1'] }]))).toEqual([]);
	});

	it('matches text rules case-insensitively, and blanks and errors', () => {
		const values = [['Late', 'late again', 'On track', null, { code: '#N/A', toString: () => '#N/A' }]];
		expect(hits(evaluate(values, [{ type: 'containsText', text: 'LATE' }]))).toEqual(['0:0', '0:1']);
		expect(hits(evaluate(values, [{ type: 'beginsWith', text: 'on' }]))).toEqual(['0:2']);
		expect(hits(evaluate(values, [{ type: 'endsWith', text: 'again' }]))).toEqual(['0:1']);
		expect(hits(evaluate(values, [{ type: 'containsBlanks' }]))).toEqual(['0:3']);
		expect(hits(evaluate(values, [{ type: 'containsErrors' }]))).toEqual(['0:4']);
	});

	it('ranks with top10 and averages with aboveAverage over the rule range', () => {
		const values = [[10], [40], [20], [30]];
		expect(hits(evaluate(values, [{ type: 'top10', rank: 2 }]))).toEqual(['1:0', '3:0']);
		expect(hits(evaluate(values, [{ type: 'top10', rank: 25, percent: true, bottom: true }]))).toEqual([
			'0:0'
		]);
		expect(hits(evaluate(values, [{ type: 'aboveAverage' }]))).toEqual(['1:0', '3:0']);
		expect(hits(evaluate(values, [{ type: 'aboveAverage', aboveAverage: false }]))).toEqual([
			'0:0',
			'2:0'
		]);
	});

	it('finds duplicate and unique values', () => {
		const values = [['a'], ['A'], ['b'], [null]];
		expect(hits(evaluate(values, [{ type: 'duplicateValues' }]))).toEqual(['0:0', '1:0']);
		expect(hits(evaluate(values, [{ type: 'uniqueValues' }]))).toEqual(['2:0']);
	});

	it('shades color scales between their thresholds', () => {
		const result = evaluate(
			[[0], [50], [100], ['text']],
			[
				{
					type: 'colorScale',
					style: undefined,
					thresholds: [{ type: 'min' }, { type: 'max' }],
					colors: ['#000000', '#FFFFFF']
				}
			]
		);
		expect(result.get('0:0')?.style?.fill).toBe('#000000');
		expect(result.get('1:0')?.style?.fill).toBe('#808080');
		expect(result.get('2:0')?.style?.fill).toBe('#FFFFFF');
		expect(result.has('3:0')).toBe(false);

		const three = evaluate(
			[[0], [25], [100]],
			[
				{
					type: 'colorScale',
					style: undefined,
					thresholds: [{ type: 'num', value: '0' }, { type: 'percentile', value: '50' }, { type: 'max' }],
					colors: ['#FF0000', '#FFFFFF', '#0000FF']
				}
			]
		);
		expect(three.get('1:0')?.style?.fill).toBe('#FFFFFF');
		expect(three.get('2:0')?.style?.fill).toBe('#0000FF');
	});

	it('sizes data bars between 10% and 90%, as Excel does by default', () => {
		const result = evaluate(
			[[0], [50], [100]],
			[{ type: 'dataBar', style: undefined, thresholds: [{ type: 'min' }, { type: 'max' }], colors: ['#638EC6'] }]
		);
		expect(result.get('0:0')?.dataBar).toEqual({ color: '#638EC6', percent: 10 });
		expect(result.get('1:0')?.dataBar).toEqual({ color: '#638EC6', percent: 50 });
		expect(result.get('2:0')?.dataBar).toEqual({ color: '#638EC6', percent: 90 });
	});

	it('lets higher-priority rules win and honors stopIfTrue', () => {
		const values = [[50]];
		const result = evaluate(values, [
			{ operator: 'greaterThan', formulas: ['10'], style: { color: '#FF0000' }, priority: 2 },
			{ operator: 'greaterThan', formulas: ['20'], style: { color: '#00FF00', italic: true }, priority: 1 }
		]);
		expect(result.get('0:0')?.style).toEqual({ color: '#00FF00', italic: true });
		const stopped = evaluate(values, [
			{ operator: 'greaterThan', formulas: ['10'], style: { bold: true }, priority: 1, stopIfTrue: true },
			{ operator: 'greaterThan', formulas: ['10'], style: { italic: true }, priority: 2 }
		]);
		expect(stopped.get('0:0')?.style).toEqual({ bold: true });
	});

	it('skips rule types it cannot evaluate and clamps ranges to the sheet', () => {
		const result = evaluate(
			[[1]],
			[
				{ type: 'expression', formulas: ['A1>0'] },
				{ type: 'containsBlanks', ranges: [range(0, 0, 1048575, 16383)] }
			]
		);
		expect(result.size).toBe(0);
	});
});
