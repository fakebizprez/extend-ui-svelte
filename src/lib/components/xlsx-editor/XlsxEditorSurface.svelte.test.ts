// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { createRawSnippet } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { utils, write } from 'xlsx';
import XlsxEditorSurface from './XlsxEditorSurface.svelte';
import type { XlsxEditorHeaderMenuProps } from './XlsxEditor.svelte';
import { XlsxEditorSurface as Exported } from './index.js';

function bytes(): Uint8Array {
	const workbook = utils.book_new();
	utils.book_append_sheet(
		workbook,
		utils.aoa_to_sheet([
			['Item', 'Qty'],
			['Kit', 120],
			['Set', 85]
		]),
		'Inventory'
	);
	return new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

const BASE = { isDark: false, onIsDarkChange: () => {} };

function qtyTexts(): string[] {
	return [1, 2].map(
		(row) => document.querySelector(`[data-testid="editor-cell"][data-row="${row}"][data-col="1"]`)?.textContent?.trim() ?? ''
	);
}

describe('XlsxEditorSurface', () => {
	it('is exported under the upstream name', () => {
		expect(Exported).toBe(XlsxEditorSurface);
	});

	it('hands Upload to onUploadClick and hides the dark switch when asked', async () => {
		const onUploadClick = vi.fn();
		render(XlsxEditorSurface, {
			...BASE,
			data: bytes(),
			onUploadClick,
			showNightRenderToggle: false,
			workbookIdentity: 'a'
		});
		await screen.findByRole('gridcell', { name: 'Kit' });
		await fireEvent.click(screen.getByRole('button', { name: 'Upload workbook' }));
		expect(onUploadClick).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole('switch', { name: 'Toggle dark mode' })).toBeNull();
	});

	it('renders column menus with renderTableHeaderMenu', async () => {
		const renderTableHeaderMenu = createRawSnippet((props: () => XlsxEditorHeaderMenuProps) => ({
			render: () => `<button type="button" aria-label="Sort down">${props().direction ?? 'none'}</button>`,
			setup: (button: Element) => {
				button.addEventListener('click', () => props().sortDescending());
			}
		}));
		render(XlsxEditorSurface, { ...BASE, data: bytes(), renderTableHeaderMenu, workbookIdentity: 'a' });
		await screen.findByRole('gridcell', { name: 'Kit' });
		expect(screen.queryByRole('button', { name: 'Column menu' })).toBeNull();
		await fireEvent.click(screen.getAllByRole('button', { name: 'Sort down' })[1] as HTMLElement);
		expect(qtyTexts()).toEqual(['120', '85']);
		await fireEvent.click(screen.getAllByRole('button', { name: 'Sort down' })[0] as HTMLElement);
		expect(qtyTexts()).toEqual(['85', '120']);
	});

	it('starts over when workbookIdentity changes', async () => {
		const data = bytes();
		const view = render(XlsxEditorSurface, { ...BASE, data, workbookIdentity: 'a' });
		await screen.findByRole('gridcell', { name: 'Kit' });
		await fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
		expect(screen.getByRole('combobox', { name: 'Zoom level' })).toHaveValue('125');
		await view.rerender({ ...BASE, data, workbookIdentity: 'b' });
		await screen.findByRole('gridcell', { name: 'Kit' });
		expect(screen.getByRole('combobox', { name: 'Zoom level' })).toHaveValue('100');
	});
});
