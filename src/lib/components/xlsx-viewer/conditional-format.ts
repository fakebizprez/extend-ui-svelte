// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
// Evaluates a sheet's conditional formatting rules against its cell values,
// the way Excel draws them: rules run in priority order, a higher-priority
// rule's format wins where two set the same property, and stopIfTrue ends
// the cell's rules. Handles cellIs, formula expressions, the text, blank and
// error rules, date periods (timePeriod), top10, aboveAverage, duplicate and
// unique values, color scales, data bars and icon sets. Pure and DOM-free.
// Formulas (expression rules and cellIs operands) run on a small evaluator:
// references and ranges on the same sheet, arithmetic, comparisons, & and
// the functions evaluateCall handles. Relative references count from the
// top-left cell of the rule's first range, as in Excel.
// shortcut: other functions, other sheets and names make a formula match no
// cell; add functions to evaluateCall when a workbook needs them.
import type {
	XlsxCellStyle,
	XlsxConditionalRule,
	XlsxConditionalThreshold
} from '../../engines/xlsx/formatting.js';
import { decodeCellRef } from '../../engines/xlsx/package.js';
import { compareValues } from './table-sort.js';

/** What conditional formatting adds to one cell. */
export interface ConditionalCellFormat {
	/** Font, fill and border properties to lay over the cell's own format. */
	style?: XlsxCellStyle;
	/** A data bar: its color and length in percent of the cell width. */
	dataBar?: { color: string; percent: number };
	/** An icon set icon. */
	icon?: ConditionalIcon;
}

/** An icon set icon: the set's name, the icon's index from lowest to highest, and the set size. */
export interface ConditionalIcon {
	set: string;
	index: number;
	count: number;
	/** The rule hides the cell's value (showValue="0"). */
	hideValue?: boolean;
}

const [RED, AMBER, GREEN, BLACK, GRAY, PINK, BLUE] = [
	'#D9433A',
	'#E8A317',
	'#3A9E4A',
	'#3B3B3B',
	'#8C8C8C',
	'#F08080',
	'#4472C4'
];

/** Glyphs from lowest to highest, and their colors, of Excel's icon sets. */
const ICON_SETS: Record<string, [glyphs: string, colors: string[]]> = {
	'3Arrows': ['↓→↑', [RED, AMBER, GREEN]],
	'3ArrowsGray': ['↓→↑', [GRAY, GRAY, GRAY]],
	'4Arrows': ['↓↘↗↑', [RED, AMBER, AMBER, GREEN]],
	'4ArrowsGray': ['↓↘↗↑', [GRAY, GRAY, GRAY, GRAY]],
	'5Arrows': ['↓↘→↗↑', [RED, AMBER, AMBER, AMBER, GREEN]],
	'5ArrowsGray': ['↓↘→↗↑', [GRAY, GRAY, GRAY, GRAY, GRAY]],
	'3Flags': ['⚑⚑⚑', [RED, AMBER, GREEN]],
	'3TrafficLights1': ['●●●', [RED, AMBER, GREEN]],
	'3TrafficLights2': ['●●●', [RED, AMBER, GREEN]],
	'4TrafficLights': ['●●●●', [BLACK, RED, AMBER, GREEN]],
	'4RedToBlack': ['●●●●', [BLACK, GRAY, PINK, RED]],
	'3Signs': ['◆▲●', [RED, AMBER, GREEN]],
	'3Symbols': ['✖!✔', [RED, AMBER, GREEN]],
	'3Symbols2': ['✖!✔', [RED, AMBER, GREEN]],
	'3Stars': ['☆✬★', [AMBER, AMBER, AMBER]],
	'3Triangles': ['▼▬▲', [RED, AMBER, GREEN]],
	'4Rating': ['▂▄▆█', [BLUE, BLUE, BLUE, BLUE]],
	'5Rating': ['▁▂▄▆█', [BLUE, BLUE, BLUE, BLUE, BLUE]],
	'5Quarters': ['○◔◑◕●', [BLACK, BLACK, BLACK, BLACK, BLACK]]
};

/**
 * The glyph and color that stand in for an icon set icon; unknown sets draw
 * traffic lights.
 * shortcut: text glyphs approximate Excel's icon images; swap in SVGs if they need to match exactly.
 */
export function iconGlyph(icon: ConditionalIcon): { glyph: string; color: string } {
	const [glyphs, colors] = ICON_SETS[icon.set] ?? (ICON_SETS['3TrafficLights1'] as [string, string[]]);
	const list = [...glyphs];
	const index = Math.max(0, Math.min(icon.index, list.length - 1));
	return { glyph: list[index] as string, color: colors[index] as string };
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

type Matcher = (value: CellValue, row: number, col: number) => boolean;
type Operand = string | number | boolean;

const CELL_IS_TESTS: Record<string, (order: number) => boolean> = {
	lessThan: (order) => order < 0,
	lessThanOrEqual: (order) => order <= 0,
	equal: (order) => order === 0,
	notEqual: (order) => order !== 0,
	greaterThanOrEqual: (order) => order >= 0,
	greaterThan: (order) => order > 0
};

function cellIsMatcher(
	rule: XlsxConditionalRule,
	formulaAt: (tokens: Token[], row: number, col: number) => Scalar
): Matcher | null {
	const between = rule.operator === 'between' || rule.operator === 'notBetween';
	const test = rule.operator ? CELL_IS_TESTS[rule.operator] : undefined;
	if (!test && !between) return null;
	// Constants are read once; anything else is a formula evaluated per cell.
	const operands = rule.formulas.slice(0, between ? 2 : 1).map((formula) => {
		const constant = parseOperand(formula);
		if (constant !== undefined) return () => constant;
		const tokens = tokenize(formula);
		return (row: number, col: number): Operand => formulaAt(tokens, row, col) ?? 0;
	});
	if (operands.length < (between ? 2 : 1)) return null;
	const versus = (value: CellValue, operand: Operand) => compareValues(comparable(value, operand), operand);
	return (value, row, col) => {
		// An error cell matches no cellIs rule in Excel.
		if (isError(value)) return false;
		const [first, second] = operands.map((operand) => operand(row, col)) as Operand[];
		if (!between) return (test as (order: number) => boolean)(versus(value, first as Operand));
		const [low, high] =
			compareValues(first as Operand, second as Operand) <= 0 ? [first, second] : [second, first];
		const inside = versus(value, low as Operand) >= 0 && versus(value, high as Operand) <= 0;
		return rule.operator === 'between' ? inside : !inside;
	};
}

/** An Excel error value (#VALUE!, #DIV/0!, #REF!) met while evaluating a formula. */
class ExcelError extends Error {}
/** Syntax, a function or a reference the evaluator does not handle. */
class Unsupported extends Error {}

type Scalar = string | number | boolean | null;
type Token = { kind: 'string' | 'number' | 'ref' | 'name' | 'op'; text: string };

const TOKEN =
	/\s*(?:"((?:[^"]|"")*)"|((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|(\$?[A-Za-z]{1,3}\$?\d+)(?![\w(!])|([A-Za-z_][\w.]*)|(<>|<=|>=|[-+*/^&=<>%(),:]))/y;

/** Splits a formula into tokens; throws Unsupported on anything else (sheet names, arrays). */
function tokenize(formula: string): Token[] {
	const text = formula.trim().replace(/^=/, '');
	const pattern = new RegExp(TOKEN.source, 'y');
	const tokens: Token[] = [];
	while (pattern.lastIndex < text.length) {
		const match = pattern.exec(text);
		if (!match) throw new Unsupported();
		if (match[1] !== undefined) tokens.push({ kind: 'string', text: match[1].replace(/""/g, '"') });
		else if (match[2]) tokens.push({ kind: 'number', text: match[2] });
		else if (match[3]) tokens.push({ kind: 'ref', text: match[3] });
		else if (match[4]) tokens.push({ kind: 'name', text: match[4].toUpperCase() });
		else if (match[5]) tokens.push({ kind: 'op', text: match[5] });
	}
	return tokens;
}

/** Days from Excel's epoch (1899-12-30) to a date's local calendar day. */
const EPOCH = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;
/** Days a 1904 date system serial lags the same day's 1900 system serial. */
const DATE1904_OFFSET = 1462;
const serialOf = (date: Date) =>
	(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - EPOCH) / DAY_MS;
const dateOf = (serial: number) => new Date(EPOCH + Math.floor(serial) * DAY_MS);
const monthOf = (serial: number) => {
	const date = dateOf(serial);
	return date.getUTCFullYear() * 12 + date.getUTCMonth();
};

interface ExpressionContext {
	valueAt: (row: number, col: number) => CellValue;
	/** The cell being formatted. */
	row: number;
	col: number;
	/** The cell relative references were written for. */
	baseRow: number;
	baseCol: number;
	today: Date;
	/** Days added to a cell's serial to count it from 1899-12-30: 1462 for 1904 workbooks. */
	dateOffset: number;
	/**
	 * Results of calls that read only `$`-pinned references, per formula and
	 * call position, so AVERAGE($A$2:$A$500) runs once per rule, not per cell.
	 */
	memo: Map<Token[], Map<number, { end: number; value?: Scalar; error?: ExcelError }>>;
}

/** Whether a token reads the same thing from every cell. */
const isCellIndependent = (token: Token) =>
	token.kind === 'ref'
		? /^\$[A-Za-z]+\$\d+$/.test(token.text)
		: !(token.kind === 'name' && (token.text === 'ROW' || token.text === 'COLUMN'));

/** A reference's zero-based cell, moved by the formatted cell's offset unless `$` pins it. */
function resolveRef(text: string, context: ExpressionContext): { row: number; col: number } {
	let { row, col } = decodeCellRef(text) as { row: number; col: number };
	if (!text.startsWith('$')) col += context.col - context.baseCol;
	if (!/\$\d/.test(text)) row += context.row - context.baseRow;
	if (row < 0 || col < 0) throw new ExcelError('#REF!');
	return { row, col };
}

function cellScalar(value: CellValue): Scalar {
	if (value === null || value === undefined) return null;
	if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') return value;
	throw new ExcelError(textOf(value));
}

function toNumber(value: Scalar): number {
	if (value === null) return 0;
	if (typeof value === 'boolean') return value ? 1 : 0;
	if (typeof value === 'number') return value;
	const number = value.trim() === '' ? NaN : Number(value);
	if (!Number.isFinite(number)) throw new ExcelError('#VALUE!');
	return number;
}

function toBoolean(value: Scalar): boolean {
	if (typeof value === 'boolean') return value;
	if (typeof value === 'number') return value !== 0;
	if (value === null) return false;
	if (/^(TRUE|FALSE)$/i.test(value)) return value.toUpperCase() === 'TRUE';
	throw new ExcelError('#VALUE!');
}

/** Excel's comparison: a blank acts as 0, "" or FALSE against the other side. */
function compareScalars(a: Scalar, b: Scalar): number {
	const blankLike = (other: Scalar): Operand =>
		typeof other === 'string' ? '' : typeof other === 'boolean' ? false : 0;
	return compareValues(a ?? blankLike(b), b ?? blankLike(a));
}

/** An argument: a value, a range's values, or the error it evaluated to. */
type Argument = Scalar | Scalar[] | ExcelError;

function evaluateCall(name: string, args: Argument[], context: ExpressionContext): Scalar {
	const value = (index: number): Scalar => {
		const arg = args[index];
		if (arg instanceof ExcelError) throw arg;
		if (Array.isArray(arg)) throw new Unsupported();
		return arg ?? null;
	};
	const isError = (index: number) => args[index] instanceof ExcelError;
	const flat = (): Scalar[] =>
		args.flatMap((arg) => {
			if (arg instanceof ExcelError) throw arg;
			return Array.isArray(arg) ? arg : [arg];
		});
	// Inside ranges only numbers (and, for AND/OR, booleans) count; typed-in values are converted.
	const numbers = () =>
		args.flatMap((arg) => {
			if (arg instanceof ExcelError) throw arg;
			return Array.isArray(arg)
				? arg.filter((item): item is number => typeof item === 'number')
				: [toNumber(arg)];
		});
	const logicals = () =>
		args.flatMap((arg) => {
			if (arg instanceof ExcelError) throw arg;
			return Array.isArray(arg)
				? arg.filter((item) => typeof item === 'number' || typeof item === 'boolean').map(toBoolean)
				: [toBoolean(arg)];
		});
	const text = (index: number) => textOf(value(index));
	const date = (index: number) => dateOf(toNumber(value(index)) + context.dateOffset);
	const count = args.length;
	switch (name) {
		case 'AND':
		case 'OR': {
			const flags = logicals();
			if (!flags.length) throw new ExcelError('#VALUE!');
			return name === 'AND' ? flags.every(Boolean) : flags.some(Boolean);
		}
		case 'NOT':
			return !toBoolean(value(0));
		case 'IF':
			return toBoolean(value(0)) ? (count > 1 ? value(1) : true) : count > 2 ? value(2) : false;
		case 'IFERROR':
			return isError(0) ? value(1) : value(0);
		case 'ISERROR':
			return isError(0);
		case 'ISBLANK':
			return !isError(0) && value(0) === null;
		case 'ISNUMBER':
			return !isError(0) && typeof value(0) === 'number';
		case 'ISTEXT':
			return !isError(0) && typeof value(0) === 'string';
		case 'MOD': {
			const divisor = toNumber(value(1));
			if (divisor === 0) throw new ExcelError('#DIV/0!');
			const dividend = toNumber(value(0));
			return dividend - divisor * Math.floor(dividend / divisor);
		}
		case 'ABS':
			return Math.abs(toNumber(value(0)));
		case 'INT':
			return Math.floor(toNumber(value(0)));
		case 'ROUND': {
			const factor = 10 ** (count > 1 ? Math.trunc(toNumber(value(1))) : 0);
			const number = toNumber(value(0));
			return (Math.sign(number) * Math.round(Math.abs(number) * factor)) / factor;
		}
		case 'SUM':
			return numbers().reduce((sum, number) => sum + number, 0);
		case 'AVERAGE': {
			const list = numbers();
			if (!list.length) throw new ExcelError('#DIV/0!');
			return list.reduce((sum, number) => sum + number, 0) / list.length;
		}
		case 'MIN':
		case 'MAX': {
			const list = numbers();
			return list.length ? (name === 'MIN' ? Math.min(...list) : Math.max(...list)) : 0;
		}
		case 'COUNT':
			return flat().filter((item) => typeof item === 'number').length;
		case 'COUNTA':
			return flat().filter((item) => item !== null).length;
		case 'LEN':
			return text(0).length;
		case 'LEFT':
			return text(0).slice(0, count > 1 ? toNumber(value(1)) : 1);
		case 'RIGHT': {
			const length = count > 1 ? toNumber(value(1)) : 1;
			return length > 0 ? text(0).slice(-length) : '';
		}
		case 'UPPER':
			return text(0).toUpperCase();
		case 'LOWER':
			return text(0).toLowerCase();
		case 'TRIM':
			return text(0).trim().replace(/ +/g, ' ');
		case 'EXACT':
			return text(0) === text(1);
		case 'SEARCH':
		case 'FIND': {
			const start = count > 2 ? toNumber(value(2)) - 1 : 0;
			const fold = (input: string) => (name === 'SEARCH' ? input.toLowerCase() : input);
			const index = fold(text(1)).indexOf(fold(text(0)), start);
			if (index < 0) throw new ExcelError('#VALUE!');
			return index + 1;
		}
		case 'TODAY':
			return serialOf(context.today) - context.dateOffset;
		case 'NOW': {
			const { today } = context;
			const seconds = today.getHours() * 3600 + today.getMinutes() * 60 + today.getSeconds();
			return serialOf(today) - context.dateOffset + seconds / 86400;
		}
		case 'WEEKDAY':
			return date(0).getUTCDay() + 1;
		case 'YEAR':
			return date(0).getUTCFullYear();
		case 'MONTH':
			return date(0).getUTCMonth() + 1;
		case 'DAY':
			return date(0).getUTCDate();
		default:
			throw new Unsupported();
	}
}

/** Evaluates a tokenized formula for one cell. Throws ExcelError or Unsupported. */
function evaluateTokens(tokens: Token[], context: ExpressionContext): Scalar {
	let pos = 0;
	const isOp = (...ops: string[]) => {
		const token = tokens[pos];
		return token?.kind === 'op' && ops.includes(token.text);
	};
	const expectOp = (op: string) => {
		if (!isOp(op)) throw new Unsupported();
		pos += 1;
	};
	const one = (value: Scalar | Scalar[]): Scalar => {
		if (Array.isArray(value)) throw new Unsupported();
		return value;
	};

	function call(name: string): Scalar {
		// ROW() and COLUMN() read a position, not a value.
		if (name === 'ROW' || name === 'COLUMN') {
			const ref = tokens[pos];
			let cell = { row: context.row, col: context.col };
			if (ref?.kind === 'ref') {
				cell = resolveRef(ref.text, context);
				pos += 1;
			}
			expectOp(')');
			return (name === 'ROW' ? cell.row : cell.col) + 1;
		}
		const start = pos;
		let memo = context.memo.get(tokens)?.get(start);
		if (!memo) {
			try {
				memo = { value: evaluateCall(name, readArgs(), context), end: pos };
			} catch (failure) {
				if (!(failure instanceof ExcelError)) throw failure;
				memo = { error: failure, end: pos };
			}
			if (tokens.slice(start, memo.end).every(isCellIndependent)) {
				const byPosition = context.memo.get(tokens) ?? new Map();
				context.memo.set(tokens, byPosition.set(start, memo));
			}
		}
		pos = memo.end;
		if (memo.error) throw memo.error;
		return memo.value as Scalar;
	}

	function readArgs(): Argument[] {
		const args: Argument[] = [];
		if (isOp(')')) {
			pos += 1;
			return args;
		}
		for (;;) {
			// An error is kept as the argument so IF, IFERROR and ISERROR can see it.
			try {
				args.push(comparison());
			} catch (failure) {
				if (!(failure instanceof ExcelError)) throw failure;
				args.push(failure);
				for (let depth = 0; pos < tokens.length && (depth > 0 || !isOp(',', ')')); pos += 1) {
					if (isOp('(')) depth += 1;
					if (isOp(')')) depth -= 1;
				}
			}
			if (isOp(')')) {
				pos += 1;
				break;
			}
			expectOp(',');
		}
		return args;
	}

	function primary(): Scalar | Scalar[] {
		const token = tokens[pos++];
		if (!token) throw new Unsupported();
		if (token.kind === 'number') return Number(token.text);
		if (token.kind === 'string') return token.text;
		if (token.kind === 'op' && token.text === '(') {
			const value = comparison();
			expectOp(')');
			return value;
		}
		if (token.kind === 'ref') {
			const start = resolveRef(token.text, context);
			if (!isOp(':')) return cellScalar(context.valueAt(start.row, start.col));
			pos += 1;
			const endToken = tokens[pos++];
			if (endToken?.kind !== 'ref') throw new Unsupported();
			const end = resolveRef(endToken.text, context);
			const values: Scalar[] = [];
			for (let row = Math.min(start.row, end.row); row <= Math.max(start.row, end.row); row += 1) {
				for (let col = Math.min(start.col, end.col); col <= Math.max(start.col, end.col); col += 1) {
					values.push(cellScalar(context.valueAt(row, col)));
				}
			}
			return values;
		}
		if (token.kind === 'name' && isOp('(')) {
			pos += 1;
			return call(token.text);
		}
		if (token.text === 'TRUE' || token.text === 'FALSE') return token.text === 'TRUE';
		throw new Unsupported();
	}

	function percent(): Scalar | Scalar[] {
		let value = primary();
		while (isOp('%')) {
			pos += 1;
			value = toNumber(one(value)) / 100;
		}
		return value;
	}

	function unary(): Scalar | Scalar[] {
		if (isOp('-', '+')) {
			const negate = tokens[pos++]?.text === '-';
			const value = toNumber(one(unary()));
			return negate ? -value : value;
		}
		return percent();
	}

	function power(): Scalar | Scalar[] {
		let value = unary();
		while (isOp('^')) {
			pos += 1;
			value = toNumber(one(value)) ** toNumber(one(unary()));
		}
		return value;
	}

	function product(): Scalar | Scalar[] {
		let value = power();
		while (isOp('*', '/')) {
			const op = tokens[pos++]?.text;
			const left = toNumber(one(value));
			const right = toNumber(one(power()));
			if (op === '/' && right === 0) throw new ExcelError('#DIV/0!');
			value = op === '*' ? left * right : left / right;
		}
		return value;
	}

	function sum(): Scalar | Scalar[] {
		let value = product();
		while (isOp('+', '-')) {
			const op = tokens[pos++]?.text;
			const left = toNumber(one(value));
			const right = toNumber(one(product()));
			value = op === '+' ? left + right : left - right;
		}
		return value;
	}

	function concat(): Scalar | Scalar[] {
		let value = sum();
		while (isOp('&')) {
			pos += 1;
			value = textOf(one(value)) + textOf(one(sum()));
		}
		return value;
	}

	const COMPARISONS: Record<string, (order: number) => boolean> = {
		'=': (order) => order === 0,
		'<>': (order) => order !== 0,
		'<': (order) => order < 0,
		'>': (order) => order > 0,
		'<=': (order) => order <= 0,
		'>=': (order) => order >= 0
	};

	function comparison(): Scalar | Scalar[] {
		let value = concat();
		while (isOp(...Object.keys(COMPARISONS))) {
			const test = COMPARISONS[tokens[pos++]?.text as string] as (order: number) => boolean;
			value = test(compareScalars(one(value), one(concat())));
		}
		return value;
	}

	const result = one(comparison());
	if (pos < tokens.length) throw new Unsupported();
	if (typeof result === 'number' && !Number.isFinite(result)) throw new ExcelError('#NUM!');
	return result;
}

/** Whether a whole-day date falls in an Excel timePeriod; weeks run Sunday to Saturday. */
function inTimePeriod(period: string, day: number, today: number): boolean {
	const weekStart = today - dateOf(today).getUTCDay();
	const week = (offset: number) => day >= weekStart + offset * 7 && day < weekStart + offset * 7 + 7;
	const month = (offset: number) => monthOf(day) - monthOf(today) === offset;
	switch (period) {
		case 'today':
			return day === today;
		case 'yesterday':
			return day === today - 1;
		case 'tomorrow':
			return day === today + 1;
		case 'last7Days':
			return day <= today && day > today - 7;
		case 'thisWeek':
			return week(0);
		case 'lastWeek':
			return week(-1);
		case 'nextWeek':
			return week(1);
		case 'thisMonth':
			return month(0);
		case 'lastMonth':
			return month(-1);
		case 'nextMonth':
			return month(1);
		default:
			return false;
	}
}

const TIME_PERIODS = new Set([
	'today', 'yesterday', 'tomorrow', 'last7Days', 'thisWeek', 'lastWeek', 'nextWeek', 'thisMonth',
	'lastMonth', 'nextMonth'
]);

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
 * ranges are clamped to `rowCount` by `colCount`. `today` dates the
 * timePeriod rules and TODAY(); `date1904` counts date serials from
 * 1904-01-01, as the workbook's date system says.
 */
export function evaluateConditionalFormats(
	rules: readonly XlsxConditionalRule[],
	valueAt: (row: number, col: number) => CellValue,
	rowCount: number,
	colCount: number,
	today: Date = new Date(),
	date1904 = false
): Map<string, ConditionalCellFormat> {
	const dateOffset = date1904 ? DATE1904_OFFSET : 0;
	const formats = new Map<string, ConditionalCellFormat>();
	const stopped = new Set<string>();
	const ordered = [...rules].sort((a, b) => a.priority - b.priority);
	const memo: ExpressionContext['memo'] = new Map();

	for (const rule of ordered) {
		const cells: { key: string; row: number; col: number; value: CellValue }[] = [];
		for (const range of rule.ranges) {
			for (let row = range.startRow; row <= Math.min(range.endRow, rowCount - 1); row += 1) {
				for (let col = range.startCol; col <= Math.min(range.endCol, colCount - 1); col += 1) {
					cells.push({ key: `${row}:${col}`, row, col, value: valueAt(row, col) });
				}
			}
		}
		if (!cells.length) continue;
		const numbers = cells
			.map((cell) => cell.value)
			.filter((value): value is number => typeof value === 'number')
			.sort((a, b) => a - b);

		let matches: Matcher | null = null;
		let scale: ((value: number) => ConditionalCellFormat | null) | null = null;
		const needle = (rule.text ?? '').toLowerCase();
		const base = rule.ranges[0];
		const formulaAt = (tokens: Token[], row: number, col: number) =>
			evaluateTokens(tokens, {
				valueAt,
				row,
				col,
				baseRow: base?.startRow ?? 0,
				baseCol: base?.startCol ?? 0,
				today,
				dateOffset,
				memo
			});
		try {
			switch (rule.type) {
				case 'cellIs':
					matches = cellIsMatcher(rule, formulaAt);
					break;
				case 'expression': {
					const tokens = tokenize(rule.formulas[0] ?? '');
					matches = (_value, row, col) => {
						const result = formulaAt(tokens, row, col);
						// Text and blank results format nothing.
						return typeof result === 'number' || typeof result === 'boolean' ? toBoolean(result) : false;
					};
					break;
				}
				case 'timePeriod': {
					const period = rule.timePeriod ?? '';
					if (!TIME_PERIODS.has(period)) break;
					const todaySerial = serialOf(today);
					matches = (value) =>
						typeof value === 'number' && inTimePeriod(period, Math.floor(value) + dateOffset, todaySerial);
					break;
				}
				case 'containsText':
					// Excel's text rules run SEARCH, LEFT or RIGHT on the cell, so an
					// error cell contains, begins and ends with nothing.
					matches = (value) => !isError(value) && textOf(value).toLowerCase().includes(needle);
					break;
				case 'notContainsText':
					matches = (value) => isError(value) || !textOf(value).toLowerCase().includes(needle);
					break;
				case 'beginsWith':
					matches = (value) => !isError(value) && textOf(value).toLowerCase().startsWith(needle);
					break;
				case 'endsWith':
					matches = (value) => !isError(value) && textOf(value).toLowerCase().endsWith(needle);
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
				case 'iconSet': {
					const thresholds = rule.thresholds ?? [];
					if (thresholds.length < 2 || !numbers.length) break;
					const stops = thresholds.map((threshold) => thresholdValue(threshold, numbers));
					if (stops.some((stop) => !Number.isFinite(stop))) break;
					const set = rule.iconSet ?? '3TrafficLights1';
					const count = thresholds.length;
					scale = (value) => {
						// The icon of the highest threshold the value reaches; the first always applies.
						let index = 0;
						stops.forEach((stop, at) => {
							if (at && (thresholds[at]?.gte === false ? value > stop : value >= stop)) index = at;
						});
						const icon: ConditionalIcon = { set, index: rule.reverse ? count - 1 - index : index, count };
						if (rule.showValue === false) icon.hideValue = true;
						return { icon };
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
		} catch (failure) {
			// A formula the evaluator cannot read skips the rule.
			if (failure instanceof Unsupported) continue;
			throw failure;
		}
		if (!matches && !scale) continue;

		const test = (value: CellValue, row: number, col: number) => {
			try {
				return Boolean(matches?.(value, row, col));
			} catch (failure) {
				// Excel errors, and formulas it cannot evaluate for this cell, match nothing.
				if (failure instanceof ExcelError || failure instanceof Unsupported) return false;
				throw failure;
			}
		};
		for (const { key, row, col, value } of cells) {
			if (stopped.has(key)) continue;
			let added: ConditionalCellFormat | null = null;
			if (scale) added = typeof value === 'number' ? scale(value) : null;
			else if (test(value, row, col)) added = rule.style ? { style: rule.style } : {};
			if (!added) continue;
			const current = formats.get(key) ?? {};
			// Formats already set come from higher-priority rules and win.
			if (added.style) current.style = { ...added.style, ...current.style };
			if (added.dataBar && !current.dataBar) current.dataBar = added.dataBar;
			if (added.icon && !current.icon) current.icon = added.icon;
			formats.set(key, current);
			if (rule.stopIfTrue) stopped.add(key);
		}
	}
	return formats;
}
