// MIT License — Svelte 5 port of Extend UI bounding-box-citations. Upstream: extend-hq/ui (MIT).
import { expect, test, type Locator, type Page } from '@playwright/test';

async function openPage(page: Page) {
	await page.goto('/bounding-box-citations');
	await expect(page.getByTestId('pdf-page-indicator').first()).toContainText('Page 1 of 1', {
		timeout: 30000
	});
	await page.waitForLoadState('networkidle');
}

/** Share of the highlight's area that covers dark (text) pixels on its page canvas. */
function inkUnderHighlight(highlight: Locator): Promise<number> {
	return highlight.evaluate((element) => {
		const canvas = element.closest('[data-page-number]')?.querySelector('canvas');
		const context = canvas?.getContext('2d');
		if (!canvas || !context) return 0;
		const box = element.getBoundingClientRect();
		const page = canvas.getBoundingClientRect();
		const scaleX = canvas.width / page.width;
		const scaleY = canvas.height / page.height;
		const width = Math.max(1, Math.round(box.width * scaleX));
		const height = Math.max(1, Math.round(box.height * scaleY));
		const { data } = context.getImageData(
			Math.round((box.left - page.left) * scaleX),
			Math.round((box.top - page.top) * scaleY),
			width,
			height
		);
		let ink = 0;
		for (let i = 0; i < data.length; i += 4) {
			if (data[i + 3] > 0 && Math.min(data[i], data[i + 1], data[i + 2]) < 160) ink++;
		}
		return ink / (width * height);
	});
}

test('panel demo: editing a field marks it modified, undo reverts, and the JSON tab diffs it', async ({
	page
}) => {
	await openPage(page);
	const demo = page.getByTestId('human-review-demo');
	const period = demo.locator('[data-review-field="statement_period"]');

	await expect(period.getByText('Jan 1-31, 2026')).toBeVisible();
	const input = period.getByLabel('Expected statement_period');
	await expect(input).toHaveValue('January 1-31, 2026');
	await input.fill('Jan 2026');
	await expect(period).toHaveAttribute('data-modified', 'true');

	await demo.getByRole('tab', { name: 'JSON' }).click();
	const diff = demo.getByTestId('json-diff');
	await expect(diff.locator('[data-kind="added"]').filter({ hasText: '"Jan 2026"' })).toBeVisible();
	await expect(diff.locator('[data-kind="removed"]').filter({ hasText: '"Jan 1-31, 2026"' })).toBeVisible();

	await demo.getByRole('tab', { name: 'Form' }).click();
	await period.getByRole('button', { name: 'Undo statement_period' }).click();
	await expect(input).toHaveValue('January 1-31, 2026');
	await expect(period).toHaveAttribute('data-modified', 'false');

	await period.getByRole('button', { name: 'Set statement_period to null' }).click();
	await expect(input).toHaveValue('');
});

test('panel demo: array cells edit in place and drill into nested values on both grids', async ({
	page
}) => {
	await openPage(page);
	const transactions = page
		.getByTestId('human-review-demo')
		.locator('[data-review-field="transactions"]');
	const expectedGrid = transactions.getByRole('grid', { name: 'Expected' }).first();

	await expectedGrid.locator('[data-row="1"][data-column="amount"]').dblclick();
	const editor = expectedGrid.getByRole('textbox', { name: 'Edit cell' });
	await editor.fill('-70');
	await editor.press('Enter');
	await expect(expectedGrid.locator('[data-row="1"][data-column="amount"]')).toHaveText('-70');

	await expectedGrid.locator('[data-row="1"][data-column="merchant"]').dblclick();
	const views = transactions.getByTestId('array-nested-view');
	await expect(views).toHaveCount(2);
	await expect(views.nth(0)).toContainText('Merchant / row 2');
	await expect(views.nth(1).getByLabel('Expected risk_level')).toHaveValue('low');

	await views.nth(1).getByRole('button', { name: 'Back to parent array' }).click();
	await expect(views).toHaveCount(0);
});

test('block: focusing a field highlights its box over the cited statement text', async ({ page }) => {
	await openPage(page);
	const block = page.getByTestId('bounding-box-citations');
	const highlight = block.getByTestId('citation-highlight');

	await block.locator('[data-review-field="statement_period"]').getByLabel('Expected statement_period').focus();
	await expect(page.getByTestId('docs-active-citation')).toContainText('statement_period');
	await expect(highlight).toBeVisible();
	await expect(highlight).toHaveAttribute('data-page', '1');
	await expect(
		block.locator('[data-testid="citation-box"][data-field-key="statement_period"]')
	).toHaveAttribute('data-active', 'true');
	await expect.poll(() => inkUnderHighlight(highlight), { timeout: 10000 }).toBeGreaterThan(0.02);
});

test('block: hovering a transaction row highlights its line on the statement', async ({ page }) => {
	await openPage(page);
	const block = page.getByTestId('bounding-box-citations');
	const highlight = block.getByTestId('citation-highlight');

	await block
		.locator('[data-review-field="transactions"]')
		.getByRole('grid', { name: 'Actual' })
		.first()
		.locator('[data-row="0"][data-column="amount"]')
		.hover();
	await expect(highlight).toBeVisible();
	const area = await highlight.evaluate((element) => element.style.top);
	expect(Number.parseFloat(area)).toBeCloseTo((130.2048 / 792) * 100, 1);
	await expect.poll(() => inkUnderHighlight(highlight), { timeout: 10000 }).toBeGreaterThan(0.02);
});

test('block: clicking a citation box focuses its field card', async ({ page }) => {
	await openPage(page);
	const block = page.getByTestId('bounding-box-citations');

	await block.locator('[data-testid="citation-box"][data-field-key="statement_period"]').click();
	await expect(page.getByTestId('docs-active-citation')).toContainText('statement_period');
	const card = block.locator('[data-review-field="statement_period"]');
	await expect(card).toHaveAttribute('data-active', 'true');
	await expect(card).toBeInViewport();
});

test('panel demo: clicking another field after a grid edit keeps focus there', async ({ page }) => {
	await openPage(page);
	const demo = page.getByTestId('human-review-demo');
	const expectedGrid = demo
		.locator('[data-review-field="transactions"]')
		.getByRole('grid', { name: 'Expected' })
		.first();

	await expectedGrid.locator('[data-row="0"][data-column="category"]').dblclick();
	await expectedGrid.getByRole('textbox', { name: 'Edit cell' }).fill('Other');
	const period = demo.getByLabel('Expected statement_period');
	await period.click();
	await page.keyboard.type('!');

	await expect(period).toBeFocused();
	await expect(period).toHaveValue(/!$/);
	await expect(expectedGrid.locator('[data-row="0"][data-column="category"]')).toHaveText('Other');
});

test('panel demo: drag, shift-click, and shift+arrows select a cell range mirrored on the other grid', async ({
	page
}) => {
	await openPage(page);
	const transactions = page
		.getByTestId('human-review-demo')
		.locator('[data-review-field="transactions"]');
	const actualGrid = transactions.getByRole('grid', { name: 'Actual' }).first();
	const expectedGrid = transactions.getByRole('grid', { name: 'Expected' }).first();
	const cellIn = (grid: Locator, row: number, column: string) =>
		grid.locator(`[data-row="${row}"][data-column="${column}"]`);
	const selectedIn = (grid: Locator) => grid.locator('[role="gridcell"][aria-selected="true"]');

	// Drag with the real mouse from date (row 1) to amount (row 2).
	await expectedGrid.scrollIntoViewIfNeeded();
	const from = await cellIn(expectedGrid, 0, 'date').boundingBox();
	const to = await cellIn(expectedGrid, 1, 'amount').boundingBox();
	await page.mouse.move(from!.x + 10, from!.y + 10);
	await page.mouse.down();
	await page.mouse.move(from!.x + 60, from!.y + 20, { steps: 4 });
	await page.mouse.move(to!.x + 10, to!.y + 10, { steps: 6 });
	await page.mouse.up();
	await expect(selectedIn(expectedGrid)).toHaveCount(6);
	await expect(actualGrid.locator('[role="gridcell"][data-mirrored="true"]')).toHaveCount(6);
	await expect(cellIn(expectedGrid, 0, 'date')).toHaveAttribute('data-anchor', 'true');

	// Shift-click redraws the rectangle from the same anchor; shift+ArrowDown grows it.
	await cellIn(expectedGrid, 0, 'description').click({ modifiers: ['Shift'] });
	await expect(selectedIn(expectedGrid)).toHaveCount(2);
	await page.keyboard.press('Shift+ArrowDown');
	await expect(selectedIn(expectedGrid)).toHaveCount(4);
	await expect(cellIn(expectedGrid, 1, 'description')).toHaveAttribute('aria-selected', 'true');

	// Whole columns from the header, then Escape clears everything.
	await expectedGrid.locator('[data-column-header="amount"]').click();
	await expect(expectedGrid.locator('[data-column-header="amount"]')).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await expect(selectedIn(expectedGrid)).toHaveCount(await expectedGrid.locator('[data-row-marker]').count());
	await page.keyboard.press('Escape');
	await expect(selectedIn(expectedGrid)).toHaveCount(0);
});

test('block: selecting transaction cells draws every selected cell box on the statement', async ({
	page
}) => {
	await openPage(page);
	const block = page.getByTestId('bounding-box-citations');
	const actualGrid = block
		.locator('[data-review-field="transactions"]')
		.getByRole('grid', { name: 'Actual' })
		.first();

	await actualGrid.locator('[data-row="0"][data-column="date"]').click();
	await actualGrid.locator('[data-row="2"][data-column="amount"]').click({ modifiers: ['Shift'] });
	await expect(actualGrid.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(9);

	// The sample cites whole transaction lines, so the nine cells share three boxes.
	const boxes = block.getByTestId('citation-selection');
	await expect(boxes).toHaveCount(3);
	await expect(page.getByTestId('docs-selected-citations')).toContainText('3 in transactions');
	for (let index = 0; index < 3; index++) {
		await expect(boxes.nth(index)).toHaveAttribute('data-page', '1');
		await expect
			.poll(() => inkUnderHighlight(boxes.nth(index)), { timeout: 10000 })
			.toBeGreaterThan(0.02);
	}
	// One box per statement line: row 1 is the first line (y = 130.2048pt of 792pt).
	const tops = await boxes.evaluateAll((elements) =>
		elements.map((element) => Number.parseFloat((element as HTMLElement).style.top))
	);
	expect(new Set(tops).size).toBe(3);
	expect(tops[0]).toBeCloseTo((130.2048 / 792) * 100, 1);

	await actualGrid.press('Escape');
	await expect(boxes).toHaveCount(0);
	await expect(page.getByTestId('docs-selected-citations')).toContainText('0 in transactions');
});

test('panel demo: the JSON diff highlights only the changed words', async ({ page }) => {
	await openPage(page);
	const demo = page.getByTestId('human-review-demo');
	await demo.getByRole('tab', { name: 'JSON' }).click();
	const diff = demo.getByTestId('json-diff');

	const removed = diff.locator('[data-kind="removed"]').filter({ hasText: '"statement_period"' });
	const added = diff.locator('[data-kind="added"]').filter({ hasText: '"statement_period"' });
	await expect(removed.locator('[data-diff-span]')).toHaveText(['Jan']);
	await expect(added.locator('[data-diff-span]')).toHaveText(['January']);
	// @pierre/diffs light theme: deletion #ff2e3f and addition #07c480 at 15%.
	await expect(removed.locator('[data-diff-span]')).toHaveCSS(
		'background-color',
		'rgba(255, 46, 63, 0.15)'
	);
	await expect(added.locator('[data-diff-span]')).toHaveCSS(
		'background-color',
		'rgba(7, 196, 128, 0.15)'
	);
	await expect(diff.locator('[data-kind="context"] [data-diff-span]')).toHaveCount(0);
});

test('block: focusing a field on page 3 scrolls its box 25% down the viewer, like upstream', async ({ page }) => {
	await page.goto('/bounding-box-citations/multi-page');
	await expect(page.getByTestId('pdf-page-indicator').first()).toContainText('Page 1 of 3', {
		timeout: 30000
	});
	await page.waitForLoadState('networkidle');
	const block = page.getByTestId('bounding-box-citations');

	await block.getByLabel('Expected page_3').focus();
	const highlight = block.getByTestId('citation-highlight');
	await expect(highlight).toHaveAttribute('data-page', '3');
	const viewport = block.getByTestId('pdf-viewport');
	await expect
		.poll(
			async () => {
				const view = await viewport.boundingBox();
				const box = await highlight.boundingBox();
				if (!view || !box) return Number.POSITIVE_INFINITY;
				return Math.abs(box.y - (view.y + view.height * 0.25));
			},
			{ timeout: 10000 }
		)
		.toBeLessThan(4);
	// The responsive docs layout stacks the viewer above the focused review panel.
	await viewport.scrollIntoViewIfNeeded();
	await expect(highlight).toBeInViewport();
});
