// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib';

const READY = { timeout: 30000 };

/** Draws a zig-zag stroke across the dialog's pad with the mouse. */
async function drawOnPad(page: Page, pad: Locator): Promise<void> {
	const box = await pad.boundingBox();
	expect(box).not.toBeNull();
	if (!box) return;
	const startX = box.x + box.width * 0.15;
	const midY = box.y + box.height / 2;
	const step = (box.width * 0.7) / 12;
	await page.mouse.move(startX, midY);
	await page.mouse.down();
	for (let i = 1; i <= 12; i += 1) {
		await page.mouse.move(startX + i * step, midY + (i % 2 === 0 ? -1 : 1) * box.height * 0.25, {
			steps: 3
		});
	}
	await page.mouse.up();
}

/** Opens the dialog with `trigger`, draws, and confirms. */
async function signWith(page: Page, trigger: Locator): Promise<void> {
	await trigger.click();
	const dialog = page.getByRole('dialog');
	const pad = dialog.getByTestId('e-signature-pad');
	await expect(pad).toHaveAttribute('data-pad-ready', 'true', READY);
	await drawOnPad(page, pad);
	const confirm = dialog.getByRole('button', { name: 'Confirm' });
	await expect(confirm).toBeEnabled();
	await confirm.click();
	await expect(dialog).toHaveCount(0);
}

function field(scope: Locator, id: string): Locator {
	return scope.locator(`[data-testid="e-signature-field"][data-field-id="${id}"]`);
}

function fieldCard(scope: Locator, id: string): Locator {
	return scope.locator(`[data-testid="e-signature-field-card"][data-field-id="${id}"]`);
}

/** Decoded content streams of every page of a saved PDF. */
async function pageContents(path: string): Promise<string[]> {
	const doc = await PDFDocument.load(await readFile(path));
	return doc.getPages().map((pdfPage) => {
		const contents = pdfPage.node.Contents();
		const streams = !contents
			? []
			: contents instanceof PDFArray
				? contents.asArray().map((ref) => doc.context.lookup(ref))
				: [contents];
		return streams
			.map((stream) =>
				stream instanceof PDFRawStream ? new TextDecoder().decode(decodePDFRawStream(stream).decode()) : ''
			)
			.join('\n');
	});
}

/** Strings shown with `<hex> Tj` per page of a saved PDF. */
async function stampedText(path: string): Promise<string[][]> {
	return (await pageContents(path)).map((text) =>
		[...text.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)].map(([, hex]) =>
			(hex.match(/../g) ?? []).map((pair) => String.fromCharCode(parseInt(pair, 16))).join('')
		)
	);
}

/** Images drawn per page of a saved PDF: their CTM translate and scale. */
async function stampedImages(path: string) {
	return (await pageContents(path)).map((text) => {
		const images: { x: number; y: number; width: number; height: number }[] = [];
		let translate = [0, 0];
		let scale = [1, 1];
		for (const line of text.split('\n')) {
			const parts = line.trim().split(/\s+/);
			if (parts.at(-1) === 'cm') {
				const [a, , , d, e, f] = parts.slice(0, 6).map(Number);
				if (a === 1 && d === 1 && (e !== 0 || f !== 0)) translate = [e, f];
				else if (e === 0 && f === 0 && (a !== 1 || d !== 1)) scale = [a, d];
			} else if (parts.at(-1) === 'Do') {
				images.push({ x: translate[0], y: translate[1], width: scale[0], height: scale[1] });
			} else if (parts.at(-1) === 'Q') {
				translate = [0, 0];
				scale = [1, 1];
			}
		}
		return images;
	});
}

test('signing the field through the dialog marks it signed and overlays the drawing', async ({ page }) => {
	await page.goto('/e-signature');
	const scope = page.getByTestId('e-signature').first();
	await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);

	const overlay = field(scope, 'signature-1');
	await expect(overlay).toBeVisible(READY);
	await expect(overlay).toHaveAttribute('data-status', 'pending');
	await expect(scope.getByRole('button', { name: 'Export signed PDF' })).toBeDisabled();

	await overlay.click();
	const dialog = page.getByRole('dialog', { name: 'Add signature' });
	await expect(dialog).toBeVisible();
	await expect(dialog.getByRole('button', { name: 'Confirm' })).toBeDisabled();
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toHaveCount(0);

	await signWith(page, overlay);

	await expect(overlay).toHaveAttribute('data-status', 'signed');
	await expect(overlay.locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
	await expect(fieldCard(scope, 'signature-1')).toContainText('Signed');
	await expect(scope.getByRole('button', { name: 'Export signed PDF' })).toBeEnabled();
});

test("the overlay sits at upstream's bbox on the rendered page", async ({ page }) => {
	await page.goto('/e-signature');
	const scope = page.getByTestId('e-signature').first();
	await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);

	const pageBox = await scope.locator('[data-page-number="1"]').boundingBox();
	const fieldBox = await field(scope, 'signature-1').boundingBox();
	expect(pageBox && fieldBox).toBeTruthy();
	if (!pageBox || !fieldBox) return;
	expect((fieldBox.x - pageBox.x) / pageBox.width).toBeCloseTo(300 / 612, 2);
	expect((fieldBox.y - pageBox.y) / pageBox.height).toBeCloseTo(504 / 792, 2);
	expect(fieldBox.width / pageBox.width).toBeCloseTo(250 / 612, 2);
	expect(fieldBox.height / pageBox.height).toBeCloseTo(58 / 792, 2);
});

test('the dialog guide takes the field aspect ratio and ink lands under the pointer', async ({ page }) => {
	await page.goto('/e-signature');
	const scope = page.getByTestId('e-signature').first();
	await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);
	await field(scope, 'signature-1').click();

	const dialog = page.getByRole('dialog');
	const pad = dialog.getByTestId('e-signature-pad');
	await expect(pad).toHaveAttribute('data-pad-ready', 'true', READY);
	const guide = await dialog.getByTestId('e-signature-guide').boundingBox();
	expect(guide).not.toBeNull();
	if (!guide) return;
	expect(guide.width / guide.height).toBeCloseTo(250 / 58, 1);

	const box = (await pad.boundingBox())!;
	const points = [
		{ x: Math.round(box.width * 0.8), y: Math.round(box.height * 0.3) },
		{ x: Math.round(box.width * 0.3), y: Math.round(box.height * 0.7) }
	];
	for (const point of points) {
		await page.mouse.move(box.x + point.x - 12, box.y + point.y);
		await page.mouse.down();
		await page.mouse.move(box.x + point.x + 12, box.y + point.y, { steps: 6 });
		await page.mouse.up();
	}
	const inked = await pad.evaluate((element, targets) => {
		const canvas = element as HTMLCanvasElement;
		const rect = canvas.getBoundingClientRect();
		const context = canvas.getContext('2d');
		if (!context) return targets.map(() => false);
		return targets.map(({ x, y }) => {
			const bx = Math.round((x * canvas.width) / rect.width);
			const by = Math.round((y * canvas.height) / rect.height);
			const { data } = context.getImageData(bx - 2, by - 2, 5, 5);
			for (let i = 3; i < data.length; i += 4) if (data[i] > 0) return true;
			return false;
		});
	}, points);
	expect(inked).toEqual([true, true]);
});

test('exporting stamps the signature into the field box of the downloaded PDF', async ({ page }) => {
	await page.goto('/e-signature');
	const scope = page.getByTestId('e-signature').first();
	await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);
	await signWith(page, field(scope, 'signature-1'));

	const downloadPromise = page.waitForEvent('download');
	await scope.getByRole('button', { name: 'Export signed PDF' }).click();
	const download = await downloadPromise;

	expect(download.suggestedFilename()).toBe('sample-signed.pdf');
	await expect(page.getByTestId('e-signature-last-download')).toHaveText(
		'Last download: sample-signed.pdf'
	);
	const images = await stampedImages((await download.path())!);
	expect(images.map((list) => list.length)).toEqual([1, 0, 0]);
	const [image] = images[0];
	expect(image.x).toBeCloseTo(300);
	expect(image.y).toBeCloseTo(230);
	expect(image.width).toBeCloseTo(250);
	expect(image.height).toBeCloseTo(58);
});

test('several fields on different pages export together once all are signed', async ({ page }) => {
	await page.goto('/e-signature');
	const scope = page.getByTestId('e-signature').nth(1);
	await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);
	const exportButton = scope.getByRole('button', { name: 'Export signed PDF' });

	await signWith(page, fieldCard(scope, 'buyer-signature').getByRole('button', { name: 'Sign' }));
	await expect(page.getByTestId('e-signature-contract-progress')).toHaveText('1 of 2 fields signed');
	await expect(exportButton).toBeDisabled();
	await signWith(page, fieldCard(scope, 'seller-signature').getByRole('button', { name: 'Sign' }));
	await expect(page.getByTestId('e-signature-contract-progress')).toHaveText('2 of 2 fields signed');
	await expect(exportButton).toBeEnabled();

	const downloadPromise = page.waitForEvent('download');
	await scope.getByRole('button', { name: 'Download signed PDF' }).click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toBe('contract-signed.pdf');
	const images = await stampedImages((await download.path())!);
	expect(images.map((list) => list.length)).toEqual([1, 1, 0]);
	expect(images[0][0].x).toBeCloseTo(72);
	expect(images[1][0].x).toBeCloseTo(320);
	expect(images[1][0].y).toBeCloseTo(792 - 710);
});

for (const width of [1280, 390]) {
	test(`the panel sits beside the viewer or below it at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await page.goto('/e-signature');
		const scope = page.getByTestId('e-signature').first();
		await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);
		// The docs column stops just short of upstream's 900px breakpoint; widen
		// the block to see the side-by-side split.
		if (width >= 900) await scope.evaluate((element) => (element.style.width = '1100px'));

		const card = (await scope.boundingBox())!;
		const viewer = (await scope.getByTestId('e-signature-viewer-pane').boundingBox())!;
		const panel = (await scope.getByTestId('e-signature-fields-panel').boundingBox())!;
		if (width >= 900) {
			expect(panel.x).toBeGreaterThanOrEqual(viewer.x + viewer.width - 1);
			expect(panel.width / card.width).toBeGreaterThan(0.2);
		} else {
			expect(panel.y).toBeGreaterThanOrEqual(viewer.y + viewer.height - 1);
		}
		// Page overlays scroll with the page inside the viewport; check the chrome.
		const chrome = scope.locator('button:not([data-testid="e-signature-field"])');
		for (const button of await chrome.all()) {
			if (!(await button.isVisible())) continue;
			const box = (await button.boundingBox())!;
			expect(box.x).toBeGreaterThanOrEqual(card.x - 1);
			expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width + 1);
		}
	});
}

test('initials draw in their own dialog and signing fills the date field', async ({ page }) => {
	await page.goto('/e-signature');
	const scope = page.getByTestId('e-signature').nth(2);
	await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);
	const today = await page.evaluate(() => new Date().toLocaleDateString());
	const date = field(scope, 'date-signed');
	await expect(date).toHaveAttribute('data-status', 'pending');

	await field(scope, 'tenant-initials').click();
	await expect(page.getByRole('dialog', { name: 'Add initials' })).toBeVisible();
	await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

	await signWith(page, field(scope, 'tenant-signature'));
	await expect(date).toHaveAttribute('data-status', 'signed');
	await expect(date).toHaveText(today);
	await expect(fieldCard(scope, 'date-signed')).toContainText(today);
	await expect(scope.getByRole('button', { name: 'Export signed PDF' })).toBeDisabled();

	await signWith(page, field(scope, 'tenant-initials'));
	const downloadPromise = page.waitForEvent('download');
	await scope.getByRole('button', { name: 'Export signed PDF' }).click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toBe('lease-signed.pdf');
	const path = (await download.path())!;
	const images = await stampedImages(path);
	expect(images.map((list) => list.length)).toEqual([2, 0, 0]);
	expect(images[0].map((image) => Math.round(image.x)).sort((x, y) => x - y)).toEqual([72, 320]);
	// The fixture has its own page text; the stamp is appended after it.
	const [first, ...rest] = await stampedText(path);
	expect(first.at(-1)).toBe(today);
	expect(first.filter((text) => text === today)).toHaveLength(1);
	expect(rest.flat()).not.toContain(today);
});

test('clicking a date field writes today and clearing it empties the field', async ({ page }) => {
	await page.goto('/e-signature');
	const scope = page.getByTestId('e-signature').nth(2);
	await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);
	const today = await page.evaluate(() => new Date().toLocaleDateString());

	await field(scope, 'date-signed').click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(field(scope, 'date-signed')).toHaveText(today);
	const card = fieldCard(scope, 'date-signed');
	await expect(card.getByRole('button', { name: 'Update date' })).toBeVisible();
	await card.getByRole('button', { name: 'Clear' }).click();
	await expect(field(scope, 'date-signed')).toHaveAttribute('data-status', 'pending');
	await expect(card.getByRole('button', { name: 'Add date' })).toBeVisible();
});

test('each signer signs their own colored fields and export waits for required ones', async ({ page }) => {
	await page.goto('/e-signature');
	const scope = page.getByTestId('e-signature').nth(3);
	await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);
	const today = await page.evaluate(() => new Date().toLocaleDateString());
	const signingAs = scope.getByRole('radiogroup', { name: 'Signing as' });
	const exportButton = scope.getByRole('button', { name: 'Export signed PDF' });
	const badge = scope.getByTestId('e-signature-document-status');
	const signerRow = (id: string) => scope.locator(`[data-testid="e-signature-signer"][data-signer-id="${id}"]`);

	await expect(badge).toHaveText('Awaiting signatures');
	await expect(scope).toHaveAttribute('data-document-status', 'pending');
	await expect(scope.getByText('0 of 4 required fields signed')).toBeVisible();
	await expect(exportButton).toHaveAccessibleDescription('Sign every required field to export.');
	await expect(signerRow('buyer')).toHaveAttribute('data-status', 'pending');

	// The docs page binds activeSignerId to the buyer.
	await expect(signingAs.getByRole('radio', { name: 'Jordan Lee' })).toBeChecked();
	const cards = scope.getByTestId('e-signature-field-card');
	await expect(cards).toHaveCount(3);
	await expect(field(scope, 'seller-signature')).toBeDisabled();
	await expect(field(scope, 'seller-signature')).toHaveAccessibleName(
		'Seller signature, assigned to Sam Patel'
	);
	const buyerColor = await field(scope, 'buyer-signature').evaluate((el) => getComputedStyle(el).borderTopColor);
	const sellerColor = await field(scope, 'seller-signature').evaluate((el) => getComputedStyle(el).borderTopColor);
	expect(buyerColor).not.toBe(sellerColor);

	await signWith(page, field(scope, 'buyer-signature'));
	await expect(field(scope, 'buyer-date')).toHaveText(today);
	await expect(field(scope, 'seller-date')).toHaveAttribute('data-status', 'pending');
	await expect(exportButton).toBeDisabled();
	await expect(signerRow('buyer')).toHaveAttribute('data-status', 'signed');
	await expect(signerRow('buyer')).toContainText('Signed');
	await expect(signerRow('seller')).toContainText('Pending');
	await expect(badge).toHaveText('Partially signed');
	await expect(scope.getByText('2 of 4 required fields signed')).toBeVisible();
	await expect(page.getByTestId('e-signature-agreement-status')).toHaveText('Document status: in-progress');

	// The radio is visually hidden inside its row; click the row as a pointer user does.
	const seller = signingAs.getByRole('radio', { name: 'Sam Patel' });
	await signingAs.locator('label', { has: page.getByRole('radio', { name: 'Sam Patel' }) }).click();
	await expect(seller).toBeChecked();
	await expect(page.getByTestId('e-signature-active-signer')).toHaveText('Signing as: Sam Patel');
	await expect(field(scope, 'buyer-signature')).toBeDisabled();
	await signWith(page, field(scope, 'seller-signature'));
	await expect(field(scope, 'seller-date')).toHaveText(today);
	// The witness initials are optional.
	await expect(fieldCard(scope, 'witness-initials')).toContainText('Optional');
	await expect(exportButton).toBeEnabled();
	await expect(exportButton).not.toHaveAccessibleDescription(/./);
	await expect(badge).toHaveText('Completed');
	await expect(scope).toHaveAttribute('data-document-status', 'completed');
	await expect(signerRow('seller')).toHaveAttribute('data-status', 'signed');
	await expect(page.getByTestId('e-signature-agreement-status')).toHaveText('Document status: completed');

	const downloadPromise = page.waitForEvent('download');
	await exportButton.click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toBe('purchase-agreement-signed.pdf');
	const path = (await download.path())!;
	expect((await stampedImages(path)).map((list) => list.length)).toEqual([2, 0, 0]);
	expect((await stampedText(path))[0].filter((text) => text === today)).toHaveLength(2);
});

/** The editable demo's bound box: [page, x, y, width, height]. */
async function editableBox(page: Page): Promise<number[]> {
	const text = (await page.getByTestId('e-signature-editable-box').textContent()) ?? '';
	return (text.match(/\d+/g) ?? []).map(Number);
}

test('an editable field drags to a new spot and exports there', async ({ page }) => {
	await page.goto('/e-signature');
	const scope = page.getByTestId('e-signature').nth(4);
	await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);
	const overlay = field(scope, 'signature-1');
	await overlay.scrollIntoViewIfNeeded();
	expect(await editableBox(page)).toEqual([1, 300, 504, 250, 58]);

	const pageBox = (await scope.locator('[data-page-number="1"]').boundingBox())!;
	const before = (await overlay.boundingBox())!;
	const scale = pageBox.width / 612;
	await page.mouse.move(before.x + 20, before.y + 10);
	await page.mouse.down();
	await page.mouse.move(before.x - 80, before.y - 90, { steps: 8 });
	await page.mouse.up();

	await expect(page.getByRole('dialog')).toHaveCount(0);
	const [pageNumber, x, y, width, height] = await editableBox(page);
	expect([pageNumber, width, height]).toEqual([1, 250, 58]);
	expect(x).toBeCloseTo(300 - 100 / scale, -1);
	expect(y).toBeCloseTo(504 - 100 / scale, -1);
	const after = (await overlay.boundingBox())!;
	expect(after.x - before.x).toBeCloseTo(-100, -1);

	// A plain click still signs.
	await signWith(page, overlay);
	const downloadPromise = page.waitForEvent('download');
	await scope.getByRole('button', { name: 'Export signed PDF' }).click();
	const download = await downloadPromise;
	const [image] = (await stampedImages((await download.path())!))[0];
	expect(image.x).toBeCloseTo(x, -0.5);
	expect(image.y).toBeCloseTo(792 - y - 58, -0.5);
});

test('Draw mode gives the field a new box, also on a rotated page', async ({ page }) => {
	await page.goto('/e-signature');
	const scope = page.getByTestId('e-signature').nth(4);
	await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);
	const draw = scope.getByRole('button', { name: 'Draw' });
	const pageOne = scope.locator('[data-page-number="1"]');
	await pageOne.scrollIntoViewIfNeeded();

	/** Drags across the page between two fractions of its on-screen box. */
	async function dragAcross(from: [number, number], to: [number, number]) {
		const box = (await pageOne.boundingBox())!;
		await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 6 });
		await page.mouse.up();
	}

	await draw.click();
	await expect(draw).toHaveAttribute('aria-pressed', 'true');
	await dragAcross([0.1, 0.1], [0.5, 0.2]);
	await expect(draw).toHaveAttribute('aria-pressed', 'false');
	const [, x, y, width, height] = await editableBox(page);
	expect([x, y, width, height].map((value) => Math.round(value / 5))).toEqual(
		[61, 79, 245, 79].map((value) => Math.round(value / 5))
	);

	// Turned a quarter clockwise, the page's top-left corner sits at the top right.
	await scope.getByRole('button', { name: 'Rotate clockwise' }).click();
	await expect(pageOne).toHaveAttribute('data-rotation', '90');
	await draw.click();
	await dragAcross([0.9, 0.1], [0.8, 0.5]);
	const [, rx, ry, rw, rh] = await editableBox(page);
	// Screen right-to-left is page top-to-bottom, screen top-to-bottom is page left-to-right.
	expect([rx, ry].map((value) => Math.round(value / 10))).toEqual([Math.round(61 / 10), Math.round(79 / 10)]);
	expect(rw).toBeGreaterThan(rh);
});

test("fields, dragging and the block's toolbar actions work with the pages sidebar and search open", async ({
	page
}) => {
	await page.goto('/e-signature');
	const scope = page.getByTestId('e-signature').nth(4);
	await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);

	// Draw and the signed download share the viewer's toolbar with its sidebar and search.
	const toolbar = scope.getByRole('toolbar', { name: 'PDF viewer toolbar' });
	for (const name of ['Pages sidebar', 'Search text', 'Draw', 'Download signed PDF']) {
		await expect(toolbar.getByRole('button', { name, exact: true })).toBeVisible();
	}

	const sidebar = toolbar.getByRole('button', { name: 'Pages sidebar' });
	await sidebar.click();
	await expect(sidebar).toHaveAttribute('aria-pressed', 'true');
	await expect(scope.getByRole('listbox', { name: 'Pages' }).getByRole('option')).toHaveCount(3);
	await toolbar.getByRole('button', { name: 'Search text', exact: true }).click();
	await scope.getByRole('searchbox', { name: 'Search text' }).fill('page number');
	await expect(scope.getByTestId('pdf-search-status')).toHaveText('1 / 3');
	const pageOne = scope.locator('[data-page-number="1"]');
	await expect(pageOne.locator('[data-testid="pdf-search-highlight"]').first()).toBeVisible();

	// The field keeps its bbox on the page and stays on top of the text layer and highlights.
	const overlay = field(scope, 'signature-1');
	await overlay.scrollIntoViewIfNeeded();
	const pageBox = (await pageOne.boundingBox())!;
	const before = (await overlay.boundingBox())!;
	const scale = pageBox.width / 612;
	expect(before.x - pageBox.x).toBeCloseTo(300 * scale, 0);
	expect(before.y - pageBox.y).toBeCloseTo(504 * scale, 0);
	const onTop = await overlay.evaluate((element) => {
		const rect = element.getBoundingClientRect();
		const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
		return hit?.closest('[data-testid="e-signature-field"]') === element;
	});
	expect(onTop).toBe(true);

	// Dragging moves the field without selecting page text.
	await page.mouse.move(before.x + 20, before.y + 10);
	await page.mouse.down();
	await page.mouse.move(before.x - 40, before.y - 60, { steps: 8 });
	await page.mouse.up();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	const [, x, y] = await editableBox(page);
	expect(x).toBeCloseTo(300 - 60 / scale, -1);
	expect(y).toBeCloseTo(504 - 70 / scale, -1);
	expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');

	// A click still signs, and the toolbar's download stamps the moved box.
	await signWith(page, overlay);
	const downloadPromise = page.waitForEvent('download');
	await toolbar.getByRole('button', { name: 'Download signed PDF' }).click();
	const download = await downloadPromise;
	const [image] = (await stampedImages((await download.path())!))[0];
	expect(image.x).toBeCloseTo(x, -0.5);
	expect(image.y).toBeCloseTo(792 - y - 58, -0.5);
});

test('dark mode is parent-controlled and the drawing area stays white', async ({ page }) => {
	await page.goto('/e-signature');
	const scope = page.getByTestId('e-signature').first();
	await expect(scope).toHaveAttribute('data-pdf-ready', 'true', READY);
	await expect(scope.getByRole('switch')).toHaveCount(0);

	await page.getByLabel('Dark mode').check();
	await expect(scope).toHaveAttribute('data-dark', 'true');
	await field(scope, 'signature-1').click();
	const pad = page.getByRole('dialog').getByTestId('e-signature-pad');
	await expect(pad).toHaveAttribute('data-pad-ready', 'true', READY);
	await expect(pad).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});

test('several instances on the page add no duplicate landmarks (axe landmark-unique)', async ({ page }) => {
	await page.goto('/e-signature');
	await expect(page.getByTestId('e-signature')).toHaveCount(6);

	const names = await page.evaluate(() =>
		[...document.querySelectorAll('section[aria-label], aside, nav, main, [role="region"]')]
			.filter((element) => element.closest('[data-testid="e-signature"]'))
			.map((element) => element.getAttribute('aria-label'))
	);
	expect(names).toEqual([]);
});

test('docs page lists the differences from upstream', async ({ page }) => {
	await page.goto('/e-signature');

	const differences = page.getByRole('region', { name: 'Differences from upstream' });
	await expect(differences).toContainText('ESignatureBlock');
	await expect(differences).toContainText('signed-document.pdf');
});
