// MIT License — Svelte 5 port of Extend UI schema-builder. Upstream: extend-hq/ui (MIT).
import { expect, test, type Page } from '@playwright/test';

// Clicks before hydration are dropped on the dev server, so wait for the client bundle.
async function openBuilder(page: Page): Promise<void> {
	await page.goto('/schema-builder');
	await page.waitForLoadState('networkidle');
}

test('field add/edit/remove updates the emitted schema', async ({ page }) => {
	await openBuilder(page);

	const builder = page.getByTestId('schema-builder');
	await expect(builder).toBeVisible();

	// The docs page seeds three top-level fields; adding a fourth row works.
	await page.getByRole('button', { name: 'Add field' }).click();
	const rows = page.getByTestId('schema-builder-field');
	await expect(rows).toHaveCount(4);

	// Edit the new field's key and type.
	const newRow = rows.nth(3);
	await newRow.getByLabel('Field key').fill('dueDate');
	await newRow.getByLabel('Field type').selectOption('string');

	const output = page.getByTestId('schema-builder-output');
	await expect(output).toContainText('"dueDate"');

	// Mark it required: the serialized output gains a required entry.
	await newRow.getByLabel('Required').check();
	await expect(output).toContainText('"required"');
	await expect(output).toContainText('"dueDate"');

	// The docs page mirrors the live serialized-schema event.
	await expect(page.getByTestId('schema-builder-docs-output')).toContainText('"dueDate"');

	// Remove the field: the emitted schema drops it again.
	await newRow.getByRole('button', { name: 'Remove field' }).click();
	await expect(rows).toHaveCount(3);
	await expect(output).not.toContainText('"dueDate"');
});

test('array fields with enum items accept enum values that reach the emitted schema', async ({
	page
}) => {
	await openBuilder(page);

	await page.getByRole('button', { name: 'Add field' }).click();
	const row = page.getByTestId('schema-builder-field').nth(3);
	await row.getByLabel('Field key').fill('labels');
	await row.getByLabel('Field type').selectOption('array');
	await row.getByLabel('Array item type').selectOption('enum');

	const editor = row.getByTestId('schema-builder-enum-editor');
	await expect(editor).toBeVisible();
	await expect(editor.getByLabel('Enum value', { exact: true })).toHaveCount(1);
	await editor.getByLabel('Enum value', { exact: true }).first().fill('urgent');

	const output = page.getByTestId('schema-builder-output');
	await expect(output).toContainText('"labels"');
	await expect(output).toContainText('"enum": [');
	await expect(output).toContainText('"urgent"');
	await expect(page.getByTestId('schema-builder-docs-output')).toContainText('"urgent"');
});

test('enum values reorder by dragging their handles', async ({ page }) => {
	await openBuilder(page);

	await page.getByRole('button', { name: 'Add field' }).click();
	const row = page.getByTestId('schema-builder-field').nth(3);
	await row.getByLabel('Field key').fill('status');
	await row.getByLabel('Field type').selectOption('enum');
	const editor = row.getByTestId('schema-builder-enum-editor');
	await editor.getByLabel('Enum value', { exact: true }).first().fill('first');
	await editor.getByRole('button', { name: 'Add enum value' }).click();
	await editor.getByLabel('Enum value', { exact: true }).nth(1).fill('second');

	const handle = editor.getByRole('button', { name: 'Drag enum value first' });
	const target = editor.getByTestId('schema-builder-enum-value').nth(1);
	const from = (await handle.boundingBox())!;
	const to = (await target.boundingBox())!;
	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	await page.mouse.move(from.x + from.width / 2, to.y + to.height / 2, { steps: 5 });
	await page.mouse.up();

	await expect(editor.getByLabel('Enum value', { exact: true }).first()).toHaveValue('second');
	await expect(page.getByTestId('schema-builder-output')).toContainText(
		/"enum": \[\s*"second",\s*"first"\s*\]/
	);
});

test('nested editors collapse and expand', async ({ page }) => {
	await openBuilder(page);

	const toggle = page.getByRole('button', { name: 'Configure schema for remit_to' });
	const nested = page.getByRole('list', { name: 'remit_to fields' });
	await expect(toggle).toHaveAttribute('aria-expanded', 'true');
	await expect(nested).toBeVisible();
	await toggle.click();
	await expect(nested).toHaveCount(0);
	await toggle.click();
	await expect(nested).toBeVisible();
});

test('has no theme toggle of its own; the page toggles dark mode from outside', async ({ page }) => {
	await openBuilder(page);
	const builder = page.getByTestId('schema-builder');

	await expect(builder.getByRole('button', { name: /dark mode|light mode/i })).toHaveCount(0);
	await page.getByLabel('Dark mode').check();
	await expect(builder).toHaveAttribute('data-theme', 'dark');
});

test('docs page lists the differences from upstream', async ({ page }) => {
	await openBuilder(page);

	const differences = page.getByRole('region', { name: 'Differences from upstream' });
	await expect(differences).toContainText('SchemaBuilderPanel');
	await expect(differences).toContainText('theme');
});

async function emitted(page: Page) {
	return JSON.parse((await page.getByTestId('schema-builder-docs-output').textContent()) ?? '{}');
}

test('Required on a nested object field reaches the emitted schema', async ({ page }) => {
	await openBuilder(page);

	await page.getByRole('button', { name: 'Add field' }).click();
	const row = page.getByTestId('schema-builder-field').nth(3);
	await row.getByLabel('Field key').first().fill('address');
	await row.getByLabel('Field type').first().selectOption('object');
	const nested = row.getByTestId('schema-builder-nested-field').first();
	await nested.getByLabel('Field key').fill('city');
	await nested.getByLabel('Required').check();

	await expect(page.getByTestId('schema-builder-docs-output')).toContainText('"city"');
	await expect.poll(async () => (await emitted(page)).properties?.address?.required).toEqual([
		'city'
	]);
});

test('array-of-object items accept new properties', async ({ page }) => {
	await openBuilder(page);

	await page.getByRole('button', { name: 'Add field' }).click();
	const row = page.getByTestId('schema-builder-field').nth(3);
	await row.getByLabel('Field key').first().fill('lines');
	await row.getByLabel('Field type').first().selectOption('array');
	const editor = row.getByTestId('schema-builder-array-editor');
	await expect(editor.getByTestId('schema-builder-nested-field')).toHaveCount(1);

	await editor.getByRole('button', { name: 'Add nested field' }).click();
	await expect(editor.getByTestId('schema-builder-nested-field')).toHaveCount(2);
	await editor.getByTestId('schema-builder-nested-field').nth(1).getByLabel('Field key').fill('sku');

	await expect
		.poll(async () => Object.keys((await emitted(page)).properties?.lines?.items?.properties ?? {}))
		.toContain('sku');
});

test('a controlled builder shows the schema again after the parent rejects an edit', async ({
	page
}) => {
	await page.goto('/schema-builder/controlled');
	await page.waitForLoadState('networkidle');
	const row = page.getByTestId('schema-builder-field').first();
	const key = row.getByLabel('Field key');
	await expect(key).toHaveValue('vendor');

	await key.fill('changed');
	await expect(page.getByTestId('rejected-count')).not.toHaveText('Rejected edits: 0');
	await expect(key).toHaveValue('vendor');

	const required = row.getByLabel('Required');
	await required.click();
	await expect(required).not.toBeChecked();
});

test('docs list the port-only remove buttons and the upstream exports', async ({ page }) => {
	await openBuilder(page);

	const differences = page.getByRole('region', { name: 'Differences from upstream' });
	await expect(differences).toContainText('Remove field');
	await expect(differences).toContainText('Remove enum value');
	await expect(differences).toContainText('SchemaJsonView');
});

test('the field list is announced as a list', async ({ page }) => {
	await openBuilder(page);

	const fields = page.getByTestId('schema-builder').getByRole('list', { name: 'Fields' });
	// Three top-level fields plus remit_to's two nested ones.
	await expect(fields.getByRole('listitem')).toHaveCount(5);
});

async function dragHandleTo(
	page: Page,
	handleName: string,
	target: { x: number; y: number },
	check?: () => Promise<void>
): Promise<void> {
	const handle = page.getByRole('button', { name: handleName });
	const box = (await handle.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 12, { steps: 3 });
	await page.mouse.move(target.x, target.y, { steps: 12 });
	await check?.();
	await page.mouse.up();
}

// page.mouse only reaches what is on screen: bring the field list to the top first.
async function openBuilderForDrag(page: Page): Promise<void> {
	await openBuilder(page);
	await page.setViewportSize({ width: 1280, height: 900 });
	await page
		.getByTestId('schema-builder-fields')
		.evaluate((element) => element.scrollIntoView({ block: 'start' }));
}

async function rowBox(page: Page, key: string) {
	const row = page.locator(`[data-schema-builder-property-row-id="${key}"]`);
	return (await row.boundingBox())!;
}

test('pointer drag moves a nested field out to the top level', async ({ page }) => {
	await openBuilderForDrag(page);
	const vendor = await rowBox(page, 'demo-vendor');

	// Upper half of vendor's row: the very first top-level slot.
	await dragHandleTo(page, 'Drag city', { x: vendor.x + 30, y: vendor.y + 3 }, async () => {
		await expect(page.getByTestId('schema-builder-drag-overlay')).toContainText('city');
		await expect(page.getByTestId('schema-builder-drop-indicator')).toHaveCount(1);
	});

	await expect.poll(async () => Object.keys((await emitted(page)).properties)).toEqual([
		'city',
		'vendor',
		'total',
		'remit_to'
	]);
	expect(Object.keys((await emitted(page)).properties.remit_to.properties)).toEqual(['name']);
	await expect(page.getByTestId('schema-builder-drop-indicator')).toHaveCount(0);
});

test('pointer drag drops a top-level field into an object', async ({ page }) => {
	await openBuilderForDrag(page);
	const remitTo = await rowBox(page, 'demo-remit-to');

	// Right of 18% of remit_to's header row: in as its first nested field.
	await dragHandleTo(page, 'Drag vendor', {
		x: remitTo.x + remitTo.width * 0.6,
		y: remitTo.y + remitTo.height / 2
	});

	await expect
		.poll(async () => Object.keys((await emitted(page)).properties.remit_to?.properties ?? {}))
		.toEqual(['vendor', 'name', 'city']);
	expect(Object.keys((await emitted(page)).properties)).toEqual(['total', 'remit_to']);
	const nested = page.getByRole('list', { name: 'remit_to fields' });
	await expect(nested.getByTestId('schema-builder-nested-field')).toHaveCount(3);
});

test('a field cannot be dropped into its own nested fields', async ({ page }) => {
	await openBuilderForDrag(page);
	const name = await rowBox(page, 'demo-remit-name');
	const before = JSON.stringify(await emitted(page));

	await dragHandleTo(page, 'Drag remit_to', { x: name.x + name.width / 2, y: name.y + 2 }, async () => {
		await expect(page.getByTestId('schema-builder-drop-indicator')).toHaveCount(0);
	});

	await expect(page.getByTestId('schema-builder-announcer')).toContainText(
		'Draggable item remit_to was dropped.'
	);
	expect(JSON.stringify(await emitted(page))).toBe(before);
});

test('keyboard drag moves a field between levels and announces each step', async ({ page }) => {
	await openBuilder(page);
	const announcer = page.getByTestId('schema-builder-announcer');
	const handle = page.getByRole('button', { name: 'Drag total' });

	await handle.focus();
	await page.keyboard.press('Space');
	await expect(announcer).toHaveText('Picked up draggable item total.');
	// total (2nd) -> into remit_to: before name, then after name.
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('ArrowDown');
	await expect(announcer).toHaveText(
		'Draggable item total was moved over droppable area position 2 of 3 in remit_to.'
	);
	await expect(
		page.getByRole('list', { name: 'remit_to fields' }).getByTestId('schema-builder-drop-indicator')
	).toHaveCount(1);
	await page.keyboard.press('Space');

	await expect
		.poll(async () => Object.keys((await emitted(page)).properties.remit_to?.properties ?? {}))
		.toEqual(['name', 'total', 'city']);
	await expect(page.getByRole('button', { name: 'Drag total' })).toBeFocused();

	// Escape cancels a pick-up without moving anything.
	await page.keyboard.press('Enter');
	await page.keyboard.press('ArrowUp');
	await page.keyboard.press('Escape');
	await expect(announcer).toHaveText('Dragging was cancelled. Draggable item total was dropped.');
	expect(Object.keys((await emitted(page)).properties.remit_to.properties)).toEqual([
		'name',
		'total',
		'city'
	]);
});
