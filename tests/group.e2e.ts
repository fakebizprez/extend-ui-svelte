// MIT License — Svelte 5 port of Extend UI group. Upstream: extend-hq/ui (MIT).
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
	await page.goto('/group');
	// Clicks before hydration are dropped on the dev server.
	await page.waitForLoadState('networkidle');
	await page.locator('[data-ready]').waitFor();
});

test('group page shows horizontal, vertical, text, and nested groups', async ({ page }) => {
	const horizontal = page.getByRole('group', { name: 'Clipboard actions' });
	await expect(horizontal).toHaveAttribute('data-slot', 'group');
	await expect(horizontal.getByRole('button')).toHaveCount(3);
	await expect(horizontal.getByRole('separator')).toHaveCount(2);

	await expect(page.getByRole('group', { name: 'Vertical actions' })).toHaveAttribute(
		'data-orientation',
		'vertical'
	);
	const amount = page.getByRole('group', { name: 'Amount' });
	await expect(amount.locator('[data-slot="group-text"]')).toHaveText(['$', 'USD']);

	const nested = page.getByRole('group', { name: 'Toolbar' });
	await expect(nested.getByRole('group')).toHaveCount(2);
});

type Edges = {
	tl: number; tr: number; br: number; bl: number;
	top: number; right: number; bottom: number; left: number;
	x: number; y: number; w: number; h: number;
};

async function edges(locator: import('@playwright/test').Locator): Promise<Edges[]> {
	return locator.evaluateAll((nodes) =>
		nodes.map((node) => {
			const style = getComputedStyle(node);
			const rect = node.getBoundingClientRect();
			return {
				tl: parseFloat(style.borderTopLeftRadius),
				tr: parseFloat(style.borderTopRightRadius),
				br: parseFloat(style.borderBottomRightRadius),
				bl: parseFloat(style.borderBottomLeftRadius),
				top: parseFloat(style.borderTopWidth),
				right: parseFloat(style.borderRightWidth),
				bottom: parseFloat(style.borderBottomWidth),
				left: parseFloat(style.borderLeftWidth),
				x: rect.left, y: rect.top, w: rect.width, h: rect.height
			};
		})
	);
}

// Upstream groupVariants: inner corners lose their radius and the inner edges
// lose their border, so adjoining items never draw a double border.
test('horizontal group joins items like upstream: square inner corners, no double borders', async ({
	page
}) => {
	const horizontal = page.getByRole('group', { name: 'Clipboard actions' });
	const [copy, paste, cut] = await edges(horizontal.locator('button'));
	const [firstSeparator] = await edges(horizontal.getByRole('separator'));

	// Outer corners keep the button radius.
	expect(copy!.tl).toBeGreaterThan(0);
	expect(copy!.bl).toBeGreaterThan(0);
	expect(cut!.tr).toBeGreaterThan(0);
	expect(cut!.br).toBeGreaterThan(0);
	expect(copy!.left).toBeGreaterThan(0);
	expect(cut!.right).toBeGreaterThan(0);

	// Inner corners are square and inner edges have no border.
	expect([copy!.tr, copy!.br, copy!.right]).toEqual([0, 0, 0]);
	expect([paste!.tl, paste!.tr, paste!.br, paste!.bl, paste!.left, paste!.right]).toEqual([
		0, 0, 0, 0, 0, 0
	]);
	expect([cut!.tl, cut!.bl, cut!.left]).toEqual([0, 0, 0]);

	// Between two items there is exactly the 1px separator line.
	expect(firstSeparator!.w).toBe(1);
	expect(Math.round(paste!.x - (copy!.x + copy!.w))).toBe(1);
});

test('vertical group joins items top to bottom like upstream', async ({ page }) => {
	const vertical = page.getByRole('group', { name: 'Vertical actions' });
	const [up, down] = await edges(vertical.locator('button'));

	expect(up!.tl).toBeGreaterThan(0);
	expect(down!.bl).toBeGreaterThan(0);
	expect([up!.bl, up!.br, up!.bottom]).toEqual([0, 0, 0]);
	expect([down!.tl, down!.tr, down!.top]).toEqual([0, 0, 0]);
	expect(Math.round(down!.y - (up!.y + up!.h))).toBe(1);
});

test('group buttons are clickable and reachable with the keyboard in order', async ({ page }) => {
	const horizontal = page.getByRole('group', { name: 'Clipboard actions' });
	await horizontal.getByRole('button', { name: 'Paste' }).click();
	await expect(page.getByTestId('group-last-action')).toHaveText('Last action: Paste');

	await horizontal.getByRole('button', { name: 'Copy' }).focus();
	await page.keyboard.press('Tab');
	await expect(horizontal.getByRole('button', { name: 'Paste' })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(horizontal.getByRole('button', { name: 'Cut' })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('group-last-action')).toHaveText('Last action: Cut');
});

// Computed styles of a pseudo-element, for upstream's before:/after: utilities.
async function pseudoStyles(
	locator: import('@playwright/test').Locator,
	pseudo: '::before' | '::after',
	props: string[]
): Promise<Record<string, string>[]> {
	return locator.evaluateAll(
		(nodes, [pseudoName, names]) =>
			nodes.map((node) => {
				const style = getComputedStyle(node, pseudoName as string);
				return Object.fromEntries(
					(names as string[]).map((name) => [name, style.getPropertyValue(name)])
				);
			}),
		[pseudo, props] as const
	);
}

// Resolves a theme color the way the group's own children see it (light or dark).
async function themeColor(scope: import('@playwright/test').Locator, value: string) {
	return scope.evaluate((node, color) => {
		const probe = document.createElement('span');
		probe.style.backgroundColor = color;
		node.append(probe);
		const resolved = getComputedStyle(probe).backgroundColor;
		probe.remove();
		return resolved;
	}, value);
}

test('joined items clip their before-pseudo highlight like upstream', async ({ page }) => {
	const horizontal = page.getByRole('group', { name: 'Clipboard actions' });
	const props = ['left', 'right', 'border-top-left-radius', 'border-top-right-radius'];
	const [copy, paste, cut] = await pseudoStyles(horizontal.locator('button'), '::before', props);

	// Inner edges overlap the separator by half a pixel and lose their radius.
	expect(copy).toMatchObject({ left: '0px', right: '-0.5px', 'border-top-right-radius': '0px' });
	expect(parseFloat(copy!['border-top-left-radius']!)).toBeGreaterThan(0);
	expect(paste).toMatchObject({
		left: '-0.5px',
		right: '-0.5px',
		'border-top-left-radius': '0px',
		'border-top-right-radius': '0px'
	});
	expect(cut).toMatchObject({ left: '-0.5px', right: '0px', 'border-top-left-radius': '0px' });
	expect(parseFloat(cut!['border-top-right-radius']!)).toBeGreaterThan(0);

	// Vertical: the upper item hides its highlight, the lower one overlaps upward.
	const vertical = page.getByRole('group', { name: 'Vertical actions' });
	const [up, down] = await pseudoStyles(vertical.locator('button'), '::before', [
		'display',
		'top',
		'border-top-left-radius',
		'border-bottom-left-radius'
	]);
	expect(up!.display).toBe('none');
	expect(down).toMatchObject({ display: 'block', top: '-0.5px', 'border-top-left-radius': '0px' });
	expect(parseFloat(down!['border-bottom-left-radius']!)).toBeGreaterThan(0);

	// Dark mode: the last item hides its highlight instead.
	await page.getByLabel('Dark mode').check();
	const [, darkDown] = await pseudoStyles(vertical.locator('button'), '::before', ['display']);
	expect(darkDown!.display).toBe('none');
});

test('separators use the input color and tint next to a hovered item in dark mode', async ({
	page
}) => {
	const horizontal = page.getByRole('group', { name: 'Clipboard actions' });
	const separators = horizontal.getByRole('separator');
	await expect(separators.first()).toHaveCSS(
		'background-color',
		await themeColor(horizontal, 'var(--input)')
	);

	await page.getByLabel('Dark mode').check();
	const rest = await pseudoStyles(separators, '::before', ['background-color']);
	expect(rest[0]!['background-color']).toBe(rest[1]!['background-color']);

	// Hovering Copy tints only the separator after it.
	await horizontal.getByRole('button', { name: 'Copy' }).hover();
	const copyHover = await pseudoStyles(separators, '::before', ['background-color']);
	expect(copyHover[0]!['background-color']).not.toBe(rest[0]!['background-color']);
	expect(copyHover[1]!['background-color']).toBe(rest[1]!['background-color']);

	// Hovering Paste tints the separators on both sides.
	await horizontal.getByRole('button', { name: 'Paste' }).hover();
	const pasteHover = await pseudoStyles(separators, '::before', ['background-color']);
	expect(pasteHover[0]!['background-color']).toBe(copyHover[0]!['background-color']);
	expect(pasteHover[1]!['background-color']).toBe(copyHover[0]!['background-color']);
});

test('a keyboard-focused item rises above its neighbours and nested groups get a gap', async ({
	page
}) => {
	const horizontal = page.getByRole('group', { name: 'Clipboard actions' });
	await horizontal.getByRole('button', { name: 'Copy' }).focus();
	await page.keyboard.press('Tab');
	await expect(horizontal.getByRole('button', { name: 'Paste' })).toHaveCSS('z-index', '1');
	await expect(horizontal.getByRole('button', { name: 'Copy' })).toHaveCSS('z-index', 'auto');

	await expect(page.getByRole('group', { name: 'Toolbar' })).toHaveCSS('column-gap', '8px');
	await expect(page.getByRole('group', { name: 'History' })).toHaveCSS('column-gap', 'normal');
});

test('group text has the upstream muted surface and before-pseudo highlight', async ({ page }) => {
	const text = page
		.getByRole('group', { name: 'Amount' })
		.locator('[data-slot="group-text"]')
		.first();
	await expect(text).toHaveCSS('border-top-left-radius', '10px');
	const [light] = await pseudoStyles(text, '::before', ['box-shadow', 'border-top-left-radius']);
	expect(light!['box-shadow']).not.toBe('none');
	expect(light!['border-top-left-radius']).toBe('9px');
	const lightBackground = await text.evaluate((node) => getComputedStyle(node).backgroundColor);

	await page.getByLabel('Dark mode').check();
	const [dark] = await pseudoStyles(text, '::before', ['box-shadow']);
	expect(dark!['box-shadow']).not.toBe(light!['box-shadow']);
	await expect(text).not.toHaveCSS('background-color', lightBackground);
});

test('separators next to a focused input turn into the focus ring like upstream', async ({
	page
}) => {
	const formula = page.getByRole('group', { name: 'Formula bar' });
	const [before, after] = await formula.getByRole('separator').all();
	const ring = await themeColor(formula, 'var(--ring)');

	await formula.getByRole('textbox', { name: 'Cell address' }).focus();
	await expect(before!).toHaveCSS('background-color', ring);
	await expect(before!).toHaveCSS('translate', '-1px');
	await expect(after!).toHaveCSS('translate', 'none');

	await formula.getByRole('textbox', { name: 'Formula' }).focus();
	await expect(after!).toHaveCSS('background-color', ring);
	await expect(after!).toHaveCSS('translate', '1px');
	await expect(before!).toHaveCSS('translate', 'none');
});

test.describe('with a coarse pointer', () => {
	test.use({ hasTouch: true });

	test('joined items drop the 44px touch minimum along the group axis', async ({ page }) => {
		const horizontal = page.getByRole('group', { name: 'Clipboard actions' });
		const [copy] = await pseudoStyles(horizontal.locator('button'), '::after', [
			'min-width',
			'min-height'
		]);
		// `min-*: auto` on an absolutely positioned pseudo computes to 0px.
		expect(copy).toEqual({ 'min-width': '0px', 'min-height': '44px' });

		const vertical = page.getByRole('group', { name: 'Vertical actions' });
		const [up] = await pseudoStyles(vertical.locator('button'), '::after', [
			'min-width',
			'min-height'
		]);
		expect(up).toEqual({ 'min-width': '44px', 'min-height': '0px' });
	});
});

// The bare `dark` class, not the `dark:` utilities the class list also carries.
const DARK_CLASS = /(^|\s)dark(\s|$)/;

test('group dark mode follows the parent toggle outside the component', async ({ page }) => {
	const groups = page.locator('[data-slot="group"]');
	await expect(groups.first()).not.toHaveClass(DARK_CLASS);

	await page.getByLabel('Dark mode').check();
	for (const group of await groups.all()) await expect(group).toHaveClass(DARK_CLASS);

	await page.getByLabel('Dark mode').uncheck();
	await expect(groups.first()).not.toHaveClass(DARK_CLASS);
});
