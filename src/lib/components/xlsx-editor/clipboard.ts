// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Clipboard formats for the editor grid, following upstream react-xlsx: copy
// writes tab-separated text (what spreadsheets paste), an HTML table, and a
// JSON payload of its own that keeps formulas; paste reads the payload when
// it is there and the text otherwise. parseClipboardText, quoteClipboardField
// and coercePastedText follow upstream's cell-input.ts. Pure.

/** Upstream uses application/x-react-xlsx-range+json for the same payload. */
export const CLIPBOARD_MIME = 'application/x-extend-xlsx-range+json';

export type ClipboardValue = string | number | boolean | null | { error: string };

export interface ClipboardCell {
	rowOffset: number;
	colOffset: number;
	/** The value the grid showed; for a formula, its result. */
	value: ClipboardValue;
	formula?: string;
}

export interface ClipboardPayload {
	/** Identifies one copy or cut, so a paste can tell it moves cut cells. */
	id: string;
	rows: number;
	cols: number;
	cells: ClipboardCell[];
}

/** Quotes a field holding a tab, line break or quote, doubling its quotes. */
export function quoteClipboardField(value: string): string {
	return /[\t\r\n"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toClipboardText(rows: readonly (readonly string[])[]): string {
	return rows.map((row) => row.map(quoteClipboardField).join('\t')).join('\n');
}

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

export function toClipboardHtml(rows: readonly (readonly string[])[]): string {
	const body = rows
		.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
		.join('');
	return `<table style="border-collapse:collapse">${body}</table>`;
}

/**
 * Rows of fields from tab-separated clipboard text. Quoted fields may hold
 * tabs, line breaks and doubled quotes; a trailing line break ends the last
 * row instead of starting an empty one.
 */
export function parseClipboardText(text: string): string[][] {
	const normalized = text.replace(/\r\n?/g, '\n');
	const rows: string[][] = [];
	let row: string[] = [];
	let offset = 0;
	while (offset < normalized.length) {
		let value = '';
		if (normalized[offset] === '"') {
			const quoted = /^"((?:[^"]|"")*)"(?=\t|\n|$)/.exec(normalized.slice(offset));
			if (quoted) {
				value = (quoted[1] ?? '').replace(/""/g, '"');
				offset += quoted[0].length;
			}
		}
		while (offset < normalized.length && normalized[offset] !== '\t' && normalized[offset] !== '\n') {
			value += normalized[offset++];
		}
		row.push(value);
		const delimiter = normalized[offset++];
		if (delimiter === '\n' || delimiter === undefined) {
			rows.push(row);
			row = [];
		} else if (offset === normalized.length) {
			row.push('');
		}
	}
	if (row.length > 0) rows.push(row);
	return rows;
}

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const GROUPED_NUMBER = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/;

export interface PastedContent {
	value: string | number | boolean | null;
	/** Formula text without the leading `=`. */
	formula?: string;
}

/**
 * A pasted field as a cell: `=…` becomes a formula, TRUE/FALSE booleans,
 * numbers (with or without thousands separators) numbers, anything else text.
 */
export function coercePastedText(text: string): PastedContent {
	if (text.startsWith('=') && text.length > 1) return { value: null, formula: text.slice(1) };
	const trimmed = text.trim();
	if (trimmed === '') return { value: null };
	if (/^(true|false)$/i.test(trimmed)) return { value: trimmed.toLowerCase() === 'true' };
	const plain = GROUPED_NUMBER.test(trimmed) ? trimmed.replace(/,/g, '') : trimmed;
	if (NUMBER.test(plain)) {
		const number = Number(plain);
		if (Number.isFinite(number)) return { value: number };
	}
	return { value: text };
}

function isClipboardValue(value: unknown): value is ClipboardValue {
	if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return true;
	return (
		typeof value === 'object' && typeof (value as { error?: unknown }).error === 'string'
	);
}

function isClipboardCell(cell: unknown): cell is ClipboardCell {
	if (typeof cell !== 'object' || cell === null) return false;
	const { rowOffset, colOffset, value, formula } = cell as Record<string, unknown>;
	return (
		Number.isInteger(rowOffset) &&
		Number.isInteger(colOffset) &&
		isClipboardValue(value) &&
		(formula === undefined || typeof formula === 'string')
	);
}

/** The payload a copy from this editor wrote, or null for anything else. */
export function parseClipboardPayload(json: string | null | undefined): ClipboardPayload | null {
	if (!json) return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(json);
	} catch {
		return null;
	}
	if (typeof parsed !== 'object' || parsed === null) return null;
	const { id, rows, cols, cells } = parsed as Record<string, unknown>;
	if (typeof id !== 'string' || !Number.isInteger(rows) || !Number.isInteger(cols)) return null;
	if (!Array.isArray(cells) || !cells.every(isClipboardCell)) return null;
	return { id, rows: rows as number, cols: cols as number, cells };
}
