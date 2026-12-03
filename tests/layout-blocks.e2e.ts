// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { expect, test } from '@playwright/test';

const LONG_DOCUMENT_BLOCK_COUNT = 200;

test('layout-blocks sample panel renders blocks with markdown', async ({ page }) => {
	await page.goto('/layout-blocks');

	const panel = page.getByTestId('sample-panel');
	await expect(panel.getByTestId('layout-block').first()).toBeVisible();

	await expect(panel.getByText('Heading').first()).toBeVisible();
	await expect(
		panel.getByRole('heading', { name: 'Attention Is All You Need' })
	).toBeVisible();
	await expect(panel.getByRole('table')).toBeVisible();
	await expect(panel.getByText('p. 2')).toBeVisible();
});

test('layout-blocks reports the focused block to the parent', async ({ page }) => {
	await page.goto('/layout-blocks');
	// Pointer events before hydration are dropped on the dev server.
	await page.waitForLoadState('networkidle');

	const panel = page.getByTestId('sample-panel');
	await panel.locator('[data-block-id="sample-table"]').click();

	await expect(page.getByTestId('focused-block')).toHaveText(
		'Focused block: sample-table'
	);
});

test('layout-blocks windows long documents instead of rendering every row', async ({
	page
}) => {
	await page.goto('/layout-blocks');
	// Scroll events before hydration are dropped on the dev server.
	await page.waitForLoadState('networkidle');

	const panel = page.getByTestId('long-panel');
	const rows = panel.getByTestId('layout-block');
	await expect(rows.first()).toBeVisible();

	expect(await rows.count()).toBeLessThan(LONG_DOCUMENT_BLOCK_COUNT);
	await expect(panel.locator('[data-block-id="long-block-0"]')).toBeVisible();
	await expect(panel.locator('[data-block-id="long-block-199"]')).toBeHidden();

	const viewport = panel.getByTestId('virtual-viewport');
	await viewport.evaluate((node) => {
		node.scrollTop = node.scrollHeight;
	});

	await expect(panel.locator('[data-block-id="long-block-199"]')).toBeVisible();
	expect(await rows.count()).toBeLessThan(LONG_DOCUMENT_BLOCK_COUNT);
});

test('layout-blocks rows size to their content: tall blocks are not clipped, short ones are not padded', async ({
	page
}) => {
	await page.goto('/layout-blocks');
	await page.waitForLoadState('networkidle');
	const panel = page.getByTestId('sample-panel');
	const tall = panel.locator('[data-block-id="sample-long-paragraph"]');
	const short = panel.locator('[data-block-id="sample-page-number"]');
	await tall.scrollIntoViewIfNeeded();
	await expect(tall).toBeVisible();

	// Measurement settles after the first paint.
	await expect
		.poll(() =>
			tall.evaluate((node) =>
				[node, node.querySelector('.layout-block-body') as HTMLElement].every(
					(element) => element.scrollHeight <= element.clientHeight
				)
			)
		)
		.toBe(true);
	const tallHeight = await tall.evaluate((node) => node.getBoundingClientRect().height);
	expect(tallHeight).toBeGreaterThan(140);

	await short.scrollIntoViewIfNeeded();
	const shortRowHeight = await short.evaluate(
		(node) => (node.closest('[data-virtual-index]') as HTMLElement).getBoundingClientRect().height
	);
	expect(shortRowHeight).toBeLessThan(140);

	// Rows never overlap once measured.
	const rects = await panel
		.locator('[data-virtual-index]')
		.evaluateAll((rows) =>
			rows
				.map((row) => row.getBoundingClientRect())
				.sort((a, b) => a.top - b.top)
				.map((rect) => ({ top: rect.top, bottom: rect.bottom }))
		);
	for (let index = 1; index < rects.length; index += 1) {
		expect(rects[index]!.top).toBeGreaterThanOrEqual(rects[index - 1]!.bottom - 0.5);
	}
});

test('layout-blocks colors the active block ring by block type, like upstream', async ({ page }) => {
	await page.goto('/layout-blocks');
	await page.waitForLoadState('networkidle');
	const panel = page.getByTestId('sample-panel');

	const heading = panel.locator('[data-block-id="sample-heading"]');
	await heading.click();
	await expect(heading).toHaveAttribute('data-active', 'true');
	await expect(heading).toHaveCSS('border-top-color', 'rgba(139, 92, 246, 0.6)');

	const table = panel.locator('[data-block-id="sample-table"]');
	await table.click();
	await expect(table).toHaveCSS('border-top-color', 'rgba(245, 158, 11, 0.6)');
});

test('a controlled panel whose parent keeps its block reports a new block once, like upstream', async ({
	page
}) => {
	await page.goto('/layout-blocks');
	await page.waitForLoadState('networkidle');
	// Hover and focus before hydration are dropped on the dev server.
	await page.locator('[data-ready]').waitFor();
	const panel = page.getByTestId('pinned-panel');
	const authors = panel.locator('[data-block-id="sample-authors"]');
	await expect(authors).toBeVisible();

	await authors.hover();
	await authors.focus();
	await authors.click();
	await panel.locator('[data-block-id="sample-header"]').hover();
	await authors.hover();
	await expect(page.getByTestId('pinned-reports')).toHaveText('Reports: 3');
	await expect(panel.locator('[data-active="true"]')).toHaveAttribute('data-block-id', 'sample-heading');
});

test.describe('layout-blocks on the PDF page', () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 900 });
		await page.goto('/layout-blocks');
		await page.waitForLoadState('networkidle');
		// Hover before hydration is dropped on the dev server.
		await page.locator('[data-ready]').waitFor();
		await page.getByTestId('pdf-block').evaluate((node) => node.scrollIntoView({ block: 'start' }));
	});

	/** Top of an element relative to the top of a scroll viewport, in px. */
	async function topInViewport(
		element: import('@playwright/test').Locator,
		viewport: import('@playwright/test').Locator
	): Promise<{ offset: number; height: number }> {
		const [box, view] = await Promise.all([element.boundingBox(), viewport.boundingBox()]);
		if (!box || !view) throw new Error('missing layout');
		return { offset: box.y - view.y, height: view.height };
	}

	test('outlines every block on its page in its type color, the focused one stronger', async ({
		page
	}) => {
		const block = page.getByTestId('pdf-block');
		const title = block.locator('[data-testid="ocr-block-overlay"][data-block-id="p1-title"]');
		await expect(title).toBeVisible();
		await expect(
			block.locator('[data-page-number="1"] [data-testid="ocr-block-overlay"]')
		).toHaveCount(9);

		// Upstream BLOCK_STYLES: mutedOverlay border-violet-500/35, overlay border-violet-500/70.
		await expect(title).toHaveCSS('border-top-color', 'rgba(139, 92, 246, 0.35)');
		const header = block.locator('[data-testid="ocr-block-overlay"][data-block-id="p1-header"]');
		await expect(header).toHaveAttribute('data-active', 'true');
		await expect(header).toHaveCSS('border-top-color', 'rgba(6, 182, 212, 0.7)');
		await expect(header).toHaveCSS('background-color', 'rgba(6, 182, 212, 0.1)');

		// The outline covers the block's text on the rendered page.
		const page1 = block.locator('[data-page-number="1"]');
		const [titleBox, pageBox] = await Promise.all([title.boundingBox(), page1.boundingBox()]);
		expect(titleBox!.x - pageBox!.x).toBeCloseTo((144 / 1275) * pageBox!.width, 0);
		expect(titleBox!.y - pageBox!.y).toBeCloseTo((148 / 1650) * pageBox!.height, 0);
	});

	test('hovering a block in the list highlights its box and scrolls the PDF to it', async ({
		page
	}) => {
		const block = page.getByTestId('pdf-block');
		const pdfViewport = block.getByTestId('pdf-viewport');
		const list = block.getByTestId('layout-blocks');
		await expect(
			block.locator('[data-testid="ocr-block-overlay"][data-block-id="p1-title"]')
		).toBeVisible();

		// Bring the row into the list's window, then hover it.
		await list.getByTestId('virtual-viewport').evaluate((node) => {
			node.scrollTop = node.scrollHeight / 2;
		});
		const row = list.locator('[data-testid="layout-block"][data-block-id="p2-figure"]');
		await row.scrollIntoViewIfNeeded();
		await row.hover();

		await expect(page.getByTestId('pdf-focused-block')).toHaveText('Focused block: p2-figure');
		const figure = block.locator('[data-testid="ocr-block-overlay"][data-block-id="p2-figure"]');
		await expect(figure).toHaveAttribute('data-active', 'true');
		await expect(figure).toHaveCSS('border-top-color', 'rgba(244, 63, 94, 0.7)');
		// Upstream scrollToPageArea: the box top lands 25% down the viewport.
		await expect
			.poll(async () => {
				const { offset, height } = await topInViewport(figure, pdfViewport);
				return Math.abs(offset - height * 0.25);
			})
			.toBeLessThan(4);
	});

	test('hovering or clicking a box on the page focuses its block and scrolls the list to it', async ({
		page
	}) => {
		const block = page.getByTestId('pdf-block');
		const pdfViewport = block.getByTestId('pdf-viewport');
		const listViewport = block.getByTestId('layout-blocks').getByTestId('virtual-viewport');
		await expect(
			block.locator('[data-testid="ocr-block-overlay"][data-block-id="p1-title"]')
		).toBeVisible();

		await pdfViewport.evaluate((node) => {
			node.scrollTop = node.scrollHeight;
		});
		const table = block.locator('[data-testid="ocr-block-overlay"][data-block-id="p3-table"]');
		await expect(table).toBeVisible();
		await table.hover();
		await expect(page.getByTestId('pdf-focused-block')).toHaveText('Focused block: p3-table');
		await expect(table).toHaveAttribute('data-active', 'true');

		// The list scrolled the row (far below its first screen) into view.
		const row = block.locator('[data-testid="layout-block"][data-block-id="p3-table"]');
		await expect(row).toHaveAttribute('data-active', 'true');
		await expect
			.poll(async () => {
				const { offset, height } = await topInViewport(row, listViewport);
				const rowHeight = (await row.boundingBox())!.height;
				return offset >= -1 && offset + rowHeight <= height + 1;
			})
			.toBe(true);

		const paragraph = block.locator(
			'[data-testid="ocr-block-overlay"][data-block-id="p3-paragraph"]'
		);
		await paragraph.click();
		await expect(page.getByTestId('pdf-focused-block')).toHaveText(
			'Focused block: p3-paragraph'
		);
		await expect(
			block.getByRole('button', { name: 'Paragraph block, page 3' })
		).toHaveAttribute('aria-pressed', 'true');
		await expect(
			block.locator('[data-testid="layout-block"][data-block-id="p3-paragraph"]')
		).toHaveAttribute('data-active', 'true');
	});
});

test.describe('layout-blocks docs', () => {
	test('lists every port-only export under Differences from upstream', async ({ page }) => {
		await page.goto('/layout-blocks');
		const differences = page.getByRole('region', { name: 'Differences from upstream' });
		for (const name of [
			'DEFAULT_LAYOUT_BLOCKS_HEIGHT',
			'DEFAULT_LAYOUT_BLOCKS_OVERSCAN',
			'estimateOcrBlockRowHeight',
			'OCR_BLOCK_TYPE_LABELS',
			'renderBlockMarkdown',
			'default export',
			'getOcrBlockOverlayColors',
			'OCR_BLOCK_TYPE_RGB',
			'blocksForPage',
			'pageAreaScrollTarget',
			'revealScrollTop',
			'estimateRowTop'
		]) {
			await expect(differences).toContainText(name);
		}
	});
});
