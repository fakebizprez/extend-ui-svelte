// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Component tests: run in the Vitest client (jsdom) project.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import JSZip from 'jszip';
import { utils, write } from 'xlsx';
import XlsxViewer from './XlsxViewer.svelte';
import XlsxEditor from '../xlsx-editor/XlsxEditor.svelte';
import { XlsxViewerPreview, type XlsxViewerProps } from './index.js';

/** Required upstream props: dark mode is parent-controlled. */
const DARK = { isDark: false, onIsDarkChange: () => {} };

function inventoryBytes(): Uint8Array {
	const workbook = utils.book_new();
	const inventory = utils.aoa_to_sheet([
		['SKU', 'Item', 'Qty', 'Warehouse'],
		['A-9001', 'Resistor kit', 120, 'Reno'],
		['A-9002', 'Capacitor set', 85, 'Austin'],
		['A-9005', 'Multimeter', 42, 'Reno']
	]);
	utils.book_append_sheet(workbook, inventory, 'Inventory');
	const summary = utils.aoa_to_sheet([
		['Metric', 'Value'],
		['Total SKUs', 3],
		['Total units', 247]
	]);
	utils.book_append_sheet(workbook, summary, 'Summary');
	return new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

function bigSheetBytes(rowCount: number): Uint8Array {
	const workbook = utils.book_new();
	const data: (string | number)[][] = [['id', 'value']];
	for (let i = 0; i < rowCount; i += 1) data.push([`row-${i}`, `value-${i}`]);
	utils.book_append_sheet(workbook, utils.aoa_to_sheet(data), 'Big');
	return new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

/** Data starts at B2 with a blank row 4 (sheet used range B2:D5). */
function offsetBytes(): Uint8Array {
	const workbook = utils.book_new();
	const sheet = {};
	utils.sheet_add_aoa(
		sheet,
		[['Lane', 'Loads'], ['Reno-Austin', 4], [], ['Austin-Reno', 3]],
		{ origin: 'B2' }
	);
	(sheet as Record<string, unknown>)['!ref'] = 'B2:C5';
	utils.book_append_sheet(workbook, sheet, 'Lanes');
	return new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

/** The inline style of one rendered grid row. */
function rowStyle(container: HTMLElement, index: number): string {
	return container.querySelector(`[data-row-index="${index}"]`)?.getAttribute('style') ?? '';
}

function renderedRowIndexes(container: HTMLElement): number[] {
	return [...container.querySelectorAll('[data-virtual-index]')].map((el) =>
		Number((el as HTMLElement).dataset.virtualIndex)
	);
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('XlsxViewer', () => {
	it('requires isDark and onIsDarkChange, like upstream XlsxViewerPreview', () => {
		// @ts-expect-error isDark and onIsDarkChange are required
		const missingBoth: XlsxViewerProps = { src: '/fixtures/sample.xlsx' };
		// @ts-expect-error onIsDarkChange is required
		const missingCallback: XlsxViewerProps = { src: '/fixtures/sample.xlsx', isDark: false };
		const complete: XlsxViewerProps = { src: '/fixtures/sample.xlsx', ...DARK };
		expect([missingBoth, missingCallback, complete]).toHaveLength(3);
	});

	it('renders sheet tabs and first-sheet cell values from data bytes', async () => {
		render(XlsxViewer, { ...DARK, data: inventoryBytes() });

		const tablist = await screen.findByRole('tablist', { name: 'Sheets' });
		const tabs = within(tablist).getAllByRole('tab');
		expect(tabs.map((tab) => tab.textContent)).toEqual(['Inventory', 'Summary']);
		expect(tabs[0]).toHaveAttribute('aria-selected', 'true');

		expect(await screen.findByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
		expect(screen.getByRole('gridcell', { name: '120' })).toBeVisible();
		expect(screen.getAllByRole('gridcell', { name: 'Reno' })).toHaveLength(2);
		expect(screen.getByTestId('row-count')).toHaveTextContent('4 rows');
	});

	it('shows column letters and row numbers with row 1 as data, like upstream', async () => {
		const { container } = render(XlsxViewer, { ...DARK, data: inventoryBytes() });

		expect(await screen.findByRole('columnheader', { name: 'A' })).toBeVisible();
		expect(screen.getByRole('columnheader', { name: 'D' })).toBeVisible();
		expect(screen.queryByRole('columnheader', { name: 'SKU' })).not.toBeInTheDocument();
		const firstRow = container.querySelector('[data-row-index="0"]') as HTMLElement;
		expect(within(firstRow).getByRole('rowheader')).toHaveTextContent('1');
		expect(within(firstRow).getAllByRole('gridcell').map((cell) => cell.textContent)).toEqual([
			'SKU',
			'Item',
			'Qty',
			'Warehouse'
		]);
	});

	it('keeps true positions: A1 origin and blank rows', async () => {
		const { container } = render(XlsxViewer, { ...DARK, data: offsetBytes() });

		expect(await screen.findByRole('gridcell', { name: 'Lane' })).toBeVisible();
		expect(screen.getByTestId('row-count')).toHaveTextContent('5 rows');
		expect(screen.getByRole('columnheader', { name: 'C' })).toBeVisible();
		const rowCells = (index: number) =>
			within(container.querySelector(`[data-row-index="${index}"]`) as HTMLElement)
				.getAllByRole('gridcell')
				.map((cell) => cell.textContent);
		expect(rowCells(0)).toEqual(['', '', '']);
		expect(rowCells(1)).toEqual(['', 'Lane', 'Loads']);
		expect(rowCells(3)).toEqual(['', '', '']);
		expect(rowCells(4)).toEqual(['', 'Austin-Reno', '3']);
	});

	it('shows error and boolean cells as text, like upstream', async () => {
		const workbook = utils.book_new();
		utils.book_append_sheet(
			workbook,
			{
				'!ref': 'A1:C1',
				A1: { t: 'e', v: 7, f: '1/0' },
				B1: { t: 'b', v: true },
				C1: { t: 'n', v: 3 }
			},
			'Errors'
		);
		const bytes = new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
		const { container } = render(XlsxViewer, { ...DARK, data: bytes });

		await screen.findByRole('gridcell', { name: '3' });
		const cells = within(container.querySelector('[data-row-index="0"]') as HTMLElement)
			.getAllByRole('gridcell')
			.map((cell) => cell.textContent);
		expect(cells).toEqual(['#DIV/0!', 'TRUE', '3']);
	});

	it('hides the sheet tabs for a single-sheet workbook in viewer and editor, like upstream', async () => {
		render(XlsxViewer, { ...DARK, data: offsetBytes() });
		render(XlsxEditor, { ...DARK, data: offsetBytes() });

		await within(await screen.findByTestId('xlsx-viewer')).findByRole('gridcell', { name: 'Lane' });
		await within(await screen.findByTestId('xlsx-editor')).findByRole('gridcell', { name: 'Lane' });
		expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
	});

	it('switches sheets from the keyboard', async () => {
		render(XlsxViewer, { ...DARK, data: inventoryBytes() });
		const inventory = await screen.findByRole('tab', { name: 'Inventory' });
		inventory.focus();

		// Arrow keys move focus; pressing the tab (Enter/Space) activates it.
		await fireEvent.keyDown(inventory, { key: 'ArrowRight' });
		const summary = screen.getByRole('tab', { name: 'Summary' });
		expect(summary).toHaveFocus();
		expect(summary).toHaveAttribute('aria-selected', 'false');
		await fireEvent.click(summary);
		expect(await screen.findByRole('gridcell', { name: 'Total SKUs' })).toBeVisible();
		expect(summary).toHaveAttribute('aria-selected', 'true');
		// The tab strip stays mounted while the sheet loads, so focus stays put.
		expect(summary).toHaveFocus();
	});

	it('selects cells and navigates by keyboard read-only, like upstream (readOnly grid)', async () => {
		const { container } = render(XlsxViewer, { ...DARK, data: inventoryBytes() });
		const kit = await screen.findByRole('gridcell', { name: 'Resistor kit' });
		const grid = screen.getByRole('grid');

		// One Tab stop: the grid, not each cell.
		expect(grid).toHaveAttribute('tabindex', '0');
		expect(grid).toHaveAttribute('aria-readonly', 'true');
		expect(container.querySelectorAll('[role="gridcell"][tabindex]:not([tabindex="-1"])')).toHaveLength(0);

		await fireEvent.click(kit);
		expect(grid).toHaveFocus();
		expect(kit).toHaveAttribute('aria-selected', 'true');
		expect(grid).toHaveAttribute('aria-activedescendant', kit.id);

		await fireEvent.keyDown(grid, { key: 'ArrowRight' });
		const qty = screen.getByRole('gridcell', { name: '120' });
		expect(qty).toHaveAttribute('aria-selected', 'true');
		expect(kit).toHaveAttribute('aria-selected', 'false');
		await fireEvent.keyDown(grid, { key: 'Enter' });
		expect(screen.getByRole('gridcell', { name: '85' })).toHaveAttribute('aria-selected', 'true');

		// Read-only: typing, F2, and Delete do not edit.
		await fireEvent.keyDown(grid, { key: 'x' });
		await fireEvent.keyDown(grid, { key: 'F2' });
		await fireEvent.keyDown(grid, { key: 'Delete' });
		expect(container.querySelector('input:not([type="file"])')).toBeNull();
		expect(screen.getByRole('gridcell', { name: '85' })).toHaveAttribute('aria-selected', 'true');
	});

	it('jumps to the used range with Ctrl+Home and Ctrl+End, like upstream', async () => {
		// offsetBytes holds data in B2:C5.
		render(XlsxViewer, { ...DARK, data: offsetBytes() });
		await screen.findByRole('gridcell', { name: 'Lane' });
		const grid = screen.getByRole('grid');
		grid.focus();

		await fireEvent.keyDown(grid, { key: 'Home', ctrlKey: true });
		expect(screen.getByRole('gridcell', { name: 'Lane' })).toHaveAttribute('aria-selected', 'true');
		await fireEvent.keyDown(grid, { key: 'End', ctrlKey: true });
		expect(screen.getByRole('gridcell', { name: '3' })).toHaveAttribute('aria-selected', 'true');
	});

	it('clears the selection when the parent loads another workbook', async () => {
		const { rerender, container } = render(XlsxViewer, { ...DARK, data: inventoryBytes() });
		await fireEvent.click(await screen.findByRole('gridcell', { name: 'Resistor kit' }));
		expect(screen.getByRole('grid')).toHaveAttribute('aria-activedescendant');

		await rerender({ data: offsetBytes() });
		await screen.findByRole('gridcell', { name: 'Lane' });
		expect(screen.getByRole('grid')).not.toHaveAttribute('aria-activedescendant');
		expect(container.querySelector('[role="gridcell"][aria-selected="true"]')).toBeNull();
	});

	it('scrolls to keep the selected cell rendered in a long sheet', async () => {
		render(XlsxViewer, { ...DARK, data: bigSheetBytes(1000), height: 340 });
		await screen.findByRole('gridcell', { name: 'id' });
		const grid = screen.getByRole('grid');
		grid.focus();

		await fireEvent.keyDown(grid, { key: 'End', ctrlKey: true });
		const last = await screen.findByRole('gridcell', { name: 'value-999' });
		expect(last).toHaveAttribute('aria-selected', 'true');
		expect(screen.getByTestId('xlsx-viewport').scrollTop).toBe(1001 * 34 - 340);
	});

	it('reports the same row count as the editor for the same file', async () => {
		const bytes = offsetBytes();
		render(XlsxViewer, { ...DARK, data: bytes });
		render(XlsxEditor, { ...DARK, data: bytes });

		await within(await screen.findByTestId('xlsx-viewer')).findByRole('gridcell', { name: 'Lane' });
		await within(await screen.findByTestId('xlsx-editor')).findByRole('gridcell', { name: 'Lane' });
		const counts = screen.getAllByTestId('row-count').map((el) => el.textContent);
		expect(counts).toEqual(['5 rows', '5 rows']);
	});

	it('accepts className as an alias of class and exports the upstream name', async () => {
		render(XlsxViewerPreview, { ...DARK, data: inventoryBytes(), class: 'from-class', className: 'from-alias' });

		const viewer = await screen.findByTestId('xlsx-viewer');
		expect(viewer).toHaveClass('from-class', 'from-alias');
	});

	it('switches sheets when a tab is clicked', async () => {
		render(XlsxViewer, { ...DARK, data: inventoryBytes() });

		const summaryTab = await screen.findByRole('tab', { name: 'Summary' });
		await fireEvent.click(summaryTab);

		expect(summaryTab).toHaveAttribute('aria-selected', 'true');
		expect(await screen.findByRole('gridcell', { name: 'Metric' })).toBeVisible();
		expect(screen.getByRole('gridcell', { name: 'Total SKUs' })).toBeVisible();
		expect(screen.getByRole('gridcell', { name: '247' })).toBeVisible();
		expect(screen.queryByRole('gridcell', { name: 'Resistor kit' })).not.toBeInTheDocument();
	});

	it('loads a workbook from a src URL', async () => {
		const bytes = inventoryBytes();
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response(bytes.buffer as ArrayBuffer, { status: 200 }))
		);
		render(XlsxViewer, { ...DARK, src: '/fixtures/sample.xlsx' });

		expect(await screen.findByRole('tab', { name: 'Inventory' })).toBeVisible();
		expect(await screen.findByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
		expect(fetch).toHaveBeenCalledWith('/fixtures/sample.xlsx');
	});

	it('virtualizes many rows instead of rendering them all', async () => {
		const { container } = render(XlsxViewer, { ...DARK, data: bigSheetBytes(1000), height: 400 });

		expect(await screen.findByRole('gridcell', { name: 'id' })).toBeVisible();
		expect(screen.getByTestId('row-count')).toHaveTextContent('1001 rows');

		const rendered = renderedRowIndexes(container);
		expect(rendered.length).toBeGreaterThan(0);
		expect(rendered.length).toBeLessThan(100);
		expect(screen.queryByRole('gridcell', { name: 'row-999' })).not.toBeInTheDocument();

		const viewport = screen.getByTestId('xlsx-viewport');
		viewport.scrollTop = 1001 * 34;
		await fireEvent.scroll(viewport);

		expect(await screen.findByRole('gridcell', { name: 'row-999' })).toBeVisible();
	});

	it('windows rows of different heights by their offsets', async () => {
		// Row 1 keeps the 34px default; rows 2-501 are 75pt (100px); the rest 34px.
		const data: string[][] = [['id']];
		for (let i = 0; i < 1000; i += 1) data.push([`row-${i}`]);
		const sheet = utils.aoa_to_sheet(data);
		sheet['!rows'] = Array.from({ length: 501 }, (_, row) => (row === 0 ? {} : { hpt: 75 }));
		const workbook = utils.book_new();
		utils.book_append_sheet(workbook, sheet, 'Tall');
		const bytes = new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
		const { container } = render(XlsxViewer, { ...DARK, data: bytes, height: 400 });
		await screen.findByRole('gridcell', { name: 'id' });

		const body = container.querySelector<HTMLElement>('.xlsx-body');
		expect(body?.style.height).toBe(`${34 + 500 * 100 + 500 * 34}px`);

		// Scrolled to row 102's top: rows 102-105 fill the 400px body, plus 5 rows of overscan.
		const viewport = screen.getByTestId('xlsx-viewport');
		viewport.scrollTop = 34 + 100 * 100;
		await fireEvent.scroll(viewport);
		expect(renderedRowIndexes(container)).toEqual(Array.from({ length: 14 }, (_, i) => 96 + i));
		expect(rowStyle(container, 101)).toContain(`top: ${34 + 100 * 100}px`);
		expect(rowStyle(container, 101)).toContain('height: 100px');

		const grid = screen.getByRole('grid');
		grid.focus();
		await fireEvent.keyDown(grid, { key: 'End', ctrlKey: true });
		expect(await screen.findByRole('gridcell', { name: 'row-999' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		// The last row's bottom edge meets the viewport's (400 + the 28px header row).
		expect(viewport.scrollTop).toBe(28 + 34 + 500 * 100 + 500 * 34 - 428);
	});

	it('spans a merged cell over rows of different heights', async () => {
		const sheet = utils.aoa_to_sheet([['Merged', 'b1'], [null, 'b2'], [null, 'b3']]);
		sheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 2, c: 0 } }];
		sheet['!rows'] = [{ hpt: 24 }, {}, { hpt: 30 }];
		const workbook = utils.book_new();
		utils.book_append_sheet(workbook, sheet, 'Merge');
		const bytes = new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
		render(XlsxViewer, { ...DARK, data: bytes });

		const merged = await screen.findByRole('gridcell', { name: 'Merged' });
		expect(merged).toHaveAttribute('aria-rowspan', '3');
		expect(merged.style.height).toBe(`${32 + 34 + 40}px`);
	});

	it('shows an empty state when neither src nor data is given', async () => {
		render(XlsxViewer, DARK);

		expect(await screen.findByText('Upload a workbook to preview')).toBeVisible();
		expect(screen.queryByRole('table')).not.toBeInTheDocument();
		expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
	});

	it('shows an error for empty workbook bytes', async () => {
		render(XlsxViewer, { ...DARK, data: new Uint8Array(0) });

		expect(await screen.findByRole('alert')).toHaveTextContent(
			'Cannot load workbook from empty data'
		);
	});

	it('shows an error when the src fetch fails', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('nope', { status: 404, statusText: 'Not Found' }))
		);
		render(XlsxViewer, { ...DARK, src: '/fixtures/missing.xlsx' });

		expect(await screen.findByRole('alert')).toHaveTextContent('Cannot load workbook');
	});

	it('reflects the parent-controlled dark mode', async () => {
		const { unmount } = render(XlsxViewer, { ...DARK, data: inventoryBytes(), isDark: false });

		const viewer = await screen.findByTestId('xlsx-viewer');
		expect(viewer).toHaveAttribute('data-dark', 'false');
		expect(viewer.classList.contains('dark')).toBe(false);
		unmount();

		render(XlsxViewer, { ...DARK, data: inventoryBytes(), isDark: true });
		const darkViewer = await screen.findByTestId('xlsx-viewer');
		expect(darkViewer).toHaveAttribute('data-dark', 'true');
		expect(darkViewer.classList.contains('dark')).toBe(true);
	});

	it('notifies the parent from the Dark mode item of the workbook actions menu', async () => {
		const onIsDarkChange = vi.fn();
		render(XlsxViewer, { ...DARK, data: inventoryBytes(), isDark: false, onIsDarkChange });
		await screen.findByRole('gridcell', { name: 'Resistor kit' });

		const trigger = screen.getByRole('button', { name: 'Open workbook actions' });
		await fireEvent.click(trigger);
		const item = screen.getByRole('menuitemcheckbox', { name: 'Dark mode' });
		expect(item).toHaveAttribute('aria-checked', 'false');
		await fireEvent.click(item);

		expect(onIsDarkChange).toHaveBeenCalledTimes(1);
		expect(onIsDarkChange).toHaveBeenCalledWith(true);
		// Like upstream's menu, choosing an item closes the menu.
		expect(screen.queryByRole('menu')).not.toBeInTheDocument();
		expect(trigger).toHaveFocus();
	});
});

describe('XlsxViewer formatting, frozen panes, zoom and search', () => {
	/** Two sheets (Revenue, Notes); Revenue freezes row 1 and column A and merges A33:F33. */
	const formatted = () => new Uint8Array(readFileSync('tests/fixtures/formatted.xlsx'));
	const cell = (container: HTMLElement, ref: string) =>
		container.querySelector<HTMLElement>(`[data-cell="${ref}"]`);
	/** One inline style property of a cell (jsdom writes colors as rgb()). */
	const prop = (container: HTMLElement, ref: string, name: string) =>
		cell(container, ref)?.style.getPropertyValue(name) ?? '';
	const rgb = (hex: string) =>
		`rgb(${[1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)).join(', ')})`;

	async function renderFormatted() {
		const result = render(XlsxViewer, { ...DARK, data: formatted() });
		await screen.findByRole('gridcell', { name: 'North' });
		return result;
	}

	it("sizes rows from the file's row heights and default row height", async () => {
		const { container } = await renderFormatted();

		// Row 1 is 24pt (32px); rows without a height use the sheet's 15pt (20px).
		expect(rowStyle(container, 0)).toContain('height: 32px');
		expect(rowStyle(container, 0)).toContain('top: 28px');
		expect(rowStyle(container, 1)).toContain('height: 20px');
		expect(rowStyle(container, 1)).toContain('top: 0px');
		expect(rowStyle(container, 2)).toContain('top: 20px');
		const body = container.querySelector<HTMLElement>('.xlsx-body');
		expect(body?.style.height).toBe(`${31 * 20 + 40 + 20}px`);

		const viewport = screen.getByTestId('xlsx-viewport');
		viewport.scrollTop = 2000;
		await fireEvent.scroll(viewport);
		// The note row is 30pt (40px).
		expect(rowStyle(container, 32)).toContain('height: 40px');
		expect(rowStyle(container, 32)).toContain(`top: ${31 * 20}px`);

		await fireEvent.change(screen.getByRole('combobox', { name: 'Zoom level' }), {
			target: { value: '50' }
		});
		expect(rowStyle(container, 0)).toContain('height: 16px');
		expect(rowStyle(container, 32)).toContain('height: 20px');
	});

	it("lets rowHeight replace the default row height but not the file's row heights", async () => {
		const { container } = render(XlsxViewer, { ...DARK, data: formatted(), rowHeight: 34 });
		await screen.findByRole('gridcell', { name: 'North' });

		expect(rowStyle(container, 0)).toContain('height: 32px');
		expect(rowStyle(container, 1)).toContain('height: 34px');
		expect(rowStyle(container, 2)).toContain('top: 34px');
	});

	/** The grid's column template without the row-number column. */
	const columnTemplate = () =>
		(screen.getAllByRole('row')[0]?.style.getPropertyValue('grid-template-columns') ?? '')
			.split(' ')
			.slice(1);

	it('resizes a column by dragging its header edge, at any zoom', async () => {
		const { container } = await renderFormatted();
		const handle = screen.getByRole('separator', { name: 'Resize column B' });
		expect(handle).toHaveAttribute('aria-orientation', 'vertical');
		expect(handle).toHaveAttribute('aria-valuenow', '96');
		// The handle's label stays out of the column header's name.
		expect(screen.getByRole('columnheader', { name: 'B' })).toBeVisible();

		await fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 200 });
		expect(screen.getByRole('columnheader', { name: 'B' })).toHaveClass('resizing');
		await fireEvent.pointerMove(handle, { pointerId: 1, clientX: 260 });
		expect(columnTemplate()[1]).toBe('156px');
		await fireEvent.pointerUp(handle, { pointerId: 1, clientX: 260 });
		expect(screen.getByRole('columnheader', { name: 'B' })).not.toHaveClass('resizing');
		// Moves after the drag ends change nothing.
		await fireEvent.pointerMove(handle, { pointerId: 1, clientX: 400 });
		expect(columnTemplate()[1]).toBe('156px');
		expect(prop(container, 'B2', 'left')).toBe('');

		// At 200% the width doubles, and a drag moves it by half the pointer's distance.
		await fireEvent.change(screen.getByRole('combobox', { name: 'Zoom level' }), {
			target: { value: '200' }
		});
		expect(columnTemplate()[1]).toBe('312px');
		await fireEvent.pointerDown(handle, { button: 0, pointerId: 2, clientX: 500 });
		await fireEvent.pointerMove(handle, { pointerId: 2, clientX: 540 });
		await fireEvent.pointerUp(handle, { pointerId: 2, clientX: 540 });
		expect(columnTemplate()[1]).toBe('352px');
		expect(handle).toHaveAttribute('aria-valuenow', '352');
	});

	it('resizes a column from the keyboard and moves frozen columns with it', async () => {
		const { container } = await renderFormatted();
		const handle = screen.getByRole('separator', { name: 'Resize column A' });
		expect(handle).toHaveAttribute('tabindex', '0');
		expect(handle).toHaveAttribute('aria-valuemin', '16');
		expect(handle).toHaveAttribute('aria-valuemax', '1785');

		await fireEvent.keyDown(handle, { key: 'ArrowRight' });
		expect(handle).toHaveAttribute('aria-valuenow', '147');
		await fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });
		expect(handle).toHaveAttribute('aria-valuenow', '83');
		expect(columnTemplate()[0]).toBe('83px');
		await fireEvent.keyDown(handle, { key: 'Home' });
		expect(handle).toHaveAttribute('aria-valuenow', '16');
		await fireEvent.keyDown(handle, { key: 'End' });
		expect(handle).toHaveAttribute('aria-valuenow', '1785');
		// Column A stays frozen at the row numbers' edge whatever its width.
		expect(prop(container, 'A2', 'left')).toBe('48px');
		expect(screen.getByRole('columnheader', { name: 'A' })).toHaveClass('frozen');
		// Other keys do nothing to the width.
		await fireEvent.keyDown(handle, { key: 'Enter' });
		expect(handle).toHaveAttribute('aria-valuenow', '1785');
	});

	it('fits a column to its text on double-click and keeps widths per sheet', async () => {
		const measured = vi
			.spyOn(HTMLCanvasElement.prototype, 'getContext')
			.mockImplementation(
				() =>
					({ font: '', measureText: (text: string) => ({ width: text.length * 7 }) }) as never
			);
		await renderFormatted();
		const handle = screen.getByRole('separator', { name: 'Resize column K' });

		await fireEvent.dblClick(handle);
		// "Growth" (6 characters) is the widest text in K: 42px, 16px of padding, the 1px grid line.
		expect(handle).toHaveAttribute('aria-valuenow', '59');
		expect(measured).toHaveBeenCalled();

		// Widths belong to their sheet and come back with it.
		await fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
		await screen.findByRole('gridcell', { name: 'Avery Chen' });
		await fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize column A' }), {
			key: 'End'
		});
		await fireEvent.click(screen.getByRole('tab', { name: 'Revenue' }));
		await screen.findByRole('gridcell', { name: 'North' });
		expect(screen.getByRole('separator', { name: 'Resize column K' })).toHaveAttribute(
			'aria-valuenow',
			'59'
		);
		expect(screen.getByRole('separator', { name: 'Resize column A' })).toHaveAttribute(
			'aria-valuenow',
			'131'
		);
		measured.mockRestore();
	});

	it('forgets resized widths when the parent loads another workbook', async () => {
		const { rerender } = await renderFormatted();
		await fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize column A' }), {
			key: 'Home'
		});
		await rerender({ data: formatted() });
		await screen.findByRole('gridcell', { name: 'North' });
		expect(screen.getByRole('separator', { name: 'Resize column A' })).toHaveAttribute(
			'aria-valuenow',
			'131'
		);
	});

	async function openSearch() {
		await fireEvent.click(screen.getByRole('button', { name: 'Search workbook' }));
		return screen.getByRole('searchbox', { name: 'Search workbook' });
	}

	it("shows number-format text and the file's fonts, fills, borders and alignment", async () => {
		const { container } = await renderFormatted();

		expect(cell(container, 'B2')).toHaveTextContent('$10,000.50');
		expect(cell(container, 'K2')).toHaveTextContent('15.8%');
		expect(cell(container, 'L2')).toHaveTextContent('Jan 15, 2026');
		expect(prop(container, 'A1', 'background')).toBe(rgb('#1F4E79'));
		expect(prop(container, 'A1', 'color')).toBe(rgb('#FFFFFF'));
		expect(prop(container, 'A1', 'font-weight')).toBe('700');
		expect(prop(container, 'A1', 'justify-content')).toBe('center');
		// General alignment: numbers right, text left.
		expect(prop(container, 'B2', 'justify-content')).toBe('flex-end');
		expect(prop(container, 'A2', 'justify-content')).toBe('flex-start');
		expect(prop(container, 'J2', 'background')).toBe(rgb('#DAE3F3'));
		expect(prop(container, 'J2', 'border-bottom')).toBe(`3px double ${rgb('#1F4E79')}`);
		expect(prop(container, 'K5', 'color')).toBe(rgb('#C00000'));

		// Row 34 renders once the windowed body scrolls to it.
		const viewport = screen.getByTestId('xlsx-viewport');
		viewport.scrollTop = 2000;
		await fireEvent.scroll(viewport);
		expect(prop(container, 'A34', 'text-decoration-line')).toBe('underline');
		expect(prop(container, 'B34', 'text-decoration-line')).toBe('line-through');
		expect(prop(container, 'C34', 'background')).toBe(rgb('#FFF2CC'));
		expect(prop(container, 'C34', 'justify-content')).toBe('flex-end');
		expect(prop(container, 'D34', 'color')).toBe(rgb('#4472C4'));
	});

	it('sizes columns from the file and freezes the header row and first column', async () => {
		const { container } = await renderFormatted();

		const headerRow = screen.getAllByRole('row')[0] as HTMLElement;
		expect(headerRow.getAttribute('style')).toContain(
			'grid-template-columns: 48px 131px 96px 96px 96px 96px 96px 96px 96px 96px 110px 100px 103px;'
		);
		const firstRow = container.querySelector('[data-row-index="0"]') as HTMLElement;
		expect(firstRow).toHaveClass('xlsx-frozen-row');
		expect(firstRow.getAttribute('style')).toContain('top: 28px');
		// The frozen row sits outside the windowed body, so it always renders.
		expect(firstRow.parentElement).toBe(screen.getByRole('grid'));
		expect(cell(container, 'A2')).toHaveClass('frozen');
		expect(prop(container, 'A2', 'left')).toBe('48px');
		expect(cell(container, 'B2')).not.toHaveClass('frozen');
		expect(screen.getByRole('columnheader', { name: 'A' })).toHaveClass('frozen');
		expect(screen.getByRole('columnheader', { name: 'B' })).not.toHaveClass('frozen');
	});

	it('spans merged cells across their columns', async () => {
		const { container } = await renderFormatted();
		const viewport = screen.getByTestId('xlsx-viewport');
		viewport.scrollTop = 2000;
		await fireEvent.scroll(viewport);

		const note = cell(container, 'A33') as HTMLElement;
		expect(note).toHaveTextContent('Figures are unaudited and rounded to the cent.');
		expect(note).toHaveAttribute('aria-colspan', '6');
		expect(note.style.getPropertyValue('grid-column')).toBe('span 6');
		// The merge crosses the frozen column edge, so it is not pinned.
		expect(note).not.toHaveClass('frozen');
		for (const ref of ['B33', 'C33', 'F33']) expect(cell(container, ref)).toBeNull();
		expect(cell(container, 'G33')).not.toBeNull();
	});

	it('keeps the selected cell clear of the frozen panes when scrolling to it', async () => {
		const { container } = await renderFormatted();
		const grid = screen.getByRole('grid');
		const viewport = screen.getByTestId('xlsx-viewport');
		grid.focus();

		await fireEvent.keyDown(grid, { key: 'End', ctrlKey: true });
		expect(cell(container, 'L34')).toHaveAttribute('aria-selected', 'true');
		// Row 34's bottom edge meets the viewport's (480 + the 28px header row):
		// a 32px header row, 31 rows of 20px, the 40px note row, then row 34.
		expect(viewport.scrollTop).toBe(28 + 32 + 31 * 20 + 40 + 20 - 508);

		await fireEvent.keyDown(grid, { key: 'Home', ctrlKey: true });
		await fireEvent.keyDown(grid, { key: 'ArrowDown' });
		// Row 2 lands just below the frozen header row.
		expect(viewport.scrollTop).toBe(0);
		expect(screen.getByRole('gridcell', { name: 'North' })).toHaveAttribute('aria-selected', 'true');
	});

	it('zooms in steps, limits the range, and resets for a new workbook', async () => {
		const { container, rerender } = await renderFormatted();
		const grid = screen.getByRole('grid');
		const select = screen.getByRole('combobox', { name: 'Zoom level' });
		expect(select).toHaveValue('100');
		expect(
			within(select).getAllByRole('option').map((option) => option.textContent)
		).toEqual(['10%', '25%', '50%', '75%', '100%', '125%', '150%', '175%', '200%', '400%']);

		await fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
		expect(select).toHaveValue('125');
		expect(grid).toHaveAttribute('data-zoom', '125');
		expect(screen.getAllByRole('row')[0]?.getAttribute('style')).toContain(
			'grid-template-columns: 60px 163.75px 120px'
		);
		expect(container.querySelector('[data-row-index="1"]')?.getAttribute('style')).toContain(
			'height: 25px'
		);

		await fireEvent.change(select, { target: { value: '10' } });
		expect(grid).toHaveAttribute('data-zoom', '10');
		expect(screen.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
		await fireEvent.change(select, { target: { value: '400' } });
		expect(screen.getByRole('button', { name: 'Zoom in' })).toBeDisabled();
		await fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
		expect(select).toHaveValue('200');

		await rerender({ data: inventoryBytes() });
		await screen.findByRole('gridcell', { name: 'Resistor kit' });
		expect(screen.getByRole('combobox', { name: 'Zoom level' })).toHaveValue('100');
	});

	it("searches every sheet's shown values and steps through results with wrap-around", async () => {
		await renderFormatted();
		const input = await openSearch();
		const status = screen.getByTestId('search-status');
		expect(input).toHaveFocus();
		expect(status).toHaveTextContent('No search');

		await fireEvent.input(input, { target: { value: 'north' } });
		expect(status).toHaveTextContent('Searching');
		await waitFor(() => expect(status).toHaveTextContent('1 / 2'));
		expect(screen.getByTestId('search-location')).toHaveTextContent('Revenue!A2');
		await waitFor(() =>
			expect(screen.getByRole('gridcell', { name: 'North' })).toHaveAttribute('aria-selected', 'true')
		);

		await fireEvent.click(screen.getByRole('button', { name: 'Next result' }));
		expect(screen.getByTestId('search-location')).toHaveTextContent('Notes!A2');
		await waitFor(() =>
			expect(screen.getByRole('gridcell', { name: 'North region target raised' })).toHaveAttribute(
				'aria-selected',
				'true'
			)
		);
		expect(screen.getByRole('tab', { name: 'Notes' })).toHaveAttribute('aria-selected', 'true');

		// Enter wraps past the last result; Shift+Enter goes back.
		await fireEvent.keyDown(input, { key: 'Enter' });
		expect(screen.getByTestId('search-location')).toHaveTextContent('Revenue!A2');
		await waitFor(() =>
			expect(screen.getByRole('gridcell', { name: 'North' })).toHaveAttribute('aria-selected', 'true')
		);
		await fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
		expect(screen.getByTestId('search-location')).toHaveTextContent('Notes!A2');

		// Switching sheets by hand stays put once a result has been shown.
		await fireEvent.click(await screen.findByRole('tab', { name: 'Revenue' }));
		await screen.findByRole('gridcell', { name: 'North' });
		expect(screen.getByRole('tab', { name: 'Revenue' })).toHaveAttribute('aria-selected', 'true');
	});

	it('matches formulas, reports no results, and clears the search and selection', async () => {
		const { container } = await renderFormatted();
		const input = await openSearch();
		const status = screen.getByTestId('search-status');

		await fireEvent.input(input, { target: { value: 'sum(b2:i2)' } });
		await waitFor(() => expect(status).toHaveTextContent('1 / 1'));
		expect(screen.getByTestId('search-location')).toHaveTextContent('Revenue!J2');
		await waitFor(() => expect(cell(container, 'J2')).toHaveAttribute('aria-selected', 'true'));

		await fireEvent.input(input, { target: { value: 'zzz' } });
		await waitFor(() => expect(status).toHaveTextContent('No results'));
		expect(screen.getByRole('button', { name: 'Previous result' })).toBeDisabled();
		expect(screen.getByRole('button', { name: 'Next result' })).toBeDisabled();

		await fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
		expect(input).toHaveValue('');
		expect(status).toHaveTextContent('No search');
		expect(container.querySelector('[role="gridcell"][aria-selected="true"]')).toBeNull();
	});

	it('closes the search popover with Escape and returns focus to its button', async () => {
		await renderFormatted();
		const input = await openSearch();
		const toggle = screen.getByRole('button', { name: 'Search workbook' });
		expect(toggle).toHaveAttribute('aria-expanded', 'true');

		await fireEvent.keyDown(input, { key: 'Escape' });
		expect(screen.queryByRole('dialog', { name: 'Search workbook' })).not.toBeInTheDocument();
		expect(toggle).toHaveAttribute('aria-expanded', 'false');
		expect(toggle).toHaveFocus();
	});

	it('disables zoom and search until a workbook is ready', () => {
		render(XlsxViewer, { ...DARK });
		expect(screen.getByRole('button', { name: 'Search workbook' })).toBeDisabled();
		expect(screen.getByRole('button', { name: 'Zoom in' })).toBeDisabled();
		expect(screen.getByRole('combobox', { name: 'Zoom level' })).toBeDisabled();
	});
});

/** Captures downloads: each link's file name with the Blob it points at. */
function captureDownloads() {
	const saved: { name: string; blob: Blob }[] = [];
	const blobs = new Map<string, Blob>();
	let next = 0;
	const originalCreate = URL.createObjectURL;
	const originalRevoke = URL.revokeObjectURL;
	URL.createObjectURL = vi.fn((blob: Blob) => {
		const url = `blob:xlsx-${(next += 1)}`;
		blobs.set(url, blob);
		return url;
	});
	URL.revokeObjectURL = vi.fn();
	const click = vi
		.spyOn(HTMLAnchorElement.prototype, 'click')
		.mockImplementation(function (this: HTMLAnchorElement) {
			const blob = blobs.get(this.href);
			if (blob) saved.push({ name: this.download, blob });
		});
	return Object.assign(saved, {
		restore() {
			click.mockRestore();
			URL.createObjectURL = originalCreate;
			URL.revokeObjectURL = originalRevoke;
		}
	});
}

async function blobBytes(blob: Blob): Promise<number[]> {
	return [...new Uint8Array(await blob.arrayBuffer())];
}

describe('XlsxViewer workbook actions menu, upload and download', () => {
	const formattedBytes = () => new Uint8Array(readFileSync('tests/fixtures/formatted.xlsx'));
	const trigger = () => screen.getByRole('button', { name: 'Open workbook actions' });
	const fileInput = () => screen.getByTestId('xlsx-file-input') as HTMLInputElement;

	it('lists Dark mode, Download and Upload, and moves through them from the keyboard', async () => {
		render(XlsxViewer, { ...DARK, data: inventoryBytes() });
		await screen.findByRole('gridcell', { name: 'Resistor kit' });
		expect(trigger()).toHaveAttribute('aria-haspopup', 'menu');
		expect(trigger()).toHaveAttribute('aria-expanded', 'false');

		trigger().focus();
		await fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
		const menu = screen.getByRole('menu', { name: 'Workbook actions' });
		expect(trigger()).toHaveAttribute('aria-expanded', 'true');
		expect([...menu.querySelectorAll('[role^="menuitem"]')].map((item) => item.textContent?.trim())).toEqual([
			'Dark mode',
			'Show formulas',
			'Download',
			'Upload'
		]);
		expect(screen.getByRole('menuitemcheckbox', { name: 'Dark mode' })).toHaveFocus();
		await fireEvent.keyDown(menu, { key: 'ArrowDown' });
		expect(screen.getByRole('menuitemcheckbox', { name: 'Show formulas' })).toHaveFocus();
		await fireEvent.keyDown(menu, { key: 'ArrowDown' });
		expect(screen.getByRole('menuitem', { name: 'Download' })).toHaveFocus();
		await fireEvent.keyDown(menu, { key: 'End' });
		expect(screen.getByRole('menuitem', { name: 'Upload' })).toHaveFocus();
		await fireEvent.keyDown(menu, { key: 'ArrowDown' });
		expect(screen.getByRole('menuitemcheckbox', { name: 'Dark mode' })).toHaveFocus();
		await fireEvent.keyDown(menu, { key: 'Escape' });
		expect(screen.queryByRole('menu')).not.toBeInTheDocument();
		expect(trigger()).toHaveFocus();

		// ArrowUp opens on the last item; a press outside closes the menu.
		await fireEvent.keyDown(trigger(), { key: 'ArrowUp' });
		expect(screen.getByRole('menuitem', { name: 'Upload' })).toHaveFocus();
		await fireEvent.pointerDown(document.body);
		expect(screen.queryByRole('menu')).not.toBeInTheDocument();
	});

	it("downloads the workbook's original bytes under its name with a workbook extension", async () => {
		const downloads = captureDownloads();
		try {
			const bytes = formattedBytes();
			const { rerender } = render(XlsxViewer, { ...DARK, data: bytes, fileName: 'Q3 report' });
			await screen.findByRole('gridcell', { name: 'North' });
			await fireEvent.click(trigger());
			await fireEvent.click(screen.getByRole('menuitem', { name: 'Download' }));

			expect(downloads).toHaveLength(1);
			expect(downloads[0]?.name).toBe('Q3 report.xlsx');
			expect(downloads[0]?.blob.type).toBe(
				'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
			);
			expect(await blobBytes(downloads[0]!.blob)).toEqual([...bytes]);
			expect(trigger()).toHaveFocus();

			await rerender({ fileName: 'legacy.xls' });
			await fireEvent.click(trigger());
			await fireEvent.click(screen.getByRole('menuitem', { name: 'Download' }));
			expect(downloads[1]?.name).toBe('legacy.xls');
			expect(downloads[1]?.blob.type).toBe('application/vnd.ms-excel');
		} finally {
			downloads.restore();
		}
	});

	it('uploads a workbook in place of the source until the source changes, as upstream', async () => {
		const downloads = captureDownloads();
		try {
			const original = inventoryBytes();
			const { rerender } = render(XlsxViewer, { ...DARK, data: original });
			await screen.findByRole('gridcell', { name: 'Resistor kit' });
			expect(fileInput()).toHaveAttribute(
				'accept',
				'.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel'
			);
			const picker = vi.spyOn(fileInput(), 'click').mockImplementation(() => {});
			await fireEvent.click(trigger());
			await fireEvent.click(screen.getByRole('menuitem', { name: 'Upload' }));
			expect(picker).toHaveBeenCalledTimes(1);

			const uploaded = formattedBytes();
			const file = new File([uploaded], 'formatted.xlsx');
			await fireEvent.change(fileInput(), { target: { files: [file] } });
			expect(await screen.findByRole('gridcell', { name: 'North' })).toBeVisible();
			expect(screen.getByTestId('workbook-name')).toHaveTextContent('formatted.xlsx');
			expect(screen.getByRole('tab', { name: 'Revenue' })).toHaveAttribute('aria-selected', 'true');

			// Download saves the uploaded file.
			await fireEvent.click(trigger());
			await fireEvent.click(screen.getByRole('menuitem', { name: 'Download' }));
			expect(downloads[0]?.name).toBe('formatted.xlsx');
			expect(await blobBytes(downloads[0]!.blob)).toEqual([...uploaded]);

			// New data from the parent replaces the upload.
			await rerender({ data: offsetBytes() });
			expect(await screen.findByRole('gridcell', { name: 'Lane' })).toBeVisible();
			expect(screen.getByTestId('workbook-name')).toHaveTextContent('workbook.xlsx');
			// Like upstream's remount, the upload is gone even if the old data comes back.
			await rerender({ data: original });
			expect(await screen.findByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
			expect(screen.queryByRole('gridcell', { name: 'North' })).not.toBeInTheDocument();
		} finally {
			downloads.restore();
		}
	});

	it('prompts for an upload without a workbook and after a load error, as upstream', async () => {
		const { unmount } = render(XlsxViewer, { ...DARK });
		expect(screen.getByText('Upload a workbook to preview')).toBeVisible();
		expect(screen.getByText(/Pass an XLSX URL with the/)).toHaveTextContent(
			'Pass an XLSX URL with the src prop or upload a file.'
		);
		const picker = vi.spyOn(fileInput(), 'click').mockImplementation(() => {});
		await fireEvent.click(screen.getByRole('button', { name: 'Upload XLSX' }));
		expect(picker).toHaveBeenCalledTimes(1);
		// No workbook, so nothing to download.
		await fireEvent.click(trigger());
		expect(screen.queryByRole('menuitem', { name: 'Download' })).not.toBeInTheDocument();
		expect(screen.getByRole('menuitem', { name: 'Upload' })).toBeVisible();
		unmount();

		render(XlsxViewer, { ...DARK, data: new Uint8Array() });
		expect(await screen.findByRole('alert')).toHaveTextContent('Cannot load workbook');
		expect(screen.getByText('Unable to display workbook')).toBeVisible();
		await fireEvent.change(fileInput(), {
			target: { files: [new File([new Uint8Array(inventoryBytes())], 'inventory.xlsx')] }
		});
		expect(await screen.findByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
	});

	it('hides Download and Upload with showDownload and showUpload', async () => {
		render(XlsxViewer, { ...DARK, data: inventoryBytes(), showDownload: false, showUpload: false });
		await screen.findByRole('gridcell', { name: 'Resistor kit' });
		await fireEvent.click(trigger());
		const menu = screen.getByRole('menu', { name: 'Workbook actions' });
		expect([...menu.querySelectorAll('[role^="menuitem"]')].map((item) => item.textContent?.trim())).toEqual([
			'Dark mode',
			'Show formulas'
		]);
	});

	it('hides the empty-state upload button with showUpload', () => {
		render(XlsxViewer, { ...DARK, showUpload: false });
		expect(screen.getByText('Upload a workbook to preview')).toBeVisible();
		expect(screen.queryByRole('button', { name: 'Upload XLSX' })).not.toBeInTheDocument();
	});

	it('renders toolbarActions in the toolbar, before the actions menu', async () => {
		const toolbarActions = createRawSnippet(() => ({
			render: () => '<button type="button">Share</button>'
		}));
		render(XlsxViewer, { ...DARK, data: inventoryBytes(), toolbarActions });
		const share = await screen.findByRole('button', { name: 'Share' });
		expect(share.compareDocumentPosition(trigger()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	});
});

describe('XlsxViewer sheet previews', () => {
	it('previews a hovered sheet tab with a picture of that sheet, as upstream', async () => {
		const texts: string[] = [];
		const fills: string[] = [];
		const context = {
			fillStyle: '',
			measureText: (text: string) => ({ width: text.length * 7 }),
			fillRect: () => fills.push(context.fillStyle),
			fillText: (text: string) => texts.push(text)
		};
		const canvas = new Proxy(context, {
			get: (target, key) => (key in target ? target[key as keyof typeof target] : () => {})
		});
		const getContext = vi
			.spyOn(HTMLCanvasElement.prototype, 'getContext')
			.mockImplementation(() => canvas as unknown as CanvasRenderingContext2D);
		const toDataURL = vi
			.spyOn(HTMLCanvasElement.prototype, 'toDataURL')
			.mockImplementation(function (this: HTMLCanvasElement) {
				return `data:image/png;base64,${this.width}x${this.height}`;
			});
		try {
			render(XlsxViewer, { ...DARK, isDark: true, data: inventoryBytes() });
			await screen.findByRole('gridcell', { name: 'Resistor kit' });

			await fireEvent.mouseEnter(screen.getByRole('tab', { name: 'Summary' }));
			const image = await screen.findByRole('img', { name: 'Summary preview' }, { timeout: 2000 });
			// Summary is A1:B3: three 34px rows under the 24px header, two 100px
			// columns after the 40px row header, at full size.
			expect(image).toHaveAttribute('src', 'data:image/png;base64,240x126');
			expect(texts).toEqual(
				expect.arrayContaining(['Metric', 'Value', 'Total SKUs', '247', 'A', 'B', '1', '3'])
			);
			expect(texts).not.toContain('Resistor kit');
			// Painted in the viewer's dark theme.
			expect(fills[0]).toBe('#0a0a0a');
		} finally {
			getContext.mockRestore();
			toDataURL.mockRestore();
		}
	});
});

describe('XlsxViewer hidden rows, conditional formats, rich text, spill and selection', () => {
	/** Pipeline (A1:H11, row 4 and column F hidden) and Orders (an Excel table A1:C5). */
	const features = () => new Uint8Array(readFileSync('tests/fixtures/features.xlsx'));
	const cell = (container: HTMLElement, ref: string) =>
		container.querySelector<HTMLElement>(`[data-cell="${ref}"]`);
	const grid = () => screen.getByRole('grid');

	async function renderFeatures() {
		const result = render(XlsxViewer, { ...DARK, data: features() });
		await screen.findByRole('gridcell', { name: 'North' });
		return result;
	}

	it('skips hidden rows and columns, in the grid and from the keyboard', async () => {
		const { container } = await renderFeatures();
		expect(screen.queryByRole('gridcell', { name: 'Hidden' })).not.toBeInTheDocument();
		expect(container.querySelector('[data-row-index="3"]')).toBeNull();
		expect(screen.queryByRole('gridcell', { name: 'n1' })).not.toBeInTheDocument();
		expect(cell(container, 'F2')).toBeNull();
		expect(rowStyle(container, 1)).toMatch(/grid-template-columns: [^;]*\b0px\b/);

		await fireEvent.click(screen.getByRole('gridcell', { name: 'South' }));
		await fireEvent.keyDown(grid(), { key: 'ArrowDown' });
		expect(grid()).toHaveAttribute('aria-activedescendant', cell(container, 'A5')?.id);
		await fireEvent.click(screen.getByRole('gridcell', { name: 'Late' }));
		await fireEvent.keyDown(grid(), { key: 'ArrowRight' });
		expect(grid()).toHaveAttribute('aria-activedescendant', cell(container, 'G3')?.id);
	});

	it('draws conditional formats: cell rules, text rules, color scales and data bars', async () => {
		const { container } = await renderFeatures();
		// B2:C6 > 1000: bold dark green on light green.
		expect(cell(container, 'B2')?.style.fontWeight).toBe('700');
		expect(cell(container, 'B2')?.style.backgroundColor).toBe('rgb(198, 239, 206)');
		expect(cell(container, 'B3')?.style.backgroundColor).toBe('');
		// E2:E6 containing "Late".
		expect(cell(container, 'E3')?.style.backgroundColor).toBe('rgb(255, 199, 206)');
		expect(cell(container, 'E5')?.style.backgroundColor).toBe('rgb(255, 199, 206)');
		expect(cell(container, 'E2')?.style.backgroundColor).toBe('');
		// G2:G6 color scale from red (min 55) to green (max 92).
		expect(cell(container, 'G3')?.style.backgroundColor).toBe('rgb(248, 105, 107)');
		expect(cell(container, 'G2')?.style.backgroundColor).toBe('rgb(99, 190, 123)');
		// H2:H6 data bar: the largest value fills 90%.
		expect(cell(container, 'H2')?.style.backgroundImage).toBe(
			'linear-gradient(90deg, rgb(99, 142, 198) 90%, transparent 90%)'
		);
	});

	it('draws icon sets and formula expression rules', async () => {
		const { container } = await renderFeatures();
		// D2:D6 3Arrows on growth: South falls, North sits in the middle third, Central rises.
		const icon = (ref: string) => cell(container, ref)?.querySelector<HTMLElement>('.xlsx-cell-icon');
		expect(icon('D3')?.textContent).toBe('↓');
		expect(icon('D2')?.textContent).toBe('→');
		expect(icon('D6')?.textContent).toBe('↑');
		expect(icon('D6')?.style.color).toBe('rgb(58, 158, 74)');
		expect(icon('D6')).toHaveAttribute('aria-hidden', 'true');
		expect(cell(container, 'D6')).toHaveTextContent('40.6%');
		expect(icon('B2')).toBeNull();
		// A2:A6 formatted where $E2="On track".
		expect(cell(container, 'A2')?.style.backgroundColor).toBe('rgb(198, 239, 206)');
		expect(cell(container, 'A6')?.style.backgroundColor).toBe('rgb(198, 239, 206)');
		expect(cell(container, 'A3')?.style.backgroundColor).toBe('');
	});

	it('renders rich text runs with their own fonts', async () => {
		const { container } = await renderFeatures();
		const runs = [...(cell(container, 'A11')?.querySelectorAll<HTMLElement>('.xlsx-run') ?? [])];
		expect(runs.map((run) => run.textContent)).toEqual(['Bold', ' and ', 'red', ' runs']);
		expect(runs[0]?.style.fontWeight).toBe('700');
		expect(runs[2]?.style.color).toBe('rgb(255, 0, 0)');
		expect(cell(container, 'A11')).toHaveTextContent('Bold and red runs');
	});

	it('spills text over empty neighbours: right from left-aligned text, left from right-aligned', async () => {
		const { container } = await renderFeatures();
		const note = cell(container, 'A8');
		expect(note).toHaveAttribute('data-spill', 'right');
		// A is 18 characters wide; it spills over B..E, G and H (F is hidden).
		const width = parseFloat(note?.querySelector<HTMLElement>('.xlsx-cell-text')?.style.width ?? '0');
		expect(width).toBeGreaterThan(400);
		expect(cell(container, 'H9')).toHaveAttribute('data-spill', 'left');
		// Numbers and cells with a neighbour do not spill.
		expect(cell(container, 'B2')).not.toHaveAttribute('data-spill');
		expect(cell(container, 'A2')).not.toHaveAttribute('data-spill');
	});

	it('grows a wrapped row without a height to fit its text', async () => {
		const { container } = await renderFeatures();
		const height = parseFloat(/height: ([\d.]+)px/.exec(rowStyle(container, 9))?.[1] ?? '0');
		expect(height).toBeGreaterThan(20);
		expect(rowStyle(container, 7)).toContain('height: 20px');
	});

	it('grows rows for text wrapped by its column or row style', async () => {
		const long = 'Text long enough to need several lines in a default-width column';
		const workbook = utils.book_new();
		utils.book_append_sheet(
			workbook,
			utils.aoa_to_sheet([
				['short', long],
				[long, 'x'],
				['plain', 'plain']
			]),
			'Wrap'
		);
		const zip = await JSZip.loadAsync(write(workbook, { type: 'array', bookType: 'xlsx' }));
		// Column B and row 2 carry a wrap style (xf 1); the cells have none of their own.
		zip.file(
			'xl/styles.xml',
			`<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" applyAlignment="1"><alignment wrapText="1"/></xf></cellXfs></styleSheet>`
		);
		const sheet = (await zip.file('xl/worksheets/sheet1.xml')?.async('string')) ?? '';
		zip.file(
			'xl/worksheets/sheet1.xml',
			sheet
				.replace(
					'<sheetData>',
					'<sheetFormatPr defaultRowHeight="15"/><cols><col min="2" max="2" width="9" style="1"/></cols><sheetData>'
				)
				.replace('<row r="2"', '<row r="2" s="1" customFormat="1"')
		);
		const data = await zip.generateAsync({ type: 'uint8array' });
		const { container } = render(XlsxViewer, { ...DARK, data });
		await screen.findAllByRole('gridcell', { name: 'plain' });
		const heightOf = (index: number) =>
			parseFloat(/height: ([\d.]+)px/.exec(rowStyle(container, index))?.[1] ?? '0');
		expect(heightOf(0)).toBeGreaterThan(20);
		expect(heightOf(1)).toBeGreaterThan(20);
		expect(heightOf(2)).toBe(20);
	});

	it('resizes rows from the keyboard, by dragging and by double-click to fit', async () => {
		const { container } = await renderFeatures();
		const handle = screen.getByRole('separator', { name: 'Resize row 2' });
		expect(handle).toHaveAttribute('aria-orientation', 'horizontal');
		expect(screen.getByRole('rowheader', { name: '2' })).toBeInTheDocument();
		await fireEvent.keyDown(handle, { key: 'ArrowDown' });
		expect(rowStyle(container, 1)).toContain('height: 24px');
		await fireEvent.keyDown(handle, { key: 'ArrowDown', shiftKey: true });
		expect(rowStyle(container, 1)).toContain('height: 40px');
		await fireEvent.keyDown(handle, { key: 'Home' });
		expect(rowStyle(container, 1)).toContain('height: 16px');

		const third = screen.getByRole('separator', { name: 'Resize row 3' });
		await fireEvent.pointerDown(third, { button: 0, pointerId: 1, clientY: 100 });
		await fireEvent.pointerMove(third, { pointerId: 1, clientY: 130 });
		await fireEvent.pointerUp(third, { pointerId: 1, clientY: 130 });
		expect(rowStyle(container, 2)).toContain('height: 50px');
		await fireEvent.dblClick(third);
		expect(rowStyle(container, 2)).toContain('height: 20px');
	});

	it('shows formulas with Ctrl+` and the Show formulas menu item', async () => {
		const { container } = await renderFeatures();
		expect(cell(container, 'D2')).toHaveTextContent('25.0%');
		await fireEvent.click(cell(container, 'A2')!);
		await fireEvent.keyDown(grid(), { key: '`', ctrlKey: true });
		// The formula alone, without D2's icon set arrow, as Excel's formula view.
		expect(cell(container, 'D2')?.textContent).toBe('=C2/B2-1');
		expect(cell(container, 'B7')).toHaveTextContent('=SUM(B2:B6)');
		expect(cell(container, 'A2')).toHaveTextContent('North');

		await fireEvent.click(screen.getByRole('button', { name: 'Open workbook actions' }));
		const item = screen.getByRole('menuitemcheckbox', { name: 'Show formulas' });
		expect(item).toHaveAttribute('aria-checked', 'true');
		await fireEvent.click(item);
		expect(cell(container, 'D2')).toHaveTextContent('25.0%');
	});

	it('selects ranges with Shift+click, Shift+arrows, dragging and Ctrl+A', async () => {
		const { container } = await renderFeatures();
		const selectedRefs = () =>
			[...container.querySelectorAll('[role="gridcell"][aria-selected="true"]')].map(
				(el) => (el as HTMLElement).dataset.cell
			);
		expect(grid()).toHaveAttribute('aria-multiselectable', 'true');
		await fireEvent.click(cell(container, 'B2')!);
		await fireEvent.click(cell(container, 'C3')!, { shiftKey: true });
		expect(selectedRefs()).toEqual(['B2', 'C2', 'B3', 'C3']);
		expect(cell(container, 'C3')).toHaveClass('selected');

		await fireEvent.keyDown(grid(), { key: 'ArrowRight', shiftKey: true });
		expect(selectedRefs()).toEqual(['B2', 'C2', 'D2', 'B3', 'C3', 'D3']);
		await fireEvent.keyDown(grid(), { key: 'ArrowRight' });
		expect(selectedRefs()).toEqual(['E3']);

		await fireEvent.pointerDown(cell(container, 'A5')!, { button: 0, buttons: 1 });
		await fireEvent.pointerEnter(cell(container, 'B6')!, { buttons: 1 });
		await fireEvent.pointerUp(window);
		// Row 4 is hidden, so it is not drawn.
		expect(selectedRefs()).toEqual(['A5', 'B5', 'A6', 'B6']);

		await fireEvent.keyDown(grid(), { key: 'a', ctrlKey: true });
		expect(selectedRefs()).toContain('H11');
		expect(selectedRefs()).toContain('A1');
	});

	it('copies the selected range as tab-separated text and an HTML table', async () => {
		const { container } = await renderFeatures();
		await fireEvent.click(cell(container, 'A2')!);
		await fireEvent.click(cell(container, 'B3')!, { shiftKey: true });
		const setData = vi.fn();
		await fireEvent.copy(grid(), { clipboardData: { setData } });
		expect(setData).toHaveBeenCalledWith('text/plain', 'North\t1200\nSouth\t800');
		expect(setData).toHaveBeenCalledWith(
			'text/html',
			expect.stringContaining('<td>North</td><td>1200</td>')
		);
	});

	it('steps over a merged cell in one key press and copies it from any covered cell', async () => {
		const workbook = utils.book_new();
		const sheet = utils.aoa_to_sheet([
			['Left', 'Merged', null, null, 'Right'],
			['a', 'b', 'c', 'd', 'e']
		]);
		sheet['!merges'] = [{ s: { r: 0, c: 1 }, e: { r: 0, c: 3 } }];
		utils.book_append_sheet(workbook, sheet, 'Merges');
		const data = new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
		const { container } = render(XlsxViewer, { ...DARK, data });
		await screen.findByRole('gridcell', { name: 'Merged' });
		const active = () => container.querySelector<HTMLElement>('.xlsx-cell.selected')?.dataset.cell;

		await fireEvent.click(cell(container, 'A1')!);
		await fireEvent.keyDown(grid(), { key: 'ArrowRight' });
		expect(active()).toBe('B1');
		// One press leaves the 3-wide merge, as in Excel.
		await fireEvent.keyDown(grid(), { key: 'ArrowRight' });
		expect(active()).toBe('E1');
		// Arrowing back lands on a covered cell (D1); the merge shows as active.
		await fireEvent.keyDown(grid(), { key: 'ArrowLeft' });
		expect(active()).toBe('B1');
		const setData = vi.fn();
		await fireEvent.copy(grid(), { clipboardData: { setData } });
		expect(setData).toHaveBeenCalledWith('text/plain', 'Merged');
		await fireEvent.keyDown(grid(), { key: 'ArrowLeft' });
		expect(active()).toBe('A1');
		// Down from the merge starts from its column.
		await fireEvent.keyDown(grid(), { key: 'ArrowRight' });
		await fireEvent.keyDown(grid(), { key: 'ArrowDown' });
		expect(active()).toBe('B2');
	});

	it('sorts an Excel table from its header menu, in view only', async () => {
		const { container } = await renderFeatures();
		await fireEvent.click(screen.getByRole('tab', { name: 'Orders' }));
		await screen.findByRole('gridcell', { name: /Cobalt/ });
		const header = cell(container, 'C1')!;
		const button = within(header).getByRole('button', { name: 'Column menu' });
		expect(button).toHaveAttribute('aria-haspopup', 'menu');
		await fireEvent.click(button);
		const menu = screen.getByRole('menu', { name: 'Column menu' });
		await fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Sort descending' }));
		expect(screen.queryByRole('menu', { name: 'Column menu' })).not.toBeInTheDocument();
		expect(['A2', 'A3', 'A4', 'A5'].map((ref) => cell(container, ref)?.textContent)).toEqual([
			'SO-2',
			'SO-4',
			'SO-1',
			'SO-3'
		]);
		// The header row stays put.
		expect(cell(container, 'A1')).toHaveTextContent('Order');

		await fireEvent.click(within(cell(container, 'C1')!).getByRole('button', { name: 'Column menu' }));
		expect(screen.getByRole('menuitemradio', { name: 'Sort descending' })).toHaveAttribute(
			'aria-checked',
			'true'
		);
		await fireEvent.click(screen.getByRole('menuitemradio', { name: 'Sort ascending' }));
		expect(cell(container, 'A2')).toHaveTextContent('SO-3');
	});

	it('keeps ties in the previous sort order when sorting again, as Excel does', async () => {
		// SO-3's amount becomes 320, tying SO-1.
		const zip = await JSZip.loadAsync(features());
		const path = 'xl/worksheets/sheet2.xml';
		const xml = await zip.file(path)!.async('string');
		zip.file(path, xml.replace('<c r="C4"><v>75</v></c>', '<c r="C4"><v>320</v></c>'));
		const data = await zip.generateAsync({ type: 'uint8array' });
		const { container } = render(XlsxViewer, { ...DARK, data });
		await fireEvent.click(await screen.findByRole('tab', { name: 'Orders' }));
		await screen.findByRole('gridcell', { name: /Cobalt/ });
		const sortBy = async (ref: string, name: string) => {
			await fireEvent.click(within(cell(container, ref)!).getByRole('button', { name: 'Column menu' }));
			await fireEvent.click(screen.getByRole('menuitemradio', { name }));
		};
		const orders = () => ['A2', 'A3', 'A4', 'A5'].map((ref) => cell(container, ref)?.textContent);

		await sortBy('B1', 'Sort ascending');
		expect(orders()).toEqual(['SO-2', 'SO-3', 'SO-1', 'SO-4']);
		// SO-3 and SO-1 tie on 320 and keep the customer order.
		await sortBy('C1', 'Sort ascending');
		expect(orders()).toEqual(['SO-3', 'SO-1', 'SO-4', 'SO-2']);
		await fireEvent.click(within(cell(container, 'C1')!).getByRole('button', { name: 'Column menu' }));
		expect(screen.getByRole('menuitemradio', { name: 'Sort ascending' })).toHaveAttribute('aria-checked', 'true');
	});

	it('renders the grid inside a renderScroller snippet', async () => {
		const { default: ScrollerHarness } = await import('./ScrollerHarness.svelte');
		render(ScrollerHarness, { data: inventoryBytes() });
		await screen.findByRole('gridcell', { name: 'Resistor kit' });
		const viewport = screen.getByTestId('xlsx-viewport');
		expect(viewport.parentElement).toBe(screen.getByTestId('custom-scroller'));
		expect(within(viewport).getByRole('grid')).toBeInTheDocument();
	});
});
