// MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
// A search cut off by a new source must not put the old workbook's grids in the
// new workbook's grid cache.
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { utils, write } from 'xlsx';
import XlsxViewer from './XlsxViewer.svelte';

const gate = {
	armed: false,
	hit: false,
	release: () => {},
	promise: Promise.resolve()
};

vi.mock('../../engines/xlsx/index.js', async (importOriginal) => {
	const engine = await importOriginal<typeof import('../../engines/xlsx/index.js')>();
	return {
		...engine,
		sheetToGrid: async (workbook: Parameters<typeof engine.sheetToGrid>[0], sheetName: string) => {
			if (sheetName === 'Slow' && gate.armed) {
				gate.hit = true;
				await gate.promise;
			}
			return engine.sheetToGrid(workbook, sheetName);
		}
	};
});

function book(sheets: Record<string, string[][]>): Uint8Array {
	const workbook = utils.book_new();
	for (const [name, rows] of Object.entries(sheets)) {
		utils.book_append_sheet(workbook, utils.aoa_to_sheet(rows), name);
	}
	return new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

describe('XlsxViewer search across a source change', () => {
	it('shows the new workbook’s cells for a sheet name both workbooks share', async () => {
		const { rerender } = render(XlsxViewer, {
			isDark: false,
			onIsDarkChange: () => {},
			data: book({ A: [['a1']], Slow: [['s']], Shared: [['OLD']] })
		});
		await screen.findByRole('gridcell', { name: 'a1' });

		// Start a search that stalls on the old workbook's "Slow" sheet.
		gate.armed = true;
		gate.promise = new Promise<void>((resolve) => (gate.release = resolve));
		await fireEvent.click(screen.getByRole('button', { name: 'Search workbook' }));
		await fireEvent.input(screen.getByRole('searchbox', { name: 'Search workbook' }), {
			target: { value: 'zzz' }
		});
		await waitFor(() => expect(gate.hit).toBe(true));

		// Swap in a new workbook while the old search is still waiting.
		await rerender({ data: book({ B: [['b1']], Shared: [['NEW']] }) });
		await screen.findByRole('gridcell', { name: 'b1' });

		// Let the stale search go on, then open the shared sheet name.
		gate.release();
		await new Promise((resolve) => setTimeout(resolve, 50));
		await fireEvent.click(screen.getByRole('tab', { name: 'Shared' }));
		const cell = await screen.findByRole('gridcell', { name: /OLD|NEW/ });
		expect(cell).toHaveTextContent('NEW');
	});
});
