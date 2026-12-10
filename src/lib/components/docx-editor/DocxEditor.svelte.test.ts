// MIT License — Svelte 5 port of Extend UI docx-editor. Upstream: extend-hq/ui (MIT).
// Component tests: run in the Vitest client (jsdom) project against the real
// fixtures (tests/fixtures/rich.docx and sample.docx), served by a fetch stub.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import DocxEditor, { ensureDocxExtension, formatDocumentName } from './DocxEditor.svelte';
import { listComments, rangeOf } from './commands.js';
import { blocksToEditorHtml, elementToBlocks } from './export.js';
import { DocxEditorPreview } from './index.js';
import { paragraphText, type ParagraphNode } from './model.js';
import { openDocxPackage } from './package.js';

// Pass-through spy, so a test can await a load the editor has abandoned.
vi.mock('./package.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./package.js')>();
	return { ...actual, openDocxPackage: vi.fn(actual.openDocxPackage) };
});
import { writeDomSelection } from './render.js';

/** Required upstream props: dark mode is parent-controlled. */
const DARK = { isDark: false, onIsDarkChange: () => {} };

const RICH = new Uint8Array(readFileSync('tests/fixtures/rich.docx'));
const SAMPLE = new Uint8Array(readFileSync('tests/fixtures/sample.docx'));
const ANNOTATED = new Uint8Array(readFileSync('tests/fixtures/annotated.docx'));
const SAMPLE_TEXT = 'Hello from the DOCX fixture';

const FILES: Record<string, Uint8Array> = {
	'https://example.com/rich.docx': RICH,
	'https://example.com/annotated.docx': ANNOTATED,
	'https://example.com/a.docx': SAMPLE,
	'https://example.com/b.docx': SAMPLE,
	'https://example.com/garbage.docx': new TextEncoder().encode('not a zip')
};

function respond(bytes: Uint8Array | undefined) {
	return {
		ok: Boolean(bytes),
		status: bytes ? 200 : 404,
		arrayBuffer: async () => (bytes ?? new Uint8Array()).slice().buffer
	};
}

const fetchMock = vi.fn(async (url: string) => respond(FILES[url]));

beforeEach(() => {
	fetchMock.mockClear();
	fetchMock.mockImplementation(async (url: string) => respond(FILES[url]));
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

const content = () => screen.getByTestId('docx-editor-content');
const paragraphs = () => [...content().querySelectorAll<HTMLElement>('[data-kind="paragraph"]')];
const paragraphWith = (text: string) => paragraphs().find((p) => p.textContent?.startsWith(text))!;
const changeCount = () =>
	within(screen.getByRole('complementary', { name: 'Tracked changes' })).getAllByRole('listitem')
		.length;

async function renderRich(props: Record<string, unknown> = {}) {
	const result = render(DocxEditor, { ...DARK, src: 'https://example.com/rich.docx', ...props });
	await vi.waitFor(() => expect(content()).toHaveTextContent('Quarterly Report'));
	return result;
}

/**
 * jsdom has no layout: for this test, stack the top-level blocks 20px apart
 * below a 96px top margin; every other element sits at 0.
 */
function stackBlocks(): void {
	const boxes = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
		this: HTMLElement
	) {
		const parent = this.parentElement;
		const index = parent?.dataset.testid === 'docx-editor-content' ? [...parent.children].indexOf(this) : -1;
		const top = index < 0 ? 0 : 96 + index * 20;
		const height = index < 0 ? 0 : 20;
		return { x: 0, y: top, top, left: 0, width: 600, height, right: 600, bottom: top + height } as DOMRect;
	});
	onTestFinished(() => boxes.mockRestore());
}

/** Puts the browser selection on model offsets of a paragraph (focus first, like a click). */
function place(paragraph: HTMLElement, from: number, to = from): void {
	content().focus();
	const id = paragraph.dataset.blockId!;
	writeDomSelection(content(), document.getSelection(), rangeOf(id, from, id, to));
}

function input(inputType: string, data?: string): InputEvent {
	const event = new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true });
	content().dispatchEvent(event);
	return event;
}

function type(text: string): void {
	for (const char of text) input('insertText', char);
}

describe('DocxEditor', () => {
	describe('states', () => {
		it('shows the upstream empty state with an Upload DOCX button when no src is given', async () => {
			render(DocxEditor, { ...DARK });
			expect(screen.getByText('Upload a DOCX to edit')).toBeVisible();
			expect(fetchMock).not.toHaveBeenCalled();
			const upload = screen.getByTestId('docx-editor-upload-input') as HTMLInputElement;
			const click = vi.spyOn(upload, 'click').mockImplementation(() => {});
			await fireEvent.click(screen.getByRole('button', { name: 'Upload DOCX' }));
			expect(click).toHaveBeenCalledTimes(1);
			expect(upload).toHaveAttribute(
				'accept',
				'.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
			);
			// Like upstream: without a document only Import stays available.
			expect(screen.getByRole('switch', { name: 'Toggle dark mode' })).toBeDisabled();
			expect(screen.getByRole('button', { name: 'Zoom in' })).toBeDisabled();
			expect(screen.getByRole('button', { name: 'Download DOCX' })).toBeDisabled();
			expect(screen.getByRole('button', { name: 'Import DOCX' })).toBeEnabled();
		});

		it('shows loading, then the document text with its runs, tables and images', async () => {
			let release!: () => void;
			const gate = new Promise<void>((resolve) => (release = resolve));
			fetchMock.mockImplementationOnce(async (url: string) => {
				await gate;
				return respond(FILES[url]);
			});
			render(DocxEditor, { ...DARK, src: 'https://example.com/rich.docx' });
			expect(await screen.findByTestId('docx-editor-loading')).toBeVisible();
			expect(screen.getByRole('button', { name: 'Import DOCX' })).toBeDisabled();
			expect(content()).not.toBeVisible();
			release();

			await vi.waitFor(() => expect(content()).toHaveTextContent('Quarterly Report'));
			expect(content()).toBeVisible();
			expect(content()).toHaveAttribute('contenteditable', 'true');
			expect(paragraphWith('Revenue grew').textContent).toContain('twelve percent');
			expect(content().querySelectorAll('table')).toHaveLength(1);
			expect(content().querySelectorAll('img')).toHaveLength(1);
			expect(screen.queryByTestId('docx-editor-loading')).not.toBeInTheDocument();
		});

		it('reports a failed load and leaves the surface empty', async () => {
			render(DocxEditor, { ...DARK, src: 'https://example.com/missing.docx' });
			const alert = await screen.findByRole('alert');
			expect(alert).toHaveTextContent('Unable to edit DOCX');
			expect(alert).toHaveTextContent('HTTP 404');
			expect(content()).toBeEmptyDOMElement();
			expect(screen.getByRole('switch', { name: 'Toggle dark mode' })).toBeDisabled();
		});

		it('reports a file that is not a .docx package', async () => {
			render(DocxEditor, { ...DARK, src: 'https://example.com/garbage.docx' });
			expect(await screen.findByRole('alert')).toHaveTextContent('Unable to edit DOCX');
		});

		it('clearing src while a load is in flight returns to the empty state', async () => {
			let release!: () => void;
			const gate = new Promise<void>((resolve) => (release = resolve));
			fetchMock.mockImplementationOnce(async (url: string) => {
				await gate;
				return respond(FILES[url]);
			});
			const parse = vi.mocked(openDocxPackage);
			parse.mockClear();
			const { rerender } = render(DocxEditor, { ...DARK, src: 'https://example.com/rich.docx' });
			await screen.findByTestId('docx-editor-loading');
			await rerender({ ...DARK, src: undefined });
			release();
			// Let the abandoned load finish parsing, then flush the handlers chained after it.
			await vi.waitFor(() => expect(parse).toHaveBeenCalledOnce());
			await expect(parse.mock.results[0].value).resolves.toBeTruthy();
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(screen.getByText('Upload a DOCX to edit')).toBeVisible();
			expect(content()).toBeEmptyDOMElement();
		});
	});

	describe('typing and undo', () => {
		it('types through beforeinput, merging a burst of typing into one undo step', async () => {
			await renderRich();
			const closing = paragraphWith('Closing remarks');
			place(closing, 7);
			const event = input('insertText', 'X');
			expect(event.defaultPrevented).toBe(true);
			type('YZ');
			expect(paragraphWith('Closing').textContent).toBe('ClosingXYZ remarks2');
			// The caret follows the typed text.
			const selection = document.getSelection()!;
			expect(selection.anchorNode?.textContent).toContain('XYZ');

			await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
			expect(paragraphWith('Closing').textContent).toBe('Closing remarks2');
			await fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
			expect(paragraphWith('Closing').textContent).toBe('ClosingXYZ remarks2');
		});

		it('undoes and redoes with Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y', async () => {
			await renderRich();
			place(paragraphWith('Closing remarks'), 0);
			type('A');
			await fireEvent.keyDown(content(), { key: 'z', ctrlKey: true });
			expect(paragraphWith('Closing').textContent).toBe('Closing remarks2');
			await fireEvent.keyDown(content(), { key: 'Z', metaKey: true, shiftKey: true });
			expect(paragraphWith('AClosing').textContent).toBe('AClosing remarks2');
			await fireEvent.keyDown(content(), { key: 'z', metaKey: true });
			await fireEvent.keyDown(content(), { key: 'y', ctrlKey: true });
			expect(paragraphWith('AClosing').textContent).toBe('AClosing remarks2');
			expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
		});

		it('applies a spellcheck replacement to its target range, not at the caret', async () => {
			await renderRich();
			const closing = paragraphWith('Closing remarks');
			place(closing, 0, 7);
			const target = document.getSelection()!.getRangeAt(0).cloneRange();
			place(closing, 3);
			const event = new InputEvent('beforeinput', {
				inputType: 'insertReplacementText',
				data: 'Ending',
				bubbles: true,
				cancelable: true
			});
			Object.defineProperty(event, 'getTargetRanges', { value: () => [target] });
			content().dispatchEvent(event);
			expect(event.defaultPrevented).toBe(true);
			expect(paragraphWith('Ending').textContent).toBe('Ending remarks2');
		});

		it('splits paragraphs, deletes, pastes and commits IME composition', async () => {
			await renderRich();
			const count = paragraphs().length;
			place(paragraphWith('Closing remarks'), 7);
			input('insertParagraph');
			expect(paragraphs()).toHaveLength(count + 1);
			expect(paragraphWith(' remarks').textContent).toBe(' remarks2');

			input('deleteContentBackward');
			expect(paragraphs()).toHaveLength(count);
			input('deleteContentBackward');
			expect(paragraphWith('Closin').textContent).toBe('Closin remarks2');

			const paste = new Event('paste', { bubbles: true, cancelable: true });
			Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'g!' } });
			content().dispatchEvent(paste);
			expect(paste.defaultPrevented).toBe(true);
			expect(paragraphWith('Closin').textContent).toBe('Closing! remarks2');

			content().dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
			content().dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'é' }));
			expect(paragraphWith('Closin').textContent).toBe('Closing!é remarks2');
		});
	});

	describe('formatting', () => {
		it('toggles bold, italic, underline and scripts on the selection, with shortcuts', async () => {
			await renderRich();
			const revenue = paragraphWith('Revenue grew');
			place(revenue, 0, 7);
			await fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
			const first = () => paragraphWith('Revenue grew').querySelector<HTMLElement>('[data-start="0"]')!;
			expect(first().textContent).toBe('Revenue');
			expect(first().style.fontWeight).toBe('700');
			expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');

			await fireEvent.keyDown(content(), { key: 'i', ctrlKey: true });
			expect(first().style.fontStyle).toBe('italic');
			await fireEvent.click(screen.getByRole('button', { name: 'Underline' }));
			expect(first().style.textDecorationLine).toContain('underline');
			await fireEvent.click(screen.getByRole('button', { name: 'Superscript' }));
			expect(first().style.verticalAlign).toBe('super');
		});

		it('applies font family, size, color and highlight, read from and written to runs', async () => {
			await renderRich();
			const revenue = paragraphWith('Revenue grew');
			// "twelve percent" is Arial 14 pt in the file.
			place(revenue, 13, 27);
			// The toolbar follows the selection (selectionchange).
			await vi.waitFor(() =>
				expect(screen.getByRole('combobox', { name: 'Font family' })).toHaveValue('Arial')
			);
			expect(screen.getByRole('combobox', { name: 'Font size' })).toHaveValue('14');
			expect(screen.getByRole('combobox', { name: 'Highlight color' })).toHaveValue('yellow');
			expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');

			place(paragraphWith('Revenue grew'), 0, 7);
			await fireEvent.change(screen.getByRole('combobox', { name: 'Font family' }), {
				target: { value: 'Georgia' }
			});
			await fireEvent.change(screen.getByRole('combobox', { name: 'Font size' }), {
				target: { value: '20' }
			});
			await fireEvent.change(screen.getByLabelText('Text color'), { target: { value: '#ff0000' } });
			await fireEvent.change(screen.getByRole('combobox', { name: 'Highlight color' }), {
				target: { value: 'green' }
			});
			const run = paragraphWith('Revenue grew').querySelector<HTMLElement>('[data-start="0"]')!;
			expect(run.textContent).toBe('Revenue');
			expect(run.style.fontFamily).toContain('Georgia');
			expect(run.style.fontSize).toBe('20pt');
			expect(run.style.color).toBe('rgb(255, 0, 0)');
			expect(run.style.backgroundColor).toBe('rgb(187, 247, 208)');
		});

		it('formats the next typed text when the caret is collapsed', async () => {
			await renderRich();
			place(paragraphWith('Closing remarks'), 0);
			await fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
			expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
			type('Q');
			const q = paragraphWith('QClosing').querySelector<HTMLElement>('[data-start="0"]')!;
			expect(q.textContent).toBe('Q');
			expect(q.style.fontWeight).toBe('700');
		});

		it('sets paragraph style, alignment, line spacing and lists', async () => {
			await renderRich();
			place(paragraphWith('Closing remarks'), 2);
			expect(screen.getByRole('combobox', { name: 'Paragraph style' })).toHaveValue('Normal');
			await fireEvent.change(screen.getByRole('combobox', { name: 'Paragraph style' }), {
				target: { value: 'Heading2' }
			});
			expect(paragraphWith('Closing').dataset.heading).toBe('2');
			await fireEvent.click(screen.getByRole('button', { name: 'Align center' }));
			expect(paragraphWith('Closing').style.textAlign).toBe('center');
			await fireEvent.change(screen.getByRole('combobox', { name: 'Line spacing' }), {
				target: { value: '2' }
			});
			expect(paragraphWith('Closing').style.lineHeight).toBe('2.3');
			await fireEvent.click(screen.getByRole('button', { name: 'Bulleted list' }));
			expect(paragraphWith('Closing').dataset.marker).toBe('•');
			await fireEvent.click(screen.getByRole('button', { name: 'Numbered list' }));
			// A new numbered list starts at 1: it does not continue the file's list (numId 2, "First step").
			expect(paragraphWith('Closing').dataset.marker).toBe('1.');
		});
	});

	describe('tables', () => {
		it('inserts a table, adds and removes rows and columns, and moves with Tab', async () => {
			await renderRich();
			place(paragraphWith('Closing remarks'), 0);
			await fireEvent.click(screen.getByRole('button', { name: 'Insert table' }));
			const tables = () => content().querySelectorAll('table');
			expect(tables()).toHaveLength(2);
			const table = () => tables()[1];
			expect(table().querySelectorAll('tr')).toHaveLength(3);
			expect(table().querySelectorAll('tr:first-child td')).toHaveLength(3);

			const group = screen.getByRole('group', { name: 'Table' });
			await fireEvent.click(within(group).getByRole('button', { name: 'Insert row below' }));
			expect(table().querySelectorAll('tr')).toHaveLength(4);
			await fireEvent.click(within(group).getByRole('button', { name: 'Insert column right' }));
			expect(table().querySelectorAll('tr:first-child td')).toHaveLength(4);
			await fireEvent.click(within(group).getByRole('button', { name: 'Delete column' }));
			expect(table().querySelectorAll('tr:first-child td')).toHaveLength(3);
			await fireEvent.click(within(group).getByRole('button', { name: 'Delete row' }));
			expect(table().querySelectorAll('tr')).toHaveLength(3);

			// Type in a cell, then Tab to the next one.
			type('A1');
			const cells = () => [...table().querySelectorAll('td')];
			const index = cells().findIndex((cell) => cell.textContent === 'A1');
			expect(index).toBeGreaterThanOrEqual(0);
			await fireEvent.keyDown(content(), { key: 'Tab' });
			type('B1');
			expect(cells()[index + 1].textContent).toBe('B1');

			await fireEvent.click(within(group).getByRole('button', { name: 'Delete table' }));
			expect(tables()).toHaveLength(1);
			expect(screen.queryByRole('group', { name: 'Table' })).not.toBeInTheDocument();
		});

		it('edits cells of a table from the file', async () => {
			await renderRich();
			const north = paragraphWith('North');
			place(north, 5);
			type(' East');
			expect(content().querySelector('table')?.textContent).toContain('North East');
			expect(screen.getByRole('group', { name: 'Table' })).toBeVisible();
		});
	});

	describe('images', () => {
		/** jsdom never loads images: this stand-in loads when `load` is called with its natural size. */
		let load: (width: number, height: number) => void;
		beforeEach(() => {
			class FakeImage {
				naturalWidth = 0;
				naturalHeight = 0;
				onload: (() => void) | null = null;
				onerror: (() => void) | null = null;
				set src(_url: string) {
					load = (width, height) => {
						this.naturalWidth = width;
						this.naturalHeight = height;
						this.onload?.();
					};
				}
			}
			vi.stubGlobal('Image', FakeImage);
		});

		async function chooseImage(): Promise<void> {
			const png = new File([RICH.slice(0, 64)], 'chart.png', { type: 'image/png' });
			await fireEvent.change(screen.getByTestId('docx-editor-image-input'), {
				target: { files: [png] }
			});
			await vi.waitFor(() => expect(load).toBeTypeOf('function'));
		}

		it('keeps the natural aspect ratio of an image that loads slowly', async () => {
			await renderRich();
			place(paragraphWith('Closing remarks'), 0);
			vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
			onTestFinished(() => {
				vi.useRealTimers();
			});
			await chooseImage();
			await vi.advanceTimersByTimeAsync(2000);
			load(400, 100);
			vi.useRealTimers();
			await vi.waitFor(() => expect(content().querySelectorAll('img')).toHaveLength(2));
			const added = paragraphWith('Closing').querySelector('img')!;
			expect([added.style.width, added.style.height]).toEqual(['400px', '100px']);
		});

		it('inserts an image file and resizes it from the width field', async () => {
			await renderRich();
			place(paragraphWith('Closing remarks'), 0);
			await chooseImage();
			load(320, 240);
			await vi.waitFor(() => expect(content().querySelectorAll('img')).toHaveLength(2));
			const added = paragraphWith('Closing').querySelector('img')!;
			expect(added.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
			expect(added.style.width).toBe('320px');

			await fireEvent.click(added);
			const width = within(screen.getByRole('group', { name: 'Image' })).getByRole('spinbutton', {
				name: 'Image width'
			});
			expect(width).toHaveValue(320);
			await fireEvent.change(width, { target: { value: '160' } });
			const resized = content().querySelectorAll('img')[1];
			expect(resized.style.width).toBe('160px');
			expect(resized.style.height).toBe('120px');
		});
	});

	describe('tracked changes', () => {
		it('lists the file’s tracked changes and records new ones in track mode', async () => {
			await renderRich({ author: 'Casey' });
			expect(changeCount()).toBe(2);
			const track = screen.getByRole('button', { name: 'Track changes' });
			expect(track).toHaveAttribute('aria-pressed', 'false');
			await fireEvent.click(track);
			expect(track).toHaveAttribute('aria-pressed', 'true');

			place(paragraphWith('Closing remarks'), 7);
			type('Z');
			expect(changeCount()).toBe(3);
			const inserted = paragraphWith('Closing').querySelector<HTMLElement>('[data-change="insertion"]')!;
			expect(inserted.textContent).toBe('Z');
			expect(inserted.title).toContain('Casey');

			// A deletion in track mode keeps the text, marked as deleted.
			place(paragraphWith('Closing'), 0, 2);
			input('deleteContentBackward');
			const deleted = paragraphWith('Closing').querySelector<HTMLElement>('[data-change="deletion"]')!;
			expect(deleted.textContent).toBe('Cl');
			expect(changeCount()).toBe(4);

			await fireEvent.click(screen.getByRole('button', { name: 'Accept insertion “Z” by Casey' }));
			expect(changeCount()).toBe(3);
			expect(paragraphWith('Closing').textContent).toContain('ClosingZ remarks');
			await fireEvent.click(screen.getByRole('button', { name: 'Reject deletion “Cl” by Casey' }));
			expect(changeCount()).toBe(2);
		});

		it('accepts and rejects the file’s changes one at a time or all at once', async () => {
			await renderRich();
			await fireEvent.click(
				screen.getByRole('button', { name: 'Reject insertion “within 30 days” by Jordan Lee' })
			);
			expect(paragraphWith('Fees are due').textContent).not.toContain('within 30 days');
			await fireEvent.click(screen.getByRole('button', { name: 'Accept all' }));
			expect(screen.getByText('No tracked changes')).toBeVisible();
			expect(paragraphWith('Fees are due').textContent).toMatch(/^Fees are due {2}per the agreement/);
			await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
			expect(changeCount()).toBe(1);
			await fireEvent.click(screen.getByRole('button', { name: 'Reject all' }));
			expect(paragraphWith('Fees are due').textContent).toContain('promptly');
		});

		it('starts in track mode from the bindable trackChanges prop', async () => {
			await renderRich({ trackChanges: true });
			place(paragraphWith('Closing remarks'), 0);
			type('N');
			expect(changeCount()).toBe(3);
		});

		it('hides markup and the panel with Show tracked changes', async () => {
			await renderRich();
			const toggle = screen.getByRole('button', { name: 'Show tracked changes' });
			expect(toggle).toHaveAttribute('aria-pressed', 'true');
			await fireEvent.click(toggle);
			expect(screen.queryByRole('complementary', { name: 'Tracked changes' })).not.toBeInTheDocument();
			expect(content().querySelector<HTMLElement>('[data-change="deletion"]')?.hidden).toBe(true);
		});
	});

	describe('export', () => {
		it('exports edits into the original package and keeps the other parts', async () => {
			const onExport = vi.fn();
			await renderRich({ onExport });
			place(paragraphWith('Closing remarks'), 0);
			type('Final ');
			await fireEvent.click(screen.getByRole('button', { name: 'Download DOCX' }));
			await vi.waitFor(() => expect(onExport).toHaveBeenCalledTimes(1));

			const bytes = onExport.mock.calls[0][0] as Uint8Array;
			const [original, exported] = await Promise.all([openDocxPackage(RICH), openDocxPackage(bytes)]);
			const texts = exported.blocks
				.filter((block): block is ParagraphNode => block.type === 'paragraph')
				.map((block) => paragraphText(block));
			expect(texts).toContain('Final Closing remarks2');
			expect(Object.keys(exported.zip.files)).toEqual(Object.keys(original.zip.files));
			for (const part of ['word/styles.xml', 'word/comments.xml', 'word/footnotes.xml', 'word/numbering.xml']) {
				expect(await exported.zip.file(part)!.async('string')).toBe(
					await original.zip.file(part)!.async('string')
				);
			}
		});

		it('reports an error when the browser cannot save the file and no onExport handles it', async () => {
			const original = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
			Object.defineProperty(URL, 'createObjectURL', { value: undefined, configurable: true, writable: true });
			onTestFinished(() => {
				if (original) Object.defineProperty(URL, 'createObjectURL', original);
				else delete (URL as { createObjectURL?: unknown }).createObjectURL;
			});
			await renderRich();
			await fireEvent.click(screen.getByRole('button', { name: 'Download DOCX' }));
			await vi.waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Download failed/));
		});

		it('keeps Import, Download and zoom available in read-only mode', async () => {
			await renderRich({ readOnly: true });
			expect(content()).toHaveAttribute('contenteditable', 'false');
			expect(screen.getByRole('button', { name: 'Bold' })).toBeDisabled();
			expect(screen.getByRole('button', { name: 'Insert table' })).toBeDisabled();
			expect(screen.getByRole('button', { name: 'Import DOCX' })).toBeEnabled();
			expect(screen.getByRole('button', { name: 'Download DOCX' })).toBeEnabled();
			expect(screen.getByRole('combobox', { name: 'Zoom level' })).toBeEnabled();
			place(paragraphWith('Closing remarks'), 0);
			const event = input('insertText', 'X');
			expect(event.defaultPrevented).toBe(true);
			expect(paragraphWith('Closing').textContent).toBe('Closing remarks2');
		});
	});

	describe('upstream behavior', () => {
		it('keeps dark mode parent-controlled', async () => {
			const onIsDarkChange = vi.fn();
			const { rerender } = await renderRich({ onIsDarkChange });
			const root = screen.getByTestId('docx-editor');
			expect(root).not.toHaveClass('dark');
			await fireEvent.click(screen.getByRole('switch', { name: 'Toggle dark mode' }));
			expect(onIsDarkChange).toHaveBeenCalledWith(true);
			// Nothing changes until the parent passes the new value.
			expect(root).not.toHaveClass('dark');
			await rerender({ ...DARK, src: 'https://example.com/rich.docx', isDark: true, onIsDarkChange });
			expect(root).toHaveClass('dark');
			expect(root).toHaveAttribute('data-dark', 'true');
		});

		it('accepts className as an alias of class and is exported as DocxEditorPreview', async () => {
			expect(DocxEditorPreview).toBe(DocxEditor);
			render(DocxEditor, { ...DARK, class: 'one', className: 'two' });
			expect(screen.getByTestId('docx-editor')).toHaveClass('docx-editor', 'one', 'two');
		});

		it('zooms through the upstream steps and resets on defaultZoomScale or src changes', async () => {
			const { rerender } = await renderRich();
			const select = screen.getByRole('combobox', { name: 'Zoom level' }) as HTMLSelectElement;
			expect(select.value).toBe('100');
			await fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
			expect(select.value).toBe('110');
			expect(content().getAttribute('style')).toContain('zoom: 110%');
			await rerender({ ...DARK, src: 'https://example.com/rich.docx', defaultZoomScale: 150 });
			expect(select.value).toBe('150');
			await rerender({ ...DARK, src: 'https://example.com/rich.docx', defaultZoomScale: 33 });
			expect(select.value).toBe('100');
			await fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
			expect(select.value).toBe('90');
			await rerender({ ...DARK, src: 'https://example.com/a.docx', defaultZoomScale: 33 });
			expect((screen.getByRole('combobox', { name: 'Zoom level' }) as HTMLSelectElement).value).toBe('100');
		});

		it('loads an uploaded file until src changes, like upstream remounting on src', async () => {
			const { rerender } = render(DocxEditor, { ...DARK, src: 'https://example.com/a.docx' });
			await vi.waitFor(() => expect(content()).toHaveTextContent(SAMPLE_TEXT));
			await fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
			const file = new File([RICH], 'uploaded.docx');
			await fireEvent.change(screen.getByTestId('docx-editor-upload-input'), {
				target: { files: [file] }
			});
			await vi.waitFor(() => expect(content()).toHaveTextContent('Quarterly Report'));
			expect(screen.getByRole('combobox', { name: 'Zoom level' })).toHaveValue('100');

			await rerender({ ...DARK, src: 'https://example.com/b.docx' });
			await vi.waitFor(() => expect(content()).toHaveTextContent(SAMPLE_TEXT));
			await rerender({ ...DARK, src: 'https://example.com/a.docx' });
			await vi.waitFor(() => expect(content()).toHaveTextContent(SAMPLE_TEXT));
			expect(content()).not.toHaveTextContent('Quarterly Report');
		});
	});
});

describe('legacy HTML helpers', () => {
	it('elementToBlocks extracts paragraphs, headings and lists', () => {
		const root = document.createElement('div');
		root.innerHTML =
			'<h1>Title</h1><p>Hello <strong>bold</strong> and <em>italic</em></p><ul><li>bullet</li></ul><ol><li>number</li></ol>';
		const blocks = elementToBlocks(root);
		expect(blocks.map((block) => block.type)).toEqual(['heading1', 'paragraph', 'bullet', 'number']);
		expect(blocks[1].runs).toEqual([
			{ text: 'Hello ', bold: false, italic: false },
			{ text: 'bold', bold: true, italic: false },
			{ text: ' and ', bold: false, italic: false },
			{ text: 'italic', bold: false, italic: true }
		]);
	});

	it('blocksToEditorHtml round-trips blocks to HTML', () => {
		const html = blocksToEditorHtml([
			{ type: 'heading1', runs: [{ text: 'Title', bold: true, italic: false }] },
			{ type: 'bullet', runs: [{ text: 'a', bold: false, italic: false }] },
			{ type: 'bullet', runs: [{ text: 'b', bold: false, italic: false }] }
		]);
		expect(html).toBe('<h1><strong>Title</strong></h1><ul><li>a</li><li>b</li></ul>');
	});
});

describe('document name helpers', () => {
	it('prefers an explicit fileName, else the URL segment', () => {
		expect(formatDocumentName('report.docx', 'https://example.com/other.docx')).toBe('report.docx');
		expect(formatDocumentName(undefined, 'https://example.com/files/report.docx?v=2')).toBe(
			'report.docx'
		);
		expect(formatDocumentName(undefined, 'https://example.com/')).toBe('document.docx');
	});

	it('appends .docx unless already present', () => {
		expect(ensureDocxExtension('report')).toBe('report.docx');
		expect(ensureDocxExtension('report.docx')).toBe('report.docx');
	});
});

describe('DocxEditor: links, borders, columns, comments and pages', () => {
	it('links the selected text from the Link editor and exports it', async () => {
		const onExport = vi.fn();
		await renderRich({ onExport });
		place(paragraphWith('Closing remarks'), 0, 7);
		await fireEvent.click(screen.getByRole('button', { name: 'Link' }));
		const field = screen.getByRole('textbox', { name: 'Link URL' });
		await fireEvent.input(field, { target: { value: 'https://example.com/closing' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
		expect(screen.queryByRole('textbox', { name: 'Link URL' })).not.toBeInTheDocument();
		const link = paragraphWith('Closing').querySelector<HTMLElement>('[data-link]');
		expect(link?.textContent).toBe('Closing');
		expect(link?.title).toBe('https://example.com/closing');

		await fireEvent.click(screen.getByRole('button', { name: 'Download DOCX' }));
		await vi.waitFor(() => expect(onExport).toHaveBeenCalledTimes(1));
		const exported = await openDocxPackage(onExport.mock.calls[0][0] as Uint8Array);
		const hrefs = exported.blocks.flatMap((block) =>
			block.type === 'paragraph' ? block.inlines.map((inline) => inline.link?.href).filter(Boolean) : []
		);
		expect(hrefs).toContain('https://example.com/closing');
	});

	it('opens the Link editor on an existing link and clears it', async () => {
		await renderRich();
		const paragraph = paragraphWith('Fees are due');
		const link = paragraph.querySelector<HTMLElement>('[data-link]')!;
		place(paragraph, Number(link.dataset.start) + 1);
		await fireEvent.click(screen.getByRole('button', { name: 'Link' }));
		expect((screen.getByRole('textbox', { name: 'Link URL' }) as HTMLInputElement).value).toMatch(/^https?:/);
		await fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
		expect(paragraphWith('Fees are due').querySelector('[data-link]')).toBeNull();
	});

	it('applies border presets from the Borders menu and shows which are active', async () => {
		await renderRich();
		place(paragraphWith('Closing remarks'), 2);
		// Like upstream, the trigger is named after the one active entry: "No Border" here.
		await fireEvent.click(screen.getByRole('button', { name: 'No Border' }));
		const menu = screen.getByRole('menu', { name: 'Borders' });
		expect(within(menu).getByRole('menuitemcheckbox', { name: 'Inside Borders' })).toBeDisabled();
		await fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: 'Bottom Border' }));
		expect(screen.queryByRole('menu', { name: 'Borders' })).not.toBeInTheDocument();
		expect(paragraphWith('Closing remarks').style.borderBottom).toContain('solid');
		await fireEvent.click(screen.getByRole('button', { name: 'Bottom Border' }));
		expect(screen.getByRole('menuitemcheckbox', { name: 'Bottom Border' })).toHaveAttribute('aria-checked', 'true');
	});

	it('shows the section column count', async () => {
		await renderRich();
		expect(screen.getByTitle('Section columns')).toHaveTextContent('1 col');
	});

	it('shows comments as cards in the page margin, beside their anchors', async () => {
		stackBlocks();
		await renderRich();
		const toggle = screen.getByRole('button', { name: 'Show comments' });
		expect(toggle).toHaveAttribute('aria-pressed', 'false');
		expect(screen.queryByRole('complementary', { name: 'Comments' })).not.toBeInTheDocument();
		await fireEvent.click(toggle);
		expect(toggle).toHaveAttribute('aria-pressed', 'true');
		const margin = screen.getByRole('complementary', { name: 'Comments' });
		// Beside the page, scrolling with it, not a separate panel.
		expect(margin.parentElement).toBe(content().parentElement);
		const [card] = within(margin).getAllByRole('listitem');
		expect(card).toHaveTextContent('Avery Chen');
		expect(card).toHaveTextContent('Link the signed agreement.');
		expect(within(card).getByText('Comment')).toBeInTheDocument();

		// The card sits level with the block that holds its anchor.
		await fireEvent.click(within(card).getByRole('button', { name: /Show comment by Avery Chen in document/ }));
		let node = document.getSelection()!.anchorNode as Node;
		while (node.parentNode !== content()) node = node.parentNode!;
		const index = [...content().children].indexOf(node as Element);
		await vi.waitFor(() => expect(card.style.top).toBe(`${96 + index * 20}px`));
	});

	it('adds a comment on the selection, resolves comments, and exports both', async () => {
		const onExport = vi.fn();
		await renderRich({ onExport, author: 'Sam Rivera' });
		place(paragraphWith('Closing remarks'), 0, 7);
		await fireEvent.click(screen.getByRole('button', { name: 'Add comment' }));
		const dialog = screen.getByRole('dialog', { name: 'Add comment' });
		const field = within(dialog).getByRole('textbox', { name: 'Comment text' });
		expect(field).toHaveFocus();
		await fireEvent.input(field, { target: { value: 'Expand this.' } });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Comment' }));
		expect(screen.queryByRole('dialog', { name: 'Add comment' })).not.toBeInTheDocument();

		// Adding turns comments on; the new card quotes the selected text.
		const margin = screen.getByRole('complementary', { name: 'Comments' });
		const card = (text: string) => within(margin).getAllByRole('listitem').find((item) => item.textContent?.includes(text))!;
		expect(card('Expand this.')).toHaveTextContent('Sam Rivera');
		expect(card('Expand this.')).toHaveTextContent('“Closing”');

		await fireEvent.click(within(card('Link the signed agreement.')).getByRole('button', { name: 'Resolve' }));
		expect(card('Link the signed agreement.').querySelector('[data-badge]')).toHaveTextContent('Resolved');
		await fireEvent.click(within(card('Expand this.')).getByRole('button', { name: 'Resolve' }));
		await fireEvent.click(within(card('Expand this.')).getByRole('button', { name: 'Reopen' }));
		expect(card('Expand this.').querySelector('[data-badge]')).toHaveTextContent('Comment');

		await fireEvent.click(screen.getByRole('button', { name: 'Download DOCX' }));
		await vi.waitFor(() => expect(onExport).toHaveBeenCalledTimes(1));
		const exported = await openDocxPackage(onExport.mock.calls[0][0] as Uint8Array);
		expect(exported.comments.map(({ author, initials, text, resolved }) => ({ author, initials, text, resolved }))).toEqual([
			{ author: 'Avery Chen', initials: 'AC', text: 'Link the signed agreement.', resolved: true },
			{ author: 'Sam Rivera', initials: 'SR', text: 'Expand this.', resolved: false }
		]);
		expect(listComments(exported.blocks, exported.comments)[1].anchorText).toBe('Closing');

		// Undo takes the anchor away, and the new comment with it.
		await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
		expect(within(margin).getAllByRole('listitem')).toHaveLength(1);
	});

	it('keeps comments read-only in read-only mode', async () => {
		await renderRich({ readOnly: true });
		expect(screen.getByRole('button', { name: 'Add comment' })).toBeDisabled();
		await fireEvent.click(screen.getByRole('button', { name: 'Show comments' }));
		expect(within(screen.getByRole('complementary', { name: 'Comments' })).queryByRole('button', { name: 'Resolve' })).toBeNull();
	});

	it('marks replies and resolved comments, as upstream’s cards do', async () => {
		render(DocxEditor, { ...DARK, src: 'https://example.com/annotated.docx' });
		await vi.waitFor(() => expect(content()).toHaveTextContent('Master Services Agreement'));
		await fireEvent.click(screen.getByRole('button', { name: 'Show comments' }));
		const cards = within(screen.getByRole('complementary', { name: 'Comments' })).getAllByRole('listitem');
		expect(cards.map((card) => card.querySelector('[data-badge]')?.textContent)).toEqual([
			'Comment',
			'Reply',
			'Resolved'
		]);
	});

	it('opens and closes the page thumbnail rail with Toggle pages', async () => {
		const { container } = await renderRich();
		const rail = () => container.querySelector('[data-document-thumbnail-sidebar]');
		expect(rail()).toHaveAttribute('data-sidebar-open', 'false');
		await fireEvent.click(screen.getByRole('button', { name: 'Toggle pages' }));
		expect(rail()).toHaveAttribute('data-sidebar-open', 'true');
		await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Page 1' })).toBeInTheDocument());
		expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
		await fireEvent.click(screen.getByRole('button', { name: 'Toggle pages' }));
		expect(rail()).toHaveAttribute('data-sidebar-open', 'false');
	});

	it('paints each thumbnail from the page’s rendered blocks, scaled down', async () => {
		stackBlocks();
		await renderRich();
		await fireEvent.click(screen.getByRole('button', { name: 'Toggle pages' }));
		const thumbnail = await vi.waitFor(() => {
			const sheet = screen.getByRole('button', { name: 'Page 1' }).querySelector<HTMLElement>('[data-page-sheet]');
			expect(sheet).not.toBeNull();
			return sheet!;
		});
		// A copy of the page's blocks, not an excerpt: the title keeps its element and style.
		const title = paragraphWith('Quarterly Report');
		const copy = thumbnail.querySelector<HTMLElement>(`[data-block-id="${title.dataset.blockId}"]`);
		expect(copy?.outerHTML).toBe(title.outerHTML);
		expect(thumbnail.querySelector('[data-kind="table"]')).not.toBeNull();
		expect(thumbnail.style.transform).toMatch(/^scale\(0\.\d+\)$/);
		expect(thumbnail).toHaveAttribute('inert');
		expect(thumbnail.closest('[aria-hidden="true"]')).not.toBeNull();

		// Edits repaint the thumbnail.
		place(paragraphWith('Quarterly Report'), 0);
		type('Q4 ');
		await vi.waitFor(() =>
			expect(
				screen.getByRole('button', { name: 'Page 1' }).querySelector('[data-page-sheet] p[data-kind="paragraph"]')?.textContent
			).toMatch(/^Q4 Quarterly Report/)
		);
	});

	describe('page measuring', () => {
		/**
		 * jsdom has no layout: stacks the shown top-level blocks below a 96px top
		 * margin, 4px apart, each `heightOf` tall, and records which blocks were read.
		 */
		function layoutBlocks(heightOf: (block: HTMLElement) => number): Set<string> {
			const read = new Set<string>();
			const boxes = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
				this: HTMLElement
			) {
				const parent = this.parentElement;
				let top = 0;
				let height = 0;
				if (parent?.dataset.testid === 'docx-editor-content') {
					read.add(this.dataset.blockId ?? '');
					top = 96;
					for (const child of parent.children as HTMLCollectionOf<HTMLElement>) {
						if (child === this) break;
						if (!child.hidden) top += heightOf(child) + 4;
					}
					height = heightOf(this);
				}
				return { x: 0, y: top, top, left: 0, width: 600, height, right: 600, bottom: top + height } as DOMRect;
			});
			onTestFinished(() => boxes.mockRestore());
			return read;
		}

		const shownBlockIds = () =>
			[...content().children].filter((child) => !(child as HTMLElement).hidden).map((child) => (child as HTMLElement).dataset.blockId);
		const pageCount = () => Number(screen.getByTestId('docx-editor-pages').dataset.pageCount);

		it('after an edit, measures only the edited block and its neighbours; a zoom change measures all', async () => {
			const read = layoutBlocks(() => 20);
			await renderRich();
			await fireEvent.click(screen.getByRole('button', { name: 'Toggle pages' }));
			// Opening the rail measures every shown block.
			await vi.waitFor(() => expect(read.size).toBe(shownBlockIds().length));
			expect(shownBlockIds().length).toBeGreaterThan(5);

			read.clear();
			const edited = paragraphWith('Closing remarks');
			const id = edited.dataset.blockId!;
			place(edited, 0);
			type('Final ');
			await vi.waitFor(() => expect(read.has(id)).toBe(true));
			// Give a stray full measure the chance to show up.
			await new Promise((resolve) => setTimeout(resolve, 400));
			const ids = shownBlockIds();
			const at = ids.indexOf(id);
			const neighbours = new Set([ids[at - 1], id, ids[at + 1]]);
			expect([...read].every((blockId) => neighbours.has(blockId))).toBe(true);
			expect(content().querySelector('[data-measuring]')).toBeNull();
			expect(content().classList.contains('docx-measuring')).toBe(false);

			read.clear();
			await fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
			await vi.waitFor(() => expect(read.size).toBe(shownBlockIds().length));
		});

		it('gives the same pages after an edit as a full measure of the edited document', async () => {
			const read = layoutBlocks((block) => (block.textContent?.startsWith('Grow') ? 3000 : 300));
			await renderRich();
			await fireEvent.click(screen.getByRole('button', { name: 'Toggle pages' }));
			await vi.waitFor(() => expect(pageCount()).toBeGreaterThan(1));
			const before = pageCount();

			place(paragraphWith('Closing remarks'), 0);
			type('Grow ');
			await vi.waitFor(() => expect(pageCount()).toBeGreaterThan(before));
			const incremental = pageCount();

			// Closing and reopening the rail measures the whole document again.
			await fireEvent.click(screen.getByRole('button', { name: 'Toggle pages' }));
			read.clear();
			await fireEvent.click(screen.getByRole('button', { name: 'Toggle pages' }));
			await vi.waitFor(() => expect(read.size).toBe(shownBlockIds().length));
			await vi.waitFor(() => expect(pageCount()).toBe(incremental));
		});
	});
});
