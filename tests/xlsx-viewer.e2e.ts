// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { readFileSync } from 'node:fs';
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

test('xlsx-viewer Dark mode in the workbook actions menu notifies the parent', async ({ page }) => {
	await page.goto('/xlsx-viewer');

	const viewer = page.getByTestId('xlsx-viewer').first();
	await expect(viewer.getByRole('tab', { name: 'Inventory' })).toBeVisible();
	await expect(viewer).toHaveAttribute('data-dark', 'false');

	await viewer.getByRole('button', { name: 'Open workbook actions' }).click();
	await viewer.getByRole('menuitemcheckbox', { name: 'Dark mode' }).click();

	await expect(viewer).toHaveAttribute('data-dark', 'true');
	await expect(viewer.getByRole('menu')).toHaveCount(0);
});

test('xlsx-viewer downloads the workbook from the actions menu', async ({ page }) => {
	await page.goto('/xlsx-viewer');
	const viewer = page.getByTestId('xlsx-viewer').first();
	await expect(viewer.getByRole('tab', { name: 'Inventory' })).toBeVisible();

	await viewer.getByRole('button', { name: 'Open workbook actions' }).click();
	const menu = viewer.getByRole('menu', { name: 'Workbook actions' });
	await expect(menu.locator('[role^="menuitem"]')).toHaveText([
		'Dark mode',
		'Show formulas',
		'Download',
		'Upload'
	]);
	const downloading = page.waitForEvent('download');
	await menu.getByRole('menuitem', { name: 'Download' }).click();
	const download = await downloading;

	expect(download.suggestedFilename()).toBe('sample.xlsx');
	const saved = readFileSync(await download.path());
	expect(saved.equals(readFileSync('static/fixtures/sample.xlsx'))).toBe(true);
});

test('xlsx-viewer uploads a workbook in place of src until src changes', async ({ page }) => {
	await page.goto('/xlsx-viewer');
	const viewer = page.getByTestId('xlsx-viewer').first();
	await expect(viewer.getByRole('tab', { name: 'Inventory' })).toBeVisible();

	await viewer.getByRole('button', { name: 'Open workbook actions' }).click();
	const choosing = page.waitForEvent('filechooser');
	await viewer.getByRole('menuitem', { name: 'Upload' }).click();
	await (await choosing).setFiles('tests/fixtures/formatted.xlsx');

	await expect(viewer.getByRole('gridcell', { name: 'North', exact: true })).toBeVisible();
	await expect(viewer.getByRole('tab', { name: 'Revenue' })).toHaveAttribute('aria-selected', 'true');
	await expect(viewer.getByTestId('workbook-name')).toHaveText('formatted.xlsx');

	// A new src from the parent replaces the upload.
	await page.getByRole('button', { name: 'Formatted revenue report' }).click();
	await page.getByRole('button', { name: 'Simple workbook' }).click();
	await expect(viewer.getByRole('tab', { name: 'Inventory' })).toBeVisible();
	await expect(viewer.getByTestId('workbook-name')).toHaveText('sample.xlsx');
});

test('xlsx-viewer empty state uploads a workbook; toolbarActions and showUpload', async ({ page }) => {
	await page.goto('/xlsx-viewer');
	const viewers = page.getByTestId('xlsx-viewer');
	// The empty state is server-rendered; tabs only show once the page is hydrated.
	await expect(viewers.first().getByRole('tab', { name: 'Inventory' })).toBeVisible();

	const empty = viewers.nth(2);
	await expect(empty.getByText('Upload a workbook to preview')).toBeVisible();
	const choosing = page.waitForEvent('filechooser');
	await empty.getByRole('button', { name: 'Upload XLSX' }).click();
	await (await choosing).setFiles('tests/fixtures/sample.xlsx');
	await expect(empty.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();

	// The compact viewer adds an Open file link and hides Upload.
	const compact = viewers.nth(1);
	await expect(compact.getByRole('tab', { name: 'Inventory' })).toBeVisible();
	const link = compact.getByRole('link', { name: 'Open file' });
	const trigger = compact.getByRole('button', { name: 'Open workbook actions' });
	await expect(link).toBeVisible();
	expect((await link.boundingBox())!.x).toBeLessThan((await trigger.boundingBox())!.x);
	await trigger.click();
	await expect(compact.getByRole('menu').locator('[role^="menuitem"]')).toHaveText([
		'Dark mode',
		'Show formulas',
		'Download'
	]);
	await page.keyboard.press('Escape');
	await expect(compact.getByRole('menu')).toHaveCount(0);
	await expect(trigger).toBeFocused();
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
	await expect(viewer.locator('input:not([type="file"])')).toHaveCount(0);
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

test('xlsx-viewer sizes rows from the file', async ({ page }) => {
	const viewer = await openFormattedReport(page);
	const top = async (ref: string) =>
		(await viewer.locator(`[data-cell="${ref}"]`).boundingBox())?.y ?? 0;

	// Row 1 is 24pt (32px); rows without a height use the default 15pt (20px).
	expect((await top('A2')) - (await top('A1'))).toBeCloseTo(32, 0);
	expect((await top('A3')) - (await top('A2'))).toBeCloseTo(20, 0);
	// Cells fill their row except its 1px bottom border.
	expect((await viewer.locator('[data-cell="B2"]').boundingBox())?.height).toBeCloseTo(19, 0);

	// The 30pt (40px) note row renders once scrolled into the windowed body.
	const viewport = viewer.getByTestId('xlsx-viewport');
	await viewport.evaluate((element) => element.scrollTo(0, element.scrollHeight));
	const note = viewer.getByRole('gridcell', { name: 'Figures are unaudited and rounded to the cent.' });
	await expect(note).toBeVisible();
	expect((await note.boundingBox())?.height).toBeCloseTo(39, 0);
	await expect(viewer.locator('[data-cell="D34"]')).toBeInViewport();
});

test('xlsx-viewer resizes columns by dragging, from the keyboard, and fits them on double-click', async ({
	page
}) => {
	const viewer = await openFormattedReport(page);
	const width = async (ref: string) =>
		(await viewer.locator(`[data-cell="${ref}"]`).boundingBox())?.width ?? 0;

	// Drag column B's right header edge 60px to the right.
	const handle = viewer.getByRole('separator', { name: 'Resize column B' });
	const box = await handle.boundingBox();
	const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
	const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + 30, y);
	await page.mouse.move(x + 60, y);
	await page.mouse.up();
	await expect.poll(() => width('B2')).toBeCloseTo(156, 0);
	await expect(handle).toHaveAttribute('aria-valuenow', '156');

	// The frozen column A follows the keyboard; column B moves over with it.
	const before = (await viewer.locator('[data-cell="B2"]').boundingBox())?.x ?? 0;
	await viewer.getByRole('separator', { name: 'Resize column A' }).focus();
	await page.keyboard.press('ArrowRight');
	await expect.poll(() => width('A2')).toBeCloseTo(147, 0);
	expect((await viewer.locator('[data-cell="B2"]').boundingBox())?.x).toBeCloseTo(before + 16, 0);

	// Double-click fits column K (100px by default) to "Growth" and the percentages.
	await viewer.getByRole('separator', { name: 'Resize column K' }).dblclick();
	await expect.poll(() => width('K2')).toBeLessThan(90);
	expect(await width('K2')).toBeGreaterThan(50);
	const growth = viewer.locator('[data-cell="K1"] .xlsx-cell-text');
	expect(await growth.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test('xlsx-viewer previews a sheet when its tab is hovered', async ({ page }) => {
	await page.goto('/xlsx-viewer');
	const viewer = page.getByTestId('xlsx-viewer').first();
	await expect(viewer.getByRole('tab', { name: 'Inventory' })).toBeVisible();

	const summaryTab = viewer.getByRole('tab', { name: 'Summary' });
	await summaryTab.hover();
	const preview = viewer.getByRole('img', { name: 'Summary preview' });
	await expect(preview).toBeVisible();
	await expect(preview).toHaveAttribute('src', /^data:image\/png;base64,/);

	// The picture decodes to a canvas of the sheet: not blank, at most 560x360 CSS px.
	const picture = await preview.evaluate(async (image: HTMLImageElement) => {
		await image.decode();
		const canvas = document.createElement('canvas');
		canvas.width = image.naturalWidth;
		canvas.height = image.naturalHeight;
		const context = canvas.getContext('2d')!;
		context.drawImage(image, 0, 0);
		const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
		const colors = new Set<number>();
		for (let index = 0; index < pixels.length; index += 4 * 97) {
			colors.add((pixels[index]! << 16) | (pixels[index + 1]! << 8) | pixels[index + 2]!);
		}
		return {
			width: image.naturalWidth / devicePixelRatio,
			height: image.naturalHeight / devicePixelRatio,
			colors: colors.size
		};
	});
	expect(picture.width).toBeGreaterThan(100);
	expect(picture.width).toBeLessThanOrEqual(560);
	expect(picture.height).toBeLessThanOrEqual(360);
	expect(picture.colors).toBeGreaterThan(2);

	// The card sits above the hovered tab.
	const card = viewer.getByTestId('sheet-preview');
	const cardBox = (await card.boundingBox())!;
	const tabBox = (await summaryTab.boundingBox())!;
	expect(cardBox.width).toBeCloseTo(220, 0);
	expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(tabBox.y - 11);

	// Another tab switches the open preview; leaving the tabs closes it.
	await viewer.getByRole('tab', { name: 'Notes' }).hover();
	await expect(viewer.getByRole('img', { name: 'Notes preview' })).toBeVisible();
	await page.mouse.move(0, 0);
	await expect(viewer.getByTestId('sheet-preview')).toHaveCount(0);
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

async function openPipeline(page: import('@playwright/test').Page) {
	await page.setViewportSize({ width: 1400, height: 1400 });
	await page.goto('/xlsx-viewer');
	const viewer = page.getByTestId('xlsx-viewer').first();
	await expect(viewer.getByRole('tab', { name: 'Inventory' })).toBeVisible();
	await page.getByRole('button', { name: 'Pipeline with rules and a table' }).click();
	await expect(viewer.getByRole('gridcell', { name: 'North', exact: true })).toBeVisible();
	await viewer.scrollIntoViewIfNeeded();
	return viewer;
}

test('xlsx-viewer draws hidden rows, conditional formats, rich text, spill and wrapped rows', async ({
	page
}) => {
	const viewer = await openPipeline(page);
	const cell = (ref: string) => viewer.locator(`[data-cell="${ref}"]`);

	await expect(viewer.getByRole('gridcell', { name: 'Hidden', exact: true })).toHaveCount(0);
	await expect(cell('F2')).toHaveCount(0);
	await expect(cell('B2')).toHaveCSS('background-color', 'rgb(198, 239, 206)');
	await expect(cell('B2')).toHaveCSS('font-weight', '700');
	await expect(cell('E3')).toHaveCSS('background-color', 'rgb(255, 199, 206)');
	await expect(cell('G2')).toHaveCSS('background-color', 'rgb(99, 190, 123)');
	await expect(cell('H2')).toHaveCSS('background-image', /linear-gradient/);
	await expect(cell('A11').locator('.xlsx-run').first()).toHaveCSS('font-weight', '700');
	await expect(cell('A11').locator('.xlsx-run').nth(2)).toHaveCSS('color', 'rgb(255, 0, 0)');

	// A8's text is painted over the empty B8 and C8; H9's over G9.
	await expect.poll(() => cellOnTop(cell('C8'))).toBe('A8');
	await expect.poll(() => cellOnTop(cell('G9'))).toBe('H9');
	// The wrapped A10 grows its row past the 20px default to show every line.
	expect((await cell('A10').boundingBox())?.height ?? 0).toBeGreaterThan(30);
	expect((await cell('A2').boundingBox())?.height ?? 0).toBeLessThan(22);
});

test('xlsx-viewer resizes rows, shows formulas, selects and copies ranges', async ({
	page,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const viewer = await openPipeline(page);
	const cell = (ref: string) => viewer.locator(`[data-cell="${ref}"]`);

	const handle = viewer.getByRole('separator', { name: 'Resize row 2' });
	const box = await handle.boundingBox();
	const before = (await cell('A2').boundingBox())?.height ?? 0;
	await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
	await page.mouse.down();
	await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2 + 30, { steps: 5 });
	await page.mouse.up();
	await expect.poll(async () => (await cell('A2').boundingBox())?.height ?? 0).toBeGreaterThan(before + 25);

	await cell('B2').click();
	await page.keyboard.press('Control+Backquote');
	await expect(cell('D2')).toHaveText('=C2/B2-1');
	await page.keyboard.press('Control+Backquote');
	// D2 also carries the fixture's icon set arrow, outside its text.
	await expect(cell('D2').locator('.xlsx-cell-text')).toHaveText('25.0%');

	await cell('A2').click();
	await cell('B3').click({ modifiers: ['Shift'] });
	await expect(viewer.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(4);
	await page.keyboard.press('ControlOrMeta+c');
	await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('North\t1200\nSouth\t800');

	// Drag across C5:D6 (row 4 is hidden).
	await cell('C5').hover();
	await page.mouse.down();
	await cell('D6').hover();
	await page.mouse.up();
	await expect(viewer.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(4);
	await expect(cell('D6')).toHaveAttribute('aria-selected', 'true');
});

test('xlsx-viewer sorts an Excel table from its header menu', async ({ page }) => {
	const viewer = await openPipeline(page);
	const cell = (ref: string) => viewer.locator(`[data-cell="${ref}"]`);
	await viewer.getByRole('tab', { name: 'Orders' }).click();
	await expect(cell('A2')).toHaveText('SO-1');
	await cell('C1').getByRole('button', { name: 'Column menu' }).click();
	const menu = page.getByRole('menu', { name: 'Column menu' });
	await expect(menu.getByRole('menuitemradio', { name: 'Sort ascending' })).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(menu).toHaveCount(0);
	await expect(cell('A2')).toHaveText('SO-2');
	await expect(cell('A5')).toHaveText('SO-3');
	await expect(cell('C1').getByRole('button', { name: 'Column menu' })).toBeFocused();
});
