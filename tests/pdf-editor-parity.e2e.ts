// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Real-browser checks of the upstream features ported last: print, the
// password prompt, and the other parity features, on the docs page.
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';

async function openEditor(page: Page, index = 0): Promise<Locator> {
	await page.goto('/pdf-editor');
	const editor = page.getByTestId('pdf-editor').nth(index);
	await expect(editor.getByTestId('pdf-editor-page-indicator')).toContainText(/Page 1 of \d/, {
		timeout: 30000
	});
	return editor;
}

test.use({ viewport: { width: 1440, height: 1100 } });

test.describe('print', () => {
	test('renders the chosen pages into a print frame and calls print()', async ({ page }) => {
		const editor = await openEditor(page);
		// Count what reaches the frame's print(), then end the print like the browser would.
		await page.evaluate(() => {
			const original = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow')!;
			Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
				get(this: HTMLIFrameElement) {
					const frameWindow = original.get!.call(this) as Window | null;
					if (frameWindow && !('__patched' in frameWindow)) {
						Object.assign(frameWindow, {
							__patched: true,
							print: () => {
								(window as unknown as { __printed: number[] }).__printed.push(
									frameWindow.document.images.length
								);
								frameWindow.dispatchEvent(new Event('afterprint'));
							}
						});
					}
					return frameWindow;
				}
			});
			(window as unknown as { __printed: number[] }).__printed = [];
		});
		await editor.focus();
		await page.keyboard.press('ControlOrMeta+p');
		const dialog = page.getByRole('dialog', { name: 'Print' });
		await dialog.getByPlaceholder('e.g. 1-3, 5, 8-10').fill('1-2');
		await dialog.getByRole('button', { name: 'Print' }).click();
		await expect(dialog).toBeHidden({ timeout: 30000 });
		expect(await page.evaluate(() => (window as unknown as { __printed: number[] }).__printed)).toEqual([2]);
		await expect(page.locator('iframe[aria-hidden="true"]')).toHaveCount(0);
	});
});

test.describe('password prompt', () => {
	test('opens an encrypted PDF after the right password', async ({ page }) => {
		const editor = await openEditor(page);
		await editor.getByLabel('Upload PDF').setInputFiles({
			name: 'protected.pdf',
			mimeType: 'application/pdf',
			buffer: await readFile('tests/fixtures/protected.pdf')
		});
		await expect(editor.getByText('Password required')).toBeVisible({ timeout: 30000 });
		const input = editor.getByPlaceholder('Document password');
		await input.fill('nope');
		await input.press('Enter');
		await expect(editor.getByText('The password was incorrect. Try again.')).toBeVisible({ timeout: 30000 });
		await editor.getByPlaceholder('Document password').fill('extend');
		await editor.getByRole('button', { name: 'Open document' }).click();
		await expect(editor.getByTestId('pdf-editor-page-indicator')).toContainText('Page 1 of 3', { timeout: 30000 });
		await expect(editor.getByTestId('pdf-editor-page')).toHaveCount(3);
	});
});

test.describe('combined Redact tool', () => {
	test('selects text when the press starts on text and drags an area elsewhere', async ({ page }) => {
		const editor = await openEditor(page);
		await editor.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Redact' }).click();
		await editor.getByRole('button', { name: /^Redact ·/ }).click();
		const span = editor.locator('.pdf-text-layer span').filter({ hasText: /\w{4,}/ }).first();
		await span.scrollIntoViewIfNeeded();
		const word = (await span.boundingBox())!;
		const y = word.y + word.height / 2;
		await page.mouse.move(word.x + 2, y, { steps: 3 });
		await page.mouse.down();
		await page.mouse.move(word.x + word.width - 2, y, { steps: 6 });
		await page.mouse.up();
		const pending = editor.getByTestId('pdf-editor-pending-redactions');
		await expect(pending).toHaveText('1 pending');
		await expect(editor.getByRole('region', { name: 'Redactions' }).getByRole('button', { name: /^Text page 1/ })).toHaveCount(1);

		// Off the text: an area mark.
		const surface = editor.getByTestId('pdf-editor-draw-surface');
		const box = (await surface.boundingBox())!;
		await page.mouse.move(box.x + 4, box.y + box.height - 60, { steps: 3 });
		await page.mouse.down();
		await page.mouse.move(box.x + 80, box.y + box.height - 20, { steps: 6 });
		await page.mouse.up();
		await expect(pending).toHaveText('2 pending');
		await expect(editor.getByRole('region', { name: 'Redactions' }).getByRole('button', { name: /^Area page 1/ })).toHaveCount(1);
	});
});

test.describe('pages panel', () => {
	test('inserts a blank page and appends a PDF, then downloads both', async ({ page }) => {
		const editor = await openEditor(page);
		const rows = editor.getByTestId('pdf-editor-page');
		await expect(rows).toHaveCount(3);
		await editor.getByRole('button', { name: 'Insert blank page after' }).click();
		await expect(rows).toHaveCount(4);
		await expect(rows.nth(1)).toHaveAttribute('data-source-page', '4');
		await expect(editor.getByTestId('pdf-editor-page-indicator')).toContainText('Page 2 of 4');

		const appended = await PDFDocument.create();
		appended.addPage([300, 400]);
		await editor.getByLabel('Append PDF file').setInputFiles({
			name: 'more.pdf',
			mimeType: 'application/pdf',
			buffer: Buffer.from(await appended.save())
		});
		await expect(rows).toHaveCount(5);

		const downloadPromise = page.waitForEvent('download', { timeout: 30000 });
		await editor.getByRole('button', { name: 'Download', exact: true }).click();
		const saved = await PDFDocument.load(await readFile((await (await downloadPromise).path()) as string));
		expect(saved.getPageCount()).toBe(5);
		expect(Math.round(saved.getPage(4).getWidth())).toBe(300);
	});
});

test.describe('form design', () => {
	test('adds a signature field, signs it in Fill mode and saves both', async ({ page }) => {
		// The docs page's second editor holds the AcroForm fixture, opened in Forms mode.
		const editor = await openEditor(page, 1);
		const formMode = editor.getByRole('group', { name: 'Form mode' });
		await formMode.getByRole('button', { name: 'Design' }).click();
		await editor.getByRole('button', { name: /^Signature field ·/ }).click();
		const surface = editor.getByTestId('pdf-editor-draw-surface');
		await surface.scrollIntoViewIfNeeded();
		const box = (await surface.boundingBox())!;
		await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.8);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.88, { steps: 5 });
		await page.mouse.up();
		await expect(editor.getByRole('region', { name: 'Signature field settings' })).toBeVisible();

		await formMode.getByRole('button', { name: 'Fill' }).click();
		await editor.getByRole('button', { name: 'Sign Signature field 1' }).click();
		const dialog = page.getByRole('dialog', { name: 'Create signature' });
		const pad = dialog.getByTestId('pdf-editor-signature-pad-signature');
		const padBox = (await pad.boundingBox())!;
		await page.mouse.move(padBox.x + 40, padBox.y + padBox.height * 0.7);
		await page.mouse.down();
		await page.mouse.move(padBox.x + 160, padBox.y + padBox.height * 0.3, { steps: 6 });
		await page.mouse.move(padBox.x + 260, padBox.y + padBox.height * 0.7, { steps: 6 });
		await page.mouse.up();
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect(dialog).toBeHidden();
		await expect(editor.locator('[data-testid="pdf-editor-annotation"][data-tool="signature"]')).toHaveCount(1);

		const downloadPromise = page.waitForEvent('download', { timeout: 30000 });
		await editor.getByRole('button', { name: 'Download', exact: true }).click();
		const saved = await PDFDocument.load(await readFile((await (await downloadPromise).path()) as string));
		expect(saved.getForm().getSignature('Signature field 1')).toBeTruthy();
		const subtypes = (saved.getPage(0).node.Annots()?.asArray() ?? []).map((ref) =>
			saved.context.lookup(ref, PDFDict).get(PDFName.of('Subtype'))?.toString()
		);
		expect(subtypes).toContain('/Stamp');
	});
});

test.describe('annotation tools', () => {
	test('places an image stamp from a picked PNG, keeping its size', async ({ page }) => {
		const editor = await openEditor(page);
		await editor.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Annotate' }).click();
		// A 40 x 20 PNG made in the page, so no binary fixture is needed.
		const png = await page.evaluate(() => {
			const canvas = document.createElement('canvas');
			canvas.width = 40;
			canvas.height = 20;
			const context = canvas.getContext('2d')!;
			context.fillStyle = '#16a34a';
			context.fillRect(0, 0, 40, 20);
			return canvas.toDataURL('image/png').split(',')[1]!;
		});
		await editor.getByRole('button', { name: /^Image ·/ }).click();
		const chooser = page.waitForEvent('filechooser');
		await editor.getByTestId('pdf-editor-draw-surface').click({ position: { x: 200, y: 200 } });
		await (await chooser).setFiles({ name: 'stamp.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
		const image = editor.locator('[data-testid="pdf-editor-annotation"] image');
		await expect(image).toHaveCount(1);
		await expect(image).toHaveAttribute('width', '40');
		await expect(image).toHaveAttribute('height', '20');
	});
});
