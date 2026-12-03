// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { expect, test, type Locator, type Page } from '@playwright/test';

// The dev server reloads the page once after load; clicks before the settled,
// hydrated page are dropped, so wait for network idle first.
async function openFileSystem(page: Page): Promise<Locator> {
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto('/file-system');
	await page.waitForLoadState('networkidle');
	return page.getByTestId('file-system').first();
}

function status(root: Locator): Locator {
	return root.locator('.fs-status');
}

function files(root: Locator): Locator {
	return root.getByRole('listbox', { name: 'Files' }).first();
}

function tile(root: Locator, name: string): Locator {
	return files(root).getByRole('option', { name, exact: true });
}

/** The docs column is under 768px wide, so the view switch is a select, like upstream. */
async function setView(page: Page, root: Locator, label: string): Promise<void> {
	await root.getByRole('combobox', { name: 'View' }).click();
	await page.getByRole('listbox', { name: 'View' }).getByRole('option', { name: label }).click();
}

async function openFile(root: Locator, folder: string | null, name: string): Promise<void> {
	if (folder) await tile(root, folder).dblclick();
	await tile(root, name).dblclick();
}

test('file-system opens in the icons view and navigates folders with back and forward', async ({
	page
}) => {
	const root = await openFileSystem(page);

	await expect(root.getByText('Sample files')).toBeVisible();
	await expect(tile(root, 'Contracts')).toBeVisible();
	await expect(status(root)).toContainText('7 items');

	await tile(root, 'Contracts').dblclick();
	await expect(tile(root, 'master-services.pdf')).toBeVisible();
	await root.getByRole('button', { name: 'Back' }).click();
	await expect(tile(root, 'Contracts')).toBeVisible();
	await root.getByRole('button', { name: 'Forward' }).click();
	await expect(tile(root, 'offer-letter.docx')).toBeVisible();
});

test('file-system selects an entry and reports it to the parent', async ({ page }) => {
	const root = await openFileSystem(page);

	await tile(root, 'notes.txt').click();

	await expect(tile(root, 'notes.txt')).toHaveAttribute('aria-selected', 'true');
	await expect(page.getByTestId('file-system-selection')).toContainText('notes.txt');
	await expect(status(root)).toContainText('“notes.txt” selected');
});

test('file-system renames an entry inline with F2', async ({ page }) => {
	const root = await openFileSystem(page);

	await tile(root, 'notes.txt').click();
	await tile(root, 'notes.txt').press('F2');
	const input = root.getByRole('textbox', { name: 'Rename notes.txt' });
	await input.fill('todo.txt');
	await input.press('Enter');

	await expect(tile(root, 'todo.txt')).toBeVisible();
	await expect(page.getByTestId('file-system-rename')).toContainText('notes.txt -> todo.txt');
});

test('file-system list view is a tree with sortable columns', async ({ page }) => {
	const root = await openFileSystem(page);
	await setView(page, root, 'List');

	const tree = root.getByRole('tree', { name: 'Sample files' });
	await expect(tree).toBeVisible();
	await tree.getByRole('treeitem', { name: 'Finance', exact: true }).click();
	const finance = tree.locator('[role="treeitem"][data-path^="Finance/"]:not([data-path="Finance/"])');
	await expect(finance).toHaveCount(2);
	await expect(finance.first()).toHaveAccessibleName('budget.xlsx');

	// The column header and the "Sort by" select share one sort, like upstream.
	// Size sorts largest first, like Finder; a second click reverses it.
	await root.getByRole('button', { name: 'Size' }).click();
	await expect(finance.first()).toHaveAccessibleName('budget.xlsx');
	await root.getByRole('button', { name: 'Size' }).click();
	await expect(finance.first()).toHaveAccessibleName('invoices.csv');
	await root.getByRole('combobox', { name: 'Sort by' }).click();
	await expect(
		page.getByRole('listbox', { name: 'Sort by' }).getByRole('option', { name: 'Size' })
	).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('Escape');
});

test('file-system columns view shows a column per folder and previews the file', async ({
	page
}) => {
	const root = await openFileSystem(page);
	await setView(page, root, 'Columns');

	await root.getByRole('option', { name: 'Contracts', exact: true }).click();
	await root.getByRole('option', { name: 'master-services.pdf', exact: true }).click();
	await expect(root.getByRole('listbox', { name: 'Files' })).toHaveCount(2);
	await expect(root.getByText('Information')).toBeVisible();

	// The large thumbnail pages through previewImageUrls, then loadPreviewImageUrl.
	const preview = root.locator('.fs-columns-preview');
	await preview.hover();
	await preview.getByRole('button', { name: 'Next page' }).click();
	await preview.getByRole('button', { name: 'Next page' }).click();
	await expect(preview.locator('img[src$="page-3.svg"]')).toBeVisible();
});

test('file-system gallery view previews the settled file in its stage', async ({ page }) => {
	const root = await openFileSystem(page);
	await tile(root, 'Images').dblclick();
	await setView(page, root, 'Gallery');

	await expect(root.getByRole('listbox', { name: 'Files' })).toHaveAttribute(
		'aria-orientation',
		'horizontal'
	);
	await expect(root.getByRole('img', { name: 'diagram.svg' })).toBeVisible();
	await expect(root.getByRole('complementary', { name: 'Details' })).toContainText('diagram.svg');
});

test('file-system windows a 2,000-file folder', async ({ page }) => {
	const root = await openFileSystem(page);
	await tile(root, 'Scans').dblclick();

	await expect(tile(root, 'scan-0001.pdf')).toBeVisible();
	expect(await files(root).getByRole('option').count()).toBeLessThan(200);
	await expect(files(root).getByRole('option').first()).toHaveAttribute('aria-setsize', '2000');
});

test('file-system searches below the open folder', async ({ page }) => {
	const root = await openFileSystem(page);

	await root.getByRole('searchbox', { name: 'Search files' }).fill('budget');
	await expect(tile(root, 'Finance')).toBeVisible();
	await expect(tile(root, 'notes.txt')).toHaveCount(0);
	await expect(status(root)).toContainText('1 result');

	await root.getByRole('searchbox', { name: 'Search files' }).fill('zzz');
	await expect(root.getByText('No results for “zzz”')).toBeVisible();
	await root.getByRole('button', { name: 'Clear search' }).click();
	await expect(tile(root, 'notes.txt')).toBeVisible();
});

test('file-system filters by file type with a removable pill', async ({ page }) => {
	const root = await openFileSystem(page);
	await tile(root, 'Contracts').dblclick();

	await root.getByRole('button', { name: 'Filter' }).click();
	await page.getByRole('menuitem', { name: 'File type' }).click();
	await page.getByRole('listbox', { name: 'File types' }).getByRole('option', { name: 'PDF', exact: true }).click();
	await page.keyboard.press('Escape');

	await expect(tile(root, 'offer-letter.docx')).toHaveCount(0);
	await expect(tile(root, 'bank-statement.pdf')).toBeVisible();
	await root.getByRole('button', { name: 'Remove File type filter' }).click();
	await expect(tile(root, 'offer-letter.docx')).toBeVisible();
});

test('file-system loads a lazy folder through loadChildren', async ({ page }) => {
	const root = await openFileSystem(page);

	await tile(root, 'Archive').dblclick();
	await expect(tile(root, 'report-01.pdf')).toBeVisible();
	// Three pages of 20 arrive through nextCursor.
	await expect(status(root)).toContainText('60 items', { timeout: 10_000 });
});

test('file-system gallery keeps a recent PDF preview mounted and hands it to the dialog', async ({
	page
}) => {
	const root = await openFileSystem(page);
	await tile(root, 'Contracts').dblclick();
	await setView(page, root, 'Gallery');
	const stage = root.locator('.fs-gallery-stage');

	await tile(root, 'master-services.pdf').click();
	// The stage viewer has no toolbar; its first page canvas shows it loaded.
	const canvas = stage.locator('canvas').first();
	await expect(canvas).toBeVisible({ timeout: 20_000 });
	await canvas.evaluate((element) => element.setAttribute('data-kept', 'yes'));

	await tile(root, 'bank-statement.pdf').click();
	await expect(stage.locator('canvas[data-kept]')).toHaveCount(0);
	await tile(root, 'master-services.pdf').click();
	await expect(stage.locator('canvas[data-kept]')).toBeVisible();

	await tile(root, 'master-services.pdf').dblclick();
	const dialog = page.getByRole('dialog', { name: 'master-services.pdf' });
	await expect(dialog.locator('canvas[data-kept]')).toBeVisible();
	await dialog.getByRole('button', { name: 'Close preview' }).click();
	await expect(stage.locator('canvas[data-kept]')).toBeVisible();
});

test('file-system opens a real PDF in the built-in PdfViewer', async ({ page }) => {
	const root = await openFileSystem(page);
	await openFile(root, 'Contracts', 'master-services.pdf');

	const dialog = page.getByRole('dialog', { name: 'master-services.pdf' });
	await expect(dialog.getByText(/Page 1 of 3/)).toBeVisible({ timeout: 20_000 });
	await expect(dialog.locator('canvas').first()).toBeVisible();
	await dialog.getByRole('button', { name: 'Close preview' }).click();
	await expect(dialog).toHaveCount(0);
});

test('file-system opens a real DOCX, XLSX, and PPTX in the port viewers', async ({ page }) => {
	const root = await openFileSystem(page);

	await openFile(root, 'Contracts', 'offer-letter.docx');
	const docx = page.getByRole('dialog', { name: 'offer-letter.docx' });
	await expect(docx.getByText('Hello from the DOCX fixture')).toBeVisible({ timeout: 20_000 });
	await page.keyboard.press('Escape');
	await root.getByRole('button', { name: 'Back' }).click();

	await openFile(root, 'Finance', 'budget.xlsx');
	const xlsx = page.getByRole('dialog', { name: 'budget.xlsx' });
	await expect(xlsx.getByText('Resistor kit')).toBeVisible({ timeout: 20_000 });
	await xlsx.getByRole('button', { name: 'Close preview' }).click();
	await root.getByRole('button', { name: 'Back' }).click();

	await openFile(root, 'Presentations', 'kickoff.pptx');
	const pptx = page.getByRole('dialog', { name: 'kickoff.pptx' });
	await expect(pptx.getByText('Slide 1 of 2').first()).toBeVisible({ timeout: 20_000 });
	await pptx.getByRole('button', { name: 'Close preview' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('file-system opens CSV, text, and images in the viewer dialog', async ({ page }) => {
	const root = await openFileSystem(page);

	await openFile(root, 'Finance', 'invoices.csv');
	await expect(page.getByRole('dialog', { name: 'invoices.csv' }).getByText('Initech')).toBeVisible({
		timeout: 20_000
	});
	await page.keyboard.press('Escape');
	await root.getByRole('button', { name: 'Back' }).click();

	await openFile(root, null, 'notes.txt');
	await expect(page.getByRole('dialog', { name: 'notes.txt' }).getByText(/Project notes/)).toBeVisible();
	await page.keyboard.press('Escape');

	await openFile(root, 'Images', 'diagram.svg');
	const image = page.getByRole('dialog', { name: 'diagram.svg' }).getByRole('img', {
		name: 'diagram.svg'
	});
	await expect(image).toBeVisible();
	expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test('file-system hands opening to onFileOpen and follows a controlled view', async ({ page }) => {
	await openFileSystem(page);
	const custom = page.getByTestId('file-system').nth(1);

	// Under 560px wide the toolbar collapses the search into a button, like upstream.
	await expect(custom.getByRole('button', { name: 'Search' })).toBeVisible();
	await expect(custom.getByTestId('custom-preview').first()).toBeVisible();

	await custom.getByRole('option', { name: 'readme.txt', exact: true }).dblclick();
	await expect(page.getByTestId('file-system-open')).toHaveText(
		'Last opened: readme.txt -> /files/readme.txt'
	);
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await page.getByTestId('file-system-view-select').selectOption('list');
	await expect(custom.getByRole('tree', { name: 'Invoices' })).toBeVisible();
});

test('file-system has no theme toggle of its own; docs list the differences', async ({ page }) => {
	const root = await openFileSystem(page);

	await expect(root.getByRole('button', { name: /dark/i })).toHaveCount(0);
	const differences = page.getByRole('region', { name: 'Differences from upstream' });
	await expect(differences).toContainText('CsvTsvViewer');
	await expect(differences).toContainText('renderFilePreview');
});
