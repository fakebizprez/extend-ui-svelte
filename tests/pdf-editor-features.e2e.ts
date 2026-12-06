// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Real-browser checks of the editing features on the docs page: annotate,
// search, undo, forms, sign, redact and capture, down to the saved bytes.
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';

async function openEditor(page: Page, mode?: string, index = 0): Promise<Locator> {
	await page.goto('/pdf-editor');
	const editor = page.getByTestId('pdf-editor').nth(index);
	await expect(editor.getByTestId('pdf-editor-page-indicator')).toContainText(/Page 1 of \d/, {
		timeout: 30000
	});
	if (mode) await editor.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: mode }).click();
	return editor;
}

/** Client position of a page-space point on the previewed page. */
async function pagePoint(editor: Locator, x: number, y: number): Promise<{ x: number; y: number }> {
	const layer = editor.getByTestId('pdf-editor-page-layer');
	await expect(layer).toBeVisible();
	await editor.scrollIntoViewIfNeeded();
	const box = await layer.boundingBox();
	if (!box) throw new Error('page layer has no box');
	const scale = box.width / 612;
	return { x: box.x + x * scale, y: box.y + y * scale };
}

async function dragOnPage(page: Page, editor: Locator, from: [number, number], to: [number, number]): Promise<void> {
	const start = await pagePoint(editor, ...from);
	const end = await pagePoint(editor, ...to);
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(end.x, end.y, { steps: 6 });
	await page.mouse.up();
}

async function download(page: Page, editor: Locator): Promise<PDFDocument> {
	const downloadPromise = page.waitForEvent('download', { timeout: 30000 });
	await editor.getByRole('button', { name: 'Download', exact: true }).click();
	const file = await downloadPromise;
	return await PDFDocument.load(await readFile((await file.path()) as string));
}

function annotationSubtypes(pdf: PDFDocument, pageIndex: number): string[] {
	const annots = pdf.getPage(pageIndex).node.Annots();
	if (!annots) return [];
	return annots
		.asArray()
		.map((ref) => pdf.context.lookup(ref, PDFDict).get(PDFName.of('Subtype'))?.toString() ?? '');
}

test.use({ viewport: { width: 1440, height: 1100 } });

/** The docs page's second editor: the AcroForm fixture, opened in Forms mode. */
const FORM_EDITOR = 1;

/** Draw a zigzag on a signature pad, once signature_pad has loaded and sized it. */
async function drawOnPad(page: Page, pad: Locator): Promise<void> {
	await expect(pad).toHaveAttribute('data-pad-ready', 'true');
	const box = (await pad.boundingBox())!;
	await page.mouse.move(box.x + 40, box.y + box.height * 0.7);
	await page.mouse.down();
	for (const [dx, dy] of [
		[80, 0.3],
		[120, 0.75],
		[170, 0.25],
		[230, 0.7]
	] as const) {
		await page.mouse.move(box.x + dx, box.y + box.height * dy, { steps: 5 });
	}
	await page.mouse.up();
}

test.describe('sign', () => {
	test('draws a signature, places it on the page and saves it as an image stamp', async ({ page }) => {
		const editor = await openEditor(page, 'Sign', FORM_EDITOR);
		await editor.getByRole('option', { name: 'Page 2' }).click();
		await editor.getByRole('toolbar', { name: 'Sign tools' }).getByRole('button', { name: 'Create signature' }).click();
		const dialog = page.getByRole('dialog', { name: 'Create signature' });
		const pad = dialog.getByTestId('pdf-editor-signature-pad-signature');
		await drawOnPad(page, pad);
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect(dialog).toBeHidden();

		const panel = editor.getByRole('region', { name: 'Signatures' });
		await panel.getByRole('button', { name: 'Signature', exact: true }).click();
		// The "Sign here" line on page 2 is at PDF y 296: page y 496.
		const at = await pagePoint(editor, 275, 470);
		await page.mouse.click(at.x, at.y);
		await expect(editor.locator('[data-testid="pdf-editor-annotation"][data-tool="signature"]')).toHaveCount(1);

		const saved = await download(page, editor);
		// Page 2 also holds the notes and colors form widgets.
		expect(annotationSubtypes(saved, 1).filter((subtype) => subtype !== '/Widget')).toEqual(['/Stamp']);
	});

	test('draws initials on the pad that was hidden when signature_pad loaded', async ({ page }) => {
		const editor = await openEditor(page, 'Sign', FORM_EDITOR);
		await editor.getByRole('toolbar', { name: 'Sign tools' }).getByRole('button', { name: 'Create signature' }).click();
		const dialog = page.getByRole('dialog', { name: 'Create signature' });
		// Both pads load while the initials pad is hidden.
		await expect(dialog.getByTestId('pdf-editor-signature-pad-signature')).toHaveAttribute('data-pad-ready', 'true');
		await dialog.getByRole('button', { name: 'Initials', exact: true }).click();
		const pad = dialog.getByTestId('pdf-editor-signature-pad-initials');
		await drawOnPad(page, pad);
		// The backing store matches the displayed box, not 1x1.
		const size = await pad.evaluate((canvas: HTMLCanvasElement) => ({
			width: canvas.width,
			offsetWidth: canvas.offsetWidth,
			ratio: Math.max(window.devicePixelRatio || 1, 1)
		}));
		expect(size.width).toBe(Math.round(size.offsetWidth * size.ratio));
		await expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled();
	});

	test('draws the signature after a tab switch remounted its pad while Initials was chosen', async ({ page }) => {
		const editor = await openEditor(page, 'Sign', FORM_EDITOR);
		await editor.getByRole('toolbar', { name: 'Sign tools' }).getByRole('button', { name: 'Create signature' }).click();
		const dialog = page.getByRole('dialog', { name: 'Create signature' });
		await dialog.getByRole('button', { name: 'Initials', exact: true }).click();
		await dialog.getByRole('button', { name: 'Type' }).click();
		await dialog.getByRole('button', { name: 'Draw' }).click();
		await expect(dialog.getByTestId('pdf-editor-signature-pad-initials')).toHaveAttribute('data-pad-ready', 'true');
		await dialog.getByRole('button', { name: 'Signature', exact: true }).click();
		await drawOnPad(page, dialog.getByTestId('pdf-editor-signature-pad-signature'));
		await expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled();
	});

	test('keeps the pad busy until signature_pad has loaded', async ({ page }) => {
		const editor = await openEditor(page, 'Sign', FORM_EDITOR);
		// Hold back the signature_pad chunk. Built chunk names are hashes, so match its source.
		let release: () => void = () => {};
		const loaded = new Promise<void>((resolve) => (release = resolve));
		let held = false;
		await page.route(/\.js(\?|$)/, async (route) => {
			const response = await route.fetch();
			const body = await response.text();
			if (body.includes('velocityFilterWeight')) {
				held = true;
				await loaded;
			}
			await route.fulfill({ response, body });
		});
		await editor.getByRole('toolbar', { name: 'Sign tools' }).getByRole('button', { name: 'Create signature' }).click();
		const dialog = page.getByRole('dialog', { name: 'Create signature' });
		const pad = dialog.getByTestId('pdf-editor-signature-pad-signature');
		await expect(pad).toHaveAttribute('data-pad-ready', 'false');
		await expect(pad).toHaveAttribute('aria-busy', 'true');
		await expect(pad).toHaveCSS('pointer-events', 'none');
		const loading = pad.locator('..').getByText('Loading drawing pad…');
		await expect(loading).toBeVisible();
		await expect.poll(() => held).toBe(true);

		release();
		await drawOnPad(page, pad);
		await expect(loading).toBeHidden();
		await expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled();
	});

	test('uploads an image signature and keeps it for the next visit', async ({ page }) => {
		const editor = await openEditor(page, 'Sign', FORM_EDITOR);
		await editor.getByRole('region', { name: 'Signatures' }).getByRole('button', { name: 'Create signature' }).click();
		const dialog = page.getByRole('dialog', { name: 'Create signature' });
		await dialog.getByRole('button', { name: 'Upload' }).click();
		const png = Buffer.from(
			'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR42mNkYGD4z8DAwMAAAA0BAQAjxUzAAAAAAElFTkSuQmCC',
			'base64'
		);
		await dialog.locator('input[type="file"]').first().setInputFiles({ name: 'sig.png', mimeType: 'image/png', buffer: png });
		await expect(dialog.getByRole('img', { name: 'Uploaded signature' })).toBeVisible();
		await dialog.getByRole('button', { name: 'Save' }).click();

		await page.reload();
		const again = page.getByTestId('pdf-editor').nth(FORM_EDITOR);
		await expect(again.getByTestId('pdf-editor-page-indicator')).toContainText('Page 1 of 2', { timeout: 30000 });
		await again.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Sign' }).click();
		await expect(again.getByRole('region', { name: 'Signatures' }).getByRole('img', { name: 'Signature' })).toBeVisible();
	});
});

test.describe('forms', () => {
	test('fills fields over the page and saves the values into the PDF', async ({ page }) => {
		const editor = await openEditor(page, undefined, FORM_EDITOR);
		const name = editor.getByRole('textbox', { name: 'fullName' });
		await name.scrollIntoViewIfNeeded();
		await expect(name).toBeVisible();

		// The control sits over the field's widget: x 180, y 792 - 670 - 22 = 100 in page space.
		const at = await pagePoint(editor, 180, 100);
		const box = (await name.boundingBox())!;
		expect(Math.abs(box.x - at.x)).toBeLessThan(2);
		expect(Math.abs(box.y - at.y)).toBeLessThan(2);

		await name.fill('Ada Lovelace');
		await editor.getByRole('checkbox', { name: 'agree' }).check();
		await editor.getByRole('radio', { name: 'plan: pro' }).check();
		await editor.getByRole('combobox', { name: 'country' }).selectOption('Japan');
		await expect(page.getByTestId('pdf-editor-docs-form-values')).toContainText('"fullName":"Ada Lovelace"');

		await editor.getByRole('option', { name: 'Page 2' }).click();
		await editor.getByRole('textbox', { name: 'notes' }).fill('First line\nSecond line');
		await editor.getByRole('listbox', { name: 'colors' }).selectOption(['Red', 'Blue']);

		const saved = await download(page, editor);
		const form = saved.getForm();
		expect(form.getTextField('fullName').getText()).toBe('Ada Lovelace');
		expect(form.getCheckBox('agree').isChecked()).toBe(true);
		expect(form.getRadioGroup('plan').getSelected()).toBe('pro');
		expect(form.getDropdown('country').getSelected()).toEqual(['Japan']);
		expect(form.getTextField('notes').getText()).toBe('First line\nSecond line');
		expect(form.getOptionList('colors').getSelected()).toEqual(['Red', 'Blue']);
	});
});

/** Text of every page, read with PDF.js like a reader would. */
async function pageTexts(pdf: PDFDocument): Promise<string[]> {
	const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
	const task = pdfjs.getDocument({ data: await pdf.save(), verbosity: 0 });
	try {
		const loaded = await task.promise;
		const texts: string[] = [];
		for (let index = 1; index <= loaded.numPages; index += 1) {
			const content = await (await loaded.getPage(index)).getTextContent();
			texts.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
		}
		return texts;
	} finally {
		await task.destroy();
	}
}

test.describe('redact', () => {
	test('marks text and an area, applies them and saves the page without its text', async ({ page }) => {
		const editor = await openEditor(page, 'Redact', FORM_EDITOR);
		const tools = editor.getByRole('toolbar', { name: 'Redact tools' });
		// "Account number: 4111 1111 1111 1111" sits on baseline PDF y 630: page y 162.
		await tools.getByRole('button', { name: /^Mark area · / }).click();
		await dragOnPage(page, editor, [60, 146], [330, 168]);
		// "Routing number: 021000021" (about 150 pt wide) sits on baseline PDF y 610: page y 182.
		await tools.getByRole('button', { name: /^Mark text · / }).click();
		await dragOnPage(page, editor, [74, 178], [215, 178]);
		await expect(tools.getByTestId('pdf-editor-pending-redactions')).toHaveText('2 pending');
		const panel = editor.getByRole('region', { name: 'Redactions' });
		await expect(panel.getByTestId('pdf-editor-redaction-item').filter({ hasText: 'Text' })).toContainText('Routing number: 0210000');

		await tools.getByRole('button', { name: 'Apply all' }).click();
		await page.getByRole('dialog', { name: 'Apply 2 redactions?' }).getByRole('button', { name: 'Apply redactions' }).click();
		await expect(editor.getByTestId('pdf-editor-redaction-mark')).toHaveCount(0);
		await expect(editor.getByTestId('pdf-editor-redacted')).toHaveCount(2);
		await expect(editor.getByRole('option', { name: 'Page 1' }).getByTestId('pdf-editor-thumb-redacted')).toHaveCount(2);
		await expect(page.getByTestId('pdf-editor-docs-redactions')).toHaveText('2');
		await expect(editor.getByRole('button', { name: 'Undo' })).toBeDisabled();

		const saved = await download(page, editor);
		const [first, second] = await pageTexts(saved);
		expect(first?.trim()).toBe('');
		expect(second).toContain('Additional details');
		expect(saved.getPage(0).node.Resources()?.lookup(PDFName.of('Font'))).toBeUndefined();
		// Page 1's fields went with its content; page 2's stay fillable.
		expect(saved.getForm().getFields().map((field) => field.getName()).sort()).toEqual(['colors', 'notes']);
	});
});

test.describe('extension points', () => {
	test('shows the host toolbar action and page overlay', async ({ page }) => {
		const editor = await openEditor(page);
		await editor.getByRole('toolbar', { name: 'PDF editor toolbar' }).getByRole('button', { name: 'Share' }).click();
		await expect(page.getByTestId('pdf-editor-docs-share')).toHaveText('1');
		const overlay = editor.getByTestId('pdf-editor-preview').getByTestId('pdf-editor-docs-overlay');
		await expect(overlay).toHaveText('Docs overlay · page 1');
		// The overlay sits inside the page's top-right corner.
		const layer = (await editor.getByTestId('pdf-editor-page-layer').boundingBox())!;
		const box = (await overlay.boundingBox())!;
		expect(box.x + box.width).toBeLessThanOrEqual(layer.x + layer.width);
		expect(box.x + box.width).toBeGreaterThan(layer.x + layer.width - 20);
		expect(box.y).toBeGreaterThanOrEqual(layer.y);
	});
});

test.describe('selection menu', () => {
	test('runs a selectionActions entry and highlights from the menu over selected text', async ({ page }) => {
		const editor = await openEditor(page);
		// "Page number: 1" sits on baseline y 102 (12 pt).
		await dragOnPage(page, editor, [74, 97], [140, 97]);
		const menu = editor.getByRole('toolbar', { name: 'Text selection' });
		await expect(menu).toBeVisible();
		const selected = (await pagePoint(editor, 74, 90)).y;
		expect((await menu.boundingBox())!.y + (await menu.boundingBox())!.height).toBeLessThanOrEqual(selected);
		await menu.getByRole('button', { name: 'Quote' }).click();
		await expect(page.getByTestId('pdf-editor-docs-quote')).toContainText('quote: "Page numb');
		await expect(menu).toBeHidden();

		await dragOnPage(page, editor, [74, 97], [140, 97]);
		await menu.getByRole('button', { name: 'Highlight' }).click();
		await expect(editor.locator('[data-testid="pdf-editor-annotation"][data-tool="highlight"]')).toHaveCount(1);
		await expect(page.getByTestId('pdf-editor-docs-annotations')).toHaveText('1');
	});
});

test.describe('capture', () => {
	/** Size and pixel counts of a PNG, decoded in the browser. */
	async function pngStats(page: Page, bytes: Buffer): Promise<{ width: number; height: number; red: number; dark: number; total: number }> {
		return await page.evaluate(async (base64) => {
			const image = new Image();
			image.src = `data:image/png;base64,${base64}`;
			await image.decode();
			const canvas = document.createElement('canvas');
			canvas.width = image.naturalWidth;
			canvas.height = image.naturalHeight;
			const context = canvas.getContext('2d')!;
			context.drawImage(image, 0, 0);
			const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
			let red = 0;
			let dark = 0;
			for (let index = 0; index < data.length; index += 4) {
				const [r, g, b] = [data[index]!, data[index + 1]!, data[index + 2]!];
				if (r > 150 && g < 100 && b < 140) red += 1;
				if (r < 40 && g < 40 && b < 40) dark += 1;
			}
			return { width: canvas.width, height: canvas.height, red, dark, total: data.length / 4 };
		}, bytes.toString('base64'));
	}

	/** Capture an area with the camera button and download it from the Captured area dialog. */
	async function captureDownload(
		page: Page,
		editor: Locator,
		from: [number, number],
		to: [number, number]
	): Promise<{ name: string; bytes: Buffer }> {
		await editor.getByRole('button', { name: 'Capture area as image' }).click();
		await dragOnPage(page, editor, from, to);
		const dialog = page.getByRole('dialog', { name: 'Captured area' });
		await expect(dialog).toBeVisible({ timeout: 30000 });
		await expect(dialog.getByRole('img', { name: 'Captured area from page 1' })).toBeVisible();
		await expect(editor.getByRole('button', { name: 'Capture area as image' })).toHaveAttribute('aria-pressed', 'false');
		const downloadPromise = page.waitForEvent('download', { timeout: 30000 });
		await dialog.getByRole('button', { name: 'Download' }).click();
		const file = await downloadPromise;
		await expect(dialog).toBeHidden();
		return { name: file.suggestedFilename(), bytes: await readFile((await file.path()) as string) };
	}

	test('captures an area with its annotation at scale 2 and reports it to onCapture', async ({ page }) => {
		const editor = await openEditor(page, 'Annotate');
		await editor.getByRole('button', { name: /^Rectangle · / }).click();
		await dragOnPage(page, editor, [300, 300], [420, 380]);
		await expect(editor.getByTestId('pdf-editor-annotation')).toHaveCount(1);

		const shot = await captureDownload(page, editor, [280, 280], [440, 400]);
		expect(shot.name).toBe('sample-page-1.png');
		await expect(page.getByTestId('pdf-editor-docs-capture')).toHaveText(
			/^page 1, (159|160|161)×(119|120|121) pt at scale 2, image\/png$/
		);
		const stats = await pngStats(page, shot.bytes);
		expect(Math.abs(stats.width - 320)).toBeLessThanOrEqual(3);
		expect(Math.abs(stats.height - 240)).toBeLessThanOrEqual(3);
		// The rectangle's red outline is in the image, like upstream's withAnnotations capture.
		expect(stats.red).toBeGreaterThan(500);
	});

	test('captures applied redactions as black', async ({ page }) => {
		const editor = await openEditor(page, 'Redact', FORM_EDITOR);
		const tools = editor.getByRole('toolbar', { name: 'Redact tools' });
		await tools.getByRole('button', { name: /^Mark area · / }).click();
		await dragOnPage(page, editor, [60, 146], [330, 168]);
		await tools.getByRole('button', { name: 'Apply all' }).click();
		await page.getByRole('dialog', { name: 'Apply 1 redaction?' }).getByRole('button', { name: 'Apply redactions' }).click();
		await expect(editor.getByTestId('pdf-editor-redacted')).toHaveCount(1);

		const shot = await captureDownload(page, editor, [80, 150], [300, 164]);
		const stats = await pngStats(page, shot.bytes);
		expect(stats.dark / stats.total).toBeGreaterThan(0.99);
	});
});

test.describe('annotate', () => {
	test('draws a rectangle and a highlight and saves them as PDF annotations', async ({ page }) => {
		const editor = await openEditor(page, 'Annotate');
		await editor.getByRole('button', { name: /^Rectangle · / }).click();
		await dragOnPage(page, editor, [300, 300], [420, 380]);
		await expect(editor.getByTestId('pdf-editor-annotation')).toHaveCount(1);
		await expect(page.getByTestId('pdf-editor-docs-annotations')).toHaveText('1');

		// Select "Page number: 1" (baseline y 102, 12 pt) with the highlight tool.
		await editor.getByRole('button', { name: /^Highlight · / }).click();
		await dragOnPage(page, editor, [74, 97], [140, 97]);
		await expect(editor.locator('[data-testid="pdf-editor-annotation"][data-tool="highlight"]')).toHaveCount(1);

		const saved = await download(page, editor);
		expect(annotationSubtypes(saved, 0).sort()).toEqual(['/Highlight', '/Square']);
	});

	test('moves a selected annotation and undoes the move', async ({ page }) => {
		const editor = await openEditor(page, 'Annotate');
		await editor.getByRole('button', { name: /^Ellipse · / }).click();
		await dragOnPage(page, editor, [100, 400], [200, 460]);
		await editor.getByRole('button', { name: 'Select', exact: true }).click();
		const shape = editor.getByRole('button', { name: 'Ellipse by Docs reader' });
		const before = await shape.boundingBox();
		await dragOnPage(page, editor, [150, 430], [250, 480]);
		const after = await shape.boundingBox();
		expect(Math.round((after!.x - before!.x) / ((await pagePoint(editor, 1, 0)).x - (await pagePoint(editor, 0, 0)).x))).toBe(100);
		await editor.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(async () => (await shape.boundingBox())?.x).toBeCloseTo(before!.x, 0);
	});
});
