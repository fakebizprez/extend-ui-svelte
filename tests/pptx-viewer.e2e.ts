// MIT License — Svelte 5 port of Extend UI pptx-viewer. Upstream: extend-hq/ui (MIT).
// PPTX viewer: renders the fixture decks through the docs preview page at
// src/routes/pptx-viewer with real canvas rendering in the browser. The
// 12-slide deck (tests/fixtures/generate-pptx-deck.mjs) gives each slide a band
// in its own color, so a canvas shows which slide it drew.
import { expect, test, type Locator, type Page } from '@playwright/test';

/** Band colors of the 12-slide deck, by 1-based slide number (from its generator). */
const DECK_BAND = {
	1: 'DC2626',
	2: 'F59E0B',
	3: '16A34A',
	5: '9333EA',
	6: 'DB2777',
	9: 'EA580C',
	12: '14B8A6'
} as const;

/** The first viewer on the page, which the example picker drives. */
function mainViewer(page: Page): Locator {
	return page.getByTestId('pptx-viewer').first();
}

async function openDeck(page: Page): Promise<Locator> {
	await page.goto('/pptx-viewer');
	const viewer = mainViewer(page);
	await expect(viewer.getByTestId('slide-count')).toHaveText('2');
	await page.getByRole('button', { name: 'Twelve-slide deck' }).click();
	await expect(viewer.getByTestId('slide-count')).toHaveText('12');
	return viewer;
}

/** Pixels of a canvas within a small distance of a hex color. */
function colorPixels(el: Element, hex: string): number {
	const canvas = el as HTMLCanvasElement;
	const context = canvas.getContext('2d');
	if (!context || canvas.width === 0) return 0;
	const [r0, g0, b0] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
	const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
	let count = 0;
	for (let i = 0; i < data.length; i += 4) {
		if (
			Math.abs(data[i] - r0) < 24 &&
			Math.abs(data[i + 1] - g0) < 24 &&
			Math.abs(data[i + 2] - b0) < 24
		) {
			count += 1;
		}
	}
	return count;
}

/** The drawn canvas of a 1-based slide in a viewer's slide list. */
function slideCanvas(viewer: Locator, slide: number): Locator {
	return viewer.locator(`[data-testid="pptx-viewport"] canvas[data-slide-index="${slide - 1}"][data-rendered="true"]`);
}

async function expectSlideShowsBand(viewer: Locator, slide: keyof typeof DECK_BAND): Promise<void> {
	const canvas = slideCanvas(viewer, slide);
	await expect(canvas).toHaveCount(1);
	await expect.poll(() => canvas.evaluate(colorPixels, DECK_BAND[slide])).toBeGreaterThan(2000);
}

/** How much of a slide's figure is inside the viewport, from 0 to 1. */
async function visibleFraction(viewer: Locator, slide: number): Promise<number> {
	const figure = viewer.getByRole('figure', { name: new RegExp(`^Slide ${slide} of `) });
	const [box, viewport] = await Promise.all([
		figure.boundingBox(),
		viewer.getByTestId('pptx-viewport').boundingBox()
	]);
	if (!box || !viewport) return 0;
	const top = Math.max(box.y, viewport.y);
	const bottom = Math.min(box.y + box.height, viewport.y + viewport.height);
	return Math.max(0, bottom - top) / box.height;
}

/** Whether a thumbnail lies fully inside the sidebar's scroll pane. */
async function insidePane(list: Locator, option: Locator): Promise<boolean> {
	const [box, pane] = await Promise.all([option.boundingBox(), list.boundingBox()]);
	if (!box || !pane) return false;
	return box.y >= pane.y - 0.5 && box.y + box.height <= pane.y + pane.height + 0.5;
}

/**
 * Pixel census of a canvas: `ink` counts dark pixels (rendered text), `accent`
 * counts pixels near the fixture's accent blue (#2563EB, slide 1's shape).
 * A blank or background-only canvas scores zero on both.
 */
function canvasCensus(el: Element): { ink: number; accent: number } {
	const canvas = el as HTMLCanvasElement;
	const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
	let ink = 0;
	let accent = 0;
	for (let i = 0; i < data.length; i += 4) {
		const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
		if (a < 128) continue;
		if (r < 90 && g < 90 && b < 90) ink += 1;
		if (Math.abs(r - 0x25) < 40 && Math.abs(g - 0x63) < 40 && Math.abs(b - 0xeb) < 40) accent += 1;
	}
	return { ink, accent };
}

/** The census applied to a fresh blank canvas, proving it detects "nothing drawn". */
function blankCensus(): { ink: number; accent: number } {
	const blank = document.createElement('canvas');
	blank.width = 960;
	blank.height = 540;
	const context = blank.getContext('2d')!;
	context.fillStyle = '#ffffff';
	context.fillRect(0, 0, blank.width, blank.height);
	const data = context.getImageData(0, 0, blank.width, blank.height).data;
	let ink = 0;
	for (let i = 0; i < data.length; i += 4) if (data[i] < 90) ink += 1;
	return { ink, accent: 0 };
}

test('pptx viewer renders the fixture slide count', async ({ page }) => {
	await page.goto('/pptx-viewer');

	await expect(mainViewer(page).getByTestId('slide-count')).toHaveText('2');
});

test('pptx viewer renders one canvas per slide', async ({ page }) => {
	await page.goto('/pptx-viewer');

	const canvases = mainViewer(page).getByTestId('slide-canvas');
	await expect(canvases).toHaveCount(2);

	const size = await canvases.first().evaluate((el) => {
		const c = el as HTMLCanvasElement;
		return { width: c.width, height: c.height };
	});
	expect(size.width).toBeGreaterThan(0);
	expect(size.height).toBeGreaterThan(0);

	// Real slide content, not just a sized canvas: both slides carry title text,
	// and slide 1 carries the accent-blue "Fixture deck" shape.
	expect(await page.evaluate(blankCensus)).toEqual({ ink: 0, accent: 0 });
	await expect.poll(async () => (await canvases.nth(0).evaluate(canvasCensus)).ink).toBeGreaterThan(200);
	await expect.poll(async () => (await canvases.nth(0).evaluate(canvasCensus)).accent).toBeGreaterThan(5000);
	await expect.poll(async () => (await canvases.nth(1).evaluate(canvasCensus)).ink).toBeGreaterThan(200);
	expect((await canvases.nth(1).evaluate(canvasCensus)).accent).toBe(0);
});

test('pptx viewer has no theme toggle of its own; the page toggles it from outside', async ({
	page
}) => {
	await page.goto('/pptx-viewer');
	const viewer = mainViewer(page);
	await expect(viewer.getByTestId('slide-count')).toHaveText('2');

	await expect(viewer.getByRole('switch')).toHaveCount(0);
	await expect(viewer.getByRole('button', { name: /dark/i })).toHaveCount(0);

	await page.getByLabel('Dark mode').check();
	await expect(viewer).toHaveAttribute('data-dark', 'true');
});

test('pptx viewer docs page lists the differences from upstream', async ({ page }) => {
	await page.goto('/pptx-viewer');

	const differences = page.getByRole('region', { name: 'Differences from upstream' });
	await expect(differences).toContainText('PptxViewerPreview');
	await expect(differences).toContainText('initialSlide');
});

test('pptx viewer steps through slides and jumps to a typed slide number', async ({ page }) => {
	const viewer = await openDeck(page);
	const indicator = viewer.getByTestId('pptx-slide-indicator');
	await expect(indicator).toHaveText(/Slide\s*1\s*of 12/);
	await expectSlideShowsBand(viewer, 1);
	// Only the slides near the viewport are drawn.
	expect(await viewer.getByTestId('slide-canvas').count()).toBeLessThan(12);

	await viewer.getByRole('button', { name: 'Next slide' }).click();
	await expect(indicator).toHaveText(/Slide\s*2\s*of 12/);
	await expectSlideShowsBand(viewer, 2);
	await expect.poll(() => visibleFraction(viewer, 2)).toBeGreaterThan(0.5);

	await viewer.getByRole('button', { name: 'Current slide 2. Edit slide number' }).click();
	const input = viewer.getByRole('textbox', { name: 'Slide number' });
	await expect(input).toBeFocused();
	await input.fill('9');
	await input.press('Enter');
	await expect(indicator).toHaveText(/Slide\s*9\s*of 12/);
	await expectSlideShowsBand(viewer, 9);
	await expect.poll(() => visibleFraction(viewer, 9)).toBeGreaterThan(0.5);
	await expect(slideCanvas(viewer, 1)).toHaveCount(0);

	await viewer.getByRole('button', { name: 'Previous slide' }).click();
	await expect(indicator).toHaveText(/Slide\s*8\s*of 12/);
});

test('pptx viewer follows the slide scrolled into view', async ({ page }) => {
	const viewer = await openDeck(page);
	const viewport = viewer.getByTestId('pptx-viewport');

	await viewport.evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }));
	await expect(viewer.getByTestId('pptx-slide-indicator')).toHaveText(/Slide\s*12\s*of 12/);
	await expectSlideShowsBand(viewer, 12);
});

test('pptx viewer zooms with the buttons and the zoom menu, redrawing sharper', async ({ page }) => {
	const viewer = await openDeck(page);
	const label = viewer.getByTestId('pptx-zoom-label');
	const firstSlide = viewer.getByRole('figure', { name: 'Slide 1 of 12' });
	await expect(label).toHaveText('100%');
	await expect(firstSlide).toHaveCSS('width', '960px');

	await viewer.getByRole('button', { name: 'Zoom in' }).click();
	await expect(label).toHaveText('125%');
	await expect(firstSlide).toHaveCSS('width', '1200px');
	// The new size is drawn at its own resolution, then swapped in.
	await expect
		.poll(() => slideCanvas(viewer, 1).evaluate((el) => (el as HTMLCanvasElement).width))
		.toBeGreaterThanOrEqual(1200);
	await expectSlideShowsBand(viewer, 1);

	await viewer.getByRole('combobox', { name: 'Zoom level' }).selectOption('50');
	await expect(label).toHaveText('50%');
	await expect(firstSlide).toHaveCSS('width', '480px');

	// Fit width fills the viewport's content box (16 px padding each side).
	await viewer.getByRole('combobox', { name: 'Zoom level' }).selectOption('fit-width');
	const viewport = viewer.getByTestId('pptx-viewport');
	const contentWidth = await viewport.evaluate((el) => el.clientWidth - 32);
	await expect
		.poll(async () => Math.round((await firstSlide.boundingBox())?.width ?? 0))
		.toBe(Math.round(contentWidth));
	await expect(label).toHaveText(`${Math.round((contentWidth / 960) * 100)}%`);
});

test('pptx viewer keeps the current slide in place when zooming', async ({ page }) => {
	const viewer = await openDeck(page);
	await viewer.getByRole('button', { name: 'Current slide 1. Edit slide number' }).click();
	const input = viewer.getByRole('textbox', { name: 'Slide number' });
	await input.fill('6');
	await input.press('Enter');
	const indicator = viewer.getByTestId('pptx-slide-indicator');
	await expect(indicator).toHaveText(/Slide\s*6\s*of 12/);
	await expect.poll(() => visibleFraction(viewer, 6)).toBeGreaterThan(0.5);

	await viewer.getByRole('combobox', { name: 'Zoom level' }).selectOption('50');
	await expect(viewer.getByTestId('pptx-zoom-label')).toHaveText('50%');
	await expect(indicator).toHaveText(/Slide\s*6\s*of 12/);
	await expect.poll(() => visibleFraction(viewer, 6)).toBe(1);
	await expectSlideShowsBand(viewer, 6);
});

test('pptx viewer thumbnail sidebar shows every slide and jumps to the one picked', async ({
	page
}) => {
	const viewer = await openDeck(page);
	const toggle = viewer.getByRole('button', { name: 'Toggle thumbnails' });
	await expect(toggle).toHaveAttribute('aria-pressed', 'false');
	await expect(viewer.getByRole('listbox', { name: 'PowerPoint slides' })).toHaveCount(0);

	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-pressed', 'true');
	const list = viewer.getByRole('listbox', { name: 'PowerPoint slides' });
	await expect(list).toBeVisible();
	const third = list.getByRole('option', { name: 'Slide 3', exact: true });
	await expect(third).toHaveAttribute('data-status', 'ready');
	// The thumbnail is a real drawing of slide 3: its green band.
	await expect
		.poll(() => third.locator('canvas').evaluate(colorPixels, DECK_BAND[3]))
		.toBeGreaterThan(200);
	await expect(list.getByRole('option', { name: 'Slide 1', exact: true })).toHaveAttribute(
		'aria-selected',
		'true'
	);

	await third.click();
	const indicator = viewer.getByTestId('pptx-slide-indicator');
	await expect(indicator).toHaveText(/Slide\s*3\s*of 12/);
	await expectSlideShowsBand(viewer, 3);
	await expect.poll(() => visibleFraction(viewer, 3)).toBeGreaterThan(0.5);
	await expect(third).toHaveAttribute('aria-selected', 'true');
	await expect(list).toBeFocused();

	// Keyboard: End goes to the last slide and its thumbnail scrolls into view.
	await page.keyboard.press('End');
	await expect(indicator).toHaveText(/Slide\s*12\s*of 12/);
	const last = list.getByRole('option', { name: 'Slide 12', exact: true });
	await expect(last).toHaveAttribute('aria-selected', 'true');
	await expect.poll(() => insidePane(list, last)).toBe(true);
	await expectSlideShowsBand(viewer, 12);

	await page.keyboard.press('ArrowUp');
	await expect(indicator).toHaveText(/Slide\s*11\s*of 12/);
	await page.keyboard.press('Home');
	await expect(indicator).toHaveText(/Slide\s*1\s*of 12/);

	// Closed, it slides out of view and leaves the tab order.
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-pressed', 'false');
	await expect(viewer.locator('[data-document-thumbnail-sidebar]')).toHaveAttribute(
		'data-sidebar-open',
		'false'
	);
	await expect(viewer.getByTestId('pptx-thumbnails')).toHaveAttribute('inert', '');
});

test('pptx viewer opens at initialSlide with the sidebar open and a fit zoom', async ({ page }) => {
	await page.goto('/pptx-viewer');
	const example = page.getByTestId('navigation-example');
	const viewer = example.getByTestId('pptx-viewer');
	await expect(viewer.getByTestId('slide-count')).toHaveText('12');

	await expect(viewer.getByTestId('pptx-slide-indicator')).toHaveText(/Slide\s*5\s*of 12/);
	await expect(viewer.getByRole('combobox', { name: 'Zoom level' })).toHaveValue('fit-page');
	await expectSlideShowsBand(viewer, 5);
	// Fit page: the whole slide fits in the viewport.
	await expect.poll(() => visibleFraction(viewer, 5)).toBe(1);
	const list = viewer.getByRole('listbox', { name: 'PowerPoint slides' });
	const fifth = list.getByRole('option', { name: 'Slide 5', exact: true });
	await expect(fifth).toHaveAttribute('aria-selected', 'true');
	await expect.poll(() => insidePane(list, fifth)).toBe(true);
	await expect(list.getByRole('option', { selected: true })).toHaveCount(1);
});
