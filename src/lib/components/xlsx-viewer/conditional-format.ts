// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
// Evaluates a sheet's conditional formatting rules against its cell values,
// the way Excel draws them: rules run in priority order, a higher-priority
// rule's format wins where two set the same property, and stopIfTrue ends
// the cell's rules. Handles cellIs (with constant operands), the text,
// blank and error rules, top10, aboveAverage, duplicate and unique values,
// color scales and data bars. Pure and DOM-free.
// shortcut: expression, iconSet and timePeriod rules, and cellIs operands
// that are references or functions, are skipped; evaluate them with a formula
// engine if a workbook needs them.
import type {
	XlsxCellStyle,
	XlsxConditionalRule,
	XlsxConditionalThreshold
} from '../../engines/xlsx/formatting.js';

/** What conditional formatting adds to one cell. */
export interface ConditionalCellFormat {
	/** Font, fill and border properties to lay over the cell's own format. */
	style?: XlsxCellStyle;
	/** A data bar: its color and length in percent of the cell width. */
	dataBar?: { color: string; percent: number };
}

type CellValue = unknown;

const isError = (value: CellValue) => typeof value === 'object' && value !== null;
const isBlank = (value: CellValue) =>
	value === null || value === undefined || (typeof value === 'string' && value.trim() === '');

function textOf(value: CellValue): string {
	if (value === null || value === undefined) return '';
	if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
	return String(value);
}

/** Excel's sort order across types: numbers, then text, then booleans. */
function typeRank(value: string | number | boolean): number {
	return typeof value === 'number' ? 0 : typeof value === 'string' ? 1 : 2;
}

function compare(a: string | number | boolean, b: string | number | boolean): number {
	const rank = typeRank(a) - typeRank(b);
	if (rank) return rank;
	if (typeof a === 'string') return a.toLowerCase().localeCompare((b as string).toLowerCase());
	return Number(a) - Number(b);
}

/** A constant formula operand (`10`, `"text"`, `TRUE`); undefined for anything else. */
function parseOperand(formula: string | undefined): string | number | boolean | undefined {
	const text = formula?.trim() ?? '';
	const quoted = /^"((?:[^"]|"")*)"$/.exec(text);
	if (quoted) return (quoted[1] as string).replace(/""/g, '"');
	if (/^(TRUE|FALSE)$/i.test(text)) return text.toUpperCase() === 'TRUE';
	const number = text === '' ? NaN : Number(text);
	return Number.isFinite(number) ? number : undefined;
}

/** A cell as cellIs compares it: blanks are 0 (or "" against text). */
function comparable(value: CellValue, operand: string | number | boolean): string | number | boolean {
	if (isBlank(value)) return typeof operand === 'string' ? '' : 0;
	if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') return value;
	return textOf(value);
}

function cellIsMatcher(rule: XlsxConditionalRule): ((value: CellValue) => boolean) | null {
	const first = parseOperand(rule.formulas[0]);
	if (first === undefined) return null;
	const second = parseOperand(rule.formulas[1]);
	const versus = (value: CellValue, operand: string | number | boolean) =>
		compare(comparable(value, operand), operand);
	switch (rule.operator) {
		case 'lessThan':
			return (value) => versus(value, first) < 0;
		case 'lessThanOrEqual':
			return (value) => versus(value, first) <= 0;
		case 'equal':
			return (value) => versus(value, first) === 0;
		case 'notEqual':
			return (value) => versus(value, first) !== 0;
		case 'greaterThanOrEqual':
			return (value) => versus(value, first) >= 0;
		case 'greaterThan':
			return (value) => versus(value, first) > 0;
		case 'between':
		case 'notBetween': {
			if (second === undefined) return null;
			const [low, high] = compare(first, second) <= 0 ? [first, second] : [second, first];
			const inside = (value: CellValue) => versus(value, low) >= 0 && versus(value, high) <= 0;
			return rule.operator === 'between' ? inside : (value) => !inside(value);
		}
		default:
			return null;
	}
}

/** Excel's PERCENTILE (inclusive) of sorted numbers. */
function percentile(sorted: number[], p: number): number {
	if (!sorted.length) return NaN;
	const position = (sorted.length - 1) * Math.min(1, Math.max(0, p / 100));
	const low = Math.floor(position);
	const high = Math.ceil(position);
	return (sorted[low] as number) + ((sorted[high] as number) - (sorted[low] as number)) * (position - low);
}

function thresholdValue(threshold: XlsxConditionalThreshold | undefined, sorted: number[]): number {
	const min = sorted[0] ?? NaN;
	const max = sorted[sorted.length - 1] ?? NaN;
	const value = Number(threshold?.value);
	switch (threshold?.type) {
		case 'min':
			return min;
		case 'max':
			return max;
		case 'percent':
			return min + ((max - min) * value) / 100;
		case 'percentile':
			return percentile(sorted, value);
		default:
			// num, and formula when it is a plain number.
			return value;
	}
}

function hexChannels(hex: string): number[] {
	return [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
}

function mix(from: string, to: string, t: number): string {
	const a = hexChannels(from);
	const b = hexChannels(to);
	return `#${a
		.map((channel, index) =>
			Math.round(channel + ((b[index] as number) - channel) * t)
				.toString(16)
				.padStart(2, '0')
		)
		.join('')
		.toUpperCase()}`;
}

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** Where `value` falls between `low` and `high`, from 0 to 1. */
const position = (value: number, low: number, high: number) =>
	high === low ? (value >= high ? 1 : 0) : clamp01((value - low) / (high - low));

/**
 * The conditional formats of every cell that a rule touches, keyed by
 * zero-based `row:col`. `valueAt` gives a cell's value (blank as null);
 * ranges are clamped to `rowCount` by `colCount`.
 */
export function evaluateConditionalFormats(
	rules: readonly XlsxConditionalRule[],
	valueAt: (row: number, col: number) => CellValue,
	rowCount: number,
	colCount: number
): Map<string, ConditionalCellFormat> {
	const formats = new Map<string, ConditionalCellFormat>();
	const stopped = new Set<string>();
	const ordered = [...rules].sort((a, b) => a.priority - b.priority);

	for (const rule of ordered) {
		const cells: { key: string; value: CellValue }[] = [];
		for (const range of rule.ranges) {
			for (let row = range.startRow; row <= Math.min(range.endRow, rowCount - 1); row += 1) {
				for (let col = range.startCol; col <= Math.min(range.endCol, colCount - 1); col += 1) {
					cells.push({ key: `${row}:${col}`, value: valueAt(row, col) });
				}
			}
		}
		if (!cells.length) continue;
		const numbers = cells
			.map((cell) => cell.value)
			.filter((value): value is number => typeof value === 'number')
			.sort((a, b) => a - b);

		let matches: ((value: CellValue) => boolean) | null = null;
		let scale: ((value: number) => ConditionalCellFormat | null) | null = null;
		const needle = (rule.text ?? '').toLowerCase();
		switch (rule.type) {
			case 'cellIs':
				matches = cellIsMatcher(rule);
				break;
			case 'containsText':
				matches = (value) => textOf(value).toLowerCase().includes(needle);
				break;
			case 'notContainsText':
				matches = (value) => !textOf(value).toLowerCase().includes(needle);
				break;
			case 'beginsWith':
				matches = (value) => textOf(value).toLowerCase().startsWith(needle);
				break;
			case 'endsWith':
				matches = (value) => textOf(value).toLowerCase().endsWith(needle);
				break;
			case 'containsBlanks':
				matches = isBlank;
				break;
			case 'notContainsBlanks':
				matches = (value) => !isBlank(value);
				break;
			case 'containsErrors':
				matches = isError;
				break;
			case 'notContainsErrors':
				matches = (value) => !isError(value);
				break;
			case 'top10': {
				const count = rule.percent
					? Math.max(1, Math.floor((numbers.length * (rule.rank ?? 10)) / 100))
					: (rule.rank ?? 10);
				if (!numbers.length) break;
				const cut = rule.bottom
					? (numbers[Math.min(count, numbers.length) - 1] as number)
					: (numbers[Math.max(0, numbers.length - count)] as number);
				matches = (value) =>
					typeof value === 'number' && (rule.bottom ? value <= cut : value >= cut);
				break;
			}
			case 'aboveAverage': {
				if (!numbers.length) break;
				const average = numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
				const above = rule.aboveAverage !== false;
				matches = (value) =>
					typeof value === 'number' &&
					(above
						? value > average || (Boolean(rule.equalAverage) && value === average)
						: value < average || (Boolean(rule.equalAverage) && value === average));
				break;
			}
			case 'duplicateValues':
			case 'uniqueValues': {
				const counts = new Map<string, number>();
				for (const cell of cells) {
					if (isBlank(cell.value)) continue;
					const key = textOf(cell.value).toLowerCase();
					counts.set(key, (counts.get(key) ?? 0) + 1);
				}
				const wantDuplicates = rule.type === 'duplicateValues';
				matches = (value) => {
					if (isBlank(value)) return false;
					const count = counts.get(textOf(value).toLowerCase()) ?? 0;
					return wantDuplicates ? count > 1 : count === 1;
				};
				break;
			}
			case 'colorScale': {
				const colors = rule.colors ?? [];
				const thresholds = rule.thresholds ?? [];
				if (colors.length < 2 || thresholds.length !== colors.length || !numbers.length) break;
				const stops = thresholds.map((threshold) => thresholdValue(threshold, numbers));
				if (stops.some((stop) => !Number.isFinite(stop))) break;
				scale = (value) => {
					// A three-color scale blends within the half the value falls in.
					const from = stops.length === 3 && value > (stops[1] as number) ? 1 : 0;
					const t = position(value, stops[from] as number, stops[from + 1] as number);
					return { style: { fill: mix(colors[from] as string, colors[from + 1] as string, t) } };
				};
				break;
			}
			case 'dataBar': {
				const color = rule.colors?.[0];
				if (!color || !numbers.length) break;
				const low = thresholdValue(rule.thresholds?.[0] ?? { type: 'min' }, numbers);
				const high = thresholdValue(rule.thresholds?.[1] ?? { type: 'max' }, numbers);
				if (!Number.isFinite(low) || !Number.isFinite(high)) break;
				// Excel's default bar lengths run from 10% to 90% of the cell.
				scale = (value) => ({
					dataBar: { color, percent: Math.round(10 + 80 * position(value, low, high)) }
				});
				break;
			}
			default:
				break;
		}
		if (!matches && !scale) continue;

		for (const { key, value } of cells) {
			if (stopped.has(key)) continue;
			let added: ConditionalCellFormat | null = null;
			if (scale) added = typeof value === 'number' ? scale(value) : null;
			else if (matches?.(value)) added = rule.style ? { style: rule.style } : {};
			if (!added) continue;
			const current = formats.get(key) ?? {};
			// Formats already set come from higher-priority rules and win.
			if (added.style) current.style = { ...added.style, ...current.style };
			if (added.dataBar && !current.dataBar) current.dataBar = added.dataBar;
			formats.set(key, current);
			if (rule.stopIfTrue) stopped.add(key);
		}
	}
	return formats;
}
