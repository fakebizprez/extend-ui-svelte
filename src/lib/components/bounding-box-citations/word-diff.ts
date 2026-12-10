// MIT License — Svelte 5 port of Extend UI bounding-box-citations. Upstream: extend-hq/ui (MIT).
// Word-level highlights inside changed lines of the JSON diff. Upstream renders
// JsonDiffView with @pierre/diffs, whose default lineDiffType "word-alt" runs
// jsdiff's diffWordsWithSpace on each removed/added line pair and wraps the
// changed words in `data-diff-span` elements. This module reproduces that
// without either dependency: the same tokens, a minimal (LCS) edit script, and
// pierre's span joining.
import type { DiffLineRow, JsonTokenKind } from './review.js';

/** Upstream @pierre/diffs maxLineDiffLength: longer lines get no word highlights. */
export const MAX_LINE_DIFF_LENGTH = 1000;

// jsdiff's extendedWordChars: ASCII word characters plus Latin letters with diacritics.
const WORD_CHARS =
	'a-zA-Z0-9_\\u{AD}\\u{C0}-\\u{D6}\\u{D8}-\\u{F6}\\u{F8}-\\u{2C6}\\u{2C8}-\\u{2D7}\\u{2DE}-\\u{2FF}\\u{1E00}-\\u{1EFF}';
const WORDS_WITH_SPACE = new RegExp(
	`(\\r?\\n)|[${WORD_CHARS}]+|[^\\S\\n\\r]+|[^${WORD_CHARS}]`,
	'gu'
);

/** jsdiff diffWordsWithSpace tokens: word runs, whitespace runs, and single other characters. */
export function tokenizeWordsWithSpace(text: string): string[] {
	return text.match(WORDS_WITH_SPACE) ?? [];
}

export interface WordChange {
	value: string;
	added?: true;
	removed?: true;
}

// Token grids past this many cells fall back to one removed and one added run.
const MAX_WORD_LCS_CELLS = 1_000_000;

/**
 * Word diff of two strings, like jsdiff diffWordsWithSpace: unchanged runs
 * plus removed and added runs, removals before additions in each change.
 */
export function diffWordsWithSpace(oldText: string, newText: string): WordChange[] {
	const a = tokenizeWordsWithSpace(oldText);
	const b = tokenizeWordsWithSpace(newText);
	const changes: WordChange[] = [];
	const push = (value: string, kind?: 'added' | 'removed') => {
		const last = changes.at(-1);
		const lastKind = last?.added ? 'added' : last?.removed ? 'removed' : undefined;
		if (last && lastKind === kind) {
			last.value += value;
			return;
		}
		changes.push(kind ? { value, [kind]: true } : { value });
	};

	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) push(a[start++]);
	let endA = a.length;
	let endB = b.length;
	while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
		endA--;
		endB--;
	}

	const n = endA - start;
	const m = endB - start;
	if (n * m > MAX_WORD_LCS_CELLS) {
		for (let i = start; i < endA; i++) push(a[i], 'removed');
		for (let j = start; j < endB; j++) push(b[j], 'added');
	} else {
		const width = m + 1;
		const lengths = new Uint32Array((n + 1) * width);
		for (let i = n - 1; i >= 0; i--) {
			for (let j = m - 1; j >= 0; j--) {
				lengths[i * width + j] =
					a[start + i] === b[start + j]
						? lengths[(i + 1) * width + j + 1] + 1
						: Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
			}
		}
		let i = 0;
		let j = 0;
		// Collect one change block at a time so removals come before additions.
		let removed: string[] = [];
		let added: string[] = [];
		const flush = () => {
			for (const token of removed) push(token, 'removed');
			for (const token of added) push(token, 'added');
			removed = [];
			added = [];
		};
		while (i < n || j < m) {
			if (i < n && j < m && a[start + i] === b[start + j]) {
				flush();
				push(a[start + i]);
				i++;
				j++;
			} else if (j >= m || (i < n && lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])) {
				removed.push(a[start + i]);
				i++;
			} else {
				added.push(b[start + j]);
				j++;
			}
		}
		flush();
	}
	for (let k = endA; k < a.length; k++) push(a[k]);
	return changes;
}

export interface WordSpan {
	text: string;
	/** True for removed (left) or added (right) words: upstream's `data-diff-span`. */
	changed: boolean;
}

export interface LineWordDiff {
	left: WordSpan[];
	right: WordSpan[];
}

/**
 * pierre's pushOrJoinSpan ("word-alt"): consecutive spans of one kind merge,
 * and a one-character unchanged run right after a change joins that change,
 * except for the diff's last item.
 */
function pushOrJoin(spans: WordSpan[], text: string, changed: boolean, isLastItem: boolean): void {
	const last = spans.at(-1);
	if (!last || isLastItem) {
		spans.push({ text, changed });
		return;
	}
	if (changed === last.changed || (!changed && text.length === 1 && last.changed)) {
		last.text += text;
		return;
	}
	spans.push({ text, changed });
}

/**
 * Word spans for a removed line (`left`) and the added line paired with it
 * (`right`). Null when either line is longer than MAX_LINE_DIFF_LENGTH.
 */
export function lineWordDiff(oldLine: string, newLine: string): LineWordDiff | null {
	if (oldLine.length > MAX_LINE_DIFF_LENGTH || newLine.length > MAX_LINE_DIFF_LENGTH) return null;
	const changes = diffWordsWithSpace(oldLine, newLine);
	const left: WordSpan[] = [];
	const right: WordSpan[] = [];
	changes.forEach((change, index) => {
		const isLastItem = index === changes.length - 1;
		if (change.removed) pushOrJoin(left, change.value, true, isLastItem);
		else if (change.added) pushOrJoin(right, change.value, true, isLastItem);
		else {
			pushOrJoin(left, change.value, false, isLastItem);
			pushOrJoin(right, change.value, false, isLastItem);
		}
	});
	return { left, right };
}

/** Word spans for a split diff row that pairs a removed line with an added line. */
export function wordDiffForRow(row: DiffLineRow): LineWordDiff | null {
	if (row.left?.kind !== 'removed' || row.right?.kind !== 'added') return null;
	return lineWordDiff(row.left.text, row.right.text);
}

export interface JsonToken {
	text: string;
	kind: JsonTokenKind;
}

export interface LineSegment {
	changed: boolean;
	tokens: JsonToken[];
}

/**
 * Lays syntax tokens out under word spans: one segment per span holding the
 * token pieces it covers, so a changed span renders as one highlighted
 * element around its colored tokens. Without spans the line is one segment.
 */
export function segmentLineTokens(tokens: JsonToken[], spans: WordSpan[] | null): LineSegment[] {
	if (!spans) return [{ changed: false, tokens }];
	const segments: LineSegment[] = [];
	let tokenIndex = 0;
	let offset = 0;
	for (const span of spans) {
		const segment: LineSegment = { changed: span.changed, tokens: [] };
		let remaining = span.text.length;
		while (remaining > 0 && tokenIndex < tokens.length) {
			const token = tokens[tokenIndex];
			const take = Math.min(remaining, token.text.length - offset);
			segment.tokens.push({ text: token.text.slice(offset, offset + take), kind: token.kind });
			remaining -= take;
			offset += take;
			if (offset === token.text.length) {
				tokenIndex++;
				offset = 0;
			}
		}
		segments.push(segment);
	}
	return segments;
}
