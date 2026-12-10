// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { expect, test } from '@playwright/test';
import { read, utils } from 'xlsx';
import type { Locator } from '@playwright/test';

/** The grid keeps focus (one Tab stop) and points at the active cell, like upstream. */
async function expectActiveCell(editor: Locator, cell: Locator) {
	const grid = editor.getByRole('grid');
	await expect(grid).toBeFocused();
	await expect(grid).toHaveAttribute('aria-activedescendant', (await cell.getAttribute('id')) as string);
	await expect(cell).toHaveAttribute('aria-selected', 'true');
}

test('xlsx-editor preview renders the fixture grid', async ({ page }) => {
	await page.goto('/xlsx-editor');

	await expect(page.locator('h1')).toContainText('XLSX Editor');

	const editor = page.getByTestId('xlsx-editor').first();
	await expect(editor.getByRole('tab', { name: 'Inventory' })).toBeVisible();
	await expect(editor.getByRole('tab', { name: 'Summary' })).toBeVisible();
	await expect(editor.getByRole('columnheader', { name: 'A' })).toBeVisible();
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
	await expect(editor.getByTestId('export-button')).toBeVisible();
});

test('xlsx-editor cell edit persists across sheet switches', async ({ page }) => {
	await page.goto('/xlsx-editor');

	const editor = page.getByTestId('xlsx-editor').first();
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();

	await editor.getByRole('gridcell', { name: 'Resistor kit' }).dblclick();
	await editor.getByTestId('cell-input').fill('Resistor kit pro');
	await editor.getByTestId('cell-input').press('Enter');

	const edited = editor.getByRole('gridcell', { name: 'Resistor kit pro' });
	await expect(edited).toBeVisible();
	await expect(page.getByTestId('last-change')).toContainText('Resistor kit pro');

	// The edit survives switching away and back.
	await editor.getByRole('tab', { name: 'Summary' }).click();
	await expect(editor.getByRole('gridcell', { name: 'Total SKUs' })).toBeVisible();
	await editor.getByRole('tab', { name: 'Inventory' }).click();
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit pro' })).toBeVisible();

	// The formula bar shows the raw value of the selected cell.
	await edited.click();
	await expect(editor.getByTestId('formula-bar')).toHaveValue('Resistor kit pro');
});

// These use real keystrokes, not .fill(): .fill() focuses the input itself and
// would hide a missing focus on edit start.
test('xlsx-editor double-click then typing replaces the value and Enter commits', async ({
	page
}) => {
	await page.goto('/xlsx-editor');

	const editor = page.getByTestId('xlsx-editor').first();
	const cell = editor.getByRole('gridcell', { name: '120', exact: true });
	await expect(cell).toBeVisible();

	await cell.dblclick();
	const input = editor.getByTestId('cell-input');
	await expect(input).toBeFocused();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('999');
	await expect(input).toHaveValue('999');
	await page.keyboard.press('Enter');

	await expect(input).toHaveCount(0);
	const edited = editor.getByRole('gridcell', { name: '999', exact: true });
	await expect(edited).toBeVisible();
	await expectActiveCell(editor, edited);
	await expect(editor.getByTestId('formula-bar')).toHaveValue('999');
	await expect(page.getByTestId('last-change')).toContainText('999');
});

test('xlsx-editor Escape cancels a typed edit and restores the value', async ({ page }) => {
	await page.goto('/xlsx-editor');

	const editor = page.getByTestId('xlsx-editor').first();
	const cell = editor.getByRole('gridcell', { name: '120', exact: true });
	await expect(cell).toBeVisible();

	await cell.dblclick();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('999');
	await expect(editor.getByTestId('cell-input')).toHaveValue('999');
	await page.keyboard.press('Escape');

	await expect(editor.getByTestId('cell-input')).toHaveCount(0);
	await expect(cell).toBeVisible();
	await expectActiveCell(editor, cell);
	await expect(editor.getByRole('gridcell', { name: '999', exact: true })).toHaveCount(0);
	await expect(editor.getByTestId('formula-bar')).toHaveValue('120');
	await expect(page.getByTestId('last-change')).toContainText('none yet');
});

test('xlsx-editor F2 on the active cell focuses the edit input', async ({ page }) => {
	await page.goto('/xlsx-editor');

	const editor = page.getByTestId('xlsx-editor').first();
	const cell = editor.getByRole('gridcell', { name: 'Resistor kit', exact: true });
	await expect(cell).toBeVisible();

	await cell.click();
	// Like upstream, F2 edits; Enter on the grid moves down instead.
	await page.keyboard.press('F2');

	const input = editor.getByTestId('cell-input');
	await expect(input).toBeVisible();
	expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe(
		'cell-input'
	);
	// Caret lands at the end, so typing appends.
	await page.keyboard.type(' pro');
	await expect(input).toHaveValue('Resistor kit pro');
	await page.keyboard.press('Enter');
	await expectActiveCell(editor, editor.getByRole('gridcell', { name: 'Resistor kit pro' }));
});

test('xlsx-editor grid keyboard: one Tab stop, navigation, type to edit, Delete', async ({
	page
}) => {
	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	const grid = editor.getByRole('grid');
	const address = editor.getByTestId('active-cell-address');
	const kit = editor.getByRole('gridcell', { name: 'Resistor kit', exact: true });
	await expect(kit).toBeVisible();
	await expect(grid.getByTestId('virtual-viewport')).not.toHaveAttribute('tabindex');

	// Only the grid is in the Tab order inside it (the header's column menus and
	// resize handles are reached from the grid with Alt+ArrowDown and Alt+Shift+arrows).
	expect(
		await grid.evaluate(
			(el) =>
				el.querySelectorAll('[tabindex]:not([tabindex="-1"]), input, button:not([tabindex="-1"])')
					.length
		)
	).toBe(0);
	await expect(grid).toHaveAttribute('tabindex', '0');

	await kit.click();
	await expect(address).toHaveText('B2');
	await page.keyboard.press('ArrowRight');
	await expect(address).toHaveText('C2');
	await page.keyboard.press('Tab');
	await expect(address).toHaveText('D2');
	await page.keyboard.press('Shift+Tab');
	await expect(address).toHaveText('C2');
	await page.keyboard.press('Enter');
	await expect(address).toHaveText('C3');
	await expect(grid).toBeFocused();

	// Typing starts an edit that replaces the value; Enter commits and stays.
	await page.keyboard.type('7');
	await expect(editor.getByTestId('cell-input')).toHaveValue('7');
	await page.keyboard.press('Enter');
	await expect(address).toHaveText('C3');
	await expectActiveCell(editor, editor.getByRole('gridcell', { name: '7', exact: true }));

	// Delete clears the active cell.
	await page.keyboard.press('ArrowUp');
	await expect(address).toHaveText('C2');
	await page.keyboard.press('Delete');
	await expect(editor.getByRole('gridcell', { name: '120', exact: true })).toHaveCount(0);
	await expect(editor.getByTestId('formula-bar')).toHaveValue('');

	await page.keyboard.press('ControlOrMeta+End');
	await expect(address).toHaveText('D6');
	await expectActiveCell(editor, editor.getByRole('gridcell', { name: 'Reno' }).last());
});

test('xlsx-editor export produces an .xlsx download with the edits', async ({ page }) => {
	await page.goto('/xlsx-editor');

	const editor = page.getByTestId('xlsx-editor').first();
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();

	await editor.getByRole('gridcell', { name: 'Resistor kit' }).dblclick();
	await editor.getByTestId('cell-input').fill('Resistor kit pro');
	await editor.getByTestId('cell-input').press('Enter');
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit pro' })).toBeVisible();

	const downloadPromise = page.waitForEvent('download');
	await editor.getByTestId('export-button').click();
	const download = await downloadPromise;

	expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
	await expect(page.getByTestId('last-export')).toContainText('.xlsx');

	const path = await download.path();
	expect(path).toBeTruthy();
	const workbook = read(readFileSync(path as string), { type: 'buffer' });
	expect(workbook.SheetNames).toContain('Inventory');
	const rows = utils.sheet_to_json<unknown[]>(workbook.Sheets['Inventory'], { header: 1 });
	expect(rows[1]).toEqual(['A-9001', 'Resistor kit pro', 120, 'Reno']);
});

test('xlsx-editor keeps formulas: the bar shows the formula, the grid the value', async ({
	page
}) => {
	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();

	// Cross-sheet formula: shows the file's saved value.
	await editor.getByRole('tab', { name: 'Summary' }).click();
	await editor.getByRole('gridcell', { name: '787', exact: true }).click();
	await expect(editor.getByTestId('active-cell-address')).toHaveText('B3');
	await expect(editor.getByTestId('formula-bar')).toHaveValue('=SUM(Inventory!C2:C6)');

	// Same-sheet formula recalculates after an edit.
	await editor.getByRole('tab', { name: 'Lanes' }).click();
	await editor.getByRole('gridcell', { name: '7', exact: true }).click();
	await expect(editor.getByTestId('active-cell-address')).toHaveText('C6');
	await expect(editor.getByTestId('formula-bar')).toHaveValue('=SUM(C3:C5)');
	await editor.getByRole('gridcell', { name: '4', exact: true }).dblclick();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('10');
	await page.keyboard.press('Enter');
	await expect(editor.getByRole('gridcell', { name: '13', exact: true })).toBeVisible();
});

test('xlsx-editor export keeps cell addresses, blank rows, and formulas', async ({ page }) => {
	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
	await editor.getByRole('tab', { name: 'Lanes' }).click();
	const lane = editor.getByRole('gridcell', { name: 'Lane', exact: true });
	await lane.click();
	await expect(editor.getByTestId('active-cell-address')).toHaveText('B2');
	await editor.getByRole('gridcell', { name: 'Austin-Reno' }).click();
	await expect(editor.getByTestId('active-cell-address')).toHaveText('B5');

	const downloadPromise = page.waitForEvent('download');
	await editor.getByTestId('export-button').click();
	const download = await downloadPromise;
	const workbook = read(readFileSync((await download.path()) as string), { type: 'buffer' });

	const lanes = workbook.Sheets['Lanes'] as Record<string, { v?: unknown; f?: string }>;
	expect(lanes['A1']).toBeUndefined();
	expect(lanes['B2']?.v).toBe('Lane');
	expect(lanes['B3']?.v).toBe('Reno-Austin');
	expect(lanes['B4']).toBeUndefined();
	expect(lanes['B5']?.v).toBe('Austin-Reno');
	expect(lanes['C6']).toMatchObject({ f: 'SUM(C3:C5)', v: 7 });
	const summary = workbook.Sheets['Summary'] as Record<string, { v?: unknown; f?: string }>;
	expect(summary['B3']).toMatchObject({ f: 'SUM(Inventory!C2:C6)', v: 787 });
});

test('xlsx-editor keeps cell types: =text stays text, saved results until an input changes', async ({
	page
}) => {
	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
	await editor.getByRole('tab', { name: 'Checks' }).click();

	const row = editor.locator('[data-row-index="0"] [role="gridcell"]');
	await expect(row).toHaveText(['=abc', '10', 'TRUE', '5', '10', '999', 'TRUE', '#DIV/0!', '#N/A']);
	await row.nth(0).click();
	await expect(editor.getByTestId('formula-bar')).toHaveValue('=abc');
	await row.nth(4).click();
	await expect(editor.getByTestId('formula-bar')).toHaveValue('=SUM(B1:D1)');

	// Editing B1 recalculates its dependents with Excel's rules.
	await row.nth(1).dblclick();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('20');
	await page.keyboard.press('Enter');
	await expect(row.nth(4)).toHaveText('20');
	await expect(row.nth(5)).toHaveText('40');

	const downloadPromise = page.waitForEvent('download');
	await editor.getByTestId('export-button').click();
	const download = await downloadPromise;
	const workbook = read(readFileSync((await download.path()) as string), { type: 'buffer' });
	const checks = workbook.Sheets['Checks'] as Record<string, { t?: string; v?: unknown; f?: string; w?: string }>;
	expect(checks['A1']).toMatchObject({ t: 's', v: '=abc' });
	expect(checks['A1']?.f).toBeUndefined();
	expect(checks['C1']).toMatchObject({ t: 'b', v: true });
	expect(checks['E1']).toMatchObject({ t: 'n', v: 20, f: 'SUM(B1:D1)' });
	expect(checks['F1']).toMatchObject({ t: 'n', v: 40, f: 'B1*2' });
	expect(checks['G1']).toMatchObject({ t: 'b', v: true, f: '1=1' });
	expect(checks['H1']).toMatchObject({ t: 'e', w: '#DIV/0!', f: '1/0' });
	expect(checks['I1']).toMatchObject({ t: 'e', w: '#N/A' });
});

test('xlsx-editor drops styles and edits when the parent loads another file', async ({ page }) => {
	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	const cell = editor.getByRole('gridcell', { name: 'Resistor kit', exact: true });
	await expect(cell).toBeVisible();

	await cell.click();
	await editor.getByRole('button', { name: 'Bold' }).click();
	await expect(cell).toHaveCSS('font-weight', '700');
	await editor.getByRole('gridcell', { name: 'Reno' }).first().dblclick();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('Elko');
	await page.keyboard.press('Enter');
	await expect(editor.getByRole('gridcell', { name: 'Elko' })).toBeVisible();

	await page.getByTestId('reload-workbook').click();
	const reloaded = editor.getByRole('gridcell', { name: 'Resistor kit', exact: true });
	await expect(reloaded).toBeVisible();
	await expect(reloaded).toHaveCSS('font-weight', '400');
	await expect(editor.getByRole('gridcell', { name: 'Elko' })).toHaveCount(0);
	await expect(editor.getByTestId('active-cell-address')).toHaveText('—');
});

test('xlsx-editor keeps the selected cell when the active sheet tab is clicked', async ({ page }) => {
	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	const cell = editor.getByRole('gridcell', { name: 'Resistor kit', exact: true });
	await expect(cell).toBeVisible();
	await cell.click();
	await expect(editor.getByTestId('active-cell-address')).toHaveText('B2');

	await editor.getByRole('tab', { name: 'Inventory' }).click();
	await expect(editor.getByTestId('active-cell-address')).toHaveText('B2');
	await expect(cell).toHaveAttribute('aria-selected', 'true');
	await expect(editor.getByTestId('formula-bar')).toHaveValue('Resistor kit');
});

test('xlsx-editor Ctrl+Home and Ctrl+End jump to the used range, like upstream', async ({ page }) => {
	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
	await editor.getByRole('tab', { name: 'Lanes' }).click();
	const address = editor.getByTestId('active-cell-address');

	// Lanes holds data in B2:D6; A1 is empty.
	await editor.getByRole('gridcell', { name: 'Total' }).click();
	await page.keyboard.press('ControlOrMeta+Home');
	await expect(address).toHaveText('B2');
	await page.keyboard.press('ControlOrMeta+End');
	await expect(address).toHaveText('D6');
	await page.keyboard.press('Home');
	await expect(address).toHaveText('B6');
});

test('xlsx-editor export keeps the formatted report formatting around an edit', async ({ page }) => {
	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	// The simple workbook loads first; once it shows, the page is interactive.
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
	await page.getByRole('button', { name: 'Formatted revenue report' }).click();
	await expect(editor.getByRole('gridcell', { name: 'North', exact: true })).toBeVisible();

	// B2 holds 10000.5 in a currency format; type over it.
	await editor.locator('[data-testid="editor-cell"][data-row="1"][data-col="1"]').dblclick();
	await editor.getByTestId('cell-input').fill('12345.25');
	await editor.getByTestId('cell-input').press('Enter');

	const downloadPromise = page.waitForEvent('download');
	await editor.getByTestId('export-button').click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toBe('formatted.xlsx');
	const exported = readFileSync((await download.path()) as string);

	const original = await JSZip.loadAsync(readFileSync('tests/fixtures/formatted.xlsx'));
	const output = await JSZip.loadAsync(exported);
	const part = async (zip: JSZip, path: string) => (await zip.file(path)?.async('string')) ?? '';
	// Styles, theme and the untouched sheet are byte-identical; the edited cell keeps style 2.
	for (const path of ['xl/styles.xml', 'xl/theme/theme1.xml', 'xl/worksheets/sheet2.xml']) {
		expect(await part(output, path), path).toBe(await part(original, path));
	}
	const sheet = await part(output, 'xl/worksheets/sheet1.xml');
	expect(sheet).toContain('<c r="B2" s="2"><v>12345.25</v></c>');
	expect(sheet).toContain(
		'<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>'
	);
	expect(sheet).toContain('<col min="1" max="1" width="18.7109375" customWidth="1"/>');
	expect(sheet).toContain('<mergeCell ref="A33:F33"/>');

	const workbook = read(exported, { type: 'buffer' });
	expect(workbook.SheetNames).toEqual(['Revenue', 'Notes']);
	expect(workbook.Sheets['Revenue']?.['B2']).toMatchObject({ v: 12345.25, w: '$12,345.25' });
	expect(workbook.Sheets['Revenue']?.['J2']).toMatchObject({ v: 94108.75, w: '$94,108.75' });
});

test('xlsx-editor selects ranges by dragging, Shift+click, Shift+arrows and headers', async ({
	page
}) => {
	// Tall enough that the whole grid is in the page viewport for mouse moves.
	await page.setViewportSize({ width: 1280, height: 1400 });
	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
	await editor.scrollIntoViewIfNeeded();
	const cell = (row: number, col: number) =>
		editor.locator(`[data-testid="editor-cell"][data-row="${row}"][data-col="${col}"]`);
	const outline = editor.getByTestId('selection-outline');
	const address = editor.getByTestId('active-cell-address');

	// Drag from B2 to C4 with the mouse.
	const from = await cell(1, 1).boundingBox();
	const to = await cell(3, 2).boundingBox();
	if (!from || !to) throw new Error('cells not laid out');
	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
	await page.mouse.up();
	await expect(outline).toHaveAttribute('data-range', 'B2:C4');
	await expect(address).toHaveText('C4');
	await expect(editor.getByRole('grid')).toBeFocused();
	// The outline covers the range on screen.
	const box = await outline.boundingBox();
	expect(box?.x).toBeCloseTo(from.x, 0);
	expect(box?.y).toBeCloseTo(from.y, 0);
	expect((box?.x ?? 0) + (box?.width ?? 0)).toBeCloseTo(to.x + to.width, 0);

	// Shift+click and Shift+arrows extend from the anchor.
	await cell(1, 0).click();
	await cell(2, 1).click({ modifiers: ['Shift'] });
	await expect(outline).toHaveAttribute('data-range', 'A2:B3');
	await page.keyboard.press('Shift+ArrowRight');
	await page.keyboard.press('Shift+ArrowDown');
	await expect(outline).toHaveAttribute('data-range', 'A2:C4');
	await expect(cell(3, 2)).toHaveAttribute('aria-selected', 'true');
	await expect(cell(4, 2)).toHaveAttribute('aria-selected', 'false');

	// Delete clears the whole range.
	await page.keyboard.press('Delete');
	await expect(cell(1, 0)).toHaveText('');
	await expect(cell(3, 2)).toHaveText('');
	await expect(cell(1, 3)).not.toHaveText('');

	// Column header, row header, and Ctrl/Cmd+A.
	await editor.getByRole('columnheader', { name: 'D', exact: true }).click();
	await expect(address).toHaveText('D1');
	await expect(cell(0, 3)).toHaveAttribute('aria-selected', 'true');
	await expect(cell(2, 3)).toHaveAttribute('aria-selected', 'true');
	await editor.getByRole('rowheader', { name: '2', exact: true }).click();
	await expect(address).toHaveText('A2');
	await page.keyboard.press('ControlOrMeta+a');
	await expect(cell(0, 0)).toHaveAttribute('aria-selected', 'true');
	await expect(address).toHaveText('A1');
});

test('xlsx-editor undoes and redoes edits from the keyboard and the toolbar', async ({ page }) => {
	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	const kit = editor.getByRole('gridcell', { name: 'Resistor kit', exact: true });
	await expect(kit).toBeVisible();
	const undo = editor.getByRole('button', { name: 'Undo' });
	const redo = editor.getByRole('button', { name: 'Redo' });
	await expect(undo).toBeDisabled();

	// Type over B2, then bold it.
	await kit.click();
	await page.keyboard.type('Fuse kit');
	await page.keyboard.press('Enter');
	await editor.getByRole('button', { name: 'Bold' }).click();
	const fuse = editor.getByRole('gridcell', { name: 'Fuse kit', exact: true });
	await expect(fuse).toHaveCSS('font-weight', '700');

	await undo.click();
	await expect(fuse).toHaveCSS('font-weight', '400');
	await fuse.click();
	await page.keyboard.press('ControlOrMeta+z');
	await expect(kit).toBeVisible();
	await expect(undo).toBeDisabled();

	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect(fuse).toBeVisible();
	await redo.click();
	await expect(fuse).toHaveCSS('font-weight', '700');
	await expect(redo).toBeDisabled();
});

test('xlsx-editor copies, cuts and pastes through the system clipboard', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
	const cell = (row: number, col: number) =>
		editor.locator(`[data-testid="editor-cell"][data-row="${row}"][data-col="${col}"]`);
	const clipboardText = () => page.evaluate(() => navigator.clipboard.readText());

	// Copy B2:C3 with the keyboard: tab-separated text, as spreadsheets expect.
	await cell(1, 1).click();
	await page.keyboard.press('Shift+ArrowDown');
	await page.keyboard.press('Shift+ArrowRight');
	await page.keyboard.press('ControlOrMeta+c');
	await expect.poll(clipboardText).toBe('Resistor kit\t120\nCapacitor set\t85');

	// Paste rows copied from another spreadsheet app on the last row (row 6):
	// the second row grows the sheet.
	await page.evaluate(() => navigator.clipboard.writeText('North\t10\r\nSouth\t=C6*3\r\n'));
	await cell(5, 1).click();
	await page.keyboard.press('ControlOrMeta+v');
	await expect(cell(5, 1)).toHaveText('North');
	await expect(cell(6, 1)).toHaveText('South');
	await expect(cell(6, 2)).toHaveText('30');
	await expect(editor.getByTestId('selection-outline')).toHaveAttribute('data-range', 'B6:C7');

	// Cut moves the cells when pasted; one undo puts everything back.
	await cell(1, 3).click();
	await page.keyboard.press('ControlOrMeta+x');
	await expect(editor.getByTestId('cut-outline')).toHaveAttribute('data-range', 'D2');
	await cell(6, 3).click();
	await page.keyboard.press('ControlOrMeta+v');
	await expect(cell(6, 3)).toHaveText('Reno');
	await expect(cell(1, 3)).toHaveText('');
	await expect(editor.getByTestId('cut-outline')).toHaveCount(0);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(cell(1, 3)).toHaveText('Reno');
	await expect(cell(6, 3)).toHaveText('');
});

test('xlsx-editor frozen panes, drag auto-scroll, fill handle, column resize and sort menu', async ({
	page
}) => {
	page.setDefaultTimeout(5000);
	await page.goto('/xlsx-editor');
	const editor = page.getByTestId('xlsx-editor').first();
	// The simple workbook loads first; once it shows, the page is interactive.
	await expect(editor.getByRole('gridcell', { name: 'Resistor kit' })).toBeVisible();
	await page.getByRole('button', { name: 'Formatted revenue report' }).click();
	const cell = (row: number, col: number) =>
		editor.locator(`[data-testid="editor-cell"][data-row="${row}"][data-col="${col}"]`);
	const viewport = editor.getByTestId('virtual-viewport');
	const scrollRowsTo = (top: number) =>
		viewport.evaluate((element, value) => {
			element.scrollTop = value;
			element.dispatchEvent(new Event('scroll'));
		}, top);
	await expect(editor.getByRole('gridcell', { name: 'North', exact: true })).toBeVisible();

	// The header row is frozen above the scrolling rows.
	await expect(editor.getByTestId('frozen-rows')).toBeVisible();
	await scrollRowsTo(200);
	await expect(cell(0, 1)).toBeVisible();
	await scrollRowsTo(0);

	// Holding a drag at the bottom of the rows scrolls them and extends the selection.
	await viewport.evaluate((element) => element.scrollIntoView({ block: 'center' }));
	const start = (await cell(1, 1).boundingBox())!;
	const rows = (await viewport.boundingBox())!;
	await page.mouse.move(start.x + 10, start.y + 10);
	await page.mouse.down();
	await page.mouse.move(start.x + 10, rows.y + rows.height - 4, { steps: 5 });
	await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(150);
	await page.mouse.up();
	const range = (await editor.getByTestId('selection-outline').getAttribute('data-range')) ?? '';
	expect(Number(/:B(\d+)$/.exec(range)?.[1])).toBeGreaterThan(15);

	// The fill handle repeats B2 down to B4.
	await scrollRowsTo(0);
	await cell(1, 1).click();
	const value = await cell(1, 1).innerText();
	const handle = (await editor.getByTestId('fill-handle').boundingBox())!;
	const target = (await cell(3, 1).boundingBox())!;
	await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
	await page.mouse.down();
	await page.mouse.move(target.x + 20, target.y + target.height / 2, { steps: 5 });
	await page.mouse.up();
	await expect(cell(2, 1)).toHaveText(value);
	await expect(cell(3, 1)).toHaveText(value);

	// Dragging a column's handle resizes it.
	const resize = editor.getByRole('separator', { name: 'Resize column C' });
	const before = Number(await resize.getAttribute('aria-valuenow'));
	const grip = (await resize.boundingBox())!;
	await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
	await page.mouse.down();
	await page.mouse.move(grip.x + grip.width / 2 + 50, grip.y + grip.height / 2, { steps: 5 });
	await page.mouse.up();
	await expect(resize).toHaveAttribute('aria-valuenow', String(before + 50));

	// The column menu opens over the grid and sorts.
	await editor.getByRole('button', { name: 'Column menu' }).first().click();
	await editor.getByRole('menuitemradio', { name: 'Sort descending' }).click();
	await expect(editor.getByRole('menu')).toBeHidden();
});

test('xlsx-editor surface renders on the docs page and hands Upload to the page', async ({ page }) => {
	await page.goto('/xlsx-editor');
	const surface = page.getByTestId('xlsx-editor').nth(2);
	await expect(surface.getByRole('gridcell', { name: 'Resistor kit', exact: true })).toBeVisible();
	await expect(surface.getByRole('switch', { name: 'Toggle dark mode' })).toHaveCount(0);
	await surface.getByRole('button', { name: 'Upload workbook' }).click();
	await expect(page.getByTestId('surface-uploads')).toHaveText('Upload clicks: 1');
});
