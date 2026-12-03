// MIT License — Svelte 5 port of Extend UI bounding-box-citations. Upstream: extend-hq/ui (MIT).
// Word-level highlights inside changed JSON diff lines (upstream @pierre/diffs
// lineDiffType "word-alt": jsdiff diffWordsWithSpace + joined spans).
import { describe, expect, it } from 'vitest';
import { tokenizeJsonLine } from './review.js';
import {
	diffWordsWithSpace,
	lineWordDiff,
	MAX_LINE_DIFF_LENGTH,
	segmentLineTokens,
	tokenizeWordsWithSpace,
	wordDiffForRow
} from './word-diff.js';

const changed = (spans: { text: string; changed: boolean }[]) =>
	spans.filter((span) => span.changed).map((span) => span.text);

describe('tokenizeWordsWithSpace (jsdiff diffWordsWithSpace tokens)', () => {
	it('splits word runs, whitespace runs, and single punctuation characters', () => {
		expect(tokenizeWordsWithSpace('  "amount": -68.42,')).toEqual([
			'  ',
			'"',
			'amount',
			'"',
			':',
			' ',
			'-',
			'68',
			'.',
			'42',
			','
		]);
	});

	it('keeps accented letters inside words', () => {
		expect(tokenizeWordsWithSpace('Café crème')).toEqual(['Café', ' ', 'crème']);
	});
});

describe('diffWordsWithSpace', () => {
	it('marks the replaced word as removed then added and merges unchanged runs', () => {
		expect(diffWordsWithSpace('"Jan 1-31"', '"January 1-31"')).toEqual([
			{ value: '"' },
			{ value: 'Jan', removed: true },
			{ value: 'January', added: true },
			{ value: ' 1-31"' }
		]);
	});

	it('reports pure insertions and deletions', () => {
		expect(diffWordsWithSpace('Acme', 'Acme Corp')).toEqual([
			{ value: 'Acme' },
			{ value: ' Corp', added: true }
		]);
		expect(diffWordsWithSpace('Acme Corp', 'Acme')).toEqual([
			{ value: 'Acme' },
			{ value: ' Corp', removed: true }
		]);
	});
});

describe('lineWordDiff (word-alt spans)', () => {
	it('highlights only the changed word on each side', () => {
		const diff = lineWordDiff(
			'  "statement_period": "Jan 1-31, 2026",',
			'  "statement_period": "January 1-31, 2026",'
		)!;
		expect(changed(diff.left)).toEqual(['Jan']);
		expect(changed(diff.right)).toEqual(['January']);
		expect(diff.left.map((span) => span.text).join('')).toBe('  "statement_period": "Jan 1-31, 2026",');
		expect(diff.right.map((span) => span.text).join('')).toBe(
			'  "statement_period": "January 1-31, 2026",'
		);
	});

	it('joins changed words separated by one unchanged character into one span', () => {
		const diff = lineWordDiff('"a b c"', '"x y c"')!;
		expect(diff.left).toEqual([
			{ text: '"', changed: false },
			{ text: 'a b', changed: true },
			{ text: ' c"', changed: false }
		]);
		expect(changed(diff.right)).toEqual(['x y']);
	});

	it('never joins the final unchanged character into a change', () => {
		const diff = lineWordDiff('"Jan"', '"January"')!;
		expect(diff.right).toEqual([
			{ text: '"', changed: false },
			{ text: 'January', changed: true },
			{ text: '"', changed: false }
		]);
	});

	it('highlights numbers that changed', () => {
		const diff = lineWordDiff('  "amount": -68.42,', '  "amount": -70,')!;
		expect(changed(diff.left)).toEqual(['68.42']);
		expect(changed(diff.right)).toEqual(['70']);
	});

	it('skips lines longer than upstream maxLineDiffLength', () => {
		const long = 'x'.repeat(MAX_LINE_DIFF_LENGTH + 1);
		expect(MAX_LINE_DIFF_LENGTH).toBe(1000);
		expect(lineWordDiff(long, `${long} y`)).toBeNull();
	});
});

describe('wordDiffForRow', () => {
	it('diffs a removed line paired with an added line', () => {
		const diff = wordDiffForRow({
			type: 'line',
			left: { lineNumber: 2, text: '  "a": 1,', kind: 'removed' },
			right: { lineNumber: 2, text: '  "a": 2,', kind: 'added' }
		});
		expect(diff && changed(diff.left)).toEqual(['1']);
	});

	it('leaves context lines and unpaired changes alone', () => {
		expect(
			wordDiffForRow({
				type: 'line',
				left: { lineNumber: 1, text: '{', kind: 'context' },
				right: { lineNumber: 1, text: '{', kind: 'context' }
			})
		).toBeNull();
		expect(
			wordDiffForRow({ type: 'line', right: { lineNumber: 3, text: '  "b": 2', kind: 'added' } })
		).toBeNull();
	});
});

describe('segmentLineTokens', () => {
	it('wraps the syntax tokens of each changed span, splitting tokens at span edges', () => {
		const line = '  "a": "Jan 1",';
		const segments = segmentLineTokens(tokenizeJsonLine(line), [
			{ text: '  "a": "', changed: false },
			{ text: 'Jan', changed: true },
			{ text: ' 1",', changed: false }
		]);
		expect(segments.map((segment) => segment.changed)).toEqual([false, true, false]);
		expect(segments[1].tokens).toEqual([{ text: 'Jan', kind: 'string' }]);
		expect(segments[0].tokens.at(-1)).toEqual({ text: '"', kind: 'string' });
		expect(segments[2].tokens[0]).toEqual({ text: ' 1"', kind: 'string' });
		expect(segments.flatMap((segment) => segment.tokens.map((token) => token.text)).join('')).toBe(
			line
		);
	});

	it('returns one unchanged segment without spans', () => {
		const tokens = tokenizeJsonLine('  "a": 1,');
		expect(segmentLineTokens(tokens, null)).toEqual([{ changed: false, tokens }]);
	});
});
