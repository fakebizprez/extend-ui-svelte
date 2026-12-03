// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
import { describe, expect, it } from 'vitest';
import {
	readFileBytes,
	WORKBOOK_UPLOAD_ACCEPT,
	workbookDownloadName,
	workbookMimeType
} from './workbook-file.js';

describe('workbook files', () => {
	it('accepts the same uploads as upstream', () => {
		expect(WORKBOOK_UPLOAD_ACCEPT).toBe(
			'.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel'
		);
	});

	it('names downloads with a workbook extension, as upstream', () => {
		expect(workbookDownloadName('report.xlsx')).toBe('report.xlsx');
		expect(workbookDownloadName('Legacy.XLS')).toBe('Legacy.XLS');
		expect(workbookDownloadName('report')).toBe('report.xlsx');
		expect(workbookDownloadName('data.csv')).toBe('data.csv.xlsx');
		expect(workbookDownloadName('  ')).toBe('workbook.xlsx');
	});

	it('picks the MIME type from the extension', () => {
		expect(workbookMimeType('report.xlsx')).toBe(
			'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
		);
		expect(workbookMimeType('legacy.XLS')).toBe('application/vnd.ms-excel');
	});

	it('reads file bytes', async () => {
		const bytes = await readFileBytes(new Blob([new Uint8Array([1, 2, 3])]));
		expect([...new Uint8Array(bytes)]).toEqual([1, 2, 3]);
	});
});
