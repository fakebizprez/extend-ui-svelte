// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// The docs page loads tests/fixtures/rich.docx (served from static/fixtures):
// a report with styles, a table, an image, tracked changes, a comment, a
// footnote, a header and a footer.
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { expect, test, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';

const RICH = readFileSync('tests/fixtures/rich.docx');

/** A solid-color RGB PNG of the given size. */
function solidPng(width: number, height: number): Buffer {
	const table = Array.from({ length: 256 }, (_, n) => {
		let c = n;
		for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		return c >>> 0;
	});
	const crc = (bytes: Buffer) => {
		let c = 0xffffffff;
		for (const byte of bytes) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
		return (c ^ 0xffffffff) >>> 0;
	};
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
		const length = Buffer.alloc(4);
		length.writeUInt32BE(data.length);
		const sum = Buffer.alloc(4);
		sum.writeUInt32BE(crc(body));
		return Buffer.concat([length, body, sum]);
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header[8] = 8; // bit depth
	header[9] = 2; // RGB
	const rows = Buffer.alloc((width * 3 + 1) * height);
	for (let y = 0; y < height; y += 1) {
		for (let x = 0; x < width; x += 1) rows.set([37, 99, 235], y * (width * 3 + 1) + 1 + x * 3);
	}
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk('IHDR', header),
		chunk('IDAT', deflateSync(rows)),
		chunk('IEND', Buffer.alloc(0))
	]);
}

async function openEditor(page: Page): Promise<Locator> {
	await page.goto('/docx-editor');
	const editor = page.getByTestId('docx-editor-content');
	await expect(editor).toContainText('Quarterly Report', { timeout: 20000 });
	await expect(editor).toHaveAttribute('contenteditable', 'true');
	return editor;
}

/** Puts the caret at the end of the paragraph that contains `text`. */
async function caretAtEnd(paragraph: Locator): Promise<void> {
	await paragraph.click();
	await paragraph.page().keyboard.press('End');
}

async function download(page: Page): Promise<JSZip> {
	const downloadPromise = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download DOCX' }).click();
	const file = await downloadPromise;
	expect(file.suggestedFilename()).toBe('rich.docx');
	return JSZip.loadAsync(readFileSync((await file.path()) as string));
}

const paragraph = (editor: Locator, text: string) =>
	editor.locator('[data-kind="paragraph"]').filter({ hasText: text }).first();

test('renders the file: styles, runs, table, image and tracked changes', async ({ page }) => {
	const editor = await openEditor(page);
	const twelve = editor.getByText('twelve percent');
	await expect(twelve).toHaveCSS('font-weight', '700');
	await expect(twelve).toHaveCSS('color', 'rgb(192, 0, 0)');
	await expect(editor.locator('table td')).toHaveCount(8);
	await expect(editor.locator('img')).toHaveCount(1);
	await expect(editor.locator('[data-change="deletion"]')).toHaveText('promptly');
	await expect(page.getByRole('complementary', { name: 'Tracked changes' }).getByRole('listitem')).toHaveCount(2);
});

test('types with the keyboard and undoes with the toolbar and shortcuts', async ({ page }) => {
	const editor = await openEditor(page);
	const closing = paragraph(editor, 'Closing remarks');
	await caretAtEnd(closing);
	await page.keyboard.type(' typed here');
	await expect(closing).toHaveText('Closing remarks2 typed here');
	await page.keyboard.press('Enter');
	await page.keyboard.type('New line');
	await expect(paragraph(editor, 'New line')).toHaveText('New line');

	// Each burst of typing and each Enter is one undo step.
	await page.keyboard.press('ControlOrMeta+z');
	await expect(editor).not.toContainText('New line');
	await page.keyboard.press('ControlOrMeta+z');
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(closing).toHaveText('Closing remarks2');
	await page.getByRole('button', { name: 'Redo' }).click();
	await expect(closing).toHaveText('Closing remarks2 typed here');
	await page.keyboard.press('Control+y');
	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect(paragraph(editor, 'New line')).toBeVisible();
	await page.keyboard.press('Backspace');
	await expect(paragraph(editor, 'New lin')).toHaveText('New lin');
});

test('formats text: bold, font, size, color and highlight', async ({ page }) => {
	const editor = await openEditor(page);
	await caretAtEnd(paragraph(editor, 'Summary'));
	await page.keyboard.press('Enter');
	await page.keyboard.type('Styled words');
	await page.keyboard.press('Shift+Home');
	await page.keyboard.press('ControlOrMeta+b');
	await page.getByRole('combobox', { name: 'Font family' }).selectOption('Georgia');
	await page.getByRole('combobox', { name: 'Font size' }).selectOption('20');
	await page.getByRole('combobox', { name: 'Highlight color' }).selectOption('green');
	await page.getByLabel('Text color').fill('#c00000');

	const styled = editor.getByText('Styled words');
	await expect(styled).toHaveCSS('font-weight', '700');
	await expect(styled).toHaveCSS('font-family', /Georgia/);
	await expect(styled).toHaveCSS('font-size', '26.6667px');
	await expect(styled).toHaveCSS('color', 'rgb(192, 0, 0)');
	await expect(page.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');

	const zip = await download(page);
	const xml = await zip.file('word/document.xml')!.async('string');
	const run = xml.slice(xml.lastIndexOf('<w:r>', xml.indexOf('Styled words')), xml.indexOf('Styled words'));
	expect(run).toContain('<w:b/>');
	expect(run).toContain('w:ascii="Georgia"');
	expect(run).toContain('<w:sz w:val="40"/>');
	expect(run).toContain('<w:color w:val="C00000"/>');
	expect(run).toContain('<w:highlight w:val="green"/>');
});

test('inserts a table and adds rows and columns', async ({ page }) => {
	const editor = await openEditor(page);
	await caretAtEnd(paragraph(editor, 'Closing remarks'));
	await page.getByRole('button', { name: 'Insert table' }).click();
	const table = editor.locator('table').nth(1);
	await expect(table.locator('tr')).toHaveCount(3);
	await page.keyboard.type('Cell A');
	await page.keyboard.press('Tab');
	await page.keyboard.type('Cell B');
	await expect(table.locator('td').nth(1)).toHaveText('Cell B');

	const bar = page.getByRole('group', { name: 'Table' });
	await bar.getByRole('button', { name: 'Insert row below' }).click();
	await bar.getByRole('button', { name: 'Insert column left' }).click();
	await expect(table.locator('tr')).toHaveCount(4);
	await expect(table.locator('tr').first().locator('td')).toHaveCount(4);

	const zip = await download(page);
	const xml = await zip.file('word/document.xml')!.async('string');
	expect(xml.match(/<w:tbl>/g)).toHaveLength(2);
	expect(xml).toContain('Cell B');
});

test('inserts an image and resizes it', async ({ page }) => {
	const editor = await openEditor(page);
	await caretAtEnd(paragraph(editor, 'Closing remarks'));
	await page.getByTestId('docx-editor-image-input').setInputFiles({
		name: 'badge.png',
		mimeType: 'image/png',
		buffer: solidPng(64, 32)
	});
	const img = editor.locator('img').nth(1);
	await expect(img).toHaveCSS('width', '64px');
	await img.click();
	const width = page.getByRole('spinbutton', { name: 'Image width' });
	await expect(width).toHaveValue('64');
	await width.fill('128');
	await width.press('Enter');
	await expect(img).toHaveCSS('width', '128px');
	await expect(img).toHaveCSS('height', '64px');

	// Drag the corner handle 32px to the right.
	const handle = page.locator('.docx-image-handle');
	const box = (await handle.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2 + 16, box.y + box.height / 2, { steps: 4 });
	await page.mouse.move(box.x + box.width / 2 + 32, box.y + box.height / 2, { steps: 4 });
	await page.mouse.up();
	await expect(img).toHaveCSS('width', '160px');
	await expect(width).toHaveValue('160');

	const zip = await download(page);
	expect(zip.file('word/media/image2.png')).not.toBeNull();
	const rels = await zip.file('word/_rels/document.xml.rels')!.async('string');
	expect(rels).toContain('media/image2.png');
	const xml = await zip.file('word/document.xml')!.async('string');
	expect(xml).toContain(`<wp:extent cx="${160 * 9525}" cy="${80 * 9525}"/>`);
});

test('records tracked changes, accepts and rejects them, and exports w:ins and w:del', async ({ page }) => {
	const editor = await openEditor(page);
	await page.getByLabel('Track changes (suggesting)').check();
	await expect(page.getByRole('button', { name: 'Track changes' })).toHaveAttribute('aria-pressed', 'true');
	await caretAtEnd(paragraph(editor, 'Closing remarks'));
	await page.keyboard.type(' added');
	const panel = page.getByRole('complementary', { name: 'Tracked changes' });
	await expect(panel.getByRole('listitem')).toHaveCount(3);
	await expect(editor.locator('[data-change="insertion"]').last()).toHaveText(' added');

	await panel.getByRole('button', { name: 'Reject insertion “within 30 days” by Jordan Lee' }).click();
	await expect(paragraph(editor, 'Fees are due')).not.toContainText('within 30 days');
	await expect(panel.getByRole('listitem')).toHaveCount(2);

	const zip = await download(page);
	const xml = await zip.file('word/document.xml')!.async('string');
	// The new insertion carries the author from the docs page and an ISO date.
	expect(xml).toMatch(
		/<w:ins w:id="\d+" w:author="Docs reader" w:date="\d{4}-\d\d-\d\dT[\d:]+Z"><w:r>(?:(?!<\/w:r>).)*<w:t xml:space="preserve"> added<\/w:t><\/w:r><\/w:ins>/
	);
	expect(xml).toContain('<w:delText>promptly</w:delText>');
	expect(xml).not.toContain('within 30 days');

	await panel.getByRole('button', { name: 'Accept all' }).click();
	await expect(panel.getByText('No tracked changes')).toBeVisible();
	await expect(editor.locator('[data-change]')).toHaveCount(0);
});

test('exports an unedited file with every part kept', async ({ page }) => {
	await openEditor(page);
	const original = await JSZip.loadAsync(RICH);
	const zip = await download(page);
	expect(Object.keys(zip.files)).toEqual(Object.keys(original.files));
	for (const name of Object.keys(original.files)) {
		expect(await zip.file(name)!.async('string'), name).toBe(await original.file(name)!.async('string'));
	}
});

test('exports edits while keeping styles, numbering, comments, footnotes and sectPr', async ({ page }) => {
	const editor = await openEditor(page);
	await caretAtEnd(paragraph(editor, 'Summary'));
	await page.keyboard.type(' and outlook');
	const original = await JSZip.loadAsync(RICH);
	const zip = await download(page);
	for (const name of Object.keys(original.files).filter((name) => name !== 'word/document.xml')) {
		expect(await zip.file(name)!.async('string'), name).toBe(await original.file(name)!.async('string'));
	}
	const xml = await zip.file('word/document.xml')!.async('string');
	// The caret was after the bookmark end: the untouched run and the bookmark stay as they were.
	expect(xml).toContain(
		'<w:bookmarkStart w:id="0" w:name="_Toc1"/><w:r><w:t>Summary</w:t></w:r><w:bookmarkEnd w:id="0"/><w:r><w:t xml:space="preserve"> and outlook</w:t></w:r>'
	);
	expect(xml).toContain('<w:commentReference w:id="0"/>');
	expect(xml).toContain('<w:footnoteReference w:id="1"/>');
	expect(xml).toContain('<w:headerReference w:type="default" r:id="rId9"/>');
	expect(xml).toContain('w14:paraId="0A000003"');
});

test('read-only mode blocks edits but keeps download and zoom', async ({ page }) => {
	const editor = await openEditor(page);
	await page.getByLabel('Read-only').check();
	await expect(editor).toHaveAttribute('contenteditable', 'false');
	await expect(page.getByRole('button', { name: 'Bold' })).toBeDisabled();
	await expect(page.getByRole('button', { name: 'Download DOCX' })).toBeEnabled();
	await page.getByRole('combobox', { name: 'Zoom level' }).selectOption('150');
	await expect(editor).toHaveAttribute('style', /zoom: 150%/);
});

test('docs page lists the differences from upstream', async ({ page }) => {
	await page.goto('/docx-editor');
	const differences = page.getByRole('region', { name: 'Differences from upstream' });
	await expect(differences).toContainText('DocxEditorPreview');
	await expect(differences).toContainText('patches the original package');
	await expect(differences).toContainText('Port additions');
});

test('links selected text, adds a bottom border and exports both', async ({ page }) => {
	const editor = await openEditor(page);
	const closing = paragraph(editor, 'Closing remarks');
	await closing.getByText('Closing remarks').dblclick();
	await page.getByRole('button', { name: 'Link', exact: true }).click();
	await page.getByRole('textbox', { name: 'Link URL' }).fill('example.com/closing');
	await page.getByRole('button', { name: 'Apply' }).click();
	// The double-click selects the word "remarks2", which spans two runs.
	await expect(closing.locator('[data-link]')).toHaveText(['remarks', '2']);
	await expect(closing.locator('[data-link]').first()).toHaveAttribute('title', 'https://example.com/closing');

	await page.getByRole('button', { name: 'No Border' }).click();
	await page.getByRole('menuitemcheckbox', { name: 'Bottom Border' }).click();
	await expect(closing).toHaveCSS('border-bottom-style', 'solid');

	const zip = await download(page);
	const rels = await zip.file('word/_rels/document.xml.rels')!.async('string');
	const id = rels.match(/Id="(rId\d+)"[^>]*Target="https:\/\/example\.com\/closing" TargetMode="External"/)?.[1];
	expect(id).toBeTruthy();
	const xml = await zip.file('word/document.xml')!.async('string');
	// Attribute order depends on the browser's serializer.
	expect(xml).toMatch(new RegExp(`<w:hyperlink (?=[^>]*r:id="${id}")[^>]*><w:r>(?:(?!</w:hyperlink>).)*<w:t>remarks</w:t>`));
	expect(xml).toContain('<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="auto"/></w:pBdr>');
});

test('adds a comment on selected text, resolves one, and exports comments.xml and commentsExtended.xml', async ({ page }) => {
	const editor = await openEditor(page);
	const closing = paragraph(editor, 'Closing remarks');
	await closing.getByText('Closing remarks').dblclick();
	await page.getByRole('button', { name: 'Add comment' }).click();
	await page.getByRole('textbox', { name: 'Comment text' }).fill('Expand this section.');
	await page.getByRole('button', { name: 'Comment', exact: true }).click();

	const margin = page.getByRole('complementary', { name: 'Comments' });
	const added = margin.getByRole('listitem').filter({ hasText: 'Expand this section.' });
	await expect(added).toContainText('Docs reader');
	await expect(added.locator('[data-badge]')).toHaveText('Comment');
	const existing = margin.getByRole('listitem').filter({ hasText: 'Link the signed agreement.' });
	await existing.getByRole('button', { name: 'Resolve' }).click();
	await expect(existing.locator('[data-badge]')).toHaveText('Resolved');

	const zip = await download(page);
	const comments = await zip.file('word/comments.xml')!.async('string');
	expect(comments).toMatch(/<w:comment w:id="1" w:author="Docs reader" w:date="[^"]+" w:initials="DR">/);
	expect(comments).toContain('Expand this section.');
	const extended = await zip.file('word/commentsExtended.xml')!.async('string');
	expect(extended.match(/w15:done="1"/g)).toHaveLength(1);
	expect(extended.match(/w15:done="0"/g)).toHaveLength(1);
	const xml = await zip.file('word/document.xml')!.async('string');
	expect(xml).toMatch(/<w:commentRangeStart w:id="1"\/>.*<w:commentRangeEnd w:id="1"\/><w:r><w:commentReference w:id="1"\/><\/w:r>/);
});

test('shows comments, section columns and the page thumbnail rail', async ({ page }) => {
	const editor = await openEditor(page);
	await expect(page.getByTitle('Section columns')).toHaveText(/1 col/);
	await page.getByRole('button', { name: 'Show comments' }).click();
	const comments = page.getByRole('complementary', { name: 'Comments' });
	await expect(comments.getByRole('listitem')).toHaveCount(1);
	await expect(comments).toContainText('Avery Chen');
	await comments.getByRole('button', { name: /Show comment by Avery Chen/ }).click();
	await expect(editor).toBeFocused();

	await page.getByRole('button', { name: 'Toggle pages' }).click();
	const first = page.getByRole('button', { name: 'Page 1', exact: true });
	await expect(first).toHaveAttribute('aria-current', 'page');
	await expect(first).toContainText('Quarterly Report');
	await first.click();
	await page.getByRole('button', { name: 'Toggle pages' }).click();
	await expect(first).toBeHidden();
});

test('shows comment cards in the margin, level with their anchors', async ({ page }) => {
	await openEditor(page);
	await page.getByRole('button', { name: 'Contract with comments and edits' }).click();
	const editor = page.getByTestId('docx-editor-content');
	await expect(editor).toContainText('Master Services Agreement', { timeout: 20000 });
	await page.getByRole('button', { name: 'Show comments' }).click();
	const cards = page.getByRole('complementary', { name: 'Comments' }).getByRole('listitem');
	await expect(cards).toHaveCount(3);
	await expect(cards.locator('[data-badge]')).toHaveText(['Comment', 'Reply', 'Resolved']);

	const content = (await editor.boundingBox())!;
	const anchor = async (text: string) => (await editor.getByText(text, { exact: true }).boundingBox())!;
	const payment = await anchor('payment terms');
	const notice = await anchor('written notice');
	await expect
		.poll(async () => Math.abs((await cards.nth(0).boundingBox())!.y - payment.y))
		.toBeLessThan(4);
	const boxes = await Promise.all([0, 1, 2].map(async (n) => (await cards.nth(n).boundingBox())!));
	for (const box of boxes) expect(box.x).toBeGreaterThanOrEqual(content.x + content.width);
	// The reply shares its anchor, so it stacks right below the first card; the
	// third card sits at its anchor unless the cards above push it down.
	expect(Math.abs(boxes[1].y - (boxes[0].y + boxes[0].height + 8))).toBeLessThan(2);
	expect(Math.abs(boxes[2].y - Math.max(notice.y, boxes[1].y + boxes[1].height + 8))).toBeLessThan(4);
	// Turning comments on scrolls the margin into view.
	const scroller = (await page.locator('.docx-editor-scroll').boundingBox())!;
	expect(boxes[0].x + boxes[0].width).toBeLessThanOrEqual(scroller.x + scroller.width);
});

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/** A minimal Letter-size .docx with the given body content. */
async function docxWithBody(body: string): Promise<Buffer> {
	const zip = new JSZip();
	zip.file(
		'[Content_Types].xml',
		'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
			'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
			'<Default Extension="xml" ContentType="application/xml"/>' +
			'<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
	);
	zip.file(
		'_rels/.rels',
		'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
			'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
	);
	zip.file(
		'word/document.xml',
		`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W_NS}"><w:body>${body}` +
			'<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>'
	);
	return zip.generateAsync({ type: 'nodebuffer' });
}

/** Opens the docs page, then imports a generated .docx into the editor. */
async function openDocx(page: Page, name: string, body: string): Promise<Locator> {
	await openEditor(page);
	await page.getByTestId('docx-editor-upload-input').setInputFiles({
		name,
		mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		buffer: await docxWithBody(body)
	});
	const editor = page.getByTestId('docx-editor-content');
	await expect(editor).not.toContainText('Quarterly Report', { timeout: 20000 });
	return editor;
}

const pageCount = async (page: Page) =>
	Number(await page.getByTestId('docx-editor-pages').getAttribute('data-page-count'));

test('counts pages exactly, including blocks that were never on screen', async ({ page }) => {
	const sentence = 'Every paragraph in this long document wraps over several lines of the page. '.repeat(5);
	const body = Array.from({ length: 150 }, (_, n) => `<w:p><w:r><w:t>${n + 1}. ${sentence}</w:t></w:r></w:p>`).join('');
	const editor = await openDocx(page, 'long.docx', body);
	await expect(editor).toContainText('1. Every paragraph');

	// The real count: lay out every block, then slice the text height (11in
	// page less 1in margins = 864px, text starting 96px down) into pages.
	const expected = await editor.evaluate((content) => {
		const blocks = Array.from(content.children) as HTMLElement[];
		for (const block of blocks) block.style.contentVisibility = 'visible';
		const textTop = content.getBoundingClientRect().top + 96;
		const bottom = Math.max(...blocks.map((block) => block.getBoundingClientRect().bottom)) - textTop;
		for (const block of blocks) block.style.contentVisibility = '';
		return Math.ceil(bottom / 864 - 0.001);
	});
	expect(expected).toBeGreaterThan(10);

	await page.getByRole('button', { name: 'Toggle pages' }).click();
	await expect.poll(() => pageCount(page)).toBe(expected);
});

test('keeps the page count exact while edits add blocks with the rail open', async ({ page }) => {
	const sentence = 'Every paragraph in this long document wraps over several lines of the page. '.repeat(5);
	const body = Array.from({ length: 60 }, (_, n) => `<w:p><w:r><w:t>${n + 1}. ${sentence}</w:t></w:r></w:p>`).join('');
	const editor = await openDocx(page, 'growing.docx', body);
	await expect(editor).toContainText('1. Every paragraph');
	// The real count, from a full layout of every block (as in the test above).
	const realCount = () =>
		editor.evaluate((content) => {
			const blocks = Array.from(content.children) as HTMLElement[];
			for (const block of blocks) block.style.contentVisibility = 'visible';
			const textTop = content.getBoundingClientRect().top + 96;
			const bottom = Math.max(...blocks.map((block) => block.getBoundingClientRect().bottom)) - textTop;
			for (const block of blocks) block.style.contentVisibility = '';
			return Math.ceil(bottom / 864 - 0.001);
		});

	await page.getByRole('button', { name: 'Toggle pages' }).click();
	const before = await realCount();
	await expect.poll(() => pageCount(page)).toBe(before);

	// Each Enter adds a block; only the changed blocks are measured again.
	await editor.locator('p').first().click();
	for (let n = 0; n < 80; n++) await page.keyboard.press('Enter');
	const after = await realCount();
	expect(after).toBeGreaterThan(before);
	await expect.poll(() => pageCount(page)).toBe(after);
});

test('starts a new page at page breaks and page-break-before paragraphs', async ({ page }) => {
	const editor = await openDocx(
		page,
		'breaks.docx',
		'<w:p><w:r><w:t>First page</w:t></w:r></w:p>' +
			'<w:p><w:r><w:br w:type="page"/><w:t>Second page</w:t></w:r></w:p>' +
			'<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Third page</w:t></w:r></w:p>'
	);
	await expect(editor).toContainText('Third page');
	await page.getByRole('button', { name: 'Toggle pages' }).click();
	await expect.poll(() => pageCount(page)).toBe(3);
	// Each thumbnail is a scaled copy of the blocks on its page.
	const sheet = (n: number) => page.getByRole('button', { name: `Page ${n}`, exact: true }).locator('[data-page-sheet]');
	await expect(sheet(1)).toContainText('First page');
	await expect(sheet(2)).toContainText('Second page');
	await expect(sheet(2)).not.toContainText('Third page');
	await expect(sheet(3)).toHaveText('Third page');
	const box = await sheet(1).boundingBox();
	expect(box?.width).toBeCloseTo(92, 0);
	await page.getByRole('button', { name: 'Page 3', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Page 3', exact: true })).toHaveAttribute('aria-current', 'page');
});
