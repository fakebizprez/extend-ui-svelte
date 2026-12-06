// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Rewrites references to cut-and-pasted cells, as Excel does when a cut is
// pasted: every formula that pointed at a moved cell points at its new place.
// Pure and framework-free.
import type { CellRange } from '../xlsx-viewer/cell-range.js';
import { columnIndexToLetter, columnLetterToIndex } from './formulas.js';

/** A cut range pasted elsewhere: where it was, and how far and to which sheet it went. */
export interface CellMove {
	/** The sheet the cells were cut from. */
	fromSheet: string;
	/** The sheet they were pasted on. */
	toSheet: string;
	/** The cut range, zero-based, `start` top-left. */
	range: CellRange;
	rowOffset: number;
	colOffset: number;
}

export interface MoveReferenceOptions {
	/**
	 * The formula is one of the cut cells: it goes from `formulaSheet` (the cut
	 * sheet) to `move.toSheet` with them.
	 */
	moving?: boolean;
}

/** Last zero-based column (XFD) and row (1048576) of an Excel sheet. */
const MAX_COL = 16_383;
const MAX_ROW = 1_048_575;

// An A1 cell or an A1:B2 range, not followed by more of a name, a call or a sheet `!`.
const REF = /(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]*)(?::(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]*))?(?![A-Za-z0-9_.(!:])/y;
// A whole column (A:B) or row (1:2) range.
const LINE = /(?:\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?[1-9][0-9]*:\$?[1-9][0-9]*)(?![A-Za-z0-9_.(!:])/y;
// An unquoted sheet name (or a 3D Sheet1:Sheet3) followed by `!`.
const SHEET_PREFIX = /([A-Za-z_\\\u00A1-\uFFFF][A-Za-z0-9_.\\\u00A1-\uFFFF]*(?::[A-Za-z_\\\u00A1-\uFFFF][A-Za-z0-9_.\\\u00A1-\uFFFF]*)?)!/y;
// A quoted sheet name, with '' for a quote, followed by `!`.
const QUOTED_SHEET_PREFIX = /'((?:[^']|'')*)'!/y;
// Names, function names and numbers: copied as they are.
const WORD = /[A-Za-z0-9_.\\$\u00A1-\uFFFF]+/y;
// Error literals: #REF!, #DIV/0!, #NAME?, #N/A ...
const ERROR = /#[A-Za-z0-9_/]+[!?]?/y;
const STRING = /"(?:[^"]|"")*"?/y;

function sticky(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
	pattern.lastIndex = at;
	return pattern.exec(text);
}

/** The end of a bracketed structured or external reference starting at `at`. */
function bracketEnd(text: string, at: number): number {
	let depth = 0;
	for (let i = at; i < text.length; i += 1) {
		const char = text[i];
		if (char === "'") {
			i += 1; // `'` escapes the next character inside brackets.
		} else if (char === '[') {
			depth += 1;
		} else if (char === ']') {
			depth -= 1;
			if (depth === 0) return i + 1;
		}
	}
	return text.length;
}

/** A sheet name as a formula writes it: quoted unless it is a plain name. */
export function formatSheetName(name: string): string {
	const plain =
		/^[A-Za-z_\u00A1-\uFFFF][A-Za-z0-9_.\u00A1-\uFFFF]*$/.test(name) &&
		// A name that reads as a cell (A1, XFD5) or R1C1 must be quoted.
		!/^[A-Za-z]{1,3}[0-9]+$/.test(name) &&
		!/^[Rr]([0-9]+)?([Cc]([0-9]+)?)?$/.test(name) &&
		!/^(TRUE|FALSE)$/i.test(name);
	return plain ? name : `'${name.replace(/'/g, "''")}'`;
}

interface Corner {
	colAbs: string;
	col: number;
	rowAbs: string;
	row: number;
}

function corner(colAbs: string, letters: string, rowAbs: string, digits: string): Corner | null {
	const col = columnLetterToIndex(letters);
	const row = Number(digits) - 1;
	// Past XFD or row 1048576 it is a name (YTD1), not a cell.
	if (col > MAX_COL || row > MAX_ROW) return null;
	return { colAbs, col, rowAbs, row };
}

function inside(range: CellRange, { row, col }: Corner): boolean {
	return row >= range.start.row && row <= range.end.row && col >= range.start.col && col <= range.end.col;
}

function moved(c: Corner, move: CellMove): string {
	return `${c.colAbs}${columnIndexToLetter(c.col + move.colOffset)}${c.rowAbs}${c.row + move.rowOffset + 1}`;
}

/**
 * Points a formula's references to cut cells at where they were pasted, as
 * Excel does on a cut and paste. `formulaSheet` is the sheet the formula is
 * on, so unqualified references are read against it.
 *
 * - A single cell inside the cut range moves by the paste offset; `$`
 *   anchors are kept and move too (a cut moves the cells themselves).
 * - A range moves only when it lies entirely inside the cut range. A range
 *   that only partly overlaps it is left unchanged (Excel's handling of a
 *   partial overlap depends on the shape of the move; this keeps it simple).
 * - A move to another sheet qualifies the moved reference with that sheet.
 * - With `moving`, the formula is itself one of the cut cells. Its references
 *   to cells cut with it move as above; pasted on another sheet, those need
 *   no sheet name, and its other unqualified references (cells, ranges,
 *   whole rows and columns) get the cut sheet's name, so they keep reading
 *   from the sheet they meant.
 * - Text in quotes, structured (Table1[Col]) and external ([1]Sheet!A1)
 *   references, 3D references (Sheet1:Sheet3!A1), names and error literals
 *   are left alone, as are whole rows and columns unless `moving` adds a
 *   sheet name.
 */
export function moveFormulaReferences(
	formula: string,
	formulaSheet: string,
	move: CellMove,
	options: MoveReferenceOptions = {}
): string {
	const sameSheet = move.fromSheet.toLowerCase() === move.toSheet.toLowerCase();
	if (sameSheet && move.rowOffset === 0 && move.colOffset === 0) return formula;
	const fromSheet = move.fromSheet.toLowerCase();
	const moving = options.moving === true;
	// A moved formula's references left on the cut sheet, once it is on another sheet.
	const source = moving && !sameSheet ? `${formatSheetName(move.fromSheet)}!` : null;
	let out = '';
	let i = 0;
	// After a `[...]`, a sheet-qualified reference is to another workbook.
	let external = false;
	while (i < formula.length) {
		const char = formula[i] as string;
		if (char === '"') {
			const text = sticky(STRING, formula, i)?.[0] ?? char;
			out += text;
			i += text.length;
			external = false;
			continue;
		}
		if (char === '[') {
			const end = bracketEnd(formula, i);
			out += formula.slice(i, end);
			i = end;
			external = true;
			continue;
		}
		if (char === '#') {
			const text = sticky(ERROR, formula, i)?.[0] ?? char;
			out += text;
			i += text.length;
			external = false;
			continue;
		}
		// A sheet prefix, quoted or not, then the reference it qualifies.
		let sheet: string | null = null;
		let prefix = '';
		const quoted = char === "'" ? sticky(QUOTED_SHEET_PREFIX, formula, i) : null;
		if (quoted) {
			sheet = (quoted[1] as string).replace(/''/g, "'");
			prefix = quoted[0];
		} else if (/[A-Za-z_\\\u00A1-\uFFFF]/.test(char)) {
			const plain = sticky(SHEET_PREFIX, formula, i);
			if (plain) {
				sheet = plain[1] as string;
				prefix = plain[0];
			}
		}
		const refAt = i + prefix.length;
		const next = formula[refAt] ?? '';
		const ref = /[A-Za-z$]/.test(next) ? sticky(REF, formula, refAt) : null;
		if (ref) {
			const [text, colAbs, letters, rowAbs, digits, endColAbs, endLetters, endRowAbs, endDigits] = ref;
			const start = corner(colAbs!, letters!, rowAbs!, digits!);
			const end =
				endLetters === undefined ? start : corner(endColAbs!, endLetters, endRowAbs!, endDigits!);
			const target = (sheet ?? formulaSheet).toLowerCase();
			// 3D (Sheet1:Sheet3!) and other-workbook ([1]Sheet!, '[1]Sheet'!) references never move.
			const local = !external && !(sheet !== null && /[:[]/.test(sheet));
			if (local && start && end && target === fromSheet && inside(move.range, start) && inside(move.range, end)) {
				const cells = endLetters === undefined ? moved(start, move) : `${moved(start, move)}:${moved(end, move)}`;
				const toSheet = `${formatSheetName(move.toSheet)}!`;
				const qualifier = sheet !== null ? (sameSheet ? prefix : toSheet) : sameSheet || moving ? '' : toSheet;
				out += qualifier + cells;
			} else if (sheet === null && source !== null && !external && start && end) {
				out += source + text;
			} else {
				out += prefix + text;
			}
			i = refAt + text.length;
			external = false;
			continue;
		}
		const line = /[A-Za-z0-9$]/.test(next) ? sticky(LINE, formula, refAt) : null;
		if (line) {
			const qualifier = sheet === null && source !== null && !external ? source : prefix;
			out += qualifier + line[0];
			i = refAt + line[0].length;
			external = false;
			continue;
		}
		if (prefix) {
			out += prefix;
			i = refAt;
			continue;
		}
		if (char === "'") {
			// A quote that is not a sheet name: copy it to its closing quote.
			const close = formula.indexOf("'", i + 1);
			const end = close < 0 ? formula.length : close + 1;
			out += formula.slice(i, end);
			i = end;
			continue;
		}
		const word = sticky(WORD, formula, i);
		if (word) {
			out += word[0];
			i += word[0].length;
			external = false;
			continue;
		}
		out += char;
		i += 1;
		external = false;
	}
	return out;
}
