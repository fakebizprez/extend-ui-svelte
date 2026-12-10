// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
// A search that fails says so, rather than looking like "No results".
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { utils, write } from 'xlsx';
import XlsxViewer from './XlsxViewer.svelte';

vi.mock('../../engines/xlsx/index.js', async (importOriginal) => {
	const engine = await importOriginal<typeof import('../../engines/xlsx/index.js')>();
	return {
		...engine,
		sheetToGrid: (workbook: Parameters<typeof engine.sheetToGrid>[0], sheetName: string) =>
			sheetName === 'Broken'
				? Promise.reject(new Error('unreadable sheet'))
				: engine.sheetToGrid(workbook, sheetName)
	};
});

function bytes(): Uint8Array {
	const workbook = utils.book_new();
	utils.book_append_sheet(workbook, utils.aoa_to_sheet([['North'], ['South']]), 'Good');
	utils.book_append_sheet(workbook, utils.aoa_to_sheet([['North']]), 'Broken');
	return new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

describe('XlsxViewer search failure', () => {
	it('shows a search error, not "No results", when a sheet cannot be read', async () => {
		render(XlsxViewer, { isDark: false, onIsDarkChange: () => {}, data: bytes() });
		await screen.findByRole('gridcell', { name: 'North' });
		await fireEvent.click(screen.getByRole('button', { name: 'Search workbook' }));
		const input = screen.getByRole('searchbox', { name: 'Search workbook' });
		await fireEvent.input(input, { target: { value: 'north' } });
		const status = screen.getByTestId('search-status');
		await waitFor(() => expect(status).toHaveTextContent('Search failed'));
		expect(status).not.toHaveTextContent('No results');
	});
});
