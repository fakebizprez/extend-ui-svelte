// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { describe, expect, it, vi } from 'vitest';
import {
	applyCustomDateRange,
	calendarMonthCells,
	createFileFilter,
	DATE_FILTER_PRESETS,
	DATE_RANGE_DIALOG_PRESETS,
	dateFilterPresetCutoff,
	dateRangePresetRange,
	fileMatchesFilter,
	fileTypeFilterGroup,
	fileTypeOptions,
	filterOperatorChoices,
	formatDateInputValue,
	isCustomDateRangeValue,
	mimeTypeForFile,
	nextCalendarRange,
	parseDateInputValue,
	setDatePresetFilter,
	setFilterOperator,
	toggleFileTypeFilter,
	type FileSystemFilter
} from './filters.js';
import { buildFileSystemIndex } from './tree.js';
import type { FileEntry } from './types.js';

const NOW = new Date('2026-06-15T12:00:00Z');

function file(name: string, extra: Partial<FileEntry> = {}): FileEntry {
	return { kind: 'file', path: name, key: name, name, parentPath: '', ...extra };
}

describe('mime inference and groups', () => {
	it('uses contentType, then the extension, then octet-stream', () => {
		expect(mimeTypeForFile(file('a.bin', { contentType: 'application/pdf' }))).toBe('application/pdf');
		expect(mimeTypeForFile(file('sheet.xlsx'))).toBe(
			'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
		);
		expect(mimeTypeForFile(file('Makefile'))).toBe('application/octet-stream');
	});

	it('groups mime types like upstream', () => {
		expect(fileTypeFilterGroup('application/pdf')).toBe('Documents');
		expect(fileTypeFilterGroup('text/csv')).toBe('Spreadsheets');
		expect(fileTypeFilterGroup('image/webp')).toBe('Images');
		expect(fileTypeFilterGroup('text/x-python')).toBe('Code');
		expect(fileTypeFilterGroup('text/markdown')).toBe('Text');
		expect(fileTypeFilterGroup('application/zip')).toBe('Archives & binary');
	});

	it('lists each distinct mime once, labeled and sorted by label', () => {
		const index = buildFileSystemIndex([
			{ kind: 'file', path: 'a.pdf' },
			{ kind: 'file', path: 'docs/b.pdf' },
			{ kind: 'file', path: 'c.csv' },
			{ kind: 'file', path: '.gitignore' }
		]);
		expect(fileTypeOptions(index)).toEqual([
			{ group: 'Archives & binary', iconFileName: '.gitignore', label: 'Binary', mime: 'application/octet-stream' },
			{ group: 'Spreadsheets', iconFileName: 'file.csv', label: 'CSV', mime: 'text/csv' },
			{ group: 'Documents', iconFileName: 'file.pdf', label: 'PDF', mime: 'application/pdf' }
		]);
	});
});

describe('file type filter', () => {
	it('adds, widens to "is any of", narrows back to "is", and removes the filter', () => {
		let filters: FileSystemFilter[] = [];
		filters = toggleFileTypeFilter(filters, 'application/pdf', true, 'f1');
		expect(filters).toEqual([{ id: 'f1', operator: 'is', type: 'fileType', value: ['application/pdf'] }]);

		filters = toggleFileTypeFilter(filters, 'text/csv', true, 'f2');
		expect(filters[0]).toMatchObject({ id: 'f1', operator: 'is-any-of', value: ['application/pdf', 'text/csv'] });

		filters = toggleFileTypeFilter(filters, 'application/pdf', false, 'f3');
		expect(filters[0]).toMatchObject({ operator: 'is', value: ['text/csv'] });

		expect(toggleFileTypeFilter(filters, 'text/csv', false, 'f4')).toEqual([]);
		expect(toggleFileTypeFilter([], 'text/csv', false, 'f5')).toEqual([]);
	});

	it('keeps "is not" while values change', () => {
		let filters = toggleFileTypeFilter([], 'application/pdf', true, 'f1');
		filters = setFilterOperator(filters, 'f1', 'is-not');
		filters = toggleFileTypeFilter(filters, 'text/csv', true, 'f2');
		expect(filters[0]).toMatchObject({ operator: 'is-not', value: ['application/pdf', 'text/csv'] });
	});

	it('matches files by mime, inverted for "is not"', () => {
		const filter: FileSystemFilter = { id: 'f', operator: 'is', type: 'fileType', value: ['application/pdf'] };
		expect(fileMatchesFilter(file('a.pdf'), filter, NOW)).toBe(true);
		expect(fileMatchesFilter(file('a.csv'), filter, NOW)).toBe(false);
		expect(fileMatchesFilter(file('a.csv'), { ...filter, operator: 'is-not' }, NOW)).toBe(true);
		expect(fileMatchesFilter(file('a.csv'), { ...filter, value: [] }, NOW)).toBe(true);
	});

	it('offers "is"/"is any of" by value count plus "is not"', () => {
		expect(filterOperatorChoices({ id: 'f', operator: 'is', type: 'fileType', value: ['a'] })).toEqual([
			'is',
			'is-not'
		]);
		expect(
			filterOperatorChoices({ id: 'f', operator: 'is-any-of', type: 'fileType', value: ['a', 'b'] })
		).toEqual(['is-any-of', 'is-not']);
	});
});

describe('date filters', () => {
	it('has the upstream relative presets', () => {
		expect(DATE_FILTER_PRESETS).toEqual([
			'1 day ago',
			'3 days ago',
			'1 week ago',
			'1 month ago',
			'3 months ago',
			'6 months ago',
			'1 year ago'
		]);
	});

	it('computes preset cutoffs relative to now', () => {
		expect(dateFilterPresetCutoff('1 week ago', NOW).toISOString()).toBe('2026-06-08T12:00:00.000Z');
		expect(dateFilterPresetCutoff('1 year ago', NOW).toISOString()).toBe('2025-06-15T12:00:00.000Z');
	});

	it('replaces a date filter of the same type with an "after" preset filter', () => {
		let filters = setDatePresetFilter([], 'dateModified', '1 week ago', 'f1');
		filters = setDatePresetFilter(filters, 'dateCreated', '1 day ago', 'f2');
		filters = setDatePresetFilter(filters, 'dateModified', '1 month ago', 'f3');
		expect(filters).toEqual([
			{ id: 'f2', operator: 'after', type: 'dateCreated', value: ['1 day ago'] },
			{ id: 'f3', operator: 'after', type: 'dateModified', value: ['1 month ago'] }
		]);
	});

	it('matches before/after a preset cutoff; files without the date never match', () => {
		const after: FileSystemFilter = { id: 'f', operator: 'after', type: 'dateModified', value: ['1 week ago'] };
		expect(fileMatchesFilter(file('new', { updatedAt: '2026-06-14T00:00:00Z' }), after, NOW)).toBe(true);
		expect(fileMatchesFilter(file('old', { updatedAt: '2026-01-01T00:00:00Z' }), after, NOW)).toBe(false);
		expect(fileMatchesFilter(file('old', { updatedAt: '2026-01-01T00:00:00Z' }), { ...after, operator: 'before' }, NOW)).toBe(true);
		expect(fileMatchesFilter(file('none'), after, NOW)).toBe(false);
		const created = { ...after, type: 'dateCreated' as const };
		expect(fileMatchesFilter(file('c', { createdAt: '2026-06-14T00:00:00Z' }), created, NOW)).toBe(true);
	});

	it('reads the clock each time the filter runs when no now is given', () => {
		const after: FileSystemFilter = { id: 'f', operator: 'after', type: 'dateModified', value: ['1 day ago'] };
		const recent = file('recent', { updatedAt: '2026-06-15T00:00:00Z' });
		vi.useFakeTimers();
		try {
			vi.setSystemTime(NOW);
			const matches = createFileFilter([after])!;
			expect(matches(recent)).toBe(true);
			// Two days later the same filter no longer counts the file as recent.
			vi.setSystemTime(new Date('2026-06-17T12:00:00Z'));
			expect(matches(recent)).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});

	it('stores custom ranges as two ISO bounds and keeps "not in range"', () => {
		const from = new Date('2026-01-01T00:00:00Z');
		const to = new Date('2026-01-31T00:00:00Z');
		let filters = applyCustomDateRange([], 'dateModified', from, to, 'f1');
		expect(filters).toEqual([
			{ id: 'f1', operator: 'in-range', type: 'dateModified', value: [from.toISOString(), to.toISOString()] }
		]);
		expect(isCustomDateRangeValue(filters[0].value)).toBe(true);
		expect(isCustomDateRangeValue(['1 day ago'])).toBe(false);
		expect(filterOperatorChoices(filters[0])).toEqual(['in-range', 'not-in-range']);

		filters = setFilterOperator(filters, 'f1', 'not-in-range');
		filters = applyCustomDateRange(filters, 'dateModified', from, to, 'f2');
		expect(filters[0]).toMatchObject({ id: 'f2', operator: 'not-in-range' });

		const inRange: FileSystemFilter = { ...filters[0], operator: 'in-range' };
		expect(fileMatchesFilter(file('jan', { updatedAt: '2026-01-15T00:00:00Z' }), inRange, NOW)).toBe(true);
		expect(fileMatchesFilter(file('feb', { updatedAt: '2026-02-15T00:00:00Z' }), inRange, NOW)).toBe(false);
		expect(fileMatchesFilter(file('feb', { updatedAt: '2026-02-15T00:00:00Z' }), filters[0], NOW)).toBe(true);
	});

	it('offers before/after for preset filters', () => {
		expect(filterOperatorChoices({ id: 'f', operator: 'after', type: 'dateCreated', value: ['1 day ago'] })).toEqual([
			'before',
			'after'
		]);
	});
});

describe('custom date range dialog helpers', () => {
	it('formats and parses YYYY-MM-DD in local time', () => {
		expect(formatDateInputValue(new Date(2026, 0, 5))).toBe('2026-01-05');
		expect(formatDateInputValue(undefined)).toBe('');
		expect(parseDateInputValue('2026-1-5')?.getTime()).toBe(new Date(2026, 0, 5).getTime());
		expect(parseDateInputValue('  ')).toBeUndefined();
		expect(parseDateInputValue('garbage')).toBeUndefined();
		expect(parseDateInputValue('2024-02-31')).toBeUndefined();
	});

	it('has the upstream dialog presets spanning whole days', () => {
		expect(DATE_RANGE_DIALOG_PRESETS).toEqual([
			'Last 7 days',
			'This month',
			'Last 1 month',
			'Last 3 months',
			'This year',
			'Last 12 months'
		]);
		const now = new Date(2026, 5, 15, 10, 30);
		const week = dateRangePresetRange('Last 7 days', now);
		expect(formatDateInputValue(week.from)).toBe('2026-06-09');
		expect(week.from.getHours()).toBe(0);
		expect(week.to.getHours()).toBe(23);
		expect(formatDateInputValue(dateRangePresetRange('This year', now).from)).toBe('2026-01-01');
	});

	it('sets the start, then the end, swaps a backwards end, and restarts on a third click', () => {
		const d = (day: number) => new Date(2026, 5, day);
		let range = nextCalendarRange({}, d(10));
		expect(range).toEqual({ from: d(10) });
		range = nextCalendarRange(range, d(5));
		expect(range).toEqual({ from: d(5), to: d(10) });
		range = nextCalendarRange(range, d(20));
		expect(range).toEqual({ from: d(20) });
		range = nextCalendarRange(range, d(25));
		expect(range).toEqual({ from: d(20), to: d(25) });
	});

	it('lays out a month with leading blanks for the first weekday', () => {
		// June 2026 starts on a Monday and has 30 days.
		const cells = calendarMonthCells(new Date(2026, 5, 1));
		expect(cells[0]).toBeNull();
		expect(cells[1]?.getDate()).toBe(1);
		expect(cells.filter(Boolean)).toHaveLength(30);
	});
});
