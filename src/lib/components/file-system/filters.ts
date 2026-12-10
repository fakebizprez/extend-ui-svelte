// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// File-type and date filters, ported from
// apps/v4/components/extend/file-system.tsx (framework-free). Date helpers
// take `now` explicitly so they stay pure and testable.

import { fileExtension } from './format.js';
import type { FileSystemIndex } from './tree.js';
import type { FileEntry } from './types.js';

export type FileSystemFilterType = 'dateCreated' | 'dateModified' | 'fileType';

export type FileSystemDateFilterType = Exclude<FileSystemFilterType, 'fileType'>;

export type FileSystemFilterOperator =
	| 'after'
	| 'before'
	| 'in-range'
	| 'is'
	| 'is-any-of'
	| 'is-not'
	| 'not-in-range';

export type FileSystemFilter = {
	id: string;
	operator: FileSystemFilterOperator;
	type: FileSystemFilterType;
	value: string[];
};

export type FileTypeFilterGroup =
	| 'Documents'
	| 'Spreadsheets'
	| 'Images'
	| 'Code'
	| 'Text'
	| 'Archives & binary';

export type FileTypeFilterOption = {
	group: FileTypeFilterGroup;
	/** Sample file name so the option icon reuses the file-type icon. */
	iconFileName: string;
	label: string;
	mime: string;
};

/** MIME types inferred from the extension when a file carries no `contentType`. */
export const EXTENSION_MIME_TYPES: Record<string, string> = {
	css: 'text/css',
	csv: 'text/csv',
	doc: 'application/msword',
	docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	gif: 'image/gif',
	go: 'text/x-go',
	jpeg: 'image/jpeg',
	jpg: 'image/jpeg',
	js: 'text/javascript',
	json: 'application/json',
	jsx: 'text/jsx',
	md: 'text/markdown',
	mdx: 'text/mdx',
	pdf: 'application/pdf',
	png: 'image/png',
	ppt: 'application/vnd.ms-powerpoint',
	pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	py: 'text/x-python',
	rs: 'text/x-rust',
	sh: 'application/x-sh',
	sql: 'application/sql',
	svg: 'image/svg+xml',
	ts: 'text/x-typescript',
	tsv: 'text/tab-separated-values',
	tsx: 'text/x-typescript',
	txt: 'text/plain',
	webp: 'image/webp',
	xls: 'application/vnd.ms-excel',
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	yaml: 'text/yaml',
	yml: 'text/yaml',
	zip: 'application/zip'
};

export const FALLBACK_MIME_TYPE = 'application/octet-stream';

export const MIME_TYPE_LABELS: Record<string, string> = {
	[FALLBACK_MIME_TYPE]: 'Binary',
	'application/json': 'JSON',
	'application/msword': 'Word document (legacy)',
	'application/pdf': 'PDF',
	'application/sql': 'SQL',
	'application/vnd.ms-excel': 'Excel workbook (legacy)',
	'application/vnd.ms-powerpoint': 'PowerPoint (legacy)',
	'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PowerPoint',
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel workbook',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word document',
	'application/x-sh': 'Shell script',
	'application/zip': 'ZIP archive',
	'image/gif': 'GIF image',
	'image/jpeg': 'JPEG image',
	'image/png': 'PNG image',
	'image/svg+xml': 'SVG image',
	'image/webp': 'WebP image',
	'text/css': 'CSS',
	'text/csv': 'CSV',
	'text/javascript': 'JavaScript',
	'text/jsx': 'JSX',
	'text/markdown': 'Markdown',
	'text/mdx': 'MDX',
	'text/plain': 'Plain text',
	'text/tab-separated-values': 'TSV',
	'text/x-go': 'Go',
	'text/x-python': 'Python',
	'text/x-rust': 'Rust',
	'text/x-typescript': 'TypeScript',
	'text/yaml': 'YAML'
};

export const FILE_TYPE_FILTER_GROUPS: FileTypeFilterGroup[] = [
	'Documents',
	'Spreadsheets',
	'Images',
	'Code',
	'Text',
	'Archives & binary'
];

export const FILTER_TYPE_LABELS: Record<FileSystemFilterType, string> = {
	dateCreated: 'Date created',
	dateModified: 'Date modified',
	fileType: 'File type'
};

export const FILTER_OPERATOR_LABELS: Record<FileSystemFilterOperator, string> = {
	after: 'after',
	before: 'before',
	'in-range': 'in range',
	is: 'is',
	'is-any-of': 'is any of',
	'is-not': 'is not',
	'not-in-range': 'not in range'
};

/** Relative cutoffs for the date filters, mirroring Extend's table filters. */
export const DATE_FILTER_PRESETS = [
	'1 day ago',
	'3 days ago',
	'1 week ago',
	'1 month ago',
	'3 months ago',
	'6 months ago',
	'1 year ago'
];

const DOCUMENT_MIMES = new Set([
	'application/pdf',
	'application/msword',
	'application/vnd.ms-powerpoint',
	'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
]);
const SPREADSHEET_MIMES = new Set([
	'application/vnd.ms-excel',
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	'text/csv',
	'text/tab-separated-values'
]);
const CODE_MIMES = new Set([
	'application/json',
	'application/sql',
	'application/x-sh',
	'text/css',
	'text/javascript',
	'text/jsx',
	'text/x-go',
	'text/x-python',
	'text/x-rust',
	'text/x-typescript',
	'text/yaml'
]);
const TEXT_MIMES = new Set(['text/markdown', 'text/mdx', 'text/plain']);

export function mimeTypeForFile(file: Pick<FileEntry, 'name' | 'contentType'>): string {
	return file.contentType ?? EXTENSION_MIME_TYPES[fileExtension(file.name)] ?? FALLBACK_MIME_TYPE;
}

export function fileTypeFilterGroup(mime: string): FileTypeFilterGroup {
	if (DOCUMENT_MIMES.has(mime)) return 'Documents';
	if (SPREADSHEET_MIMES.has(mime)) return 'Spreadsheets';
	if (mime.startsWith('image/')) return 'Images';
	if (CODE_MIMES.has(mime)) return 'Code';
	if (TEXT_MIMES.has(mime)) return 'Text';
	return 'Archives & binary';
}

/**
 * Distinct MIME types across the manifest, labeled for the filter menu; the
 * first file seen per type lends a synthesized `file.<ext>` name to the icon.
 */
export function fileTypeOptions(index: FileSystemIndex): FileTypeFilterOption[] {
	const byMime = new Map<string, FileTypeFilterOption>();
	for (const file of index.files.values()) {
		const mime = mimeTypeForFile(file);
		if (byMime.has(mime)) continue;
		// The leading-dot check keeps dotfiles (.gitignore) whole.
		const dotIndex = file.name.lastIndexOf('.');
		const extension = dotIndex > 0 ? file.name.slice(dotIndex + 1).toLowerCase() : '';
		byMime.set(mime, {
			group: fileTypeFilterGroup(mime),
			iconFileName: extension ? `file.${extension}` : file.name,
			label: MIME_TYPE_LABELS[mime] ?? mime,
			mime
		});
	}
	return [...byMime.values()].sort((left, right) => left.label.localeCompare(right.label));
}

export function dateFilterPresetCutoff(preset: string, now: Date): Date {
	const date = new Date(now.getTime());
	switch (preset) {
		case '1 day ago':
			date.setDate(date.getDate() - 1);
			break;
		case '3 days ago':
			date.setDate(date.getDate() - 3);
			break;
		case '1 week ago':
			date.setDate(date.getDate() - 7);
			break;
		case '1 month ago':
			date.setMonth(date.getMonth() - 1);
			break;
		case '3 months ago':
			date.setMonth(date.getMonth() - 3);
			break;
		case '6 months ago':
			date.setMonth(date.getMonth() - 6);
			break;
		case '1 year ago':
			date.setFullYear(date.getFullYear() - 1);
			break;
		default: {
			const parsed = Date.parse(preset);
			if (!Number.isNaN(parsed)) return new Date(parsed);
		}
	}
	return date;
}

/** Custom ranges store two ISO timestamps instead of a relative preset. */
export function isCustomDateRangeValue(value: string[]): boolean {
	return (
		value.length === 2 &&
		value.every((entry) => !DATE_FILTER_PRESETS.includes(entry) && !Number.isNaN(Date.parse(entry)))
	);
}

export function filterOperatorChoices(filter: FileSystemFilter): FileSystemFilterOperator[] {
	if (filter.type === 'fileType') {
		return filter.value.length > 1 ? ['is-any-of', 'is-not'] : ['is', 'is-not'];
	}
	if (isCustomDateRangeValue(filter.value)) return ['in-range', 'not-in-range'];
	return ['before', 'after'];
}

export function fileMatchesFilter(file: FileEntry, filter: FileSystemFilter, now: Date): boolean {
	if (filter.value.length === 0) return true;
	if (filter.type === 'fileType') {
		const matches = filter.value.includes(mimeTypeForFile(file));
		return filter.operator === 'is-not' ? !matches : matches;
	}

	const timestamp = filter.type === 'dateCreated' ? file.createdAt : file.updatedAt;
	const time = timestamp ? Date.parse(timestamp) : Number.NaN;
	if (Number.isNaN(time)) return false;
	if (filter.operator === 'in-range' || filter.operator === 'not-in-range') {
		const from = Date.parse(filter.value[0]);
		const to = Date.parse(filter.value[1] ?? filter.value[0]);
		const isInRange = time >= from && time <= to;
		return filter.operator === 'not-in-range' ? !isInRange : isInRange;
	}
	const cutoff = dateFilterPresetCutoff(filter.value[0], now).getTime();
	return filter.operator === 'before' ? time <= cutoff : time >= cutoff;
}

/**
 * Files must pass every active filter; `null` when no filter is active.
 * Without `now`, relative presets read the clock each time the filter runs.
 */
export function createFileFilter(
	filters: FileSystemFilter[],
	now?: Date
): ((file: FileEntry) => boolean) | null {
	if (filters.length === 0) return null;
	return (file) => {
		const at = now ?? new Date();
		return filters.every((filter) => fileMatchesFilter(file, filter, at));
	};
}

/** Checking or unchecking one MIME type in the file-type checklist. */
export function toggleFileTypeFilter(
	filters: FileSystemFilter[],
	mime: string,
	checked: boolean,
	id: string
): FileSystemFilter[] {
	const existing = filters.find((filter) => filter.type === 'fileType');
	if (!existing) {
		if (!checked) return filters;
		return [...filters, { id, operator: 'is', type: 'fileType', value: [mime] }];
	}

	const value = checked
		? [...new Set([...existing.value, mime])]
		: existing.value.filter((entry) => entry !== mime);
	if (value.length === 0) return filters.filter((filter) => filter !== existing);

	// "is" and "is any of" track the value count; "is not" is unaffected.
	const operator: FileSystemFilterOperator =
		existing.operator === 'is' || existing.operator === 'is-any-of'
			? value.length > 1
				? 'is-any-of'
				: 'is'
			: existing.operator;
	return filters.map((filter) => (filter === existing ? { ...filter, operator, value } : filter));
}

/** A date preset replaces any filter of that date type. */
export function setDatePresetFilter(
	filters: FileSystemFilter[],
	type: FileSystemDateFilterType,
	preset: string,
	id: string
): FileSystemFilter[] {
	return [
		...filters.filter((filter) => filter.type !== type),
		{ id, operator: 'after', type, value: [preset] }
	];
}

/** A preset picked from an applied pill keeps before/after; ranges become "after". */
export function setFilterDatePreset(
	filters: FileSystemFilter[],
	id: string,
	preset: string
): FileSystemFilter[] {
	return filters.map((filter) =>
		filter.id === id
			? {
					...filter,
					operator:
						filter.operator === 'before' || filter.operator === 'after' ? filter.operator : 'after',
					value: [preset]
				}
			: filter
	);
}

export function applyCustomDateRange(
	filters: FileSystemFilter[],
	type: FileSystemDateFilterType,
	from: Date,
	to: Date,
	id: string
): FileSystemFilter[] {
	const existing = filters.find((filter) => filter.type === type);
	return [
		...filters.filter((filter) => filter.type !== type),
		{
			id,
			operator: existing?.operator === 'not-in-range' ? 'not-in-range' : 'in-range',
			type,
			value: [from.toISOString(), to.toISOString()]
		}
	];
}

export function setFilterOperator(
	filters: FileSystemFilter[],
	id: string,
	operator: FileSystemFilterOperator
): FileSystemFilter[] {
	return filters.map((filter) => (filter.id === id ? { ...filter, operator } : filter));
}

export function removeFilter(filters: FileSystemFilter[], id: string): FileSystemFilter[] {
	return filters.filter((filter) => filter.id !== id);
}

// Custom date range dialog.

export const DATE_RANGE_DIALOG_PRESETS = [
	'Last 7 days',
	'This month',
	'Last 1 month',
	'Last 3 months',
	'This year',
	'Last 12 months'
];

export type DateRange = { from?: Date; to?: Date };

export function formatDateInputValue(date: Date | undefined): string {
	if (!date) return '';
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDateInputValue(value: string): Date | undefined {
	const trimmed = value.trim();
	if (!trimmed) return undefined;
	const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
	if (isoMatch) {
		const [year, month, day] = [Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3])];
		const date = new Date(year, month, day);
		// An impossible day (2024-02-31) rolls into the next month: reject it.
		return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day ? date : undefined;
	}
	const parsed = Date.parse(trimmed);
	return Number.isNaN(parsed) ? undefined : new Date(parsed);
}

/** Whole local days: from the start of the first to the end of the last. */
export function dateRangePresetRange(preset: string, now: Date): { from: Date; to: Date } {
	const from = new Date(now.getTime());
	const to = new Date(now.getTime());
	from.setHours(0, 0, 0, 0);
	to.setHours(23, 59, 59, 999);
	switch (preset) {
		case 'Last 7 days':
			from.setDate(from.getDate() - 6);
			break;
		case 'This month':
			from.setDate(1);
			break;
		case 'Last 1 month':
			from.setMonth(from.getMonth() - 1);
			break;
		case 'Last 3 months':
			from.setMonth(from.getMonth() - 3);
			break;
		case 'This year':
			from.setMonth(0, 1);
			break;
		case 'Last 12 months':
			from.setFullYear(from.getFullYear() - 1);
			break;
	}
	return { from, to };
}

export const WEEKDAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export function calendarDayKey(date: Date): number {
	return date.getFullYear() * 10_000 + date.getMonth() * 100 + date.getDate();
}

/** One month's day cells, with `null` blanks before the first weekday. */
export function calendarMonthCells(month: Date): (Date | null)[] {
	const firstWeekday = new Date(month.getFullYear(), month.getMonth(), 1).getDay();
	const dayCount = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
	return [
		...Array.from({ length: firstWeekday }, () => null),
		...Array.from(
			{ length: dayCount },
			(_, index) => new Date(month.getFullYear(), month.getMonth(), index + 1)
		)
	];
}

/**
 * Range calendar clicks: the first sets the start, the second the end
 * (swapping when it falls before the start), and a third restarts.
 */
export function nextCalendarRange(range: DateRange, day: Date): DateRange {
	if (!range.from || range.to) return { from: day };
	if (calendarDayKey(day) < calendarDayKey(range.from)) return { from: day, to: range.from };
	return { from: range.from, to: day };
}
