// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { expect, test, type Page } from '@playwright/test';

async function openPage(page: Page) {
	await page.goto('/csv-tsv-viewer');
	await expect(page.locator('h1')).toContainText('CSV/TSV Viewer');
	const csv = page.getByTestId('csv-tsv-viewer').nth(0);
	const tsv = page.getByTestId('csv-tsv-viewer').nth(1);
	// Ready once parsing finished and the search trigger is enabled (hydrated).
	await expect(csv.getByRole('cell', { name: 'INV-1001' })).toBeVisible();
	await expect(csv.getByRole('button', { name: 'Search CSV' })).toBeEnabled();
	return { csv, tsv };
}

test('csv-tsv-viewer renders the CSV and TSV fixtures', async ({ page }) => {
	const { csv, tsv } = await openPage(page);

	await expect(csv.getByRole('columnheader', { name: 'Customer' })).toBeVisible();
	await expect(csv.getByRole('cell', { name: 'Northstar Supply' })).toBeVisible();
	await expect(csv.getByTestId('row-count')).toHaveText('10 rows');

	await expect(tsv.getByRole('columnheader', { name: 'Warehouse' })).toBeVisible();
	await expect(tsv.getByRole('cell', { name: 'Resistor kit' })).toBeVisible();
	await expect(tsv.getByTestId('row-count')).toHaveText('4 rows');
});

test('csv-tsv-viewer search highlights matches and steps through them', async ({ page }) => {
	const { csv } = await openPage(page);

	await csv.getByRole('button', { name: 'Search CSV' }).click();
	const panel = csv.getByRole('dialog', { name: 'Search CSV' });
	const input = panel.getByRole('searchbox', { name: 'Search CSV' });
	await expect(input).toBeFocused();
	await page.keyboard.type('needs review');

	const label = csv.getByTestId('search-result-label');
	await expect(label).toHaveText('1 / 2');
	await expect(csv.getByTestId('search-result-address')).toHaveText('Status!C2');
	// Every row stays visible; like upstream only the active match is selected.
	await expect(csv.locator('tbody tr[data-row-index]')).toHaveCount(10);
	const active = csv.locator('td[data-search-active]');
	await expect(active).toHaveCount(1);
	await expect(active).toHaveText('Needs review');
	await expect(active.locator('xpath=..')).toHaveAttribute('data-row-index', '1');

	await panel.getByRole('button', { name: 'Next result' }).click();
	await expect(label).toHaveText('2 / 2');
	await expect(csv.getByTestId('search-result-address')).toHaveText('Status!C8');
	await expect(active.locator('xpath=..')).toHaveAttribute('data-row-index', '7');

	await page.keyboard.press('Shift+Enter');
	await expect(label).toHaveText('1 / 2');
	await page.keyboard.press('Enter');
	await expect(label).toHaveText('2 / 2');

	await panel.getByRole('button', { name: 'Clear' }).click();
	await expect(label).toHaveText('No search');
	await expect(active).toHaveCount(0);
});

test('csv-tsv-viewer find popover closes on an outside click', async ({ page }) => {
	const { csv } = await openPage(page);
	const trigger = csv.getByRole('button', { name: 'Search CSV' });
	await trigger.click();
	const panel = csv.getByRole('dialog', { name: 'Search CSV' });
	await page.keyboard.type('approved');
	await expect(csv.getByTestId('search-result-label')).toHaveText('1 / 5');

	// Clicks inside keep it open.
	await panel.getByRole('button', { name: 'Next result' }).click();
	await expect(panel).toBeVisible();

	await page.locator('h1').click();
	await expect(panel).toHaveCount(0);
	await expect(trigger).toHaveAttribute('aria-expanded', 'false');
	// The active match stays selected, as upstream's grid selection does.
	await expect(csv.locator('td[data-search-active]')).toHaveCount(1);
});

test('csv-tsv-viewer search scrolls the active match into view', async ({ page }) => {
	await openPage(page);
	const long = page.getByTestId('csv-tsv-viewer').nth(2);
	await expect(long.getByTestId('row-count')).toHaveText('2000 rows');
	await expect(long.getByRole('cell', { name: 'L-1500', exact: true })).toHaveCount(0);

	await long.getByRole('button', { name: 'Search CSV' }).click();
	await page.keyboard.type('L-1500');
	await expect(long.getByTestId('search-result-label')).toHaveText('1 / 1');
	await expect(long.getByTestId('search-result-address')).toHaveText('Load!A1500');

	const active = long.locator('td[data-search-active]');
	await expect(active).toHaveText('L-1500');
	const viewport = long.getByTestId('csv-viewport');
	expect(await viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(1400 * 34);
	const [cellBox, viewportBox] = await Promise.all([active.boundingBox(), viewport.boundingBox()]);
	expect(cellBox!.y).toBeGreaterThanOrEqual(viewportBox!.y);
	expect(cellBox!.y + cellBox!.height).toBeLessThanOrEqual(viewportBox!.y + viewportBox!.height);
	// Still windowed: far-away rows are not rendered.
	await expect(long.getByRole('cell', { name: 'L-1', exact: true })).toHaveCount(0);
});

test('csv-tsv-viewer dark mode follows the parent', async ({ page }) => {
	const { csv, tsv } = await openPage(page);

	await expect(csv).toHaveAttribute('data-dark', 'false');
	await expect(tsv).toHaveAttribute('data-dark', 'false');
	// No theme control inside the viewer, like upstream.
	await expect(csv.getByRole('switch')).toHaveCount(0);

	const lightBg = await csv.evaluate((el) => getComputedStyle(el).backgroundColor);
	await page.getByTestId('page-dark-toggle').click();
	await expect(csv).toHaveAttribute('data-dark', 'true');
	await expect(csv).toHaveClass(/\bdark\b/);
	const darkBg = await csv.evaluate((el) => getComputedStyle(el).backgroundColor);
	expect(darkBg).not.toBe(lightBg);
});

test('csv-tsv-viewer Escape closes search and returns focus to the trigger', async ({ page }) => {
	const { csv } = await openPage(page);
	const trigger = csv.getByRole('button', { name: 'Search CSV' });
	await trigger.click();
	await expect(csv.getByRole('searchbox', { name: 'Search CSV' })).toBeFocused();

	await page.keyboard.press('Escape');
	await expect(csv.getByRole('dialog', { name: 'Search CSV' })).toHaveCount(0);
	await expect(trigger).toBeFocused();
});

test('csv-tsv-viewer zoom scales rows, columns and text', async ({ page }) => {
	const { csv } = await openPage(page);
	const zoom = csv.getByRole('combobox', { name: 'Zoom level' });
	const firstRow = csv.locator('tbody tr[data-row-index="0"]');
	const firstColumn = csv.locator('th[data-column-index="0"]');
	const height = () => firstRow.evaluate((el) => el.getBoundingClientRect().height);
	const width = () => firstColumn.evaluate((el) => el.getBoundingClientRect().width);

	await expect(zoom).toHaveValue('1');
	expect(await height()).toBe(34);
	expect(await width()).toBe(180);

	await csv.getByRole('button', { name: 'Zoom in' }).click();
	await expect(zoom).toHaveValue('1.25');
	await expect.poll(height).toBe(43);
	expect(await width()).toBe(225);
	const font = await csv
		.getByRole('cell', { name: 'INV-1001' })
		.evaluate((el) => getComputedStyle(el).fontSize);
	expect(font).toBe('16px');

	await zoom.selectOption('2');
	await expect.poll(height).toBe(68);
	await expect(csv.getByRole('button', { name: 'Zoom in' })).toBeDisabled();

	await zoom.selectOption('0.75');
	await expect.poll(width).toBe(135);
	await expect(csv.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
});

test('csv-tsv-viewer downloads the table from the actions menu', async ({ page }) => {
	const { csv } = await openPage(page);
	const trigger = csv.getByRole('button', { name: 'Open CSV actions' });
	await trigger.click();
	const menu = csv.getByRole('menu', { name: 'CSV actions' });
	await expect(menu.getByRole('menuitem', { name: 'Download' })).toBeFocused();

	const [download] = await Promise.all([
		page.waitForEvent('download'),
		menu.getByRole('menuitem', { name: 'Download' }).click()
	]);
	expect(download.suggestedFilename()).toBe('data.csv');
	const path = await download.path();
	const { readFile } = await import('node:fs/promises');
	const lines = (await readFile(path!, 'utf8')).split(/\r?\n/);
	expect(lines[0]).toMatch(/^Invoice,Customer,Status/);
	expect(lines[1]).toMatch(/^INV-1001,Northstar Supply,Approved/);
	expect(lines.filter(Boolean)).toHaveLength(11);
	await expect(menu).toHaveCount(0);
});

test('csv-tsv-viewer uploads a file in place of the data', async ({ page }) => {
	const { csv } = await openPage(page);
	await csv.getByRole('button', { name: 'Open CSV actions' }).click();
	const [chooser] = await Promise.all([
		page.waitForEvent('filechooser'),
		csv.getByRole('menuitem', { name: 'Upload' }).click()
	]);
	await chooser.setFiles({
		name: 'pairs.tsv',
		mimeType: 'text/tab-separated-values',
		buffer: Buffer.from('Key\tValue\nalpha\t1\nbeta\t2\n')
	});

	await expect(csv.getByRole('columnheader', { name: 'Key' })).toBeVisible();
	await expect(csv.getByRole('cell', { name: 'alpha' })).toBeVisible();
	await expect(csv.getByTestId('row-count')).toHaveText('2 rows');

	// An uploaded .tsv downloads under its own name, tab-separated.
	await csv.getByRole('button', { name: 'Open CSV actions' }).click();
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		csv.getByRole('menuitem', { name: 'Download' }).click()
	]);
	expect(download.suggestedFilename()).toBe('pairs.tsv');
	const { readFile } = await import('node:fs/promises');
	expect(await readFile((await download.path())!, 'utf8')).toBe('Key\tValue\r\nalpha\t1\r\nbeta\t2');
});

test('csv-tsv-viewer empty state offers an upload', async ({ page }) => {
	await openPage(page);
	const empty = page.getByTestId('csv-tsv-viewer').nth(3);
	await expect(empty.getByText('Upload a CSV to preview')).toBeVisible();
	await expect(empty.getByTestId('row-count')).toHaveText('0 rows');

	const [chooser] = await Promise.all([
		page.waitForEvent('filechooser'),
		empty.getByRole('button', { name: 'Upload CSV' }).click()
	]);
	await chooser.setFiles({
		name: 'loads.csv',
		mimeType: 'text/csv',
		buffer: Buffer.from('Load,Origin\nL-1,Dallas\nL-2,Austin\nL-3,Waco\n')
	});
	await expect(empty.getByRole('cell', { name: 'Austin' })).toBeVisible();
	await expect(empty.getByTestId('row-count')).toHaveText('3 rows');
	await expect(empty.getByText('Upload a CSV to preview')).toHaveCount(0);
});

test('csv-tsv-viewer columns resize by drag and keyboard', async ({ page }) => {
	const { csv } = await openPage(page);
	const header = csv.locator('th[data-column-index="1"]');
	const width = () => header.evaluate((el) => el.getBoundingClientRect().width);
	const handle = csv.getByRole('separator', { name: 'Resize column Customer' });
	expect(await width()).toBe(160);

	const box = (await handle.boundingBox())!;
	const y = box.y + box.height / 2;
	await page.mouse.move(box.x + box.width / 2, y);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2 + 60, y, { steps: 4 });
	await page.mouse.up();
	await expect.poll(width).toBe(220);
	await expect(handle).toHaveAttribute('aria-valuenow', '220');

	await handle.focus();
	await page.keyboard.press('ArrowLeft');
	await expect.poll(width).toBe(204);
	await page.keyboard.press('Shift+ArrowLeft');
	await expect.poll(width).toBe(140);

	await handle.dblclick();
	await expect.poll(width).toBe(160);
	// Other columns keep their widths.
	const first = csv.locator('th[data-column-index="0"]');
	expect(await first.evaluate((el) => el.getBoundingClientRect().width)).toBe(180);
});

test('csv-tsv-viewer selects cells, ranges, rows and columns and copies them', async ({
	page,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const { csv } = await openPage(page);
	const cell = (row: number, col: number) => csv.locator(`td[data-row="${row}"][data-col="${col}"]`);
	const status = csv.getByTestId('csv-selection');

	await cell(0, 0).click();
	await expect(cell(0, 0)).toHaveAttribute('data-active-cell', '');
	await expect(csv.getByRole('group', { name: 'CSV table' })).toBeFocused();
	await page.keyboard.press('Shift+ArrowRight');
	await page.keyboard.press('Shift+ArrowDown');
	await expect(status).toHaveText('A1:B2 selected');
	await page.keyboard.press('ControlOrMeta+c');
	await expect
		.poll(() => page.evaluate(() => navigator.clipboard.readText()))
		.toBe('INV-1001\tNorthstar Supply\nINV-1002\tBluebird Medical');

	// Drag across a range.
	await cell(1, 1).hover();
	await page.mouse.down();
	await cell(2, 2).hover();
	await page.mouse.up();
	await expect(status).toHaveText('B2:C3 selected');
	await expect(csv.locator('td[data-selected]')).toHaveCount(4);

	await csv.getByRole('rowheader', { name: '3' }).click();
	await expect(status).toHaveText(/^A3:[A-Z]+3 selected$/);
	await csv.getByRole('columnheader', { name: 'Customer' }).click();
	await expect(status).toHaveText('B1:B10 selected');
	await page.keyboard.press('Escape');
	await expect(csv.locator('td[data-selected]')).toHaveCount(0);
});
