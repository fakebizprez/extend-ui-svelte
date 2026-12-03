// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Component tests: run in the Vitest client (jsdom) project.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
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
		expect(container.querySelector('input')).toBeNull();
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

	it('shows an empty state when neither src nor data is given', async () => {
		render(XlsxViewer, DARK);

		expect(await screen.findByText('No workbook to preview')).toBeVisible();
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

	it('notifies the parent when the dark-mode toggle is clicked', async () => {
		const onIsDarkChange = vi.fn();
		render(XlsxViewer, { ...DARK, data: inventoryBytes(), isDark: false, onIsDarkChange });

		const toggle = await screen.findByRole('switch', { name: 'Toggle dark mode' });
		expect(toggle).toHaveAttribute('aria-checked', 'false');
		await fireEvent.click(toggle);

		expect(onIsDarkChange).toHaveBeenCalledTimes(1);
		expect(onIsDarkChange).toHaveBeenCalledWith(true);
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
		// Row 34's bottom edge meets the viewport's (480 + the 28px header row).
		expect(viewport.scrollTop).toBe(28 + 33 * 34 + 34 - 508);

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
			'height: 42.5px'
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
