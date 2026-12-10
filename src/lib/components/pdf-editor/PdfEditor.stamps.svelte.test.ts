// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Component tests for upstream's Stamps panel and `stampManifests` (jsdom).
// The PDF engine, the page rasterizer and fetch are mocked: no CDN is used.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { PDFDocument } from 'pdf-lib';
import PdfEditor from './PdfEditor.svelte';
import { PDF_EDITOR_DEFAULT_STAMP_MANIFEST_URL } from './stamps.js';

vi.mock('../../engines/pdf/index.js', () => ({
	createPdfEngine: () => {
		const engine = {
			pageCount: 0,
			currentPage: 0,
			load: async () => (engine.pageCount = 3),
			getPageSizes: async () => Array.from({ length: 3 }, () => ({ width: 612, height: 792 })),
			getTextItems: async () => [],
			renderTextLayer: async () => {},
			renderPage: async () => ({ width: 612, height: 792 }),
			setCurrentPage: () => {},
			onPageChange: () => () => {},
			destroy: async () => {}
		};
		return engine;
	}
}));

const rendered = vi.hoisted(() => ({
	calls: [] as { pageNumber: number; scale: number }[],
	/** Held open: rasterize waits for it. */
	gate: null as Promise<void> | null
}));

vi.mock('./rasterize.js', () => ({
	createPageRasterizer: () => ({
		rasterize: async (_bytes: Uint8Array, pageNumber: number, { scale }: { scale: number }) => {
			rendered.calls.push({ pageNumber, scale });
			if (rendered.gate) await rendered.gate;
			return new Uint8Array([137, 80, 78, 71]);
		},
		dispose: async () => {}
	})
}));

const FIXTURE = '/fixtures/stamps/manifest.json';

async function pdfOf(widths: number[]): Promise<Uint8Array> {
	const pdf = await PDFDocument.create();
	for (const width of widths) pdf.addPage([width, 60]);
	return await pdf.save();
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
	rendered.calls = [];
	rendered.gate = null;
	const library = await pdfOf([150, 120]);
	fetchMock = vi.fn(async (url: string) => {
		// Upstream's default library is on a CDN; offline it fails and is skipped.
		if (url.includes('cdn.jsdelivr.net')) return new Response('offline', { status: 503, statusText: 'Offline' });
		if (url === FIXTURE) {
			return new Response(
				JSON.stringify({
					id: 'office',
					name: 'Office stamps',
					pdf: 'stamps.pdf',
					stamps: [
						{ id: 'paid', pageIndex: 0, subject: 'Paid' },
						{ id: 'received', pageIndex: 1, subject: 'Received' }
					]
				})
			);
		}
		if (url === '/fixtures/stamps/stamps.pdf') return new Response(library as BlobPart);
		return new Response('', { status: 404 });
	});
	vi.stubGlobal('fetch', fetchMock);
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function stubLayerBox(): void {
	vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
		const box = this.dataset.testid === 'pdf-editor-page-layer' ? { width: 612, height: 792 } : { width: 0, height: 0 };
		return { x: 0, y: 0, left: 0, top: 0, right: box.width, bottom: box.height, ...box, toJSON: () => ({}) } as DOMRect;
	});
}

async function openStamps(props: Record<string, unknown> = {}) {
	stubLayerBox();
	const onAnnotationEvent = vi.fn();
	const onToast = vi.fn();
	render(PdfEditor, {
		src: new Uint8Array(await pdfOf([612, 612, 612])),
		defaultMode: 'annotate',
		defaultZoom: 1,
		stampManifests: [FIXTURE],
		onAnnotationEvent,
		onToast,
		...props
	});
	await screen.findAllByRole('option', { name: /^Page \d+$/ });
	await fireEvent.click(screen.getByRole('button', { name: 'Rubber stamps' }));
	const panel = screen.getByRole('region', { name: 'Stamps' });
	return { panel, onAnnotationEvent, onToast };
}

async function click(target: Element, x: number, y: number): Promise<void> {
	await fireEvent.pointerDown(target, { clientX: x, clientY: y, pointerId: 1, button: 0 });
	await fireEvent.pointerUp(target, { clientX: x, clientY: y, pointerId: 1 });
}

describe('Stamps panel', () => {
	it('loads upstream\'s default library and stampManifests, skipping one that fails', async () => {
		const { panel } = await openStamps();
		await within(panel).findByRole('button', { name: 'Paid' });
		expect(fetchMock).toHaveBeenCalledWith(PDF_EDITOR_DEFAULT_STAMP_MANIFEST_URL.replace('{locale}', 'en'));
		expect(fetchMock).toHaveBeenCalledWith(FIXTURE);
		expect(console.warn).toHaveBeenCalled();
		const options = within(within(panel).getByRole('combobox', { name: 'Library' })).getAllByRole('option');
		expect(options.map((option) => option.textContent)).toEqual(['All libraries', 'Custom stamps', 'Office stamps']);
		// Thumbnails are the library pages rendered at 120 px wide.
		await waitFor(() => expect(panel.querySelectorAll('img')).toHaveLength(2));
		expect(rendered.calls[0]).toEqual({ pageNumber: 1, scale: 120 / 150 });
	});

	it('places the clicked stamp at its size with the next click on the page', async () => {
		const { panel, onAnnotationEvent } = await openStamps();
		const paid = await within(panel).findByRole('button', { name: 'Paid' });
		await fireEvent.click(paid);
		expect(paid).toHaveAttribute('aria-pressed', 'true');
		expect(within(panel).getByText('Paid', { selector: 'strong' })).toBeInTheDocument();
		await click(screen.getByTestId('pdf-editor-draw-surface'), 300, 300);
		await waitFor(() => expect(onAnnotationEvent).toHaveBeenCalled());
		expect(onAnnotationEvent.mock.calls[0]![0].annotation).toMatchObject({
			tool: 'stamp',
			rect: { x: 225, y: 270, width: 150, height: 60 },
			imageDataUrl: expect.stringMatching(/^data:image\/png;base64,/)
		});
		expect(paid).toHaveAttribute('aria-pressed', 'false');
	});

	it('makes custom stamps from text and images, and removes them', async () => {
		const { panel, onToast } = await openStamps();
		await fireEvent.input(within(panel).getByRole('textbox', { name: 'Stamp text' }), { target: { value: 'Reviewed' } });
		await fireEvent.click(within(panel).getByRole('button', { name: 'Add text stamp' }));
		await within(panel).findByRole('button', { name: 'Reviewed' });
		expect(within(panel).getByRole('combobox', { name: 'Library' })).toHaveValue('custom');
		expect(onToast).toHaveBeenCalledWith({ message: 'Stamp saved to your custom library.', tone: 'success' });

		const png = Uint8Array.from(
			atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwH4QZGBgAPdwF+5S3KhQAAAAASUVORK5CYII='),
			(c) => c.charCodeAt(0)
		);
		const file = new File([png as BlobPart], 'logo.png', { type: 'image/png' });
		await fireEvent.change(within(panel).getByLabelText('Stamp image file'), { target: { files: [file] } });
		await within(panel).findByRole('button', { name: 'Custom stamp 2' });

		await fireEvent.click(within(panel).getAllByRole('button', { name: 'Remove stamp' })[0]!);
		await waitFor(() => expect(within(panel).queryByRole('button', { name: 'Reviewed' })).toBeNull());
		expect(within(panel).getByRole('button', { name: 'Custom stamp 2' })).toBeInTheDocument();
	});

	it('reports a stamp that could not be removed', async () => {
		const { panel, onToast } = await openStamps();
		await fireEvent.input(within(panel).getByRole('textbox', { name: 'Stamp text' }), { target: { value: 'Reviewed' } });
		await fireEvent.click(within(panel).getByRole('button', { name: 'Add text stamp' }));
		await within(panel).findByRole('button', { name: 'Reviewed' });
		vi.spyOn(PDFDocument, 'load').mockRejectedValueOnce(new Error('broken library'));
		await fireEvent.click(within(panel).getByRole('button', { name: 'Remove stamp' }));
		await waitFor(() => expect(onToast).toHaveBeenCalledWith({ message: 'The stamp could not be removed.', tone: 'error' }));
		expect(within(panel).getByRole('button', { name: 'Reviewed' })).toBeInTheDocument();
	});

	it('does not place a stamp on a document that replaced the one it was clicked on', async () => {
		stubLayerBox();
		const onAnnotationEvent = vi.fn();
		const props = { defaultMode: 'annotate' as const, defaultZoom: 1, stampManifests: [FIXTURE], onAnnotationEvent };
		const { rerender } = render(PdfEditor, { src: new Uint8Array(await pdfOf([612, 612, 612])), ...props });
		await screen.findAllByRole('option', { name: /^Page \d+$/ });
		await fireEvent.click(screen.getByRole('button', { name: 'Rubber stamps' }));
		const panel = screen.getByRole('region', { name: 'Stamps' });
		const paid = await within(panel).findByRole('button', { name: 'Paid' });
		await waitFor(() => expect(panel.querySelectorAll('img')).toHaveLength(2));
		let release!: () => void;
		rendered.gate = new Promise<void>((done) => (release = done));
		await fireEvent.click(paid);
		await click(screen.getByTestId('pdf-editor-draw-surface'), 300, 300);
		await rerender({ src: new Uint8Array(await pdfOf([500, 500, 500])), ...props });
		await screen.findAllByRole('option', { name: /^Page \d+$/ });
		release();
		await new Promise((done) => setTimeout(done, 50));
		expect(onAnnotationEvent).not.toHaveBeenCalled();
	});

	it('imports stamps from a PDF and exports a library as a PDF', async () => {
		const blobs: Blob[] = [];
		Object.defineProperty(URL, 'createObjectURL', { value: vi.fn((blob: Blob) => (blobs.push(blob), 'blob:x')), writable: true });
		Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true });
		const names: string[] = [];
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
			names.push(this.getAttribute('download') ?? '');
		});
		const { panel, onToast } = await openStamps();
		const file = new File([(await pdfOf([80, 90])) as BlobPart], 'Legal.pdf', { type: 'application/pdf' });
		await fireEvent.change(within(panel).getByLabelText('Stamps PDF file'), { target: { files: [file] } });
		await within(panel).findByRole('button', { name: 'Legal 2' });
		expect(onToast).toHaveBeenCalledWith({ message: 'Imported 2 stamps.', tone: 'success' });
		await fireEvent.click(within(panel).getByRole('button', { name: 'Export library' }));
		await waitFor(() => expect(names).toEqual(['Legal.pdf']));
		const exported = await PDFDocument.load(new Uint8Array(await blobs[0]!.arrayBuffer()));
		expect(exported.getPageCount()).toBe(2);
	});

	it('saves the selected annotation as a custom stamp', async () => {
		const { panel } = await openStamps();
		const save = within(panel).getByRole('button', { name: 'Save selection as stamp' });
		expect(save).toBeDisabled();
		await fireEvent.click(screen.getByRole('button', { name: /^Rectangle ·/ }));
		const surface = screen.getByTestId('pdf-editor-draw-surface');
		await fireEvent.pointerDown(surface, { clientX: 50, clientY: 50, pointerId: 1, button: 0 });
		await fireEvent.pointerMove(surface, { clientX: 150, clientY: 110, pointerId: 1 });
		await fireEvent.pointerUp(surface, { clientX: 150, clientY: 110, pointerId: 1 });
		await waitFor(() => expect(save).toBeEnabled());
		await fireEvent.click(save);
		await within(panel).findByRole('button', { name: 'Custom stamp 1' });
	});
});
