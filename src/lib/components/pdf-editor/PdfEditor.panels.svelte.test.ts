// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Component tests for upstream's Outline and Attachments panels and the full
// screen toggle and the Security dialog (jsdom, PDF engine mocked).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import PdfEditor from './PdfEditor.svelte';
import { protectPdf, unlockPdf } from './security.js';

const mockState = vi.hoisted(() => ({
	outline: [] as unknown[],
	attachments: [] as unknown[],
	content: new Uint8Array([72, 105]),
	/** The document's password, like PDF.js's PasswordException for a wrong one. */
	password: null as string | null,
	/** PDF.js reports an Encrypt dictionary (a file with an empty open password opens without one). */
	encrypted: false,
	/** Every source load() was given. */
	loads: [] as unknown[],
	/** What getData() returns, as PDF.js would for the loaded file. */
	data: null as Uint8Array | null
}));

vi.mock('../../engines/pdf/index.js', () => ({
	createPdfEngine: () => {
		const engine = {
			pageCount: 0,
			currentPage: 0,
			load: async (src: unknown, options?: { password?: string }) => {
				mockState.loads.push(src);
				if (mockState.password !== null && options?.password !== mockState.password) {
					throw Object.assign(new Error('No password given'), { name: 'PasswordException' });
				}
				return (engine.pageCount = 3);
			},
			getPageSizes: async () => Array.from({ length: 3 }, () => ({ width: 612, height: 792 })),
			getTextItems: async () => [],
			renderTextLayer: async () => {},
			renderPage: async () => ({ width: 612, height: 792 }),
			setCurrentPage: () => {},
			onPageChange: () => () => {},
			destroy: async () => {},
			getOutline: async () => mockState.outline,
			getAttachments: async () => mockState.attachments,
			getAttachmentContent: async () => mockState.content,
			isEncrypted: async () => mockState.encrypted || mockState.password !== null,
			getData: async () => {
				if (!mockState.data) throw new Error('getData: no bytes in this test.');
				return mockState.data;
			}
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
	mockState.password = null;
	mockState.encrypted = false;
	mockState.loads = [];
	mockState.data = null;
	scrollTo = vi.fn();
	Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: scrollTo, configurable: true, writable: true });
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
});

async function ready(props: Record<string, unknown> = {}) {
	render(PdfEditor, { src: new Uint8Array([37, 80, 68, 70]), defaultZoom: 1, ...props });
	await screen.findAllByRole('option', { name: /^Page \d+$/ });
}

const fixture = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), 'tests', 'fixtures', name)));

/** Catch downloads: onSave receives the saved bytes. */
function catchDownloads() {
	Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:x'), writable: true, configurable: true });
	Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true, configurable: true });
	vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
	return { onSave: vi.fn(), onToast: vi.fn() };
}

async function savedBytes(onSave: ReturnType<typeof vi.fn>): Promise<Uint8Array> {
	await fireEvent.click(screen.getByRole('button', { name: 'Download' }));
	await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 5000 });
	return new Uint8Array(onSave.mock.calls[0]![0].buffer);
}

/** Open an encrypted fixture through the password prompt. */
async function openEncrypted(name: string, password: string, props: Record<string, unknown> = {}) {
	mockState.password = password;
	render(PdfEditor, { src: fixture(name), defaultZoom: 1, ...props });
	await fireEvent.input(await screen.findByPlaceholderText('Document password'), { target: { value: password } });
	await fireEvent.click(screen.getByRole('button', { name: 'Open document' }));
	await screen.findAllByRole('option', { name: /^Page \d+$/ });
}

/** The embedded files' names in a saved PDF. */
async function embeddedNames(bytes: Uint8Array): Promise<string[]> {
	const doc = await PDFDocument.load(bytes, { updateMetadata: false });
	const names = doc.catalog
		.lookupMaybe(PDFName.of('Names'), PDFDict)
		?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict)
		?.lookupMaybe(PDFName.of('Names'), PDFArray);
	return (names?.asArray() ?? [])
		.filter((item) => item instanceof PDFString || item instanceof PDFHexString)
		.map((item) => item.decodeText());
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

	it('attaches a file and removes one; the download has both changes', async () => {
		// outline.pdf embeds notes.txt.
		mockState.attachments = [{ id: 'notes.txt', name: 'notes.txt', description: 'Reviewer notes', size: 19 }];
		const { onSave, onToast } = catchDownloads();
		await ready({ src: fixture('outline.pdf'), onSave, onToast });
		await fireEvent.click(screen.getByRole('button', { name: 'Attachments' }));
		const panel = screen.getByRole('region', { name: 'Attachments' });
		await within(panel).findByText('notes.txt');

		const file = new File(['a,b\n'], 'data.csv', { type: 'text/csv' });
		await fireEvent.change(within(panel).getByLabelText('File to attach'), { target: { files: [file] } });
		expect(await within(panel).findByText('data.csv')).toBeInTheDocument();
		expect(within(panel).getByText('text/csv · 4 B')).toBeInTheDocument();
		expect(onToast).toHaveBeenLastCalledWith({ message: 'Attachment added.', tone: 'success' });

		await fireEvent.click(within(panel).getByRole('button', { name: 'Remove notes.txt' }));
		expect(within(panel).queryByText('notes.txt')).toBeNull();
		expect(onToast).toHaveBeenLastCalledWith({ message: 'Attachment removed.', tone: 'success' });

		expect(await embeddedNames(await savedBytes(onSave))).toEqual(['data.csv']);
	});

	it('removes an attached file that was not saved yet', async () => {
		await ready();
		await fireEvent.click(screen.getByRole('button', { name: 'Attachments' }));
		const panel = screen.getByRole('region', { name: 'Attachments' });
		await within(panel).findByText('Files embedded in the PDF appear here.');
		await fireEvent.change(within(panel).getByLabelText('File to attach'), {
			target: { files: [new File(['x'], 'x.txt', { type: 'text/plain' })] }
		});
		await fireEvent.click(await within(panel).findByRole('button', { name: 'Remove x.txt' }));
		expect(within(panel).getByText('Files embedded in the PDF appear here.')).toBeInTheDocument();
	});

	it('drops a file read that finishes after another document loaded', async () => {
		const { onToast } = catchDownloads();
		const onDocumentLoadSuccess = vi.fn();
		const { rerender } = render(PdfEditor, { src: new Uint8Array([37, 80, 68, 70]), defaultZoom: 1, onToast, onDocumentLoadSuccess });
		await screen.findAllByRole('option', { name: /^Page \d+$/ });
		await fireEvent.click(screen.getByRole('button', { name: 'Attachments' }));
		const panel = screen.getByRole('region', { name: 'Attachments' });
		await within(panel).findByText('Files embedded in the PDF appear here.');

		// The file's bytes arrive only once the gate opens.
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		const file = new File(['late'], 'late.txt', { type: 'text/plain' });
		file.arrayBuffer = async () => {
			await gate;
			return new TextEncoder().encode('late').buffer as ArrayBuffer;
		};
		await fireEvent.change(within(panel).getByLabelText('File to attach'), { target: { files: [file] } });

		// Another document replaces the first one while the file is read.
		await rerender({ src: new Uint8Array([37, 80, 68, 70, 45]) });
		await waitFor(() => expect(onDocumentLoadSuccess).toHaveBeenCalledTimes(2));
		release();
		await gate;
		await new Promise((resolve) => setTimeout(resolve, 0));

		const after = screen.getByRole('region', { name: 'Attachments' });
		expect(await within(after).findByText('Files embedded in the PDF appear here.')).toBeInTheDocument();
		expect(within(after).queryByText('late.txt')).toBeNull();
		expect(onToast).not.toHaveBeenCalledWith({ message: 'Attachment added.', tone: 'success' });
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

	it("does not carry one document's pending protection into the next document", async () => {
		const { onSave } = catchDownloads();
		const first = await realPdf();
		const { rerender } = render(PdfEditor, { src: first, defaultZoom: 1, onSave });
		await screen.findAllByRole('option', { name: /^Page \d+$/ });
		await fireEvent.click(screen.getByRole('button', { name: 'Security' }));
		const dialog = screen.getByRole('dialog', { name: 'Security' });
		await fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Require a password to open the document' }));
		await fireEvent.input(within(dialog).getByLabelText('Password'), { target: { value: 'secret' } });
		await fireEvent.input(within(dialog).getByLabelText('Confirm password'), { target: { value: 'secret' } });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Apply protection' }));

		// Open a different document in the same editor.
		await rerender({ src: await realPdf(), defaultZoom: 1, onSave });
		await screen.findAllByRole('option', { name: /^Page \d+$/ });
		await fireEvent.click(screen.getByRole('button', { name: 'Security' }));
		const reopened = screen.getByRole('dialog', { name: 'Security' });
		expect(within(reopened).getByTestId('pdf-editor-security-status')).toHaveTextContent('Not encrypted');
		await fireEvent.click(within(reopened).getByRole('button', { name: 'Cancel' }));

		// pdf-lib refuses encrypted files, so this load proves the download has no /Encrypt.
		const doc = await PDFDocument.load(await savedBytes(onSave), { updateMetadata: false });
		expect(doc.context.trailerInfo.Encrypt).toBeUndefined();
	});

	it('fails the load instead of blocking saves when the encryption check itself errors', async () => {
		// PDF.js reports encryption, but reading the file's bytes for decryption fails (here: getData throws).
		mockState.encrypted = true;
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const onDocumentLoadError = vi.fn();
		const onDocumentLoadSuccess = vi.fn();
		render(PdfEditor, { src: 'https://example.com/locked.pdf', onDocumentLoadError, onDocumentLoadSuccess });
		await waitFor(() => expect(onDocumentLoadError).toHaveBeenCalledWith('getData: no bytes in this test.'));
		expect(screen.getByRole('alert')).toHaveTextContent('getData: no bytes in this test.');
		expect(onDocumentLoadSuccess).not.toHaveBeenCalled();
		expect(screen.queryByText(/encryption is not supported/)).toBeNull();
	});

	it("keeps an encrypted file's limits until the owner password unlocks them, and saves it encrypted", async () => {
		// encrypted-aes256.pdf: readers may print and copy, nothing else (see generate-pdf-encrypted.py).
		const { onSave, onToast } = catchDownloads();
		await openEncrypted('encrypted-aes256.pdf', 'extend', { onSave, onToast });
		// Only View is left, so the mode switch is hidden.
		expect(screen.queryByRole('group', { name: 'Editor mode' })).toBeNull();
		expect(screen.getByRole('button', { name: 'Rotate left' })).toBeDisabled();
		expect(screen.getByText('Unlock the owner permissions to edit pages.')).toBeInTheDocument();
		await fireEvent.click(screen.getByRole('button', { name: 'Attachments' }));
		expect(await screen.findByRole('button', { name: '+ Attach file' })).toBeDisabled();
		await fireEvent.click(screen.getByRole('button', { name: 'Attachments' }));

		await fireEvent.click(screen.getByRole('button', { name: 'Security' }));
		const dialog = screen.getByRole('dialog', { name: 'Security' });
		expect(within(dialog).getByTestId('pdf-editor-security-status')).toHaveTextContent('Encrypted');
		expect(within(dialog).getByTestId('pdf-editor-security-owner')).toHaveTextContent('Owner locked');
		expect(within(dialog).getByText('Annotate')).toHaveAttribute('data-allowed', 'false');
		expect(within(dialog).getByRole('checkbox', { name: 'Require a password to open the document' })).toBeDisabled();
		expect(within(dialog).queryByRole('button', { name: 'Remove protection' })).toBeNull();
		await fireEvent.input(within(dialog).getByLabelText('Owner password'), { target: { value: 'extend' } });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Unlock' }));
		expect(await within(dialog).findByText('The owner password is incorrect.')).toBeInTheDocument();
		await fireEvent.input(within(dialog).getByLabelText('Owner password'), { target: { value: 'extend-owner' } });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Unlock' }));
		await waitFor(() => expect(within(dialog).getByTestId('pdf-editor-security-owner')).toHaveTextContent('Owner unlocked'));
		expect(onToast).toHaveBeenLastCalledWith({ message: 'Owner permissions unlocked.', tone: 'success' });
		expect(within(dialog).getByText('Annotate')).toHaveAttribute('data-allowed', 'true');
		expect(within(dialog).getByRole('checkbox', { name: 'Require a password to open the document' })).toBeEnabled();
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

		expect(within(screen.getByRole('group', { name: 'Editor mode' })).getByRole('button', { name: 'Annotate' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Rotate left' })).toBeEnabled();
		await fireEvent.click(screen.getByRole('button', { name: 'Rotate left' }));

		// The download keeps the file's own passwords and permissions.
		const saved = await savedBytes(onSave);
		const reopened = await unlockPdf(saved, 'extend');
		expect(reopened.security?.handler.revision).toBe(6);
		expect(reopened.security?.ownerUnlocked).toBe(false);
		const doc = await PDFDocument.load(reopened.bytes, { updateMetadata: false });
		expect(doc.getPage(0).getRotation().angle).toBe(270);
	});

	it('decrypts a file with an empty open password: limits, owner unlock, a protected download and Remove protection', async () => {
		// encrypted-owner-only.pdf: no open password; readers may print and copy (see generate-pdf-encrypted.py).
		mockState.encrypted = true;
		const { onSave, onToast } = catchDownloads();
		await ready({ src: fixture('encrypted-owner-only.pdf'), onSave, onToast });
		expect(screen.queryByText('Password required')).toBeNull();
		expect(screen.queryByRole('group', { name: 'Editor mode' })).toBeNull();
		expect(screen.getByRole('button', { name: 'Rotate left' })).toBeDisabled();

		await fireEvent.click(screen.getByRole('button', { name: 'Security' }));
		const dialog = screen.getByRole('dialog', { name: 'Security' });
		expect(within(dialog).getByTestId('pdf-editor-security-status')).toHaveTextContent('Encrypted');
		expect(within(dialog).getByTestId('pdf-editor-security-owner')).toHaveTextContent('Owner locked');
		await fireEvent.input(within(dialog).getByLabelText('Owner password'), { target: { value: 'extend-owner' } });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Unlock' }));
		await waitFor(() => expect(within(dialog).getByTestId('pdf-editor-security-owner')).toHaveTextContent('Owner unlocked'));
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Rotate left' }));

		// Still protected: it opens without a password, with the same limits, and has the edit.
		const kept = await unlockPdf(await savedBytes(onSave), '');
		expect(kept.security).toMatchObject({ handler: { revision: 6 }, ownerUnlocked: false });
		expect((await PDFDocument.load(kept.bytes, { updateMetadata: false })).getPage(0).getRotation().angle).toBe(270);

		await fireEvent.click(screen.getByRole('button', { name: 'Security' }));
		await fireEvent.click(within(screen.getByRole('dialog', { name: 'Security' })).getByRole('button', { name: 'Remove protection' }));
		onSave.mockClear();
		const open = await PDFDocument.load(await savedBytes(onSave), { updateMetadata: false });
		expect(open.context.trailerInfo.Encrypt).toBeUndefined();
		expect(open.getPage(0).getRotation().angle).toBe(270);
	});

	it('neither extracts pages nor prints from the handle when the file forbids copying and printing', async () => {
		const plain = await PDFDocument.create();
		plain.addPage([200, 200]);
		const locked = await protectPdf(await plain.save(), { ownerPassword: 'boss', permissions: 0 });
		mockState.encrypted = true;
		const { component } = render(PdfEditor, { src: locked, defaultZoom: 1 });
		await screen.findAllByRole('option', { name: /^Page \d+$/ });
		expect(screen.getByRole('button', { name: 'Extract selected pages' })).toBeDisabled();
		await expect(component.print()).rejects.toThrow('Printing is not available.');
	});

	it("removes an encrypted file's own protection when opened with the owner password", async () => {
		const { onSave, onToast } = catchDownloads();
		await openEncrypted('protected.pdf', 'extend-owner', { onSave, onToast });
		await fireEvent.click(screen.getByRole('button', { name: 'Security' }));
		const dialog = screen.getByRole('dialog', { name: 'Security' });
		expect(within(dialog).getByTestId('pdf-editor-security-owner')).toHaveTextContent('Owner unlocked');
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Remove protection' }));
		expect(onToast).toHaveBeenLastCalledWith({
			message: 'Protection is removed the next time you download the document.',
			tone: 'success'
		});

		await fireEvent.click(screen.getByRole('button', { name: 'Security' }));
		const reopened = screen.getByRole('dialog', { name: 'Security' });
		expect(within(reopened).getByTestId('pdf-editor-security-status')).toHaveTextContent('Not encrypted');
		await fireEvent.click(within(reopened).getByRole('button', { name: 'Cancel' }));

		// pdf-lib refuses encrypted files, so this load proves the download has no /Encrypt.
		const doc = await PDFDocument.load(await savedBytes(onSave), { updateMetadata: false });
		expect(doc.context.trailerInfo.Encrypt).toBeUndefined();
		expect(doc.getPageCount()).toBe(3);
	});

	it('fetches an encrypted URL once and opens its bytes on every password retry', async () => {
		const fetchMock = vi.fn(async () => new Response(fixture('encrypted-aes256.pdf') as BlobPart));
		vi.stubGlobal('fetch', fetchMock);
		mockState.password = 'extend';
		render(PdfEditor, { src: 'https://example.com/locked.pdf', defaultZoom: 1 });
		const submit = async (password: string) => {
			await fireEvent.input(await screen.findByPlaceholderText('Document password'), { target: { value: password } });
			await fireEvent.click(screen.getByRole('button', { name: 'Open document' }));
		};
		await submit('wrong');
		await screen.findByText('The password was incorrect. Try again.');
		await submit('extend');
		await screen.findAllByRole('option', { name: /^Page \d+$/ });
		// PDF.js downloads the URL once to ask for the password; retries open the bytes fetched once.
		expect(mockState.loads[0]).toBe('https://example.com/locked.pdf');
		expect(mockState.loads.slice(1).every((src) => src instanceof Uint8Array)).toBe(true);
		expect(mockState.loads).toHaveLength(3);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("takes an owner-only encrypted URL's bytes from PDF.js instead of fetching it again", async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		mockState.encrypted = true;
		mockState.data = fixture('encrypted-owner-only.pdf');
		await ready({ src: 'https://example.com/owner-only.pdf' });
		await fireEvent.click(screen.getByRole('button', { name: 'Security' }));
		expect(within(screen.getByRole('dialog', { name: 'Security' })).getByTestId('pdf-editor-security-owner')).toHaveTextContent(
			'Owner locked'
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('has no Security button when features.security is false', async () => {
		await ready({ features: { security: false } });
		expect(screen.queryByRole('button', { name: 'Security' })).toBeNull();
	});
});
