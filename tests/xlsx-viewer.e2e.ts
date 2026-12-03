// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { expect, test } from '@playwright/test';

test('xlsx-viewer preview renders sheet tabs and cell values', async ({ page }) => {
	await page.goto('/xlsx-viewer');

	await expect(page.locator('h1')).toContainText('XLSX Viewer');

	const viewer = page.getByTestId('xlsx-viewer').first();
	await expect(viewer.getByRole('tab', { name: 'Inventory' })).toBeVisible();
	await expect(viewer.getByRole('tab', { name: 'Summary' })).toBeVisible();
	await expect(viewer.getByRole('tab', { name: 'Notes' })).toBeVisible();

	// Like upstream: column letters and row numbers, with row 1 as data.
	await expect(viewer.getByRole('columnheader', { name: 'A', exact: true })).toBeVisible();
	await expect(viewer.getByRole('columnheader', { name: 'D', exact: true })).toBeVisible();
	await expect(viewer.getByRole('columnheader', { name: 'SKU' })).toHaveCount(0);
	const firstRow = viewer.locator('[data-row-index="0"]');
	await expect(firstRow.getByRole('rowheader')).toHaveText('1');
	await expect(firstRow.getByRole('gridcell').first()).toHaveText('SKU');
	await expect(viewer.getByRole('gridcell', { name: 'Resistor kit' }).first()).toBeVisible();
	await expect(viewer.getByRole('gridcell', { name: 'Reno' }).first()).toBeVisible();
	await expect(viewer.getByTestId('row-count')).toHaveText('6 rows');
});

test('xlsx-viewer keeps true positions and matches the editor row count', async ({ page }) => {
	await page.goto('/xlsx-viewer');
	const viewer = page.getByTestId('xlsx-viewer').first();
	await viewer.getByRole('tab', { name: 'Lanes' }).click();

	// Lanes data starts at B2 with a blank row 4.
	await expect(viewer.getByRole('gridcell', { name: 'Lane', exact: true })).toBeVisible();
	await expect(viewer.getByTestId('row-count')).toHaveText('6 rows');
	const row = (index: number) => viewer.locator(`[data-row-index="${index}"]`).getByRole('gridcell');
	await expect(row(0)).toHaveText(['', '', '', '']);
	await expect(row(1)).toHaveText(['', 'Lane', 'Loads', 'Miles']);
	await expect(row(3)).toHaveText(['', '', '', '']);
	await expect(row(5)).toHaveText(['', 'Total', '7', '3300']);

	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	await editor.getByRole('tab', { name: 'Lanes' }).click();
	await expect(editor.getByRole('gridcell', { name: 'Lane', exact: true })).toBeVisible();
	await expect(editor.getByTestId('row-count')).toHaveText('6 rows');
});

test('xlsx-viewer switches sheets when a tab is clicked', async ({ page }) => {
	await page.goto('/xlsx-viewer');

	const viewer = page.getByTestId('xlsx-viewer').first();
	await viewer.getByRole('tab', { name: 'Summary' }).click();

	await expect(viewer.getByRole('gridcell', { name: 'Metric' })).toBeVisible();
	await expect(viewer.getByRole('gridcell', { name: 'Total SKUs' })).toBeVisible();
	await expect(viewer.getByRole('gridcell', { name: '787' })).toBeVisible();
	await expect(viewer.getByRole('gridcell', { name: 'Resistor kit' })).not.toBeVisible();
});

test('xlsx-viewer dark-mode toggle notifies the parent', async ({ page }) => {
	await page.goto('/xlsx-viewer');

	const viewer = page.getByTestId('xlsx-viewer').first();
	await expect(viewer.getByRole('tab', { name: 'Inventory' })).toBeVisible();
	await expect(viewer).toHaveAttribute('data-dark', 'false');

	await viewer.getByRole('switch', { name: 'Toggle dark mode' }).click();

	await expect(viewer).toHaveAttribute('data-dark', 'true');
});

test('xlsx-viewer shows error and boolean cells as text', async ({ page }) => {
	await page.goto('/xlsx-viewer');
	const viewer = page.getByTestId('xlsx-viewer').first();
	await viewer.getByRole('tab', { name: 'Checks' }).click();
	await expect(viewer.getByTestId('row-count')).toHaveText('1 row');

	await expect(viewer.locator('[data-row-index="0"]').getByRole('gridcell')).toHaveText([
		'=abc',
		'10',
		'TRUE',
		'5',
		'10',
		'999',
		'TRUE',
		'#DIV/0!',
		'#N/A'
	]);
});

test('xlsx-viewer sheet tabs: arrows move focus, Enter and Space activate, like upstream', async ({
	page
}) => {
	await page.goto('/xlsx-viewer');
	const viewer = page.getByTestId('xlsx-viewer').first();
	const tab = (name: string) => viewer.getByRole('tab', { name });
	await expect(tab('Inventory')).toHaveAttribute('tabindex', '0');
	await expect(tab('Summary')).toHaveAttribute('tabindex', '-1');

	await tab('Inventory').focus();
	await page.keyboard.press('ArrowRight');
	await expect(tab('Summary')).toBeFocused();
	await expect(tab('Summary')).toHaveAttribute('tabindex', '0');
	// Focus alone does not switch the sheet (upstream sets no activateOnFocus).
	await expect(tab('Inventory')).toHaveAttribute('aria-selected', 'true');
	await expect(viewer.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();

	await page.keyboard.press('Enter');
	await expect(tab('Summary')).toHaveAttribute('aria-selected', 'true');
	await expect(viewer.getByRole('gridcell', { name: 'Total SKUs' })).toBeVisible();
	await expect(tab('Summary')).toBeFocused();

	await page.keyboard.press('End');
	await expect(tab('Checks')).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(tab('Inventory')).toBeFocused();
	await page.keyboard.press('Space');
	await expect(tab('Inventory')).toHaveAttribute('aria-selected', 'true');
	await expect(viewer.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
});

test('xlsx-viewer selects cells and navigates by keyboard, read-only like upstream', async ({
	page
}) => {
	await page.goto('/xlsx-viewer');
	const viewer = page.getByTestId('xlsx-viewer').first();
	const grid = viewer.getByRole('grid');
	const kit = viewer.getByRole('gridcell', { name: 'Resistor kit' });
	await expect(kit).toBeVisible();
	// One Tab stop: the scroller around the grid is not a second one.
	await expect(viewer.getByTestId('xlsx-viewport')).not.toHaveAttribute('tabindex');
	await expect(grid).toHaveAttribute('tabindex', '0');

	await kit.click();
	await expect(grid).toBeFocused();
	await expect(kit).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowRight');
	const qty = viewer.getByRole('gridcell', { name: '120', exact: true });
	await expect(qty).toHaveAttribute('aria-selected', 'true');
	await expect(grid).toHaveAttribute('aria-activedescendant', (await qty.getAttribute('id')) as string);
	await page.keyboard.press('ArrowDown');
	await expect(viewer.getByRole('gridcell', { name: '85', exact: true })).toHaveAttribute(
		'aria-selected',
		'true'
	);

	// Read-only: typing does not open an editor.
	await page.keyboard.type('9');
	await expect(viewer.locator('input')).toHaveCount(0);
	await expect(viewer.getByRole('gridcell', { name: '85', exact: true })).toBeVisible();
});

async function openFormattedReport(page: import('@playwright/test').Page) {
	// Tall enough for the whole viewer, so cells in its scroller are in the page viewport.
	await page.setViewportSize({ width: 1280, height: 1400 });
	await page.goto('/xlsx-viewer');
	const viewer = page.getByTestId('xlsx-viewer').first();
	// The simple workbook loads first; once it shows, the page is interactive.
	await expect(viewer.getByRole('tab', { name: 'Inventory' })).toBeVisible();
	await page.getByRole('button', { name: 'Formatted revenue report' }).click();
	await expect(viewer.getByRole('gridcell', { name: 'North', exact: true })).toBeVisible();
	await viewer.scrollIntoViewIfNeeded();
	return viewer;
}

/** The data-cell address of the element painted on top at a cell's center. */
async function cellOnTop(locator: import('@playwright/test').Locator): Promise<string | undefined> {
	const box = await locator.boundingBox();
	if (!box) return undefined;
	return locator.page().evaluate(
		([x, y]) =>
			(document.elementFromPoint(x, y)?.closest('[data-cell]') as HTMLElement | null)?.dataset.cell,
		[box.x + box.width / 2, box.y + box.height / 2]
	);
}

test('xlsx-viewer shows number formats, fonts and fills from the file', async ({ page }) => {
	const viewer = await openFormattedReport(page);
	const cell = (ref: string) => viewer.locator(`[data-cell="${ref}"]`);

	await expect(cell('B2')).toHaveText('$10,000.50');
	await expect(cell('K2')).toHaveText('15.8%');
	await expect(cell('L2')).toHaveText('Jan 15, 2026');
	await expect(cell('A1')).toHaveCSS('background-color', 'rgb(31, 78, 121)');
	await expect(cell('A1')).toHaveCSS('color', 'rgb(255, 255, 255)');
	await expect(cell('A1')).toHaveCSS('font-weight', '700');
	await expect(cell('K5')).toHaveCSS('color', 'rgb(192, 0, 0)');
	// Column A is 131px wide in the file; B is 96px.
	expect((await cell('A2').boundingBox())?.width).toBeCloseTo(131, 0);
	expect((await cell('B2').boundingBox())?.width).toBeCloseTo(96, 0);
	// Numbers sit at the right edge of their cell, text at the left.
	const number = await cell('B2').locator('.xlsx-cell-text').boundingBox();
	const box = await cell('B2').boundingBox();
	expect(number && box && box.x + box.width - (number.x + number.width)).toBeLessThan(12);
});

test('xlsx-viewer keeps frozen rows and columns in place while scrolling', async ({ page }) => {
	const viewer = await openFormattedReport(page);
	const viewport = viewer.getByTestId('xlsx-viewport');
	const header = viewer.locator('[data-cell="G1"]');
	const region = viewer.locator('[data-cell="A12"]');
	const quarter = viewer.locator('[data-cell="B12"]');
	const headerBefore = await header.boundingBox();
	const regionBefore = await region.boundingBox();

	await viewport.evaluate((element) => element.scrollBy(400, 200));
	await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(200);

	// The frozen header row keeps its top; the frozen first column keeps its left.
	expect((await header.boundingBox())?.y).toBeCloseTo(headerBefore?.y ?? 0, 0);
	expect((await region.boundingBox())?.x).toBeCloseTo(regionBefore?.x ?? 0, 0);
	expect(await cellOnTop(region)).toBe('A12');
	expect(await cellOnTop(header)).toBe('G1');
	// Column B scrolled under the frozen column A.
	const quarterBox = await quarter.boundingBox();
	const regionBox = await region.boundingBox();
	expect((quarterBox?.x ?? 0) + (quarterBox?.width ?? 0)).toBeLessThan(
		(regionBox?.x ?? 0) + (regionBox?.width ?? 0)
	);
});

test('xlsx-viewer zooms the grid with the toolbar', async ({ page }) => {
	const viewer = await openFormattedReport(page);
	const cell = viewer.locator('[data-cell="B2"]');
	const before = await cell.boundingBox();

	await viewer.getByRole('button', { name: 'Zoom in' }).click();
	await expect(viewer.getByRole('combobox', { name: 'Zoom level' })).toHaveValue('125');
	await expect
		.poll(async () => Math.abs(((await cell.boundingBox())?.width ?? 0) - (before?.width ?? 0) * 1.25))
		.toBeLessThan(1);

	await viewer.getByRole('combobox', { name: 'Zoom level' }).selectOption('50');
	// Rows are 34px with a 1px border: 33px tall at 100%, 16px at 50%.
	await expect
		.poll(async () => Math.abs(((await cell.boundingBox())?.height ?? 0) - (before?.height ?? 0) * 0.5))
		.toBeLessThan(1);
	await expect(viewer.getByRole('gridcell', { name: 'Islands' })).toBeVisible();
});

test('xlsx-viewer searches across sheets and selects each result', async ({ page }) => {
	const viewer = await openFormattedReport(page);
	await viewer.getByRole('button', { name: 'Search workbook' }).click();
	const input = viewer.getByRole('searchbox', { name: 'Search workbook' });
	await expect(input).toBeFocused();

	await input.fill('north');
	await expect(viewer.getByTestId('search-status')).toContainText('1 / 2');
	await expect(viewer.getByTestId('search-location')).toHaveText('Revenue!A2');
	await expect(viewer.getByRole('gridcell', { name: 'North', exact: true })).toHaveAttribute(
		'aria-selected',
		'true'
	);

	await input.press('Enter');
	await expect(viewer.getByTestId('search-location')).toHaveText('Notes!A2');
	await expect(viewer.getByRole('tab', { name: 'Notes' })).toHaveAttribute('aria-selected', 'true');
	await expect(viewer.getByRole('gridcell', { name: 'North region target raised' })).toHaveAttribute(
		'aria-selected',
		'true'
	);

	// A result far down the sheet scrolls into view below the frozen header.
	await input.fill('islands');
	await expect(viewer.getByTestId('search-location')).toHaveText('Revenue!A31');
	const islands = viewer.getByRole('gridcell', { name: 'Islands' });
	await expect(islands).toBeInViewport();
	await expect.poll(() => cellOnTop(islands)).toBe('A31');

	await input.press('Escape');
	await expect(viewer.getByRole('dialog', { name: 'Search workbook' })).toHaveCount(0);
	await expect(viewer.getByRole('button', { name: 'Search workbook' })).toBeFocused();
});
