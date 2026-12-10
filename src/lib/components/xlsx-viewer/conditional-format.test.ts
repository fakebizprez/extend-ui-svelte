// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import type { XlsxConditionalRule } from '../../engines/xlsx/formatting.js';
import { XlsxCellError } from '../../engines/xlsx/xlsx.js';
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
		// Operands that are references or formulas are evaluated, relative to the range's top-left.
		expect(hits(evaluate(values, [{ operator: 'equal', formulas: ['$A$1'] }]))).toEqual(['0:0']);
		expect(hits(evaluate([[1, 3], [5, 2]], [{ operator: 'greaterThan', formulas: ['$A1*2'] }]))).toEqual([
			'0:1'
		]);
	});

	it('never matches an error cell with cellIs or a text rule, as Excel does', () => {
		const error = new XlsxCellError('#N/A');
		const values = [[5, error]];
		for (const [operator, formulas] of [
			['greaterThan', ['1']],
			['greaterThanOrEqual', ['1']],
			['notEqual', ['1']],
			['lessThan', ['"zzz"']],
			['equal', ['"#N/A"']],
			['between', ['1', '"zzz"']],
			['notBetween', ['100', '200']]
		] as const) {
			expect(hits(evaluate(values, [{ operator, formulas: [...formulas] }])), operator).not.toContain('0:1');
		}
		// Excel's text rules run SEARCH/LEFT/RIGHT, which pass the error through.
		expect(hits(evaluate(values, [{ type: 'containsText', text: 'n/a' }]))).toEqual([]);
		expect(hits(evaluate(values, [{ type: 'beginsWith', text: '#' }]))).toEqual([]);
		expect(hits(evaluate(values, [{ type: 'endsWith', text: 'a' }]))).toEqual([]);
		// NOT(ISERROR(SEARCH(...))) inverted: an error cell does not contain the text.
		expect(hits(evaluate(values, [{ type: 'notContainsText', text: 'n/a' }]))).toEqual(['0:0', '0:1']);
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

	it('evaluates formula expressions with references relative to the range top-left', () => {
		const values = [
			['Done', 120, 4],
			['Open', 80, 7],
			['done', 150, null]
		];
		const expression = (formula: string) =>
			hits(evaluate(values, [{ type: 'expression', formulas: [formula] }]));
		const wholeRows = (...rows: number[]) => rows.flatMap((row) => [`${row}:0`, `${row}:1`, `${row}:2`]);
		// $A1 pins the column, so every cell of a matching row is formatted.
		expect(expression('$A1="done"')).toEqual(wholeRows(0, 2));
		expect(expression('AND($B1>100,$C1<>"")')).toEqual(wholeRows(0));
		expect(expression('MOD(ROW(),2)=0')).toEqual(wholeRows(1));
		expect(expression('OR(ISBLANK($C1),$C1>5)')).toEqual(wholeRows(1, 2));
		expect(expression('$B1>=SUM($B$1:$B$3)/3')).toEqual(wholeRows(0, 2));
		expect(expression('ISNUMBER(SEARCH("on",$A1))')).toEqual(wholeRows(0, 2));
		expect(expression('IF(LEN($A1)>3,TRUE,FALSE)')).toEqual(wholeRows(0, 1, 2));
		expect(expression('IFERROR(1/0,TRUE)')).toEqual(wholeRows(0, 1, 2));
		// Text results, errors and functions the evaluator does not know format nothing.
		expect(expression('$A1')).toEqual([]);
		expect(expression('1/0')).toEqual([]);
		expect(expression('VLOOKUP(A1,$A$1:$B$3,2,FALSE)>1')).toEqual([]);
		expect(expression('Sheet2!A1>0')).toEqual([]);
	});

	it('reads a $-pinned range once per rule, not once per cell', () => {
		const count = 200;
		let reads = 0;
		const rule = {
			type: 'expression',
			priority: 1,
			ranges: [range(0, 0, count - 1, 0)],
			formulas: [`A1>AVERAGE($A$1:$A$${count})`],
			style: HIT
		} as XlsxConditionalRule;
		const result = evaluateConditionalFormats(
			[rule],
			(row) => {
				reads += 1;
				return row;
			},
			count,
			1
		);
		// Rows above the average 99.5 match; each cell is read once for the
		// rule, once as A1 and once for the single AVERAGE.
		expect([...result.keys()]).toHaveLength(100);
		expect(reads).toBe(count * 3);
	});

	it('matches dates in time periods counted from today', () => {
		// Today is Tuesday 2025-12-09 (serial 46000); weeks run Sunday to Saturday.
		const today = new Date(2025, 11, 9, 15, 30);
		const dates = [
			46000.75, // today
			45999, // yesterday
			46001, // tomorrow
			45994, // Wed Dec 3
			45993, // Tue Dec 2, a week ago
			45997, // Sat Dec 6
			46004, // Sat Dec 13
			46005, // Sun Dec 14
			45991, // Sun Nov 30
			46022, // Dec 31
			46023, // Jan 1 2026
			'46000',
			null
		];
		const rule = (timePeriod: string): XlsxConditionalRule => ({
			type: 'timePeriod',
			timePeriod,
			priority: 1,
			ranges: [range(0, 0, dates.length - 1, 0)],
			formulas: [],
			style: HIT
		});
		const period = (timePeriod: string) =>
			hits(
				evaluateConditionalFormats([rule(timePeriod)], (row) => dates[row] ?? null, dates.length, 1, today)
			).map((key) => Number(key.split(':')[0]));
		expect(period('today')).toEqual([0]);
		expect(period('yesterday')).toEqual([1]);
		expect(period('tomorrow')).toEqual([2]);
		expect(period('last7Days')).toEqual([0, 1, 3, 5]);
		expect(period('thisWeek')).toEqual([0, 1, 2, 6]);
		expect(period('lastWeek')).toEqual([3, 4, 5, 8]);
		expect(period('nextWeek')).toEqual([7]);
		expect(period('thisMonth')).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 9]);
		expect(period('lastMonth')).toEqual([8]);
		expect(period('nextMonth')).toEqual([10]);
	});

	it('picks icon set icons by threshold, with gte, reverse and showValue', () => {
		const values = [[0], [32], [33], [67], [100], ['x']];
		const icons = (rule: Partial<XlsxConditionalRule>) => {
			const result = evaluate(values, [{ type: 'iconSet', style: undefined, ...rule }]);
			return values.map((_, row) => result.get(`${row}:0`)?.icon ?? null);
		};
		const indexes = (rule: Partial<XlsxConditionalRule>) => icons(rule).map((icon) => icon?.index ?? null);
		const thresholds = [
			{ type: 'percent', value: '0' },
			{ type: 'percent', value: '33' },
			{ type: 'percent', value: '67' }
		];
		expect(indexes({ iconSet: '3Arrows', thresholds })).toEqual([0, 0, 1, 2, 2, null]);
		expect(icons({ iconSet: '3Arrows', thresholds })[0]).toEqual({ set: '3Arrows', index: 0, count: 3 });
		const strict = thresholds.map((threshold) => ({ ...threshold, gte: false }));
		expect(indexes({ iconSet: '3Arrows', thresholds: strict })).toEqual([0, 0, 0, 1, 2, null]);
		expect(indexes({ iconSet: '3Arrows', thresholds, reverse: true })).toEqual([2, 2, 1, 0, 0, null]);
		// Without an iconSet name Excel uses 3TrafficLights1; showValue=0 hides the number.
		expect(icons({ thresholds, showValue: false })[4]).toEqual({
			set: '3TrafficLights1',
			index: 2,
			count: 3,
			hideValue: true
		});
	});

	it('skips rule types it cannot evaluate and clamps ranges to the sheet', () => {
		const result = evaluate(
			[[1]],
			[
				{ type: 'unknownRule', formulas: ['A1>0'] },
				{ type: 'containsBlanks', ranges: [range(0, 0, 1048575, 16383)] }
			]
		);
		expect(result.size).toBe(0);
	});
});

describe('evaluateConditionalFormats in a 1904 date system workbook', () => {
	it('counts dates from 1904-01-01, for timePeriod rules and the date functions', () => {
		// Serial 44538 is 2025-12-09 in the 1904 system (46000 in the 1900 system).
		const today = new Date(2025, 11, 9, 15, 30);
		const dates = [44538, 46000];
		const todayRule: XlsxConditionalRule = {
			type: 'timePeriod',
			timePeriod: 'today',
			priority: 1,
			ranges: [range(0, 0, 1, 0)],
			formulas: [],
			style: HIT
		};
		const formulaRule: XlsxConditionalRule = {
			type: 'expression',
			priority: 2,
			ranges: [range(0, 0, 1, 0)],
			formulas: ['AND(YEAR(A1)=2025,A1=TODAY())'],
			style: HIT
		};
		const keys = (rule: XlsxConditionalRule) =>
			hits(evaluateConditionalFormats([rule], (row) => dates[row] ?? null, 2, 1, today, true));
		expect(keys(todayRule)).toEqual(['0:0']);
		expect(keys(formulaRule)).toEqual(['0:0']);
	});
});
