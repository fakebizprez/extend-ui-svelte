// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Component tests for upstream's Outline and Attachments panels and the full
// screen toggle and the Security dialog (jsdom, PDF engine mocked).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { PDFDocument } from 'pdf-lib';
import PdfEditor from './PdfEditor.svelte';

const mockState = vi.hoisted(() => ({
	outline: [] as unknown[],
	attachments: [] as unknown[],
	content: new Uint8Array([72, 105])
}));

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
			destroy: async () => {},
			getOutline: async () => mockState.outline,
			getAttachments: async () => mockState.attachments,
			getAttachmentContent: async () => mockState.content
		};
		return engine;
	}
}));

const OUTLINE = [
	{ title: 'Introduction', pageNumber: 1, top: null, url: null, items: [] },
	{
		title: 'Chapter 1',
		pageNumber: 2,
		top: null,
		url: null,
		items: [{ title: 'Section 1.1', pageNumber: 3, top: 420, url: null, items: [] }]
	},
	{ title: 'Website', pageNumber: null, top: null, url: 'https://example.com/', items: [] }
];

let scrollTo: ReturnType<typeof vi.fn>;

beforeEach(() => {
	mockState.outline = OUTLINE;
	mockState.attachments = [];
	scrollTo = vi.fn();
	Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: scrollTo, configurable: true, writable: true });
});

afterEach(() => {
	vi.restoreAllMocks();
	delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
});

async function ready(props: Record<string, unknown> = {}) {
	render(PdfEditor, { src: new Uint8Array([37, 80, 68, 70]), defaultZoom: 1, ...props });
	await screen.findAllByRole('option', { name: /^Page \d+$/ });
}

describe('Outline panel', () => {
	it('lists bookmarks with the top level expanded and goes to a destination', async () => {
		await ready();
		const toggle = screen.getByRole('button', { name: 'Outline' });
		await fireEvent.click(toggle);
		expect(toggle).toHaveAttribute('aria-pressed', 'true');
		const panel = screen.getByRole('region', { name: 'Outline' });
		await within(panel).findByRole('button', { name: 'Section 1.1' });
		// The panel replaces the page list, like upstream's left panel tabs.
		expect(screen.queryByRole('listbox', { name: 'Pages' })).toBeNull();

		await fireEvent.click(within(panel).getByRole('button', { name: 'Section 1.1' }));
		expect(screen.getByTestId('pdf-editor-page-indicator')).toHaveTextContent('Page 3 of 3');
		await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith({ top: 792 - 420 }));

		await fireEvent.click(within(panel).getByRole('button', { name: 'Collapse' }));
		expect(within(panel).queryByRole('button', { name: 'Section 1.1' })).toBeNull();
		await fireEvent.click(within(panel).getByRole('button', { name: 'Expand' }));
		expect(within(panel).getByRole('button', { name: 'Section 1.1' })).toBeInTheDocument();

		const open = vi.spyOn(window, 'open').mockImplementation(() => null);
		await fireEvent.click(within(panel).getByRole('button', { name: 'Website' }));
		expect(open).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener');

		await fireEvent.click(toggle);
		expect(screen.getByRole('listbox', { name: 'Pages' })).toBeInTheDocument();
	});

	it('says when the document has no bookmarks', async () => {
		mockState.outline = [];
		await ready();
		await fireEvent.click(screen.getByRole('button', { name: 'Outline' }));
		expect(await screen.findByText('This document does not include bookmarks.')).toBeInTheDocument();
	});

	it('has no Outline button when features.outline is false', async () => {
		await ready({ features: { outline: false } });
		expect(screen.queryByRole('button', { name: 'Outline' })).toBeNull();
	});
});

describe('Attachments panel', () => {
	it('lists embedded files and downloads one', async () => {
		mockState.attachments = [
			{ id: 'a', name: 'notes.txt', description: 'Reviewer notes', size: 2048 },
			{ id: 'b', name: 'data.csv', description: '', size: null }
		];
		const blobs: Blob[] = [];
		const names: string[] = [];
		Object.defineProperty(URL, 'createObjectURL', { value: vi.fn((blob: Blob) => (blobs.push(blob), 'blob:x')), writable: true, configurable: true });
		Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true, configurable: true });
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
			names.push(this.getAttribute('download') ?? '');
		});
		await ready();
		await fireEvent.click(screen.getByRole('button', { name: 'Attachments' }));
		const panel = screen.getByRole('region', { name: 'Attachments' });
		await within(panel).findByText('notes.txt');
		expect(within(panel).getByText('2.0 KB · Reviewer notes')).toBeInTheDocument();
		await fireEvent.click(within(panel).getByRole('button', { name: 'Download notes.txt' }));
		await waitFor(() => expect(names).toEqual(['notes.txt']));
		expect(new Uint8Array(await blobs[0]!.arrayBuffer())).toEqual(mockState.content);
	});

	it('says when nothing is embedded', async () => {
		await ready();
		await fireEvent.click(screen.getByRole('button', { name: 'Attachments' }));
		expect(await screen.findByText('Files embedded in the PDF appear here.')).toBeInTheDocument();
	});

	it('has no Attachments button when features.attachments is false', async () => {
		await ready({ features: { attachments: false } });
		expect(screen.queryByRole('button', { name: 'Attachments' })).toBeNull();
	});
});

describe('full screen', () => {
	let fullscreenElement: Element | null = null;

	beforeEach(() => {
		fullscreenElement = null;
		Object.defineProperty(document, 'fullscreenElement', { get: () => fullscreenElement, configurable: true });
		const change = () => document.dispatchEvent(new Event('fullscreenchange'));
		Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
			configurable: true,
			writable: true,
			value: vi.fn(async function (this: HTMLElement) {
				fullscreenElement = this;
				change();
			})
		});
		Object.defineProperty(document, 'exitFullscreen', {
			configurable: true,
			writable: true,
			value: vi.fn(async () => {
				fullscreenElement = null;
				change();
			})
		});
	});

	afterEach(() => {
		delete (HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen;
		delete (document as { exitFullscreen?: unknown }).exitFullscreen;
		delete (document as { fullscreenElement?: unknown }).fullscreenElement;
	});

	it('puts the editor root in full screen and leaves it again', async () => {
		await ready();
		const root = screen.getByTestId('pdf-editor');
		await fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
		expect(HTMLElement.prototype.requestFullscreen).toHaveBeenCalledTimes(1);
		expect(fullscreenElement).toBe(root);
		const exit = await screen.findByRole('button', { name: 'Exit full screen' });
		expect(root).toHaveAttribute('data-fullscreen');

		await fireEvent.click(exit);
		expect(document.exitFullscreen).toHaveBeenCalledTimes(1);
		await screen.findByRole('button', { name: 'Full screen' });
		expect(root).not.toHaveAttribute('data-fullscreen');
	});

	it('reports a browser that refuses full screen', async () => {
		vi.mocked(HTMLElement.prototype.requestFullscreen).mockRejectedValueOnce(new TypeError('denied'));
		const onToast = vi.fn();
		await ready({ onToast });
		await fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
		await waitFor(() => expect(onToast).toHaveBeenCalledWith({ message: 'Full screen is not available.', tone: 'error' }));
	});

	it('has no Full screen button when features.fullscreen is false', async () => {
		await ready({ features: { fullscreen: false } });
		expect(screen.queryByRole('button', { name: 'Full screen' })).toBeNull();
	});
});

describe('Security dialog', () => {
	async function realPdf(): Promise<Uint8Array> {
		const doc = await PDFDocument.create();
		for (let i = 0; i < 3; i++) doc.addPage([612, 792]);
		return doc.save();
	}

	async function openSecurity(props: Record<string, unknown> = {}) {
		Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:x'), writable: true, configurable: true });
		Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true, configurable: true });
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
		const onSave = vi.fn();
		const onToast = vi.fn();
		await ready({ src: await realPdf(), onSave, onToast, ...props });
		await fireEvent.click(screen.getByRole('button', { name: 'Security' }));
		return { dialog: screen.getByRole('dialog', { name: 'Security' }), onSave, onToast };
	}

	it('requires matching passwords, then encrypts the next download', async () => {
		const { dialog, onSave, onToast } = await openSecurity();
		expect(within(dialog).getByTestId('pdf-editor-security-status')).toHaveTextContent('Not encrypted');
		const apply = within(dialog).getByRole('button', { name: 'Apply protection' });
		expect(apply).toBeDisabled();
		await fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Require a password to open the document' }));
		await fireEvent.input(within(dialog).getByLabelText('Password'), { target: { value: 'secret' } });
		await fireEvent.input(within(dialog).getByLabelText('Confirm password'), { target: { value: 'secrex' } });
		expect(within(dialog).getByText('The passwords do not match.')).toBeInTheDocument();
		expect(apply).toBeDisabled();
		await fireEvent.input(within(dialog).getByLabelText('Confirm password'), { target: { value: 'secret' } });
		await fireEvent.click(apply);
		expect(onToast).toHaveBeenCalledWith({ message: 'Protection is applied the next time you download the document.', tone: 'success' });
		expect(screen.queryByRole('dialog', { name: 'Security' })).toBeNull();

		await fireEvent.click(screen.getByRole('button', { name: 'Download' }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = await PDFDocument.load(onSave.mock.calls[0]![0].buffer, { ignoreEncryption: true, updateMetadata: false });
		expect(saved.context.trailerInfo.Encrypt).toBeDefined();
	});

	it('restricts permissions behind an owner password, and removes pending protection', async () => {
		const { dialog, onSave, onToast } = await openSecurity();
		await fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Restrict what readers can do' }));
		await fireEvent.input(within(dialog).getByLabelText('Owner password'), { target: { value: 'boss' } });
		await fireEvent.input(within(dialog).getByLabelText('Confirm owner password'), { target: { value: 'boss' } });
		await fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Print' }));
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Apply protection' }));

		await fireEvent.click(screen.getByRole('button', { name: 'Security' }));
		const reopened = screen.getByRole('dialog', { name: 'Security' });
		expect(within(reopened).getByTestId('pdf-editor-security-status')).toHaveTextContent('Protected when downloaded');
		await fireEvent.click(within(reopened).getByRole('button', { name: 'Remove protection' }));
		expect(onToast).toHaveBeenLastCalledWith({ message: 'Protection is removed the next time you download the document.', tone: 'success' });

		await fireEvent.click(screen.getByRole('button', { name: 'Download' }));
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		const saved = await PDFDocument.load(onSave.mock.calls[0]![0].buffer, { updateMetadata: false });
		expect(saved.context.trailerInfo.Encrypt).toBeUndefined();
	});

	it('has no Security button when features.security is false', async () => {
		await ready({ features: { security: false } });
		expect(screen.queryByRole('button', { name: 'Security' })).toBeNull();
	});
});
