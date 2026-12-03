// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	columnLetter,
	paintSheetThumbnail,
	planSheetThumbnail,
	type ThumbnailCell,
	type ThumbnailContext,
	type ThumbnailPalette
} from './sheet-thumbnail.js';

const PALETTE: ThumbnailPalette = {
	surface: '#ffffff',
	text: '#171717',
	border: '#e5e5e5',
	headerSurface: '#fafafa',
	headerText: '#525252'
};

interface Call {
	op: string;
	args: unknown[];
	fillStyle: string;
	strokeStyle: string;
	font: string;
	textAlign: string;
	lineWidth: number;
}

/** A 2D context that records each drawing call with the state it ran with. */
function recordingContext() {
	const calls: Call[] = [];
	const context = {
		fillStyle: '',
		strokeStyle: '',
		lineWidth: 1,
		font: '',
		textAlign: 'start',
		textBaseline: 'alphabetic',
		measureText: (text: string) => ({ width: text.length * 7 })
	} as Record<string, unknown>;
	for (const op of [
		'setTransform',
		'fillRect',
		'fillText',
		'beginPath',
		'moveTo',
		'lineTo',
		'stroke',
		'save',
		'restore',
		'rect',
		'clip'
	]) {
		context[op] = (...args: unknown[]) =>
			calls.push({
				op,
				args,
				fillStyle: context.fillStyle as string,
				strokeStyle: context.strokeStyle as string,
				font: context.font as string,
				textAlign: context.textAlign as string,
				lineWidth: context.lineWidth as number
			});
	}
	return { context: context as unknown as ThumbnailContext, calls };
}

const texts = (calls: Call[]) => calls.filter((call) => call.op === 'fillText');

describe('planSheetThumbnail', () => {
	it("shows the used range from its first cell, with react-xlsx's 24px header and 40px row header", () => {
		const plan = planSheetThumbnail({
			used: { firstRow: 1, lastRow: 2, firstCol: 1, lastCol: 2 },
			rowHeight: (row) => (row === 2 ? 30 : 20),
			colWidth: () => 100
		});
		expect(plan.rows).toEqual([
			{ index: 1, start: 0, size: 20 },
			{ index: 2, start: 20, size: 30 }
		]);
		expect(plan.cols.map((col) => [col.index, col.start])).toEqual([
			[1, 0],
			[2, 100]
		]);
		expect(plan).toMatchObject({
			headerHeight: 24,
			rowHeaderWidth: 40,
			sourceWidth: 240,
			sourceHeight: 74,
			scale: 1,
			width: 240,
			height: 74
		});
	});

	it('shows 12 rows and 8 columns from A1 for an empty sheet, as react-xlsx', () => {
		const plan = planSheetThumbnail({ used: undefined, rowHeight: () => 20, colWidth: () => 64 });
		expect(plan.rows.map((row) => row.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
		expect(plan.cols.map((col) => col.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
	});

	it('stops at 900px of rows and 1440px of columns, then scales down to fit 560x360', () => {
		const plan = planSheetThumbnail({
			used: { firstRow: 0, lastRow: 999, firstCol: 0, lastCol: 99 },
			rowHeight: () => 20,
			colWidth: () => 100
		});
		// The item that reaches the limit is kept, as in react-xlsx.
		expect(plan.rows).toHaveLength(45);
		expect(plan.cols).toHaveLength(15);
		expect(plan.sourceWidth).toBe(1540);
		expect(plan.sourceHeight).toBe(924);
		expect(plan.scale).toBeCloseTo(560 / 1540);
		expect(plan.width).toBe(560);
		expect(plan.height).toBe(336);
	});

	it('caps rows at 200 and columns at 80, and never scales up', () => {
		const plan = planSheetThumbnail({
			used: { firstRow: 0, lastRow: 999, firstCol: 0, lastCol: 999 },
			rowHeight: () => 1,
			colWidth: () => 1
		});
		expect(plan.rows).toHaveLength(200);
		expect(plan.cols).toHaveLength(80);
		expect(plan.scale).toBe(1);
		expect(plan.width).toBe(120);
		expect(plan.height).toBe(224);
	});
});

describe('paintSheetThumbnail', () => {
	const plan = planSheetThumbnail({
		used: { firstRow: 0, lastRow: 1, firstCol: 0, lastCol: 1 },
		rowHeight: () => 20,
		colWidth: () => 100
	});

	it('paints fills, cell text with its font, color and alignment, and the headers', () => {
		const cells: Record<string, ThumbnailCell> = {
			'0:0': {
				text: 'Name',
				value: 'Name',
				style: { bold: true, fill: '#ffeb9c', color: '#9c5700' }
			},
			'0:1': { text: 'Plain', value: 'Plain', style: { color: '#000000' } },
			'1:1': { text: '$42.00', value: 42 }
		};
		const { context, calls } = recordingContext();
		paintSheetThumbnail(context, plan, {
			cell: (row, col) => cells[`${row}:${col}`] ?? null,
			merges: [],
			palette: PALETTE,
			pixelRatio: 2
		});

		expect(calls[0]).toMatchObject({ op: 'setTransform', args: [2, 0, 0, 2, 0, 0] });
		const fill = calls.find((call) => call.op === 'fillRect' && call.fillStyle === '#FFEB9C');
		expect(fill?.args).toEqual([40, 24, 100, 20]);

		const [name, plain, amount] = texts(calls).filter((call) => !/^[A-Z0-9]+$/.test(call.args[0] as string));
		expect(name).toMatchObject({ args: ['Name', 48, 34], fillStyle: '#9C5700', textAlign: 'left' });
		expect(name?.font).toContain('700');
		// Plain black text without a fill follows the theme, as in the grid.
		expect(plain).toMatchObject({ args: ['Plain', 148, 34], fillStyle: PALETTE.text });
		// Numbers are right-aligned like Excel's General alignment.
		expect(amount).toMatchObject({ args: ['$42.00', 232, 54], textAlign: 'right' });

		const headers = texts(calls).filter((call) => /^[A-Z0-9]+$/.test(call.args[0] as string));
		expect(headers.map((call) => call.args)).toEqual([
			['A', 90, 12],
			['B', 190, 12],
			['1', 20, 34],
			['2', 20, 54]
		]);
		expect(headers.every((call) => call.fillStyle === PALETTE.headerText && call.textAlign === 'center')).toBe(true);
	});

	it('spans merged cells and skips the cells they cover', () => {
		const { context, calls } = recordingContext();
		paintSheetThumbnail(context, plan, {
			cell: (row, col) =>
				row === 0 && col === 0
					? { text: 'Title', value: 'Title', style: { horizontal: 'center', fill: '#dbeafe' } }
					: null,
			merges: [{ startRow: 0, startCol: 0, endRow: 0, endCol: 1 }],
			palette: PALETTE
		});
		const cellFills = calls.filter(
			(call) => call.op === 'fillRect' && (call.args[1] as number) === 24 && (call.args[3] as number) === 20
		);
		expect(cellFills.map((call) => call.args)).toEqual([[40, 24, 200, 20]]);
		expect(texts(calls).find((call) => call.args[0] === 'Title')).toMatchObject({
			args: ['Title', 140, 34],
			textAlign: 'center'
		});
	});

	it('wraps text in wrapped cells', () => {
		const { context, calls } = recordingContext();
		paintSheetThumbnail(context, plan, {
			cell: (row, col) =>
				row === 0 && col === 0
					? { text: 'one two three', value: 'one two three', style: { wrap: true, vertical: 'top' } }
					: null,
			merges: [],
			palette: PALETTE
		});
		// 84px of room fits "one two" (7 chars at 7px) but not "one two three".
		expect(
			texts(calls)
				.filter((call) => !/^[A-Z0-9]+$/.test(call.args[0] as string))
				.map((call) => call.args[0])
		).toEqual(['one two', 'three']);
	});
});

describe('columnLetter', () => {
	it('names columns like spreadsheets', () => {
		expect([0, 25, 26, 701, 702].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
	});
});
