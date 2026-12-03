// MIT License — Svelte 5 port of Extend UI color-picker. Upstream: extend-hq/ui (MIT).
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
	await page.goto('/color-picker');
	// Input before hydration is dropped on the dev server.
	await page.waitForLoadState('networkidle');
	await page.locator('[data-ready]').waitFor();
});

test('color picker page shows the input, swatch, alpha, panel, and disabled variants', async ({
	page
}) => {
	await expect(page.getByLabel('Brand color value')).toHaveValue('2563EB');
	await expect(page.getByRole('button', { name: 'Highlight color' })).toBeVisible();
	await expect(page.getByLabel('Overlay color value')).toBeVisible();
	await expect(page.getByLabel('Overlay color value').locator('xpath=..').getByLabel('Opacity')).toBeVisible();
	await expect(page.getByRole('slider', { name: 'Hue' }).first()).toBeVisible();
	await expect(page.getByRole('button', { name: 'Disabled color' })).toBeDisabled();
});

test('dragging on the opacity value scrubs it, and a click selects the whole field', async ({
	page
}) => {
	const opacity = page.getByLabel('Overlay color value').locator('xpath=..').getByLabel('Opacity');
	const before = Number(await opacity.inputValue());
	await opacity.scrollIntoViewIfNeeded();
	const box = (await opacity.boundingBox())!;
	const y = box.y + box.height / 2;

	await page.mouse.move(box.x + 4, y);
	await page.mouse.down();
	await page.mouse.move(box.x - 36, y, { steps: 5 });
	await page.mouse.up();
	await expect(opacity).toHaveValue(String(before - 20));
	await expect(opacity).not.toBeFocused();

	await opacity.click();
	await expect(opacity).toBeFocused();
	const selection = await opacity.evaluate((input: HTMLInputElement) => [
		input.selectionStart,
		input.selectionEnd
	]);
	expect(selection).toEqual([0, String(before - 20).length]);
});

test('typing a color and pressing Enter reports it to the parent', async ({ page }) => {
	const field = page.getByLabel('Brand color value');
	await field.fill('#10b981');
	await field.press('Enter');

	await expect(page.getByTestId('brand-value')).toHaveText('Brand: #10B981');
	await expect(field).toHaveValue('10B981');
});

test('the swatch trigger opens the panel and Escape closes it', async ({ page }) => {
	const trigger = page.getByRole('button', { name: 'Highlight color' });
	await trigger.click();
	const dialog = page.getByRole('dialog', { name: 'Highlight color panel' });
	await expect(dialog).toBeVisible();

	await dialog.getByLabel('Color format').selectOption('rgb');
	await expect(dialog.getByLabel('Color value')).toHaveValue('245 158 11');

	// Like upstream, Escape inside a text field only reverts its draft; from
	// the rest of the panel it closes the panel.
	await dialog.getByLabel('Color format').press('Escape');
	await expect(dialog).toBeHidden();
});

test('the inline panel steps hue with the keyboard', async ({ page }) => {
	const panel = page.getByTestId('panel-demo');
	const before = await page.getByTestId('panel-value').textContent();

	const hue = panel.getByRole('slider', { name: 'Hue' });
	await hue.focus();
	await page.keyboard.press('ArrowDown');
	await expect(page.getByTestId('panel-value')).not.toHaveText(before ?? '');
	await expect(page.getByTestId('panel-value')).toHaveText(/^Fill: #[0-9A-F]{6}$/);
});

test('color picker dark mode follows the parent toggle outside the component', async ({ page }) => {
	const demos = page.getByTestId('color-picker-demos');
	await expect(demos.locator('.dark')).toHaveCount(0);

	await page.getByLabel('Dark mode').check();
	// One themed root per picker: input, swatch, alpha, toolbar swatch, panel, disabled swatch,
	// disabled panel. Open popups and tooltips are portaled to the body.
	await expect(demos.locator('.dark')).toHaveCount(7);

	await page.getByLabel('Dark mode').uncheck();
	await expect(demos.locator('.dark')).toHaveCount(0);
});

test('swatch triggers are upstream icon-sm buttons that show the current color', async ({ page }) => {
	for (const [name, rgb] of [
		['Highlight color', 'rgb(245, 158, 11)'],
		['Disabled color', 'rgb(107, 114, 128)']
	] as const) {
		const trigger = page.getByRole('button', { name });
		// Upstream Button size="icon-sm": size-8, sm:size-7 (28px at this viewport).
		const box = await trigger.boundingBox();
		expect(box!.width).toBeGreaterThanOrEqual(28);
		expect(box!.height).toBeGreaterThanOrEqual(28);
		await expect(trigger).toHaveCSS('border-top-style', 'solid');

		// The 16px swatch inside is visible and filled with the current color.
		const swatch = trigger.locator('[data-slot="color-picker-swatch"]');
		const swatchBox = await swatch.boundingBox();
		expect(Math.round(swatchBox!.width)).toBe(16);
		expect(Math.round(swatchBox!.height)).toBe(16);
		await expect(swatch.locator('[data-slot="color-picker-swatch-fill"]')).toHaveCSS(
			'background-color',
			rgb
		);
	}
});

test('the eyedropper is an upstream outline icon button with a pipette icon', async ({ page }) => {
	const eyedropper = page.getByTestId('panel-demo').getByRole('button', {
		name: 'Pick color from screen'
	});
	// Chromium supports the EyeDropper API, so the button renders here.
	const box = await eyedropper.boundingBox();
	expect(Math.round(box!.width)).toBe(32);
	expect(Math.round(box!.height)).toBe(32);
	await expect(eyedropper.locator('svg')).toHaveCount(1);
	await expect(eyedropper).toHaveText('');
});

test('at phone width the panel wraps its fields under the plane and every picker fits', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.reload();
	await page.locator('[data-ready]').waitFor();
	const viewportWidth = 390;

	const panel = page.getByTestId('panel-demo');
	const plane = await panel.getByRole('button', { name: 'Chroma and lightness' }).boundingBox();
	const hex = await panel.getByLabel('Color value').boundingBox();
	expect(hex!.y).toBeGreaterThan(plane!.y + plane!.height);

	for (const label of ['Brand color value', 'Overlay color value', 'Color value']) {
		const box = await page.getByLabel(label, { exact: true }).first().boundingBox();
		expect(box!.x + box!.width).toBeLessThanOrEqual(viewportWidth);
	}
	const opacity = await page.getByLabel('Overlay color value').locator('xpath=..').getByLabel('Opacity').boundingBox();
	expect(opacity!.x + opacity!.width).toBeLessThanOrEqual(viewportWidth);

	// At desktop width the panel stays on one row like upstream.
	await page.setViewportSize({ width: 1280, height: 900 });
	const widePlane = await panel.getByRole('button', { name: 'Chroma and lightness' }).boundingBox();
	const wideHex = await panel.getByLabel('Color value').boundingBox();
	expect(wideHex!.y).toBeLessThan(widePlane!.y + widePlane!.height);
});

test('the picker panel behaves like a popover: focus in, Escape, focus back', async ({ page }) => {
	const trigger = page.getByRole('button', { name: 'Highlight color' });
	await expect(trigger).toHaveAttribute('aria-expanded', 'false');

	await trigger.click();
	const dialog = page.getByRole('dialog', { name: 'Highlight color panel' });
	await expect(trigger).toHaveAttribute('aria-expanded', 'true');
	await expect(trigger).toHaveAttribute('aria-controls', (await dialog.getAttribute('id'))!);
	await expect(dialog.getByRole('button', { name: 'Chroma and lightness' })).toBeFocused();

	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(trigger).toHaveAttribute('aria-expanded', 'false');
	await expect(trigger).toBeFocused();
});

test('a click outside closes the picker panel and preserves the outside focus', async ({ page }) => {
	const trigger = page.getByRole('button', { name: 'Brand color', exact: true });
	await trigger.click();
	const dialog = page.getByRole('dialog', { name: 'Brand color panel' });
	await expect(dialog).toBeVisible();

	// A press inside the panel keeps it open.
	await dialog.getByRole('slider', { name: 'Hue' }).click();
	await expect(dialog).toBeVisible();

	await page.getByRole('heading', { name: 'Color Picker' }).click();
	await expect(dialog).toBeHidden();
	await expect(page.getByRole('main')).toBeFocused();
});

test('a disabled panel locks only the channel and opacity fields, like upstream', async ({ page }) => {
	const panel = page.getByTestId('disabled-panel-demo');
	for (const name of ['Red', 'HSL hue', 'OKLCH lightness']) {
		await expect(panel.getByRole('textbox', { name, exact: true })).toBeDisabled();
	}
	await expect(panel.getByRole('textbox', { name: 'Opacity' })).toBeDisabled();

	await expect(panel.getByRole('button', { name: 'Chroma and lightness' })).toBeEnabled();
	await expect(panel.getByRole('slider', { name: 'Hue' })).toBeEnabled();
	await expect(panel.getByRole('slider', { name: 'Opacity' })).toBeEnabled();
	await expect(panel.getByRole('textbox', { name: 'Color value' })).toBeEnabled();
	await expect(panel.getByLabel('Color format')).toBeEnabled();
});

test('the panel opacity field is labelled "Opacity", like upstream', async ({ page }) => {
	await page.getByRole('button', { name: 'Overlay color', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Overlay color panel' });
	await expect(dialog.getByRole('textbox', { name: 'Opacity', exact: true })).toHaveValue('50');
});

test('copying a fully selected value field copies the CSS color, like upstream', async ({ page }) => {
	const panel = page.getByTestId('panel-demo');
	await panel.getByLabel('Color format').selectOption('rgb');
	const field = panel.getByLabel('Color value');
	await expect(field).toHaveValue('239 68 68');

	await field.focus();
	const copied = await field.evaluate((input: HTMLInputElement) => {
		let text = '';
		document.addEventListener('copy', (event) => (text = event.clipboardData!.getData('text/plain')), {
			once: true
		});
		input.setSelectionRange(0, input.value.length);
		document.execCommand('copy');
		return text;
	});
	expect(copied).toBe('rgb(239, 68, 68)');
});

// Upstream's PopoverContent: portaled to document.body, side bottom,
// sideOffset 8, align end on a swatch and start on the input field, with Base
// UI's collision avoidance (flip, then shift) inside a 5px padding.
test.describe('floating popover', () => {
	async function positionerOf(dialog: import('@playwright/test').Locator) {
		return dialog.locator('xpath=..');
	}

	test('the input panel floats in a portal 8px under the field, aligned to its start', async ({
		page
	}) => {
		// Tall enough for the panel to fit below the field (the default 720px flips it up).
		await page.setViewportSize({ width: 1280, height: 1000 });
		const field = page.getByLabel('Brand color value').locator('xpath=..');
		await page.getByRole('button', { name: 'Brand color', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Brand color panel' });
		await expect(dialog).toBeVisible();

		expect(await dialog.evaluate((el) => el.parentElement?.parentElement === document.body)).toBe(true);
		const positioner = await positionerOf(dialog);
		await expect(positioner).toHaveAttribute('data-side', 'bottom');
		await expect(positioner).toHaveAttribute('data-align', 'start');
		await expect(positioner).toHaveCSS('position', 'fixed');

		const anchor = (await field.boundingBox())!;
		const popup = (await dialog.boundingBox())!;
		expect(Math.abs(popup.x - anchor.x)).toBeLessThanOrEqual(1);
		expect(Math.abs(popup.y - (anchor.y + anchor.height + 8))).toBeLessThanOrEqual(1);
		// Upstream popup chrome: rounded-lg border, bg-popover, and the 14px viewport padding.
		await expect(dialog).toHaveCSS('border-top-style', 'solid');
		await expect(dialog.locator('[data-slot="popover-viewport"]')).toHaveCSS('padding-top', '14px');
	});

	test('a swatch panel aligns its end with the swatch, 8px below it', async ({ page }) => {
		const trigger = page.getByRole('button', { name: 'Text color', exact: true });
		await trigger.click();
		const dialog = page.getByRole('dialog', { name: 'Text color panel' });
		await expect(dialog).toBeVisible();
		await expect(await positionerOf(dialog)).toHaveAttribute('data-align', 'end');

		const anchor = (await trigger.boundingBox())!;
		const popup = (await dialog.boundingBox())!;
		expect(Math.abs(popup.x + popup.width - (anchor.x + anchor.width))).toBeLessThanOrEqual(1);
		expect(Math.abs(popup.y - (anchor.y + anchor.height + 8))).toBeLessThanOrEqual(1);
	});

	test('the panel flips above its trigger near the bottom of the window', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 600 });
		const trigger = page.getByRole('button', { name: 'Text color', exact: true });
		// Scroll so the toolbar sits just above the bottom edge.
		await trigger.evaluate((el) => {
			const box = el.getBoundingClientRect();
			window.scrollBy(0, box.bottom - window.innerHeight + 16);
		});
		const before = (await trigger.boundingBox())!;
		expect(before.y + before.height).toBeGreaterThan(500);

		await trigger.click();
		const dialog = page.getByRole('dialog', { name: 'Text color panel' });
		await expect(dialog).toBeVisible();
		await expect(await positionerOf(dialog)).toHaveAttribute('data-side', 'top');
		const anchor = (await trigger.boundingBox())!;
		const popup = (await dialog.boundingBox())!;
		expect(Math.abs(popup.y + popup.height - (anchor.y - 8))).toBeLessThanOrEqual(1);
		expect(popup.y).toBeGreaterThanOrEqual(0);
	});

	test('the panel follows its trigger when the page scrolls', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 700 });
		const field = page.getByLabel('Brand color value').locator('xpath=..');
		await page.getByRole('button', { name: 'Brand color', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Brand color panel' });
		await expect(dialog).toBeVisible();

		await page.evaluate(() => window.scrollBy(0, 40));
		await expect
			.poll(async () => {
				const anchor = (await field.boundingBox())!;
				const popup = (await dialog.boundingBox())!;
				return Math.round(popup.y - (anchor.y + anchor.height));
			})
			.toBe(8);
		await expect(dialog).toBeVisible();
	});

	test('at phone width the panel stays inside the window and scrolls when taller', async ({
		page
	}) => {
		await page.setViewportSize({ width: 390, height: 640 });
		await page.reload();
		await page.locator('[data-ready]').waitFor();

		await page.getByRole('button', { name: 'Brand color', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Brand color panel' });
		await expect(dialog).toBeVisible();
		const popup = (await dialog.boundingBox())!;
		expect(popup.x).toBeGreaterThanOrEqual(5 - 0.5);
		expect(popup.x + popup.width).toBeLessThanOrEqual(390 - 5 + 0.5);
		expect(popup.y + popup.height).toBeLessThanOrEqual(640 + 0.5);
		// The viewport caps its height to the space left and scrolls the rest.
		const viewport = dialog.locator('[data-slot="popover-viewport"]');
		await expect(viewport).toHaveCSS('overflow-y', 'auto');
		const fits = await viewport.evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
		const scrolled = await viewport.evaluate((el) => {
			el.scrollTop = el.scrollHeight;
			return el.scrollTop > 0;
		});
		expect(fits || scrolled).toBe(true);
	});

	test('Tab order runs trigger, panel, then the control after the trigger, like Base UI', async ({
		page
	}) => {
		const trigger = page.getByRole('button', { name: 'Brand color', exact: true });
		await trigger.focus();
		await page.keyboard.press('Enter');
		const dialog = page.getByRole('dialog', { name: 'Brand color panel' });
		const plane = dialog.getByRole('button', { name: 'Chroma and lightness' });
		await expect(plane).toBeFocused();

		await page.keyboard.press('Shift+Tab');
		await expect(trigger).toBeFocused();
		await expect(dialog).toBeVisible();
		await page.keyboard.press('Tab');
		await expect(plane).toBeFocused();

		for (let presses = 0; presses < 40 && (await dialog.isVisible()); presses++) {
			await page.keyboard.press('Tab');
		}
		await expect(dialog).toBeHidden();
		await expect(page.getByLabel('Brand color value')).toBeFocused();
	});

	test('the panel takes the dark theme with the picker', async ({ page }) => {
		await page.getByRole('button', { name: 'Brand color', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Brand color panel' });
		const light = await dialog.evaluate((el) => getComputedStyle(el).backgroundColor);
		await page.keyboard.press('Escape');

		await page.getByLabel('Dark mode').check();
		await page.getByRole('button', { name: 'Brand color', exact: true }).click();
		await expect(await positionerOf(dialog)).toHaveClass(/(^|\s)dark(\s|$)/);
		const dark = await dialog.evaluate((el) => getComputedStyle(el).backgroundColor);
		expect(dark).not.toBe(light);
		// Text fields inherit the popup's text color, as upstream's preflight makes them.
		const popupColor = await dialog.evaluate((el) => getComputedStyle(el).color);
		for (const name of ['Color value', 'Red']) {
			await expect(dialog.getByRole('textbox', { name, exact: true })).toHaveCSS('color', popupColor);
		}
	});
});

test.describe('copy buttons and tooltips', () => {
	test.beforeEach(async ({ context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	});

	test('each channel row copies its format to the clipboard with "Copied" feedback', async ({
		page
	}) => {
		const panel = page.getByTestId('panel-demo');
		const [oklch, hsl, rgb] = await panel.getByRole('button', { name: 'Copy color' }).all();
		// Upstream outline icon-sm buttons, forced to 32px like `size-8!`.
		const box = (await rgb!.boundingBox())!;
		expect(Math.round(box.width)).toBe(32);
		expect(Math.round(box.height)).toBe(32);
		await expect(rgb!).toHaveCSS('border-top-style', 'solid');

		await rgb!.click();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('rgb(239, 68, 68)');
		await expect(rgb!.locator('svg.lucide-check')).toBeVisible();
		await expect(rgb!.locator('xpath=..').getByRole('status')).toHaveText('Copied');

		await hsl!.click();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^hsl\(0, 84\.\d+%, 60\.\d+%\)$/);
		await oklch!.click();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^oklch\([\d.]+% [\d.]+ [\d.]+\)$/);

		// The check and the status reset after 1.2 seconds.
		await expect(rgb!.locator('svg.lucide-copy')).toBeVisible({ timeout: 3000 });
		await expect(rgb!.locator('xpath=..').getByRole('status')).toHaveText('');
	});

	test('a copy button inside the floating panel copies with alpha', async ({ page }) => {
		await page.getByRole('button', { name: 'Overlay color', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Overlay color panel' });
		await dialog.getByRole('button', { name: 'Copy color' }).nth(2).click();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('rgba(17, 24, 39, 0.502)');
		await expect(dialog).toBeVisible();
	});

	test('tooltips open above the button after the hover delay and say "Copied" after a copy', async ({
		page
	}) => {
		const rgb = page.getByTestId('panel-demo').getByRole('button', { name: 'Copy color' }).nth(2);
		const tooltip = page.getByRole('tooltip');

		await rgb.hover();
		await expect(tooltip).toHaveText('Copy');
		const anchor = (await rgb.boundingBox())!;
		const popup = (await tooltip.boundingBox())!;
		expect(Math.abs(popup.y + popup.height - (anchor.y - 4))).toBeLessThanOrEqual(1);
		expect(Math.abs(popup.x + popup.width / 2 - (anchor.x + anchor.width / 2))).toBeLessThanOrEqual(1);

		// A click closes it, like Base UI's closeOnClick; hovering again shows "Copied".
		await rgb.click();
		await expect(tooltip).toBeHidden();
		await page.mouse.move(0, 0);
		await rgb.hover();
		await expect(tooltip).toHaveText('Copied');
		await expect(tooltip).toHaveText('Copy', { timeout: 3000 });
	});

	test('keyboard focus opens the eyedropper tooltip at once, without a title attribute', async ({
		page
	}) => {
		const panel = page.getByTestId('panel-demo');
		const eyedropper = panel.getByRole('button', { name: 'Pick color from screen' });
		await expect(eyedropper).not.toHaveAttribute('title');

		await panel.getByRole('slider', { name: 'Hue' }).focus();
		await page.keyboard.press('Tab');
		await expect(eyedropper).toBeFocused();
		await expect(page.getByRole('tooltip')).toHaveText('Pick color from screen');
		// The first row's copy button follows its three channel fields.
		await panel.getByLabel('OKLCH hue').focus();
		await expect(page.getByRole('tooltip')).toBeHidden();
		await page.keyboard.press('Tab');
		await expect(panel.getByRole('button', { name: 'Copy color' }).first()).toBeFocused();
		await expect(page.getByRole('tooltip')).toHaveText('Copy');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('tooltip')).toBeHidden();
	});
});
