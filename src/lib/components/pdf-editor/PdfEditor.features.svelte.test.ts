// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Component tests for the editing features (jsdom): undo/redo, search,
// annotate, forms, sign and redact. The PDF engine is mocked.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRawSnippet } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { PDFDict, PDFDocument, PDFName, PDFString, type PDFHexString, type PDFRawStream } from 'pdf-lib';
import PdfEditor from './PdfEditor.svelte';

type TextItem = { str: string; hasEOL: boolean; x: number; y: number; width: number; height: number; angle: number };

const mockState = vi.hoisted(() => ({
	pageCount: 3,
	text: [] as TextItem[][],
	/** getTextItems rejects, like a page whose text PDF.js cannot read. */
	textError: false
}));

vi.mock('../../engines/pdf/index.js', () => ({
	createPdfEngine: () => {
		const engine = {
			pageCount: 0,
			currentPage: 0,
			load: async () => {
				engine.pageCount = mockState.pageCount;
				return engine.pageCount;
			},
			getPageSizes: async () => Array.from({ length: mockState.pageCount }, () => ({ width: 612, height: 792 })),
			getTextItems: async (page: number) => {
				if (mockState.textError) throw new Error('text layer failed');
				return mockState.text[page - 1] ?? [];
			},
			renderTextLayer: async () => {},
			renderPage: async () => ({ width: 612, height: 792 }),
			setCurrentPage: () => {},
			onPageChange: () => () => {},
			destroy: async () => {}
		};
		return engine;
	}
}));

const SRC = 'https://example.com/files/bank.pdf';

function item(str: string, x: number, y: number): TextItem {
	return { str, hasEOL: true, x, y, width: str.length * 6, height: 12, angle: 0 };
}

beforeEach(() => {
	mockState.pageCount = 3;
	mockState.text = [];
	mockState.textError = false;
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

async function ready(): Promise<void> {
	await screen.findAllByRole('option', { name: /^Page \d+$/ });
}

describe('undo and redo', () => {
	it('undoes and redoes page edits from the toolbar', async () => {
		const onPagesChange = vi.fn();
		render(PdfEditor, { src: SRC, onPagesChange });
		await ready();
		const undo = screen.getByRole('button', { name: 'Undo' });
		const redo = screen.getByRole('button', { name: 'Redo' });
		expect(undo).toBeDisabled();
		expect(redo).toBeDisabled();

		await fireEvent.click(screen.getByRole('button', { name: 'Rotate right' }));
		expect(screen.getByRole('option', { name: 'Page 1' })).toHaveAttribute('data-rotation', '90');
		expect(undo).toBeEnabled();

		await fireEvent.click(undo);
		expect(screen.getByRole('option', { name: 'Page 1' })).toHaveAttribute('data-rotation', '0');
		expect(onPagesChange).toHaveBeenLastCalledWith([
			{ sourcePage: 1, rotation: 0 },
			{ sourcePage: 2, rotation: 0 },
			{ sourcePage: 3, rotation: 0 }
		]);
		expect(undo).toBeDisabled();
		expect(redo).toBeEnabled();

		await fireEvent.click(redo);
		expect(screen.getByRole('option', { name: 'Page 1' })).toHaveAttribute('data-rotation', '90');
		expect(redo).toBeDisabled();
	});

	it('uses upstream\'s shortcuts: mod+Z, mod+Shift+Z and mod+Y', async () => {
		render(PdfEditor, { src: SRC });
		await ready();
		const root = screen.getByTestId('pdf-editor');
		await fireEvent.click(screen.getByRole('button', { name: 'Rotate right' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Rotate right' }));
		const rotation = () => screen.getByRole('option', { name: 'Page 1' }).getAttribute('data-rotation');
		expect(rotation()).toBe('180');

		await fireEvent.keyDown(root, { key: 'z', ctrlKey: true });
		expect(rotation()).toBe('90');
		await fireEvent.keyDown(root, { key: 'z', metaKey: true });
		expect(rotation()).toBe('0');
		await fireEvent.keyDown(root, { key: 'Z', ctrlKey: true, shiftKey: true });
		expect(rotation()).toBe('90');
		await fireEvent.keyDown(root, { key: 'y', ctrlKey: true });
		expect(rotation()).toBe('180');
	});

	it('undoes a delete, restoring the page and its position', async () => {
		render(PdfEditor, { src: SRC });
		await ready();
		await fireEvent.click(screen.getByRole('option', { name: 'Page 2' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Delete pages' }));
		await fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
		await waitFor(() => expect(screen.getAllByTestId('pdf-editor-page')).toHaveLength(2));

		await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
		const pages = screen.getAllByTestId('pdf-editor-page');
		expect(pages.map((page) => page.getAttribute('data-source-page'))).toEqual(['1', '2', '3']);
	});
});

describe('search', () => {
	beforeEach(() => {
		mockState.text = [
			[item('Account number 4111', 72, 100), item('Public line', 72, 200)],
			[item('Nothing here', 72, 100)],
			[item('Card 4111 again', 72, 300)]
		];
	});

	async function openSearch(): Promise<HTMLInputElement> {
		await fireEvent.click(screen.getByRole('button', { name: 'Search' }));
		return screen.getByPlaceholderText('Search text') as HTMLInputElement;
	}

	const status = () => screen.getByTestId('pdf-editor-search-status').textContent?.trim();
	const selected = () =>
		screen
			.getAllByRole('option')
			.find((option) => option.getAttribute('aria-selected') === 'true')
			?.getAttribute('aria-label');

	it('finds text across pages, highlights the active result and moves between results', async () => {
		render(PdfEditor, { src: SRC });
		await ready();
		const input = await openSearch();
		expect(status()).toBe('Type to search');
		await fireEvent.input(input, { target: { value: '4111' } });
		await waitFor(() => expect(status()).toBe('1 / 2'), { timeout: 2000 });
		expect(selected()).toBe('Page 1');
		const preview = screen.getByTestId('pdf-editor-preview');
		const highlights = within(preview).getAllByTestId('pdf-search-highlight');
		expect(highlights).toHaveLength(1);
		expect(highlights[0]).toHaveAttribute('data-active', 'true');

		await fireEvent.click(screen.getByRole('button', { name: 'Next result' }));
		expect(status()).toBe('2 / 2');
		expect(selected()).toBe('Page 3');

		await fireEvent.keyDown(input, { key: 'Enter' });
		expect(status()).toBe('1 / 2');
		await fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
		expect(status()).toBe('2 / 2');
		await fireEvent.click(screen.getByRole('button', { name: 'Previous result' }));
		expect(status()).toBe('1 / 2');
	});

	it('reports no results, clears, and skips deleted pages', async () => {
		render(PdfEditor, { src: SRC });
		await ready();
		await fireEvent.click(screen.getByRole('option', { name: 'Page 3' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Delete pages' }));
		await fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
		const input = await openSearch();
		await fireEvent.input(input, { target: { value: 'zebra' } });
		await waitFor(() => expect(status()).toBe('No results'), { timeout: 2000 });
		await fireEvent.input(input, { target: { value: '4111' } });
		await waitFor(() => expect(status()).toBe('1 / 1'), { timeout: 2000 });
		await fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
		expect(input.value).toBe('');
		expect(screen.queryAllByTestId('pdf-search-highlight')).toHaveLength(0);
	});

	it('reports a failed search instead of no results when the text cannot be read', async () => {
		mockState.textError = true;
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		render(PdfEditor, { src: SRC });
		await ready();
		const input = await openSearch();
		await fireEvent.input(input, { target: { value: '4111' } });
		await waitFor(() => expect(status()).toBe('Search failed'), { timeout: 2000 });
	});

	it('opens with mod+F and closes with Escape', async () => {
		render(PdfEditor, { src: SRC });
		await ready();
		await fireEvent.keyDown(screen.getByTestId('pdf-editor'), { key: 'f', ctrlKey: true });
		const input = screen.getByPlaceholderText('Search text');
		await fireEvent.keyDown(input, { key: 'Escape' });
		expect(screen.queryByPlaceholderText('Search text')).toBeNull();
	});
});

/** jsdom has no layout: give the previewed page layer a box at the origin. */
function stubLayerBox(): void {
	vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
		const box = this.dataset.testid === 'pdf-editor-page-layer' ? { width: 612, height: 792 } : { width: 0, height: 0 };
		return { x: 0, y: 0, left: 0, top: 0, right: box.width, bottom: box.height, ...box, toJSON: () => ({}) } as DOMRect;
	});
}

async function drag(target: Element, from: [number, number], to: [number, number]): Promise<void> {
	await fireEvent.pointerDown(target, { clientX: from[0], clientY: from[1], pointerId: 1, button: 0 });
	await fireEvent.pointerMove(target, { clientX: to[0], clientY: to[1], pointerId: 1 });
	await fireEvent.pointerUp(target, { clientX: to[0], clientY: to[1], pointerId: 1 });
}

describe('modes', () => {
	it('switches modes like upstream and reports them', async () => {
		const onModeChange = vi.fn();
		render(PdfEditor, { src: SRC, defaultMode: 'annotate', onModeChange });
		await ready();
		const modes = screen.getByRole('group', { name: 'Editor mode' });
		expect(within(modes).getAllByRole('button').map((button) => button.textContent?.trim())).toEqual([
			'View',
			'Annotate',
			'Sign',
			'Forms',
			'Redact'
		]);
		expect(within(modes).getByRole('button', { name: 'Annotate' })).toHaveAttribute('aria-pressed', 'true');
		await fireEvent.click(within(modes).getByRole('button', { name: 'View' }));
		expect(onModeChange).toHaveBeenLastCalledWith('view');
		expect(within(modes).getByRole('button', { name: 'View' })).toHaveAttribute('aria-pressed', 'true');
	});

	it('hides the modes of disabled features', async () => {
		render(PdfEditor, { src: SRC, features: { redact: false, sign: false } });
		await ready();
		const modes = screen.getByRole('group', { name: 'Editor mode' });
		expect(within(modes).getAllByRole('button').map((button) => button.textContent?.trim())).toEqual([
			'View',
			'Annotate',
			'Forms'
		]);
	});
});

describe('annotate', () => {
	const tool = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name} · `) });

	it('draws a rectangle with the author and reports it, and undo removes it', async () => {
		stubLayerBox();
		const onAnnotationEvent = vi.fn();
		render(PdfEditor, { src: SRC, defaultMode: 'annotate', defaultZoom: 1, annotationAuthor: 'Ada', onAnnotationEvent });
		await ready();
		await fireEvent.click(tool('Rectangle'));
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [100, 100], [200, 150]);

		expect(onAnnotationEvent).toHaveBeenCalledTimes(1);
		const [event] = onAnnotationEvent.mock.calls[0]!;
		expect(event).toMatchObject({
			type: 'create',
			pageIndex: 0,
			committed: true,
			annotation: { tool: 'square', author: 'Ada', pageNumber: 1, rect: { x: 100, y: 100, width: 100, height: 50 } }
		});
		const preview = screen.getByTestId('pdf-editor-preview');
		expect(within(preview).getAllByTestId('pdf-editor-annotation')).toHaveLength(1);

		await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
		expect(onAnnotationEvent).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'delete' }));
		expect(within(preview).queryAllByTestId('pdf-editor-annotation')).toHaveLength(0);
	});

	it('draws ink and lines, and creates notes and text boxes', async () => {
		stubLayerBox();
		const onAnnotationEvent = vi.fn();
		render(PdfEditor, { src: SRC, defaultMode: 'annotate', defaultZoom: 1, onAnnotationEvent });
		await ready();
		await fireEvent.click(tool('Pen'));
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [10, 10], [40, 30]);
		await fireEvent.click(tool('Arrow'));
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [50, 50], [150, 60]);
		await fireEvent.click(tool('Sticky note'));
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [300, 300], [300, 300]);
		await fireEvent.click(tool('Text box'));
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [72, 500], [72, 500]);
		const editor = screen.getByRole('textbox', { name: 'Text box text' });
		await fireEvent.input(editor, { target: { value: 'Hello' } });
		await fireEvent.blur(editor);

		const created = onAnnotationEvent.mock.calls.map(([event]) => event.annotation);
		expect(created.map((annotation) => annotation.tool)).toEqual(['ink', 'lineArrow', 'textComment', 'freeText']);
		expect(created[0].paths).toEqual([[{ x: 10, y: 10 }, { x: 40, y: 30 }]]);
		expect(created[1].points).toEqual([{ x: 50, y: 50 }, { x: 150, y: 60 }]);
		expect(created[3]).toMatchObject({ contents: 'Hello', rect: { x: 72, y: 500 } });
	});

	it('highlights selected text with the markup tools', async () => {
		stubLayerBox();
		const onAnnotationEvent = vi.fn();
		render(PdfEditor, { src: SRC, defaultMode: 'annotate', defaultZoom: 1, onAnnotationEvent });
		await ready();
		await fireEvent.click(tool('Highlight'));
		const removeAllRanges = vi.fn();
		vi.spyOn(window, 'getSelection').mockReturnValue({
			rangeCount: 1,
			isCollapsed: false,
			toString: () => 'secret words',
			getRangeAt: () => ({
				getClientRects: () => [
					{ left: 72, top: 90, right: 132, bottom: 102, width: 60, height: 12 },
					{ left: 132, top: 90, right: 172, bottom: 102, width: 40, height: 12 }
				]
			}),
			removeAllRanges
		} as unknown as Selection);
		await fireEvent.pointerUp(screen.getByTestId('pdf-editor-preview'));

		expect(onAnnotationEvent).toHaveBeenCalledTimes(1);
		expect(onAnnotationEvent.mock.calls[0]![0].annotation).toMatchObject({
			tool: 'highlight',
			text: 'secret words',
			rects: [{ x: 72, y: 90, width: 100, height: 12 }]
		});
		expect(removeAllRanges).toHaveBeenCalled();
	});

	it('selects, moves, recolors and deletes an annotation', async () => {
		stubLayerBox();
		const onAnnotationEvent = vi.fn();
		render(PdfEditor, { src: SRC, defaultMode: 'annotate', defaultZoom: 1, onAnnotationEvent });
		await ready();
		await fireEvent.click(tool('Rectangle'));
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [100, 100], [200, 150]);
		await fireEvent.click(screen.getByRole('button', { name: 'Select' }));

		const shape = screen.getByRole('button', { name: 'Rectangle by Guest' });
		await drag(shape, [150, 120], [170, 130]);
		expect(onAnnotationEvent).toHaveBeenLastCalledWith(
			expect.objectContaining({ type: 'update', annotation: expect.objectContaining({ rect: { x: 120, y: 110, width: 100, height: 50 } }) })
		);
		expect(shape).toHaveAttribute('aria-pressed', 'true');

		await fireEvent.click(screen.getByRole('button', { name: 'Color #2563eb' }));
		expect(onAnnotationEvent).toHaveBeenLastCalledWith(
			expect.objectContaining({ type: 'update', annotation: expect.objectContaining({ color: '#2563eb' }) })
		);

		await fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }));
		expect(onAnnotationEvent).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'delete' }));
		expect(screen.queryByRole('button', { name: 'Rectangle by Guest' })).toBeNull();
	});

	it('lists annotations in the Comments panel and edits their comment', async () => {
		stubLayerBox();
		const onAnnotationsChange = vi.fn();
		render(PdfEditor, { src: SRC, defaultMode: 'annotate', defaultZoom: 1, onAnnotationsChange });
		await ready();
		await fireEvent.click(tool('Ellipse'));
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [10, 10], [60, 60]);
		await fireEvent.click(screen.getByRole('button', { name: 'Comments' }));
		const panel = screen.getByRole('region', { name: 'Comments' });
		expect(within(panel).getByText('Ellipse')).toBeInTheDocument();
		const comment = within(panel).getByRole('textbox', { name: 'Comment' });
		await fireEvent.input(comment, { target: { value: 'Check this' } });
		await fireEvent.change(comment, { target: { value: 'Check this' } });
		await waitFor(() => expect(onAnnotationsChange).toHaveBeenCalled(), { timeout: 2000 });
		expect(onAnnotationsChange.mock.lastCall![0][0]).toMatchObject({ tool: 'circle', contents: 'Check this' });
	});

	it('deletes with the Delete key and deselects with Escape', async () => {
		stubLayerBox();
		const onAnnotationEvent = vi.fn();
		render(PdfEditor, { src: SRC, defaultMode: 'annotate', defaultZoom: 1, onAnnotationEvent });
		await ready();
		await fireEvent.click(tool('Rectangle'));
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [100, 100], [200, 150]);
		const root = screen.getByTestId('pdf-editor');
		await fireEvent.keyDown(root, { key: 'Escape' });
		expect(screen.getByRole('button', { name: 'Rectangle by Guest' })).toHaveAttribute('aria-pressed', 'false');
		await fireEvent.click(screen.getByRole('button', { name: 'Rectangle by Guest' }));
		await fireEvent.keyDown(root, { key: 'Delete' });
		expect(onAnnotationEvent).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'delete' }));
	});
});

/** Three 612x792 pages as PDF bytes. */
async function sourceBytes(): Promise<Uint8Array> {
	const pdf = await PDFDocument.create();
	for (let index = 0; index < 3; index += 1) pdf.addPage([612, 792]);
	return await pdf.save();
}

/** Click Download and load what onSave received. */
async function downloadSaved(onSave: ReturnType<typeof vi.fn>): Promise<PDFDocument> {
	Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:x'), writable: true });
	Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true });
	vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
	await fireEvent.click(screen.getByRole('button', { name: 'Download' }));
	await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 5000 });
	return await PDFDocument.load(onSave.mock.lastCall![0].buffer);
}

function pageAnnots(pdf: PDFDocument, index: number): PDFDict[] {
	const annots = pdf.getPage(index).node.Annots();
	return annots ? annots.asArray().map((ref) => pdf.context.lookup(ref, PDFDict)) : [];
}

describe('annotate save', () => {
	it('downloads the annotations as PDF annotations with author and comment', async () => {
		stubLayerBox();
		const onSave = vi.fn();
		render(PdfEditor, { src: await sourceBytes(), defaultMode: 'annotate', defaultZoom: 1, annotationAuthor: 'Ada', onSave });
		await ready();
		await fireEvent.click(screen.getByRole('button', { name: /^Rectangle · / }));
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [100, 100], [200, 150]);
		const comment = screen.getByRole('textbox', { name: 'Comment' });
		await fireEvent.change(comment, { target: { value: 'Looks off' } });

		const saved = await downloadSaved(onSave);
		const [square] = pageAnnots(saved, 0);
		expect(square?.get(PDFName.of('Subtype'))?.toString()).toBe('/Square');
		expect((square?.lookup(PDFName.of('T')) as PDFHexString | PDFString).decodeText()).toBe('Ada');
		expect((square?.lookup(PDFName.of('Contents')) as PDFHexString | PDFString).decodeText()).toBe('Looks off');
		expect(pageAnnots(saved, 1)).toHaveLength(0);
	});
});

// Generated by tests/fixtures/generate-pdf-form.mjs; vitest runs from the repo root.
const FORM_PDF = join(process.cwd(), 'tests', 'fixtures', 'form.pdf');
const formBytes = () => new Uint8Array(readFileSync(FORM_PDF));

describe('forms', () => {
	beforeEach(() => {
		mockState.pageCount = 2;
	});

	it('fills text, checkbox, radio and choice fields over the page and reports the values', async () => {
		const onFormValuesChange = vi.fn();
		render(PdfEditor, { src: formBytes(), defaultMode: 'forms', defaultZoom: 1, onFormValuesChange });
		const name = await screen.findByRole('textbox', { name: 'fullName' });
		// Only the previewed page's fields are shown.
		expect(screen.queryByRole('textbox', { name: 'notes' })).toBeNull();

		await fireEvent.input(name, { target: { value: 'Ada Lovelace' } });
		expect(onFormValuesChange).toHaveBeenLastCalledWith(expect.objectContaining({ fullName: 'Ada Lovelace' }));
		await fireEvent.click(screen.getByRole('checkbox', { name: 'agree' }));
		expect(onFormValuesChange).toHaveBeenLastCalledWith(expect.objectContaining({ agree: 'Yes' }));
		await fireEvent.click(screen.getByRole('radio', { name: 'plan: pro' }));
		expect(onFormValuesChange).toHaveBeenLastCalledWith(expect.objectContaining({ plan: 'pro' }));
		await fireEvent.change(screen.getByRole('combobox', { name: 'country' }), { target: { value: 'France' } });
		expect(onFormValuesChange).toHaveBeenLastCalledWith(expect.objectContaining({ country: 'France' }));

		await fireEvent.click(screen.getByRole('option', { name: 'Page 2' }));
		expect(await screen.findByRole('textbox', { name: 'notes' })).toBeInTheDocument();
		expect(screen.getByRole('listbox', { name: 'colors' })).toBeInTheDocument();
	});

	it('shows an error in the Forms panel when the fields cannot be read', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		render(PdfEditor, { src: SRC, defaultMode: 'forms', defaultZoom: 1 });
		await ready();
		expect(await screen.findByText('The form fields could not be read.')).toHaveAttribute('role', 'alert');
		expect(screen.queryByText('No form fields')).toBeNull();
	});

	it('typing in one field is one undo step; the Forms panel lists and clears fields', async () => {
		render(PdfEditor, { src: formBytes(), defaultMode: 'forms', defaultZoom: 1 });
		const name = (await screen.findByRole('textbox', { name: 'fullName' })) as HTMLInputElement;
		await fireEvent.input(name, { target: { value: 'A' } });
		await fireEvent.input(name, { target: { value: 'Ad' } });
		await fireEvent.input(name, { target: { value: 'Ada' } });
		await fireEvent.blur(name);

		const panel = screen.getByRole('region', { name: 'Form fields' });
		expect(within(panel).getByText('fullName')).toBeInTheDocument();
		expect(within(panel).getByText('colors')).toBeInTheDocument();
		await fireEvent.click(within(panel).getByRole('button', { name: 'Clear' }));
		expect(name.value).toBe('');

		await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
		expect(name.value).toBe('Ada');
		await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
		expect(name.value).toBe('');
		expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
	});

	it('imports and exports values as JSON and shows changed values outside Forms mode', async () => {
		render(PdfEditor, { src: formBytes(), defaultMode: 'forms', defaultZoom: 1 });
		await screen.findByRole('textbox', { name: 'fullName' });
		const panel = screen.getByRole('region', { name: 'Form fields' });
		const values = JSON.stringify({ fullName: 'Grace', agree: 'Yes', unknown: 'x' });
		const file = new File([values], 'values.json', { type: 'application/json' });
		await fireEvent.change(panel.querySelector('input[type="file"]')!, { target: { files: [file] } });
		await waitFor(() =>
			expect((screen.getByRole('textbox', { name: 'fullName' }) as HTMLInputElement).value).toBe('Grace')
		);
		expect(screen.getByRole('checkbox', { name: 'agree' })).toBeChecked();
		// Names that are not fields are reported, not silently dropped.
		expect(
			screen.getByText('Form values imported, except "unknown": no such field or not a valid value.')
		).toHaveAttribute('role', 'alert');

		let exported: Blob | undefined;
		Object.defineProperty(URL, 'createObjectURL', {
			value: vi.fn((blob: Blob) => {
				exported = blob;
				return 'blob:x';
			}),
			writable: true
		});
		Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true });
		const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
		await fireEvent.click(within(panel).getByRole('button', { name: 'Export values' }));
		expect(click.mock.contexts[0]).toHaveAttribute('download', 'document-form-values.json');
		expect(JSON.parse(await exported!.text())).toEqual({
			fullName: 'Grace',
			agree: 'Yes',
			plan: 'Off',
			country: '',
			notes: '',
			colors: ''
		});

		// Outside Forms mode, only changed values are drawn, and nothing is fillable.
		await fireEvent.click(within(screen.getByRole('group', { name: 'Editor mode' })).getByRole('button', { name: 'View' }));
		expect(screen.queryByRole('textbox', { name: 'fullName' })).toBeNull();
		const shown = screen.getAllByTestId('pdf-editor-form-value');
		expect(shown.map((element) => element.dataset.fieldName).sort()).toEqual(['agree', 'fullName']);
		expect(shown.find((element) => element.dataset.fieldName === 'fullName')).toHaveTextContent('Grace');
	});

	it('writes the filled values into the downloaded PDF', async () => {
		const onSave = vi.fn();
		render(PdfEditor, { src: formBytes(), defaultMode: 'forms', defaultZoom: 1, onSave });
		await fireEvent.input(await screen.findByRole('textbox', { name: 'fullName' }), { target: { value: 'Ada' } });
		await fireEvent.click(screen.getByRole('checkbox', { name: 'agree' }));
		await fireEvent.click(screen.getByRole('radio', { name: 'plan: pro' }));
		await fireEvent.change(screen.getByRole('combobox', { name: 'country' }), { target: { value: 'France' } });

		const saved = await downloadSaved(onSave);
		const form = saved.getForm();
		expect(form.getTextField('fullName').getText()).toBe('Ada');
		expect(form.getCheckBox('agree').isChecked()).toBe(true);
		expect(form.getRadioGroup('plan').getSelected()).toBe('pro');
		expect(form.getDropdown('country').getSelected()).toEqual(['France']);
	});
});

describe('sign', () => {
	// A 1x1 transparent PNG.
	const PNG =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
	const KEY = 'pdf-editor:signatures';
	const stored = (initials = false) =>
		JSON.stringify([
			{
				id: 'saved-1',
				createdAt: Date.now(),
				signature: { dataUrl: PNG, width: 300, height: 100 },
				...(initials ? { initials: { dataUrl: PNG, width: 80, height: 40 } } : {})
			}
		]);

	function stubCanvas(): void {
		const context = {
			font: '',
			fillStyle: '',
			textBaseline: '',
			measureText: (text: string) => ({ width: text.length * 20 }),
			scale: () => {},
			fillText: () => {}
		};
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
		vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(PNG);
	}

	beforeEach(() => localStorage.clear());

	it('creates a typed signature, keeps it in localStorage and places it with a click', async () => {
		stubCanvas();
		const onToast = vi.fn();
		render(PdfEditor, { src: SRC, defaultMode: 'sign', defaultZoom: 1, onToast });
		await ready();
		const panel = screen.getByRole('region', { name: 'Signatures' });
		expect(within(panel).getByText('No signatures yet')).toBeInTheDocument();

		await fireEvent.click(within(panel).getByRole('button', { name: 'Create signature' }));
		const dialog = screen.getByRole('dialog', { name: 'Create signature' });
		expect(dialog).toHaveAccessibleDescription('Saved signatures can be placed anywhere in the document.');
		expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Type' }));
		await fireEvent.input(within(dialog).getByPlaceholderText('Type your name'), { target: { value: 'Ada' } });
		await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled());
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(JSON.parse(localStorage.getItem(KEY)!)).toHaveLength(1);
		// onToast replaces the editor's own notice bar, like upstream.
		expect(onToast).toHaveBeenCalledWith({ message: 'Signature saved.', tone: 'success' });
		expect(screen.queryByText('Signature saved.')).toBeNull();

		const place = within(panel).getByRole('button', { name: 'Signature' });
		await fireEvent.click(place);
		expect(place).toHaveAttribute('aria-pressed', 'true');
		expect(panel).toHaveTextContent('Click a page to place your signature.');

		stubLayerBox();
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [300, 400], [300, 400]);
		expect(screen.getByTestId('pdf-editor-annotation')).toHaveAttribute('data-tool', 'signature');
		expect(place).toHaveAttribute('aria-pressed', 'false');
		expect(screen.getByRole('button', { name: 'Signature by Guest' })).toHaveAttribute('aria-pressed', 'true');

		await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
		expect(screen.queryByTestId('pdf-editor-annotation')).toBeNull();
	});

	it('loads saved signatures, deletes them, and can turn persistence off', async () => {
		localStorage.setItem(KEY, stored(true));
		const first = render(PdfEditor, { src: SRC, defaultMode: 'sign' });
		await ready();
		let panel = screen.getByRole('region', { name: 'Signatures' });
		expect(within(panel).getByRole('button', { name: 'Initials' })).toBeInTheDocument();
		await fireEvent.click(within(panel).getByRole('button', { name: 'Delete signature' }));
		expect(within(panel).getByText('No signatures yet')).toBeInTheDocument();
		expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([]);
		first.unmount();

		localStorage.setItem(KEY, stored());
		render(PdfEditor, { src: SRC, defaultMode: 'sign', persistSignatures: false });
		await ready();
		panel = screen.getByRole('region', { name: 'Signatures' });
		expect(within(panel).getByText('No signatures yet')).toBeInTheDocument();
	});

	it("adds today's date as a text box with the Date tool", async () => {
		render(PdfEditor, { src: SRC, defaultMode: 'sign', defaultZoom: 1 });
		await ready();
		await fireEvent.click(screen.getByRole('button', { name: "Date · Click to add today's date" }));
		stubLayerBox();
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [100, 100], [100, 100]);
		const date = screen.getByTestId('pdf-editor-annotation');
		expect(date).toHaveAttribute('data-tool', 'freeText');
		expect(date).toHaveTextContent(new Date().toLocaleDateString());
	});

	it('downloads a placed signature as an image stamp', async () => {
		localStorage.setItem(KEY, stored());
		const onSave = vi.fn();
		render(PdfEditor, { src: await sourceBytes(), defaultMode: 'sign', defaultZoom: 1, onSave });
		await ready();
		await fireEvent.click(within(screen.getByRole('region', { name: 'Signatures' })).getByRole('button', { name: 'Signature' }));
		stubLayerBox();
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [300, 400], [300, 400]);

		const saved = await downloadSaved(onSave);
		const [stamp] = pageAnnots(saved, 0);
		expect(stamp?.get(PDFName.of('Subtype'))?.toString()).toBe('/Stamp');
		// Placed 180x60 around the click: page x 210..390, PDF y 792-430..792-370.
		const rect = String(stamp?.lookup(PDFName.of('Rect')));
		expect(rect).toMatch(/^\[ ?210 362 390 422 ?\]$/);
	});
});

describe('redact', () => {
	const ribbon = () => screen.getByRole('toolbar', { name: 'Redact tools' });
	const marks = () => within(screen.getByTestId('pdf-editor-preview')).queryAllByTestId('pdf-editor-redaction-mark');
	const redacted = () => within(screen.getByTestId('pdf-editor-preview')).queryAllByTestId('pdf-editor-redacted');
	const pending = () => screen.getByTestId('pdf-editor-pending-redactions').textContent?.trim();

	async function markArea(from: [number, number], to: [number, number]): Promise<void> {
		const markTool = within(ribbon()).getByRole('button', { name: 'Mark area · Drag over an area to redact' });
		if (markTool.getAttribute('aria-pressed') !== 'true') await fireEvent.click(markTool);
		await drag(screen.getByTestId('pdf-editor-draw-surface'), from, to);
	}

	async function applyAll(): Promise<void> {
		await fireEvent.click(within(ribbon()).getByRole('button', { name: 'Apply all' }));
		const dialog = screen.getByRole('dialog', { name: /^Apply \d+ redactions?\?$/ });
		expect(dialog).toHaveAccessibleDescription(
			'Redaction permanently removes the marked content from the document. This cannot be undone.'
		);
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Apply redactions' }));
	}

	it('marks areas, reviews them in the Redactions panel, and removes or undoes marks', async () => {
		stubLayerBox();
		render(PdfEditor, { src: SRC, defaultMode: 'redact', defaultZoom: 1 });
		await ready();
		const panel = screen.getByRole('region', { name: 'Redactions' });
		expect(within(panel).getByText('No pending redactions')).toBeInTheDocument();
		expect(pending()).toBe('0 pending');
		// A click without a drag marks nothing.
		await markArea([50, 50], [50, 50]);
		expect(marks()).toHaveLength(0);

		await markArea([100, 100], [300, 140]);
		expect(marks()).toHaveLength(1);
		expect(marks()[0]).toHaveAttribute('width', '200');
		expect(pending()).toBe('1 pending');
		const items = within(panel).getAllByTestId('pdf-editor-redaction-item');
		expect(items).toHaveLength(1);
		expect(items[0]).toHaveTextContent(/Area\s*page 1/);

		await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
		expect(marks()).toHaveLength(0);
		await fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
		expect(marks()).toHaveLength(1);

		await fireEvent.click(within(panel).getByRole('button', { name: 'Remove mark' }));
		expect(marks()).toHaveLength(0);
		expect(pending()).toBe('0 pending');
		await markArea([100, 100], [300, 140]);
		await fireEvent.click(within(ribbon()).getByRole('button', { name: 'Clear' }));
		expect(pending()).toBe('0 pending');
	});

	it('marks selected text and shows the text in the panel', async () => {
		stubLayerBox();
		render(PdfEditor, { src: SRC, defaultMode: 'redact', defaultZoom: 1 });
		await ready();
		await fireEvent.click(within(ribbon()).getByRole('button', { name: 'Mark text · Select text to redact' }));
		vi.spyOn(window, 'getSelection').mockReturnValue({
			rangeCount: 1,
			isCollapsed: false,
			toString: () => '4111 1111',
			getRangeAt: () => ({ getClientRects: () => [{ left: 72, top: 90, right: 132, bottom: 102, width: 60, height: 12 }] }),
			removeAllRanges: () => {}
		} as unknown as Selection);
		await fireEvent.pointerUp(screen.getByTestId('pdf-editor-preview'));
		expect(marks()).toHaveLength(1);
		const [item] = within(screen.getByRole('region', { name: 'Redactions' })).getAllByTestId('pdf-editor-redaction-item');
		expect(item).toHaveTextContent(/Text\s*page 1\s*“4111 1111”/);
	});

	it('applies marks after confirmation, for good: undo never brings the content back', async () => {
		stubLayerBox();
		mockState.text = [[item('Account number 4111', 72, 110), item('Public line', 72, 300)]];
		const onRedactionsApplied = vi.fn();
		const onAnnotationEvent = vi.fn();
		render(PdfEditor, { src: SRC, defaultMode: 'annotate', defaultZoom: 1, onRedactionsApplied, onAnnotationEvent });
		await ready();
		// An annotation under the mark, and a page edit elsewhere.
		await fireEvent.click(screen.getByRole('button', { name: /^Rectangle · / }));
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [100, 100], [200, 120]);
		await fireEvent.click(screen.getByRole('option', { name: 'Page 2' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Rotate right' }));
		await fireEvent.click(screen.getByRole('option', { name: 'Page 1' }));
		await fireEvent.click(within(screen.getByRole('group', { name: 'Editor mode' })).getByRole('button', { name: 'Redact' }));
		await markArea([60, 90], [300, 130]);

		// Cancel keeps the mark pending.
		await fireEvent.click(within(ribbon()).getByRole('button', { name: 'Apply all' }));
		await fireEvent.click(within(screen.getByRole('dialog', { name: 'Apply 1 redaction?' })).getByRole('button', { name: 'Cancel' }));
		expect(pending()).toBe('1 pending');
		expect(onRedactionsApplied).not.toHaveBeenCalled();

		await applyAll();
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(onRedactionsApplied).toHaveBeenCalledTimes(1);
		expect(onRedactionsApplied.mock.calls[0]![0]).toEqual([
			expect.objectContaining({ kind: 'area', pageNumber: 1, rect: { x: 60, y: 90, width: 240, height: 40 } })
		]);
		expect(screen.getByRole('status')).toHaveTextContent('1 redaction applied.');
		expect(pending()).toBe('0 pending');
		expect(marks()).toHaveLength(0);
		expect(redacted()).toHaveLength(1);
		// The page thumbnail shows the black box too.
		expect(within(screen.getByRole('option', { name: 'Page 1' })).getAllByTestId('pdf-editor-thumb-redacted')).toHaveLength(1);
		expect(within(screen.getByRole('option', { name: 'Page 2' })).queryAllByTestId('pdf-editor-thumb-redacted')).toHaveLength(0);
		// The covered annotation is gone with the content.
		expect(onAnnotationEvent).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'delete' }));
		expect(screen.queryByTestId('pdf-editor-annotation')).toBeNull();

		// Undo still reverts the page rotation, but never the redaction.
		const undo = screen.getByRole('button', { name: 'Undo' });
		await fireEvent.click(undo);
		expect(screen.getByRole('option', { name: 'Page 2' })).toHaveAttribute('data-rotation', '0');
		expect(undo).toBeDisabled();
		expect(redacted()).toHaveLength(1);
		expect(pending()).toBe('0 pending');
		expect(screen.queryByTestId('pdf-editor-annotation')).toBeNull();

		// Search skips the redacted text.
		await fireEvent.click(screen.getByRole('button', { name: 'Search' }));
		const input = screen.getByPlaceholderText('Search text');
		await fireEvent.input(input, { target: { value: '4111' } });
		const searchStatus = () => screen.getByTestId('pdf-editor-search-status').textContent?.trim();
		await waitFor(() => expect(searchStatus()).toBe('No results'), { timeout: 2000 });
		await fireEvent.input(input, { target: { value: 'Public' } });
		await waitFor(() => expect(searchStatus()).toBe('1 / 1'), { timeout: 2000 });
	});

	it('applies a single mark from the panel', async () => {
		stubLayerBox();
		const onRedactionsApplied = vi.fn();
		render(PdfEditor, { src: SRC, defaultMode: 'redact', defaultZoom: 1, onRedactionsApplied });
		await ready();
		await markArea([100, 100], [300, 140]);
		await markArea([100, 400], [300, 440]);
		const panel = screen.getByRole('region', { name: 'Redactions' });
		await fireEvent.click(within(panel).getAllByRole('button', { name: 'Apply' })[1]!);
		const dialog = screen.getByRole('dialog', { name: 'Apply this redaction?' });
		expect(dialog).toHaveAccessibleDescription('The marked content is removed permanently.');
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
		expect(onRedactionsApplied.mock.calls[0]![0]).toEqual([expect.objectContaining({ rect: { x: 100, y: 400, width: 200, height: 40 } })]);
		expect(pending()).toBe('1 pending');
		expect(redacted()).toHaveLength(1);
		expect(marks()).toHaveLength(1);
	});

	it('hides form fields under applied marks', async () => {
		mockState.pageCount = 2;
		stubLayerBox();
		render(PdfEditor, { src: formBytes(), defaultMode: 'redact', defaultZoom: 1 });
		await ready();
		// The fullName widget is at page x 180..400, y 100..122.
		await markArea([170, 95], [420, 125]);
		await applyAll();
		await fireEvent.click(within(screen.getByRole('group', { name: 'Editor mode' })).getByRole('button', { name: 'Forms' }));
		await screen.findByRole('checkbox', { name: 'agree' });
		expect(screen.queryByRole('textbox', { name: 'fullName' })).toBeNull();
	});

	it('saves a redacted page as an image of itself, without its text or fonts', async () => {
		stubLayerBox();
		const png = Uint8Array.from(
			atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
			(char) => char.charCodeAt(0)
		);
		Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', {
			configurable: true,
			writable: true,
			value(callback: (blob: Blob | null) => void) {
				callback(new Blob([png], { type: 'image/png' }));
			}
		});
		const source = await PDFDocument.create();
		const font = await source.embedFont('Helvetica');
		for (const text of ['Account number 4111', 'Second page']) {
			source.addPage([612, 792]).drawText(text, { x: 72, y: 680, size: 12, font });
		}
		const onSave = vi.fn();
		mockState.pageCount = 2;
		render(PdfEditor, { src: await source.save(), defaultMode: 'redact', defaultZoom: 1, onSave });
		await ready();
		await markArea([60, 100], [300, 120]);
		await applyAll();

		const saved = await downloadSaved(onSave);
		expect(saved.getPageCount()).toBe(2);
		const resources = (index: number) => saved.getPage(index).node.Resources();
		expect(resources(0)?.lookup(PDFName.of('Font'))).toBeUndefined();
		expect(resources(0)?.lookup(PDFName.of('XObject'), PDFDict).keys().map(String)).toEqual(['/Img0']);
		// The page image is what the editor's PDF.js rasterizer rendered (a 1x1 PNG here).
		const image = resources(0)?.lookup(PDFName.of('XObject'), PDFDict).lookup(PDFName.of('Img0')) as PDFRawStream | undefined;
		expect(image?.dict.get(PDFName.of('Width'))?.toString()).toBe('1');
		expect(resources(1)?.lookup(PDFName.of('Font'))).toBeDefined();
	});
});

describe('capture', () => {
	/** jsdom has no 2d canvas: record the crop and encode a stand-in PNG. */
	function stubCanvas(): ReturnType<typeof vi.fn> {
		const drawImage = vi.fn();
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ drawImage })) as never);
		vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, type) =>
			callback(new Blob(['png'], { type: type ?? '' }))
		);
		Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:capture'), writable: true });
		Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true });
		return drawImage;
	}

	const captureButton = () => screen.getByRole('button', { name: 'Capture area as image' });

	it("captures a marquee area like upstream: onCapture, the Captured area dialog, and Download", async () => {
		stubLayerBox();
		const drawImage = stubCanvas();
		const onCapture = vi.fn();
		render(PdfEditor, { src: await sourceBytes(), defaultZoom: 1, onCapture });
		await ready();
		await fireEvent.click(captureButton());
		expect(captureButton()).toHaveAttribute('aria-pressed', 'true');
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [100, 50], [300, 150]);
		await waitFor(() => expect(onCapture).toHaveBeenCalledTimes(1), { timeout: 5000 });

		const event = onCapture.mock.calls[0]![0];
		expect(event).toMatchObject({
			pageIndex: 0,
			rect: { origin: { x: 100, y: 50 }, size: { width: 200, height: 100 } },
			imageType: 'image/png',
			scale: 2
		});
		expect(event.blob).toBeInstanceOf(Blob);
		// The area is cut out of the page rendered at scale 2.
		expect(drawImage).toHaveBeenCalledWith(expect.anything(), 200, 100, 400, 200, 0, 0, 400, 200);
		// Like upstream, the marquee captures once.
		expect(captureButton()).toHaveAttribute('aria-pressed', 'false');

		const dialog = await screen.findByRole('dialog', { name: 'Captured area' });
		expect(dialog).toHaveTextContent('Page 1 · 3 B');
		expect(within(dialog).getByRole('img', { name: 'Captured area from page 1' })).toHaveAttribute('src', 'blob:capture');
		const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Download' }));
		expect(click.mock.contexts[0]).toHaveAttribute('download', 'document-page-1.png');
		expect(screen.queryByRole('dialog', { name: 'Captured area' })).toBeNull();
	});

	it('crops what the rotated page shows, copies the image, and leaves the tool with Escape', async () => {
		stubLayerBox();
		const drawImage = stubCanvas();
		const write = vi.fn(async (_items: unknown[]) => {});
		Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write, writeText: vi.fn() } });
		vi.stubGlobal(
			'ClipboardItem',
			class {
				constructor(public items: Record<string, Blob>) {}
			}
		);
		render(PdfEditor, { src: await sourceBytes(), defaultZoom: 1 });
		await ready();
		await fireEvent.click(captureButton());
		await fireEvent.keyDown(screen.getByTestId('pdf-editor'), { key: 'Escape' });
		expect(captureButton()).toHaveAttribute('aria-pressed', 'false');

		await fireEvent.click(screen.getByRole('button', { name: 'Rotate right' }));
		await fireEvent.click(captureButton());
		// On the page turned 90°, page-space (100, 50)-(300, 150) shows at 642..742 x 100..300 (612x792 page).
		await drag(screen.getByTestId('pdf-editor-draw-surface'), [642, 100], [742, 300]);
		const dialog = await screen.findByRole('dialog', { name: 'Captured area' });
		expect(drawImage).toHaveBeenCalledWith(expect.anything(), 1284, 200, 200, 400, 0, 0, 200, 400);

		await fireEvent.click(within(dialog).getByRole('button', { name: 'Copy image' }));
		await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
		const [item] = write.mock.calls[0]![0] as { items: Record<string, Blob> }[];
		expect(item!.items['image/png']).toBeInstanceOf(Blob);
		expect(await screen.findByText('Image copied to the clipboard.')).toBeInTheDocument();
	});

	it('is hidden when features.capture is false', async () => {
		render(PdfEditor, { src: SRC, features: { capture: false } });
		await ready();
		expect(screen.queryByRole('button', { name: 'Capture area as image' })).toBeNull();
	});
});

describe('extension points', () => {
	it('renders toolbarActions in the toolbar and renderPageOverlay over the previewed page', async () => {
		const toolbarActions = createRawSnippet(() => ({ render: () => '<button type="button">Share</button>' }));
		const renderPageOverlay = createRawSnippet(
			(props: () => { pageNumber: number; pageWidth: number; pageHeight: number; scale: number; rotation: number }) => ({
				render: () => '<span data-testid="host-overlay"></span>',
				setup: (element: Element) => {
					$effect(() => {
						const { pageNumber, pageWidth, pageHeight, scale, rotation } = props();
						element.textContent = `${pageNumber}: ${pageWidth}x${pageHeight} @${scale} ${rotation}deg`;
					});
				}
			})
		);
		render(PdfEditor, { src: SRC, defaultZoom: 1, toolbarActions, renderPageOverlay });
		await ready();
		expect(within(screen.getByRole('toolbar', { name: 'PDF editor toolbar' })).getByRole('button', { name: 'Share' })).toBeInTheDocument();
		const preview = screen.getByTestId('pdf-editor-preview');
		expect(within(preview).getByTestId('host-overlay')).toHaveTextContent('1: 612x792 @1 0deg');
		await fireEvent.click(screen.getByRole('option', { name: 'Page 2' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Rotate right' }));
		expect(within(preview).getByTestId('host-overlay')).toHaveTextContent('2: 612x792 @1 90deg');
	});
});

describe('text selection menu', () => {
	/** Select text in the preview's text layer (jsdom has no layout, so the selection is mocked). */
	function selectText(
		text = 'secret words',
		rects = [{ left: 72, top: 90, right: 172, bottom: 102, width: 100, height: 12 }]
	): ReturnType<typeof vi.fn> {
		const removeAllRanges = vi.fn();
		const inside = screen.getByTestId('pdf-text-layer');
		vi.spyOn(window, 'getSelection').mockReturnValue({
			rangeCount: 1,
			isCollapsed: false,
			toString: () => text,
			getRangeAt: () => ({ commonAncestorContainer: inside, getClientRects: () => rects }),
			removeAllRanges
		} as unknown as Selection);
		return removeAllRanges;
	}

	const menu = () => screen.getByRole('toolbar', { name: 'Text selection' });

	it("links the selected text with upstream's Add link, one link per line", async () => {
		stubLayerBox();
		const onAnnotationsChange = vi.fn();
		render(PdfEditor, { src: SRC, defaultZoom: 1, onAnnotationsChange });
		await ready();
		selectText('two lines', [
			{ left: 72, top: 90, right: 172, bottom: 102, width: 100, height: 12 },
			{ left: 72, top: 104, right: 132, bottom: 116, width: 60, height: 12 }
		]);
		await fireEvent.pointerUp(screen.getByTestId('pdf-editor-preview'));
		await fireEvent.click(within(menu()).getByRole('button', { name: 'Add link' }));
		const dialog = screen.getByRole('dialog', { name: 'Add link' });
		await fireEvent.input(within(dialog).getByLabelText('Web address'), { target: { value: 'https://example.com' } });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Save link' }));
		// onAnnotationsChange is debounced like upstream.
		await waitFor(() => expect(onAnnotationsChange.mock.lastCall?.[0]).toHaveLength(2), { timeout: 2000 });
		const links = onAnnotationsChange.mock.lastCall![0];
		expect(links.map((item: { rect: unknown }) => item.rect)).toEqual([
			{ x: 72, y: 90, width: 100, height: 12 },
			{ x: 72, y: 104, width: 60, height: 12 }
		]);
		expect(links.every((item: { tool: string; uri: string }) => item.tool === 'link' && item.uri === 'https://example.com')).toBe(true);
		// One undo removes the whole link.
		await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
		await waitFor(() => expect(onAnnotationsChange.mock.lastCall![0]).toEqual([]), { timeout: 2000 });
	});

	it('shows the icon of a selection action next to its label', async () => {
		stubLayerBox();
		const icon = createRawSnippet(() => ({ render: () => '<svg data-testid="ask-icon"></svg>' }));
		render(PdfEditor, { src: SRC, defaultZoom: 1, selectionActions: [{ id: 'ask', label: 'Ask AI', icon }] });
		await ready();
		selectText();
		await fireEvent.pointerUp(screen.getByTestId('pdf-editor-preview'));
		const button = within(menu()).getByRole('button', { name: 'Ask AI' });
		expect(within(button).getByTestId('ask-icon')).toBeInTheDocument();
	});

	it("shows upstream's menu and runs custom actions with page coordinates", async () => {
		stubLayerBox();
		const onSelect = vi.fn();
		const onSelectionAction = vi.fn();
		render(PdfEditor, {
			src: SRC,
			defaultZoom: 1,
			selectionActions: [{ id: 'ask', label: 'Ask AI', onSelect }],
			onSelectionAction
		});
		await ready();
		const removeAllRanges = selectText();
		await fireEvent.pointerUp(screen.getByTestId('pdf-editor-preview'));
		expect(within(menu()).getAllByRole('button').map((button) => button.textContent?.trim())).toEqual([
			'Copy',
			'Highlight',
			'Underline',
			'Strikethrough',
			'Comment',
			'Add link',
			'Mark for redaction',
			'Ask AI'
		]);

		await fireEvent.click(within(menu()).getByRole('button', { name: 'Ask AI' }));
		const page = {
			pageIndex: 0,
			pageNumber: 1,
			pageSize: { width: 612, height: 792 },
			rect: { x: 72, y: 90, width: 100, height: 12 },
			rects: [{ x: 72, y: 90, width: 100, height: 12 }],
			normalizedRect: { top: 11.363636, left: 11.764706, width: 16.339869, height: 1.515152 },
			normalizedRects: [{ top: 11.363636, left: 11.764706, width: 16.339869, height: 1.515152 }]
		};
		const payload = { ...page, documentId: expect.stringMatching(/^pdf-editor-document-\d+$/), text: 'secret words', pages: [page] };
		expect(onSelect).toHaveBeenCalledWith(payload);
		expect(onSelectionAction).toHaveBeenCalledWith('ask', payload);
		expect(removeAllRanges).toHaveBeenCalled();
		expect(screen.queryByRole('toolbar', { name: 'Text selection' })).toBeNull();
	});

	it('highlights, comments on, and marks the selected text for redaction', async () => {
		stubLayerBox();
		const onAnnotationEvent = vi.fn();
		render(PdfEditor, { src: SRC, defaultZoom: 1, onAnnotationEvent });
		await ready();
		const preview = screen.getByTestId('pdf-editor-preview');
		selectText();
		await fireEvent.pointerUp(preview);
		await fireEvent.click(within(menu()).getByRole('button', { name: 'Highlight' }));
		expect(onAnnotationEvent.mock.calls[0]![0].annotation).toMatchObject({
			tool: 'highlight',
			text: 'secret words',
			rects: [{ x: 72, y: 90, width: 100, height: 12 }]
		});

		selectText();
		await fireEvent.pointerUp(preview);
		await fireEvent.click(within(menu()).getByRole('button', { name: 'Comment' }));
		// Like upstream: a highlight, selected, with the Comments panel open (in Annotate mode here).
		expect(onAnnotationEvent.mock.calls[1]![0].annotation).toMatchObject({ tool: 'highlight' });
		expect(within(screen.getByRole('group', { name: 'Editor mode' })).getByRole('button', { name: 'Annotate' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		expect(screen.getByRole('textbox', { name: 'Comment' })).toBeInTheDocument();

		selectText('4111');
		await fireEvent.pointerUp(preview);
		await fireEvent.click(within(menu()).getByRole('button', { name: 'Mark for redaction' }));
		const [mark] = within(screen.getByRole('region', { name: 'Redactions' })).getAllByTestId('pdf-editor-redaction-item');
		expect(mark).toHaveTextContent(/Text\s*page 1\s*“4111”/);
	});

	it('copies, closes with Escape, keeps the selection when asked, and hides disabled features', async () => {
		stubLayerBox();
		const writeText = vi.fn(async () => {});
		Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
		render(PdfEditor, {
			src: SRC,
			defaultZoom: 1,
			features: { annotate: false, redact: false },
			selectionActions: [{ id: 'keep', label: 'Keep', keepSelection: true }]
		});
		await ready();
		const preview = screen.getByTestId('pdf-editor-preview');
		selectText();
		await fireEvent.pointerUp(preview);
		expect(within(menu()).getAllByRole('button').map((button) => button.textContent?.trim())).toEqual(['Copy', 'Keep']);
		await fireEvent.click(within(menu()).getByRole('button', { name: 'Copy' }));
		expect(writeText).toHaveBeenCalledWith('secret words');
		expect(screen.queryByRole('toolbar', { name: 'Text selection' })).toBeNull();

		selectText();
		await fireEvent.pointerUp(preview);
		await fireEvent.keyDown(screen.getByTestId('pdf-editor'), { key: 'Escape' });
		expect(screen.queryByRole('toolbar', { name: 'Text selection' })).toBeNull();

		const removeAllRanges = selectText();
		await fireEvent.pointerUp(preview);
		await fireEvent.click(within(menu()).getByRole('button', { name: 'Keep' }));
		expect(removeAllRanges).not.toHaveBeenCalled();
	});
});
