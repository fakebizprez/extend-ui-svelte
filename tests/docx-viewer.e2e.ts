// MIT License — Svelte 5 port of Extend UI docx-viewer. Upstream: extend-hq/ui (MIT).
import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';
import JSZip from 'jszip';

const EXPECTED_TEXT = 'Hello from the DOCX fixture';
const SECOND_TEXT = 'Second paragraph for the thumbnail sidebar.';

test('renders the fixture document text', async ({ page }) => {
	await page.goto('/docx-viewer');

	await expect(page.getByTestId('docx-viewer')).toBeVisible();
	await expect(page.getByTestId('docx-container')).toContainText(EXPECTED_TEXT, {
		timeout: 20000
	});
	await expect(page.getByTestId('docx-container')).toContainText(SECOND_TEXT);
	await expect(page.getByTestId('docx-page-indicator')).toContainText(/Page \d+ of \d+/);
});

test('toggles the thumbnail sidebar', async ({ page }) => {
	await page.goto('/docx-viewer');

	await expect(page.getByTestId('docx-container')).toContainText(EXPECTED_TEXT, {
		timeout: 20000
	});
	await expect(page.getByTestId('docx-thumbnails')).toHaveCount(0);

	await page.getByRole('button', { name: 'Toggle thumbnails' }).click();

	await expect(page.getByTestId('docx-thumbnails')).toBeVisible();
	await expect(page.getByRole('option', { name: 'Page 1' })).toBeVisible();
});

test('toggles dark mode from the toolbar', async ({ page }) => {
	await page.goto('/docx-viewer');

	const viewer = page.getByTestId('docx-viewer');
	await expect(viewer).toBeVisible();
	await expect(viewer).toHaveAttribute('data-dark', 'false');
	// The rendered document means the page has hydrated and handlers are live.
	await expect(page.getByTestId('docx-container')).toContainText(EXPECTED_TEXT, {
		timeout: 20000
	});

	await page.getByRole('switch', { name: 'Toggle dark mode' }).click();

	await expect(viewer).toHaveAttribute('data-dark', 'true');
	await expect(viewer).toHaveClass(/dark/);
});

test('starts at the upstream 50% zoom and fits the page width on request', async ({ page }) => {
	await page.goto('/docx-viewer');

	await expect(page.getByTestId('docx-container')).toContainText(EXPECTED_TEXT, {
		timeout: 20000
	});
	await expect(page.getByTestId('docx-zoom-level')).toHaveText('50%');

	await page.getByRole('combobox', { name: 'Zoom level' }).selectOption('fit-width');

	await expect(page.getByTestId('docx-zoom-level')).not.toHaveText('50%');
	// The zoomed page (with docx-preview's wrapper padding) spans the viewport's
	// content box, and the viewer itself does not grow wider than before.
	const viewerWidth = (await page.getByTestId('docx-viewer').boundingBox())?.width ?? 0;
	const widths = await page.evaluate(() => {
		const viewport = document.querySelector('[data-testid="docx-viewport"]') as HTMLElement;
		const wrapper = document.querySelector('.docx-wrapper') as HTMLElement;
		const style = getComputedStyle(viewport);
		const content =
			viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
		return { content, page: wrapper.getBoundingClientRect().width };
	});
	expect(Math.abs(widths.page - widths.content)).toBeLessThan(4);
	expect(viewerWidth).toBeLessThanOrEqual(page.viewportSize()?.width ?? 1280);
});

test('docs page lists the differences from upstream', async ({ page }) => {
	await page.goto('/docx-viewer');

	const differences = page.getByRole('region', { name: 'Differences from upstream' });
	await expect(differences).toContainText('DocxViewerPreview');
	await expect(differences).toContainText('className');
});

/** The fixture with its text swapped, so the upload is distinguishable from src. */
async function replacementDocx(text: string): Promise<Buffer> {
	const zip = await JSZip.loadAsync(readFileSync('tests/fixtures/sample.docx'));
	const xml = await zip.file('word/document.xml')!.async('string');
	zip.file('word/document.xml', xml.replace(EXPECTED_TEXT, text).replace(SECOND_TEXT, text));
	return zip.generateAsync({ type: 'nodebuffer' });
}

/** Resolves once the page has gone a full second without navigating. */
async function waitForSettledNavigation(page: Page): Promise<void> {
	let lastNavigation = Date.now();
	page.on('framenavigated', (frame) => {
		if (frame === page.mainFrame()) lastNavigation = Date.now();
	});
	await expect.poll(() => Date.now() - lastNavigation, { timeout: 20000 }).toBeGreaterThan(1000);
}

test('an upload made while the src is still loading is not overwritten by the late src', async ({
	page
}) => {
	const held: Route[] = [];
	await page.route('**/fixtures/sample.docx', (route) => {
		held.push(route);
	});
	// Every load renders into its own detached element, and docx-preview's
	// wrapper is appended there only once that render is done. Count the ones
	// carrying the src text, so the test knows when the stale render finished.
	await page.addInitScript((marker) => {
		const append = Node.prototype.appendChild;
		Node.prototype.appendChild = function <T extends Node>(this: Node, node: T): T {
			if (
				node instanceof Element &&
				node.classList.contains('docx-wrapper') &&
				node.textContent?.includes(marker)
			) {
				const counter = window as { __srcRenders?: number };
				counter.__srcRenders = (counter.__srcRenders ?? 0) + 1;
			}
			return append.call(this, node) as T;
		};
	}, EXPECTED_TEXT);
	await page.goto('/docx-viewer');
	await waitForSettledNavigation(page);
	await expect(page.getByRole('status')).toContainText('Loading document', { timeout: 20000 });

	const uploaded = 'Uploaded replacement document';
	await page.getByTestId('docx-file-input').setInputFiles({
		name: 'replacement.docx',
		mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		buffer: await replacementDocx(uploaded)
	});
	const documentEl = page.getByTestId('docx-container');
	await expect(documentEl).toContainText(uploaded, { timeout: 20000 });

	// Release the slow src fetch now; its late render must not reach the DOM.
	const srcResponse = page.waitForResponse('**/fixtures/sample.docx');
	await page.unroute('**/fixtures/sample.docx');
	for (const route of held) await route.continue().catch(() => {});
	await srcResponse;
	// Wait until the stale src render has finished in its own element.
	await expect
		.poll(() => page.evaluate(() => (window as { __srcRenders?: number }).__srcRenders ?? 0), {
			timeout: 20000
		})
		.toBeGreaterThan(0);
	// Let its .then (where a stale render could commit) and the DOM update run.
	await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve))));

	await expect(documentEl).toContainText(uploaded);
	await expect(documentEl).not.toContainText(EXPECTED_TEXT);
});

/** The fixture rebuilt with one paragraph per page, separated by page breaks. */
async function multiPageDocx(pageCount: number): Promise<Buffer> {
	const zip = await JSZip.loadAsync(readFileSync('tests/fixtures/sample.docx'));
	const pagesXml = Array.from({ length: pageCount }, (_, index) => {
		const pageBreak = index < pageCount - 1 ? '<w:r><w:br w:type="page"/></w:r>' : '';
		return `<w:p><w:r><w:t>Generated page ${index + 1}</w:t></w:r>${pageBreak}</w:p>`;
	}).join('');
	const xml = await zip.file('word/document.xml')!.async('string');
	zip.file('word/document.xml', xml.replace(/<w:body>[\s\S]*?(<w:sectPr)/, `<w:body>${pagesXml}$1`));
	return zip.generateAsync({ type: 'nodebuffer' });
}

test('large documents only lay out and paint the pages near the viewport', async ({ page }) => {
	await page.goto('/docx-viewer');
	await waitForSettledNavigation(page);
	await expect(page.getByTestId('docx-container')).toContainText(EXPECTED_TEXT, {
		timeout: 20000
	});

	await page.getByTestId('docx-file-input').setInputFiles({
		name: 'long.docx',
		mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		buffer: await multiPageDocx(30)
	});
	await expect(page.getByTestId('docx-page-indicator')).toContainText('of 30', { timeout: 20000 });

	// checkVisibility on a page's content reports whether the browser skips rendering it.
	const renderedPages = () =>
		page.evaluate(
			() =>
				Array.from(document.querySelectorAll<HTMLElement>('[data-docx-page]'))
					.filter((section) =>
						section.firstElementChild?.checkVisibility({ contentVisibilityAuto: true })
					)
					.map((section) => Number(section.dataset.docxPage))
		);
	// Wait for the first page to paint before counting, or an empty list passes too early.
	await expect.poll(renderedPages).toContain(1);
	expect((await renderedPages()).length).toBeLessThan(8);

	await page.getByTestId('docx-viewport').evaluate((viewport) => {
		viewport.scrollTop = viewport.scrollHeight;
	});
	await expect.poll(renderedPages).toContain(30);
	expect(await renderedPages()).not.toContain(1);
});

const HOSTILE_LINKS: Record<string, string> = {
	'JS LINK': 'javascript:void(window.__pwned=document.domain)',
	'DATA LINK': 'data:text/html,<script>opener.__pwned=1</script>',
	'VB LINK': 'vbscript:msgbox(1)',
	'SAFE LINK': 'https://example.com/terms'
};

/** The fixture rebuilt with one external hyperlink per HOSTILE_LINKS entry. */
async function hyperlinkDocx(): Promise<Buffer> {
	const zip = await JSZip.loadAsync(readFileSync('tests/fixtures/sample.docx'));
	const entries = Object.entries(HOSTILE_LINKS);
	const escape = (value: string) =>
		value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
	zip.file(
		'word/_rels/document.xml.rels',
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
			'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
			entries
				.map(
					([, target], index) =>
						`<Relationship Id="rIdLink${index}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escape(target)}" TargetMode="External"/>`
				)
				.join('') +
			'</Relationships>'
	);
	const paragraphs = entries
		.map(
			([text], index) =>
				`<w:p><w:hyperlink r:id="rIdLink${index}"><w:r><w:t>${text}</w:t></w:r></w:hyperlink></w:p>`
		)
		.join('');
	zip.file(
		'word/document.xml',
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
			'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
			`<w:body>${paragraphs}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`
	);
	return zip.generateAsync({ type: 'nodebuffer' });
}

test('hyperlinks with javascript:, data:, or vbscript: targets never run when clicked', async ({
	page
}) => {
	await page.goto('/docx-viewer');
	await waitForSettledNavigation(page);
	await expect(page.getByTestId('docx-container')).toContainText(EXPECTED_TEXT, {
		timeout: 20000
	});

	await page.getByTestId('docx-file-input').setInputFiles({
		name: 'links.docx',
		mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		buffer: await hyperlinkDocx()
	});
	const documentEl = page.getByTestId('docx-container');
	await expect(documentEl).toContainText('SAFE LINK', { timeout: 20000 });
	// Log each link click once it has bubbled past the viewer's own handler.
	await page.evaluate(() => {
		const log: (string | null)[] = [];
		(window as { __linkClicks?: (string | null)[] }).__linkClicks = log;
		document.addEventListener('click', (event) => {
			const anchor = event.target instanceof Element ? event.target.closest('a') : null;
			if (anchor) log.push(anchor.getAttribute('href'));
		});
	});

	for (const text of ['JS LINK', 'DATA LINK', 'VB LINK']) {
		const link = documentEl.locator('a', { hasText: text });
		await expect(link, text).not.toHaveAttribute('href');
		await link.click();
	}
	// Every click reached the document with no href to follow...
	await expect
		.poll(() => page.evaluate(() => (window as { __linkClicks?: (string | null)[] }).__linkClicks))
		.toEqual([null, null, null]);
	// ...and any navigation task a click could have queued has had its turn.
	await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve))));

	expect(page.url()).toMatch(/\/docx-viewer$/);
	expect(await page.evaluate(() => (window as { __pwned?: unknown }).__pwned ?? null)).toBeNull();
	await expect(documentEl.locator('a', { hasText: 'SAFE LINK' })).toHaveAttribute(
		'href',
		HOSTILE_LINKS['SAFE LINK']
	);
});

// A 4x4 opaque red PNG.
const RED_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC',
	'base64'
);

/** The fixture rebuilt around a legacy VML picture (w:pict / v:imagedata) of RED_PNG. */
async function vmlPictureDocx(): Promise<Buffer> {
	const zip = await JSZip.loadAsync(readFileSync('tests/fixtures/sample.docx'));
	const types = await zip.file('[Content_Types].xml')!.async('string');
	zip.file(
		'[Content_Types].xml',
		types.replace('<Default Extension="xml"', '<Default Extension="png" ContentType="image/png"/><Default Extension="xml"')
	);
	zip.file('word/media/red.png', RED_PNG);
	zip.file(
		'word/_rels/document.xml.rels',
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
			'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
			'<Relationship Id="rIdVml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/red.png"/>' +
			'</Relationships>'
	);
	zip.file(
		'word/document.xml',
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
			'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:v="urn:schemas-microsoft-com:vml">' +
			'<w:body><w:p><w:r><w:t>VML PICTURE</w:t></w:r></w:p><w:p><w:r><w:pict>' +
			'<v:shape id="pic" style="width:120pt;height:60pt"><v:imagedata r:id="rIdVml"/></v:shape>' +
			'</w:pict></w:r></w:p><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>'
	);
	return zip.generateAsync({ type: 'nodebuffer' });
}

test('legacy VML pictures keep their embedded data:image source and render', async ({ page }) => {
	await page.goto('/docx-viewer');
	await waitForSettledNavigation(page);
	await expect(page.getByTestId('docx-container')).toContainText(EXPECTED_TEXT, {
		timeout: 20000
	});

	await page.getByTestId('docx-file-input').setInputFiles({
		name: 'vml.docx',
		mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		buffer: await vmlPictureDocx()
	});
	const documentEl = page.getByTestId('docx-container');
	await expect(documentEl).toContainText('VML PICTURE', { timeout: 20000 });

	const image = documentEl.locator('svg image');
	await expect(image).toHaveCount(1);
	await expect(image).toHaveAttribute('href', /^data:image\/png;base64,/);
	// The picture actually paints: it has a non-zero on-screen box.
	const box = await image.boundingBox();
	expect(box?.width ?? 0).toBeGreaterThan(0);
	expect(box?.height ?? 0).toBeGreaterThan(0);
});

/** Page number with the most visible height in the document viewport (rendered positions). */
function mostVisiblePage(page: Page): Promise<number> {
	return page.getByTestId('docx-viewport').evaluate((viewport) => {
		const bounds = viewport.getBoundingClientRect();
		let best = 0;
		let bestVisible = 0;
		for (const section of viewport.querySelectorAll<HTMLElement>('[data-docx-page]')) {
			const rect = section.getBoundingClientRect();
			const visible = Math.min(rect.bottom, bounds.bottom) - Math.max(rect.top, bounds.top);
			if (visible > bestVisible) [best, bestVisible] = [Number(section.dataset.docxPage), visible];
		}
		return best;
	});
}

for (const zoom of ['50', '100', 'fit-width']) {
	test(`at zoom ${zoom}, Next walks every page and the indicator follows scrolling`, async ({
		page
	}) => {
		await page.goto('/docx-viewer');
		await waitForSettledNavigation(page);
		await expect(page.getByTestId('docx-container')).toContainText(EXPECTED_TEXT, {
			timeout: 20000
		});
		await page.getByTestId('docx-file-input').setInputFiles({
			name: 'eight.docx',
			mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
			buffer: await multiPageDocx(8)
		});
		const indicator = page.getByTestId('docx-page-indicator');
		await expect(indicator).toContainText('of 8', { timeout: 20000 });
		await page.getByRole('combobox', { name: 'Zoom level' }).selectOption(zoom);
		const viewport = page.getByTestId('docx-viewport');
		await viewport.evaluate((element) => element.scrollTo({ top: 0 }));
		await expect(indicator).toHaveText(/Page\s+1\s+of 8/);

		for (let target = 2; target <= 8; target += 1) {
			await page.getByRole('button', { name: 'Next page' }).click();
			await expect(indicator).toHaveText(new RegExp(`Page\\s+${target}\\s+of 8`));
			// The page jumped to is on screen.
			const visible = await page.locator(`[data-docx-page="${target}"]`).evaluate((section) => {
				const viewportRect = section.closest('[data-testid="docx-viewport"]')!.getBoundingClientRect();
				const rect = section.getBoundingClientRect();
				return rect.bottom > viewportRect.top && rect.top < viewportRect.bottom;
			});
			expect(visible, `page ${target} visible`).toBe(true);
		}
		await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();

		// Free scrolling: the indicator names the most visible page.
		for (const fraction of [0.15, 0.4, 0.65]) {
			await viewport.evaluate((element, f) => {
				element.scrollTop = (element.scrollHeight - element.clientHeight) * f;
			}, fraction);
			const expected = await mostVisiblePage(page);
			await expect(indicator).toHaveText(new RegExp(`Page\\s+${expected}\\s+of 8`));
		}
	});
}

test('the thumbnail listbox moves through pages with the arrow, Home, and End keys', async ({
	page
}) => {
	await page.goto('/docx-viewer');
	await waitForSettledNavigation(page);
	await expect(page.getByTestId('docx-container')).toContainText(EXPECTED_TEXT, {
		timeout: 20000
	});
	await page.getByTestId('docx-file-input').setInputFiles({
		name: 'eight.docx',
		mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		buffer: await multiPageDocx(8)
	});
	const indicator = page.getByTestId('docx-page-indicator');
	await expect(indicator).toContainText('of 8', { timeout: 20000 });
	await page.getByRole('button', { name: 'Toggle thumbnails' }).click();
	const listbox = page.getByRole('listbox', { name: 'DOCX pages' });

	await listbox.focus();
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('ArrowDown');
	await expect(indicator).toHaveText(/Page\s+3\s+of 8/);
	await expect(page.getByRole('option', { name: 'Page 3' })).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('End');
	await expect(indicator).toHaveText(/Page\s+8\s+of 8/);
	await expect(page.getByRole('option', { name: 'Page 8' })).toBeInViewport();
	await page.keyboard.press('ArrowUp');
	await expect(indicator).toHaveText(/Page\s+7\s+of 8/);
	await page.keyboard.press('Home');
	await expect(indicator).toHaveText(/Page\s+1\s+of 8/);
	await expect(listbox).toBeFocused();
});

test('a new upload shows only the loading surface until it is ready, like upstream', async ({
	page
}) => {
	await page.goto('/docx-viewer');
	await waitForSettledNavigation(page);
	const documentEl = page.getByTestId('docx-container');
	await expect(documentEl).toContainText(EXPECTED_TEXT, { timeout: 20000 });

	// Hold the next DOCX read until released. JSZip reads uploads with
	// Blob.arrayBuffer (FileReader as a fallback).
	await page.evaluate(() => {
		const held: Array<() => void> = [];
		const originalArrayBuffer = Blob.prototype.arrayBuffer;
		const originalRead = FileReader.prototype.readAsArrayBuffer;
		Blob.prototype.arrayBuffer = function (this: Blob) {
			return new Promise<ArrayBuffer>((resolve, reject) =>
				held.push(() => originalArrayBuffer.call(this).then(resolve, reject))
			);
		};
		FileReader.prototype.readAsArrayBuffer = function (blob: Blob) {
			held.push(() => originalRead.call(this, blob));
		};
		(window as unknown as { __releaseDocx: () => void }).__releaseDocx = () => {
			Blob.prototype.arrayBuffer = originalArrayBuffer;
			FileReader.prototype.readAsArrayBuffer = originalRead;
			for (const read of held.splice(0)) read();
		};
	});
	const uploaded = 'Uploaded replacement document';
	await page.getByTestId('docx-file-input').setInputFiles({
		name: 'replacement.docx',
		mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		buffer: await replacementDocx(uploaded)
	});

	await expect(page.getByRole('status')).toHaveText('Loading document…');
	await expect(documentEl).toBeHidden();
	await expect(page.getByText(EXPECTED_TEXT)).toBeHidden();

	await page.evaluate(() => (window as unknown as { __releaseDocx: () => void }).__releaseDocx());
	await expect(documentEl).toBeVisible({ timeout: 20000 });
	await expect(documentEl).toContainText(uploaded);
	await expect(page.getByRole('status')).toHaveCount(0);
});

/** Opens the docs demo's annotated contract (tests/fixtures/annotated.docx). */
async function openReviewedContract(page: Page): Promise<void> {
	await page.goto('/docx-viewer');
	// The first document means the page has hydrated and handlers are live.
	await expect(page.getByTestId('docx-container')).toContainText(EXPECTED_TEXT, {
		timeout: 20000
	});
	await page.getByRole('button', { name: 'Contract with comments and edits' }).click();
	await expect(page.getByTestId('docx-container')).toContainText('Master Services Agreement', {
		timeout: 20000
	});
}

test('shows comments and tracked changes from a reviewed document', async ({ page }) => {
	await openReviewedContract(page);

	const cards = page.getByTestId('docx-annotation-card');
	await expect(cards).toHaveCount(5);
	await expect(page.locator('[data-testid="docx-annotation-card"] .docx-annotation-badge')).toHaveText([
		'Comment',
		'Reply',
		'Removed',
		'Inserted',
		'Resolved'
	]);
	await expect(cards.first()).toContainText('Avery Chen');
	await expect(cards.first()).toContainText('payment terms');
	await expect(cards.first()).toContainText('Confirm net 30 with finance.');

	const container = page.getByTestId('docx-container');
	const deleted = container.locator('del');
	await expect(deleted).toHaveText('promptly');
	expect(await deleted.evaluate((node) => getComputedStyle(node).textDecorationLine)).toBe(
		'line-through'
	);
	const anchor = container.locator('.docx-comment-anchor').first();
	await expect(anchor).toHaveText('payment terms');
	expect(await anchor.evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe(
		'rgba(0, 0, 0, 0)'
	);
});

test('switches comments and tracked changes off and on', async ({ page }) => {
	await openReviewedContract(page);
	const container = page.getByTestId('docx-container');

	await page.getByRole('switch', { name: 'Show tracked changes' }).click();
	await expect(container.locator('del')).toBeHidden();
	await expect(container.locator('ins')).toHaveText('within 30 days');
	expect(
		await container.locator('ins').evaluate((node) => getComputedStyle(node).textDecorationLine)
	).toBe('none');
	await expect(page.getByTestId('docx-annotation-card')).toHaveCount(3);

	await page.getByRole('switch', { name: 'Show comments' }).click();
	await expect(page.getByTestId('docx-annotations')).toHaveCount(0);
	expect(
		await container
			.locator('.docx-comment-anchor')
			.first()
			.evaluate((node) => getComputedStyle(node).backgroundColor)
	).toBe('rgba(0, 0, 0, 0)');

	await page.getByRole('switch', { name: 'Show tracked changes' }).click();
	await expect(container.locator('del')).toBeVisible();
	await expect(page.getByTestId('docx-annotation-card')).toHaveCount(2);
});

test('a card scrolls to its text and document text selects its card', async ({ page }) => {
	await openReviewedContract(page);
	await page.getByRole('combobox', { name: 'Zoom level' }).selectOption('100');
	const viewport = page.getByTestId('docx-viewport');
	const resolved = page.getByTestId('docx-annotation-card').last();

	await resolved.click();

	const anchor = page.getByTestId('docx-container').locator('[data-docx-comment="2"]');
	await expect(anchor).toHaveAttribute('data-active', 'true');
	await expect(resolved).toHaveAttribute('aria-current', 'true');
	await expect(anchor).toBeInViewport();
	await expect(page.getByTestId('docx-page-indicator')).toContainText('Page 2 of 2');
	expect(await viewport.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);

	await viewport.evaluate((node) => node.scrollTo({ top: 0 }));
	await page.getByTestId('docx-container').locator('ins').click();
	await expect(page.getByTestId('docx-annotation-card').nth(3)).toHaveAttribute(
		'aria-current',
		'true'
	);
});

test('the outline and in-document links jump to headings', async ({ page }) => {
	await openReviewedContract(page);
	await page.getByRole('combobox', { name: 'Zoom level' }).selectOption('100');
	const url = page.url();

	await page.getByRole('button', { name: 'Toggle outline' }).click();
	const outline = page.getByTestId('docx-outline');
	await expect(outline.getByRole('button')).toHaveText([
		'Master Services Agreement',
		'Payment',
		'Termination'
	]);
	await outline.getByRole('button', { name: 'Termination' }).click();

	const heading = page.getByTestId('docx-container').locator('[data-docx-outline]').last();
	await expect(heading).toBeInViewport();
	await expect(outline.getByRole('button', { name: 'Termination' })).toHaveAttribute(
		'aria-current',
		'location'
	);
	await expect(page.getByTestId('docx-page-indicator')).toContainText('Page 2 of 2');

	await outline.getByRole('button', { name: 'Master Services Agreement' }).click();
	await expect(page.getByTestId('docx-page-indicator')).toContainText('Page 1 of 2');
	await page.getByTestId('docx-container').getByRole('link', { name: 'Termination' }).click();
	await expect(heading).toBeInViewport();
	await expect(page.getByTestId('docx-page-indicator')).toContainText('Page 2 of 2');
	expect(page.url()).toBe(url);
});

test('a zoomed page wider than the viewport scrolls instead of being cut off on the left', async ({
	page
}) => {
	await page.setViewportSize({ width: 900, height: 800 });
	await page.goto('/docx-viewer');
	await expect(page.getByTestId('docx-container')).toContainText(EXPECTED_TEXT, {
		timeout: 20000
	});
	await page.getByRole('combobox', { name: 'Zoom level' }).selectOption('200');

	const viewport = page.getByTestId('docx-viewport');
	const section = page.getByTestId('docx-container').locator('section').first();
	const viewportBox = await viewport.boundingBox();
	const sectionBox = await section.boundingBox();
	expect(sectionBox!.x).toBeGreaterThanOrEqual(viewportBox!.x);
	expect(await viewport.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
});
