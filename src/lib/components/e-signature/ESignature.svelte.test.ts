// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Component tests: run in the Vitest client (jsdom) project.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { PDFDocument } from 'pdf-lib';
import ESignature from './ESignature.svelte';
import ESignatureDocumentHarness from './ESignatureDocumentHarness.svelte';
import { ESignatureBlock } from './index.js';
import type { SignatureField } from './fields.js';
import { SIGNER_COLORS, type Signer } from './signers.js';

const sigMock = vi.hoisted(() => ({ instances: [] as MockPad[] }));

interface MockPad {
	empty: boolean;
	options: Record<string, unknown>;
	loaded: string[];
	emit(type: string): void;
}

vi.mock('signature_pad', () => {
	class MockSignaturePad {
		empty = true;
		options: Record<string, unknown>;
		loaded: string[] = [];
		private listeners = new Map<string, Set<() => void>>();

		constructor(
			public canvas: HTMLCanvasElement,
			options: Record<string, unknown> = {}
		) {
			this.options = options;
			sigMock.instances.push(this as unknown as MockPad);
		}

		isEmpty(): boolean {
			return this.empty;
		}

		clear(): void {
			this.empty = true;
		}

		async fromDataURL(dataUrl: string): Promise<void> {
			this.loaded.push(dataUrl);
			this.empty = false;
		}

		toDataURL(): string {
			return PNG;
		}

		off(): void {}

		addEventListener(type: string, listener: () => void): void {
			const set = this.listeners.get(type) ?? new Set<() => void>();
			set.add(listener);
			this.listeners.set(type, set);
		}

		removeEventListener(type: string, listener: () => void): void {
			this.listeners.get(type)?.delete(listener);
		}

		emit(type: string): void {
			for (const listener of this.listeners.get(type) ?? []) listener();
		}
	}
	return { default: MockSignaturePad };
});

const engineMock = vi.hoisted(() => ({ pageCount: 3 }));

vi.mock('../../engines/pdf/index.js', () => ({
	createPdfEngine: () => {
		const listeners = new Set<(page: number) => void>();
		const engine = {
			pageCount: 0,
			currentPage: 0,
			load: async () => {
				engine.pageCount = engineMock.pageCount;
				engine.currentPage = 1;
				for (const listener of listeners) listener(1);
				return engine.pageCount;
			},
			renderPage: async () => ({ width: 612, height: 792 }),
			// The viewer's text layer and search read page text; the fixtures have none.
			getTextItems: async () => [],
			renderTextLayer: async () => {},
			setCurrentPage: (page: number) => {
				const clamped = Math.min(Math.max(Math.floor(page), 1), engine.pageCount);
				if (engine.currentPage !== clamped) {
					engine.currentPage = clamped;
					for (const listener of listeners) listener(clamped);
				}
			},
			onPageChange: (handler: (page: number) => void) => {
				listeners.add(handler);
				return () => {
					listeners.delete(handler);
				};
			},
			destroy: async () => {
				engine.pageCount = 0;
				engine.currentPage = 0;
			}
		};
		return engine;
	}
}));

// Records each export; null lets the real pdf-lib stamping run.
const stampGate = vi.hoisted(() => ({
	calls: [] as unknown[][],
	fail: null as Error | null
}));

vi.mock('./sign-pdf.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./sign-pdf.js')>();
	return {
		...actual,
		stampSignedFields: async (...args: Parameters<typeof actual.stampSignedFields>) => {
			stampGate.calls.push(args);
			if (stampGate.fail) throw stampGate.fail;
			return actual.stampSignedFields(...args);
		}
	};
});

const PNG =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SRC = 'https://example.com/files/contract.pdf';

function lastPad(): MockPad {
	const pad = sigMock.instances.at(-1);
	if (!pad) throw new Error('signature pad was not constructed');
	return pad;
}

async function blankPdfBytes(pages = 3): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	for (let i = 0; i < pages; i += 1) doc.addPage([612, 792]);
	return await doc.save();
}

async function stubPdfFetch(pages = 3) {
	const bytes = await blankPdfBytes(pages);
	const buffer = bytes.slice().buffer as ArrayBuffer;
	const fetchMock = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => buffer.slice(0) });
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

function stubDownloads() {
	const createObjectURL = vi.fn((_blob: Blob) => 'blob:mock-signed');
	Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, writable: true, configurable: true });
	Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true, configurable: true });
	const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
	const names: string[] = [];
	vi.spyOn(HTMLAnchorElement.prototype, 'setAttribute').mockImplementation(function (
		this: HTMLAnchorElement,
		name: string,
		value: string
	) {
		if (name === 'download') names.push(value);
	});
	return { createObjectURL, click, names };
}

/** Waits for the block's own flag that the viewer has loaded the document. */
async function viewerReady(): Promise<void> {
	await waitFor(() => expect(screen.getByTestId('e-signature')).toHaveAttribute('data-pdf-ready', 'true'));
}

/** Waits for the viewer's toolbar page indicator ("Page", the page-number button, "of N"). */
async function expectPageIndicator(text: string): Promise<void> {
	await waitFor(() => expect(screen.getByTestId('pdf-page-indicator')).toHaveTextContent(text));
	expect(screen.getByRole('button', { name: 'Current page 1. Edit page number' })).toBeVisible();
}

function card(id: string): HTMLElement {
	const element = document.querySelector<HTMLElement>(`[data-testid="e-signature-field-card"][data-field-id="${id}"]`);
	if (!element) throw new Error(`no card for ${id}`);
	return element;
}

async function overlay(id: string): Promise<HTMLElement> {
	return waitFor(() => {
		const element = document.querySelector<HTMLElement>(`[data-testid="e-signature-field"][data-field-id="${id}"]`);
		if (!element) throw new Error(`no overlay for ${id}`);
		return element;
	});
}

/** Opens the dialog from the given trigger, draws, and confirms. */
async function signWith(trigger: HTMLElement): Promise<void> {
	await fireEvent.click(trigger);
	const dialog = await screen.findByRole('dialog');
	const canvas = within(dialog).getByTestId('e-signature-pad');
	await waitFor(() => expect(canvas).toHaveAttribute('data-pad-ready', 'true'));
	lastPad().empty = false;
	lastPad().emit('endStroke');
	const confirm = within(dialog).getByRole('button', { name: 'Confirm' });
	await waitFor(() => expect(confirm).toBeEnabled());
	await fireEvent.click(confirm);
	await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

const TWO_FIELDS: SignatureField[] = [
	{ id: 'buyer', label: 'Buyer signature', page: 1, bbox: { x: 72, y: 600, width: 200, height: 50 } },
	{ id: 'seller', label: 'Seller signature', page: 2, bbox: { x: 340, y: 600, width: 200, height: 50 } }
];

beforeEach(async () => {
	sigMock.instances.length = 0;
	engineMock.pageCount = 3;
	stampGate.calls.length = 0;
	stampGate.fail = null;
	vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
		{ setTransform() {}, scale() {} } as unknown as CanvasRenderingContext2D
	);
	await stubPdfFetch();
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('ESignature fields', () => {
	it("pairs the PDF viewer with upstream's Signature fields panel and initial field", async () => {
		render(ESignature, { file: SRC });

		await expectPageIndicator('Page 1 of 3');
		const panel = screen.getByRole('group', { name: 'Signature fields' });
		expect(within(panel).getByRole('heading', { name: 'Signature fields' })).toBeVisible();
		expect(
			within(panel).getByText('Review fields, collect signatures, and export a signed PDF.')
		).toBeVisible();
		const initial = card('signature-1');
		expect(within(initial).getByText('Signature')).toBeVisible();
		expect(within(initial).getByText('Unsigned')).toBeVisible();
		expect(within(initial).getByText('250 x 58 on page 1')).toBeVisible();
		expect(within(initial).getByRole('button', { name: 'Sign' })).toBeEnabled();
		expect(within(initial).queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Export signed PDF' })).toBeDisabled();
		expect(screen.getByRole('button', { name: 'Download signed PDF' })).toBeDisabled();
	});

	it("overlays the field on its page at upstream's percentages", async () => {
		const { container } = render(ESignature, { file: SRC });

		const field = await overlay('signature-1');
		expect(container.querySelector('[data-page-number="1"]')?.contains(field)).toBe(true);
		expect(field).toHaveAccessibleName('Sign Signature');
		expect(field).toHaveAttribute('data-status', 'pending');
		expect([field.style.left, field.style.top, field.style.width, field.style.height]).toEqual([
			'49.0196%',
			'63.6364%',
			'40.8497%',
			'7.3232%'
		]);
	});

	it('signs a field from its overlay through the Add signature dialog', async () => {
		const onFieldsChange = vi.fn();
		const onSignatureChange = vi.fn();
		render(ESignature, { file: SRC, onFieldsChange, onSignatureChange });

		await signWith(await overlay('signature-1'));

		const signed = card('signature-1');
		expect(within(signed).getByText('Signed')).toBeVisible();
		expect(within(signed).getByRole('button', { name: 'Edit' })).toBeEnabled();
		expect(within(signed).getByRole('button', { name: 'Clear' })).toBeEnabled();
		const field = await overlay('signature-1');
		expect(field).toHaveAttribute('data-status', 'signed');
		expect(field).toHaveAccessibleName('Edit Signature');
		expect(field.querySelector('img')).toHaveAttribute('src', PNG);
		expect(onFieldsChange).toHaveBeenLastCalledWith([
			expect.objectContaining({ id: 'signature-1', imageDataUrl: PNG, signedAt: expect.any(String) })
		]);
		expect(onSignatureChange).toHaveBeenLastCalledWith(true);
		expect(screen.getByRole('button', { name: 'Export signed PDF' })).toBeEnabled();
		expect(screen.getByRole('button', { name: 'Download signed PDF' })).toBeEnabled();
	});

	it('opens the dialog from the panel and edits with the saved signature loaded', async () => {
		render(ESignature, { file: SRC });
		await viewerReady();

		await signWith(within(card('signature-1')).getByRole('button', { name: 'Sign' }));
		await fireEvent.click(within(card('signature-1')).getByRole('button', { name: 'Edit' }));

		const dialog = await screen.findByRole('dialog', { name: 'Add signature' });
		await waitFor(() => expect(lastPad().loaded).toEqual([PNG]));
		expect(within(dialog).getByRole('button', { name: 'Confirm' })).toBeEnabled();
	});

	it('clears a signed field back to unsigned', async () => {
		const onSignatureChange = vi.fn();
		render(ESignature, { file: SRC, onSignatureChange });

		await signWith(await overlay('signature-1'));
		await fireEvent.click(within(card('signature-1')).getByRole('button', { name: 'Clear' }));

		expect(within(card('signature-1')).getByText('Unsigned')).toBeVisible();
		expect((await overlay('signature-1')).querySelector('img')).toBeNull();
		expect(onSignatureChange).toHaveBeenLastCalledWith(false);
		expect(screen.getByRole('button', { name: 'Export signed PDF' })).toBeDisabled();
	});

	it('cancelling the dialog leaves the field unsigned', async () => {
		render(ESignature, { file: SRC });

		await fireEvent.click(await overlay('signature-1'));
		await fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(within(card('signature-1')).getByText('Unsigned')).toBeVisible();
	});

	it('takes a fields list and overlays each field on its own page', async () => {
		const { container } = render(ESignature, { file: SRC, fields: TWO_FIELDS });

		const buyer = await overlay('buyer');
		const seller = await overlay('seller');
		expect(container.querySelector('[data-page-number="1"]')?.contains(buyer)).toBe(true);
		expect(container.querySelector('[data-page-number="2"]')?.contains(seller)).toBe(true);
		expect(within(card('buyer')).getByText('200 x 50 on page 1')).toBeVisible();
		expect(within(card('seller')).getByText('200 x 50 on page 2')).toBeVisible();

		await signWith(buyer);
		expect(screen.getByRole('button', { name: 'Export signed PDF' })).toBeDisabled();
		await signWith(within(card('seller')).getByRole('button', { name: 'Sign' }));
		expect(screen.getByRole('button', { name: 'Export signed PDF' })).toBeEnabled();
	});

	it('exports every signed field into a "-signed" PDF download', async () => {
		const fetchMock = await stubPdfFetch();
		const { names, click } = stubDownloads();
		const onSignedDownload = vi.fn();
		render(ESignature, { file: SRC, fileName: 'contract', fields: TWO_FIELDS, onSignedDownload });

		await signWith(await overlay('buyer'));
		await signWith(await overlay('seller'));
		await fireEvent.click(screen.getByRole('button', { name: 'Export signed PDF' }));

		await waitFor(() => expect(onSignedDownload).toHaveBeenCalledWith('contract-signed.pdf'));
		expect(fetchMock).toHaveBeenCalledWith(SRC);
		expect(stampGate.calls).toHaveLength(1);
		const stamped = stampGate.calls[0][1] as SignatureField[];
		expect(stamped.map((field) => [field.id, field.imageDataUrl])).toEqual([
			['buyer', PNG],
			['seller', PNG]
		]);
		expect(names).toEqual(['contract-signed.pdf']);
		expect(click).toHaveBeenCalledTimes(1);
	});

	it('stamps the fields of the record it fetched, even if the record changes during the fetch', async () => {
		const fetchMock = await stubPdfFetch();
		stubDownloads();
		const onSignedDownload = vi.fn();
		const { rerender } = render(ESignature, { file: SRC, fileName: 'contract', fields: TWO_FIELDS, onSignedDownload });
		await signWith(await overlay('buyer'));
		await signWith(await overlay('seller'));
		const pdf = (await blankPdfBytes()).slice().buffer as ArrayBuffer;
		const loaded = { ok: true, arrayBuffer: async () => pdf };
		let finish: (value: unknown) => void = () => {};
		fetchMock.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
		await fireEvent.click(screen.getByRole('button', { name: 'Export signed PDF' }));
		await rerender({ file: 'https://example.com/files/other.pdf', fileName: 'other', fields: [] });
		finish(loaded);

		await waitFor(() => expect(onSignedDownload).toHaveBeenCalledWith('contract-signed.pdf'));
		expect((stampGate.calls.at(-1)![1] as SignatureField[]).map((field) => field.id)).toEqual(['buyer', 'seller']);
	});

	it('downloads the signed PDF from the viewer toolbar too', async () => {
		const { names } = stubDownloads();
		render(ESignature, { file: SRC });

		await signWith(await overlay('signature-1'));
		await fireEvent.click(screen.getByRole('button', { name: 'Download signed PDF' }));

		await waitFor(() => expect(names).toEqual(['contract-signed.pdf']));
	});

	it('reports an export failure in the panel', async () => {
		stubDownloads();
		stampGate.fail = new Error('Corrupt PDF');
		render(ESignature, { file: SRC });

		await signWith(await overlay('signature-1'));
		await fireEvent.click(screen.getByRole('button', { name: 'Export signed PDF' }));

		expect(await screen.findByRole('alert')).toHaveTextContent('Corrupt PDF');
		expect(screen.getByRole('button', { name: 'Export signed PDF' })).toBeEnabled();
	});
});

// Goes through a real parent: Testing Library's rerender swaps the whole props
// object, which re-runs the fields fallback and hides the bug.
describe('ESignature document change', () => {
	const OTHER = 'https://example.com/files/other.pdf';

	function switchDocument(): Promise<boolean> {
		return fireEvent.click(screen.getByRole('button', { name: 'Switch document' }));
	}

	it('drops signatures captured on the previous file when the file changes', async () => {
		const fetchMock = await stubPdfFetch();
		stubDownloads();
		const onSignatureChange = vi.fn();
		const onStatusChange = vi.fn();
		render(ESignatureDocumentHarness, { file: SRC, nextFile: OTHER, onSignatureChange, onStatusChange });
		await signWith(await overlay('signature-1'));
		expect(screen.getByTestId('e-signature')).toHaveAttribute('data-document-status', 'completed');

		await switchDocument();
		await viewerReady();

		expect(screen.getByTestId('e-signature')).toHaveAttribute('data-document-status', 'pending');
		expect(within(card('signature-1')).getByText('Unsigned')).toBeVisible();
		const field = await overlay('signature-1');
		expect(field).toHaveAttribute('data-status', 'pending');
		expect(field.querySelector('img')).toBeNull();
		expect(screen.getByRole('button', { name: 'Export signed PDF' })).toBeDisabled();
		const download = screen.getByRole('button', { name: 'Download signed PDF' });
		expect(download).toBeDisabled();
		expect(onSignatureChange).toHaveBeenLastCalledWith(false);
		expect(onStatusChange).toHaveBeenLastCalledWith('pending');

		await fireEvent.click(download);
		expect(fetchMock).not.toHaveBeenCalledWith(OTHER);
		expect(stampGate.calls).toHaveLength(0);
	});

	it('closes a pending signing dialog and clears an export error when the file changes', async () => {
		stubDownloads();
		stampGate.fail = new Error('Corrupt PDF');
		render(ESignatureDocumentHarness, { file: SRC, nextFile: OTHER });
		await signWith(await overlay('signature-1'));
		await fireEvent.click(screen.getByRole('button', { name: 'Export signed PDF' }));
		expect(await screen.findByRole('alert')).toHaveTextContent('Corrupt PDF');
		await fireEvent.click(await overlay('signature-1'));
		await screen.findByRole('dialog');

		await switchDocument();

		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		await viewerReady();
		expect(within(card('signature-1')).getByText('Unsigned')).toBeVisible();
	});

	it('clears the values of parent fields that are not replaced with the file', async () => {
		render(ESignatureDocumentHarness, { file: SRC, nextFile: OTHER, fields: TWO_FIELDS });
		await signWith(await overlay('buyer'));
		await signWith(await overlay('seller'));

		await switchDocument();
		await viewerReady();

		expect(within(card('buyer')).getByText('Unsigned')).toBeVisible();
		expect(within(card('seller')).getByText('Unsigned')).toBeVisible();
		expect(within(card('seller')).getByText('200 x 50 on page 2')).toBeVisible();
		expect(screen.getByRole('button', { name: 'Download signed PDF' })).toBeDisabled();
	});

	it('keeps the fields the parent passes with the new file', async () => {
		const onFieldsChange = vi.fn();
		const signedAt = '2026-12-01T00:00:00.000Z';
		const nextFields: SignatureField[] = [
			{ id: 'lessee', label: 'Lessee signature', page: 1, bbox: { x: 72, y: 600, width: 200, height: 50 }, imageDataUrl: PNG, signedAt }
		];
		render(ESignatureDocumentHarness, { file: SRC, nextFile: OTHER, fields: TWO_FIELDS, nextFields, onFieldsChange });
		await signWith(await overlay('buyer'));
		onFieldsChange.mockClear();

		await switchDocument();
		await viewerReady();

		expect(document.querySelector('[data-field-id="buyer"]')).toBeNull();
		expect(within(card('lessee')).getByText('Signed')).toBeVisible();
		expect((await overlay('lessee')).querySelector('img')).toHaveAttribute('src', PNG);
		expect(screen.getByRole('button', { name: 'Download signed PDF' })).toBeEnabled();
		expect(onFieldsChange).not.toHaveBeenCalled();
	});
});

const INITIALS_AND_DATE: SignatureField[] = [
	{ id: 'sig', label: 'Signature', page: 1, bbox: { x: 72, y: 600, width: 200, height: 50 } },
	{ id: 'ini', label: 'Buyer initials', type: 'initials', page: 1, bbox: { x: 300, y: 600, width: 60, height: 40 } },
	{ id: 'date', label: 'Date signed', type: 'date', page: 1, bbox: { x: 400, y: 610, width: 120, height: 24 } }
];

describe('ESignature initials and date fields', () => {
	const formatDate = () => '12/3/2026';

	it('labels each overlay with its type', async () => {
		render(ESignature, { file: SRC, fields: INITIALS_AND_DATE, formatDate });

		expect(await overlay('ini')).toHaveAccessibleName('Sign Buyer initials');
		expect(await overlay('ini')).toHaveTextContent('Initials');
		expect(await overlay('date')).toHaveAccessibleName("Add today's date to Date signed");
		expect(await overlay('date')).toHaveTextContent('Date');
		expect(await overlay('sig')).toHaveTextContent('Signature');
	});

	it('draws initials in an "Add initials" dialog', async () => {
		render(ESignature, { file: SRC, fields: INITIALS_AND_DATE, formatDate });

		await fireEvent.click(await overlay('ini'));
		const dialog = await screen.findByRole('dialog', { name: 'Add initials' });
		expect(dialog).toHaveAccessibleDescription(
			'Draw your initials to place them into the selected PDF field.'
		);
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
		await signWith(await overlay('ini'));

		expect(within(card('ini')).getByText('Signed')).toBeVisible();
		expect((await overlay('ini')).querySelector('img')).toHaveAttribute('src', PNG);
	});

	it("fills a date field with today's date on click, without a dialog", async () => {
		const onFieldsChange = vi.fn();
		render(ESignature, { file: SRC, fields: INITIALS_AND_DATE, formatDate, onFieldsChange });

		await fireEvent.click(await overlay('date'));

		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		const date = await overlay('date');
		expect(date).toHaveTextContent('12/3/2026');
		expect(date).toHaveAttribute('data-status', 'signed');
		expect(date).toHaveAccessibleName('Update Date signed to today');
		expect(within(card('date')).getByText('Signed')).toBeVisible();
		expect(within(card('date')).getByText('12/3/2026')).toBeVisible();
		expect(onFieldsChange).toHaveBeenLastCalledWith(
			expect.arrayContaining([expect.objectContaining({ id: 'date', value: '12/3/2026' })])
		);
	});

	it('fills and clears a date from the panel', async () => {
		render(ESignature, { file: SRC, fields: INITIALS_AND_DATE, formatDate });
		await viewerReady();

		await fireEvent.click(within(card('date')).getByRole('button', { name: 'Add date' }));
		expect(within(card('date')).getByRole('button', { name: 'Update date' })).toBeEnabled();
		await fireEvent.click(within(card('date')).getByRole('button', { name: 'Clear' }));

		expect(within(card('date')).getByText('Unsigned')).toBeVisible();
		expect(await overlay('date')).not.toHaveTextContent('12/3/2026');
	});

	it('auto-fills the date when a signature is confirmed', async () => {
		render(ESignature, { file: SRC, fields: INITIALS_AND_DATE, formatDate });

		await signWith(await overlay('sig'));

		expect(await overlay('date')).toHaveTextContent('12/3/2026');
		expect(screen.getByRole('button', { name: 'Export signed PDF' })).toBeDisabled();
		await signWith(await overlay('ini'));
		expect(screen.getByRole('button', { name: 'Export signed PDF' })).toBeEnabled();
	});
});

const SIGNERS: Signer[] = [
	{ id: 'buyer', name: 'Jordan Lee', email: 'jordan@example.com' },
	{ id: 'seller', name: 'Sam Patel', color: 'rgb(255, 0, 170)' }
];

const SIGNER_FIELDS: SignatureField[] = [
	{ ...TWO_FIELDS[0], signerId: 'buyer' },
	{ ...TWO_FIELDS[1], signerId: 'seller' },
	{ id: 'buyer-date', label: 'Buyer date', type: 'date', signerId: 'buyer', page: 1, bbox: { x: 300, y: 610, width: 120, height: 24 } },
	{ id: 'witness', label: 'Witness initials', type: 'initials', required: false, page: 3, bbox: { x: 72, y: 700, width: 60, height: 40 } }
];

function signerRadio(name: string): HTMLElement {
	return within(screen.getByRole('radiogroup', { name: 'Signing as' })).getByRole('radio', { name });
}

describe('ESignature signers', () => {
	it('shows no signer list without signers', async () => {
		render(ESignature, { file: SRC, fields: TWO_FIELDS });
		await viewerReady();
		expect(screen.queryByRole('radiogroup', { name: 'Signing as' })).not.toBeInTheDocument();
		expect((await overlay('buyer')).style.getPropertyValue('--es-field-color')).toBe('');
	});

	it('lists the signers and colors each field by its signer', async () => {
		render(ESignature, { file: SRC, fields: SIGNER_FIELDS, signers: SIGNERS });

		expect(signerRadio('All signers')).toBeChecked();
		expect(signerRadio('Jordan Lee')).not.toBeChecked();
		expect(signerRadio('Jordan Lee')).toHaveAccessibleDescription('jordan@example.com · 2 fields Pending');
		expect(signerRadio('Sam Patel')).toHaveAccessibleDescription('1 field Pending');
		expect(signerRadio('Sam Patel')).toBeInTheDocument();
		const buyer = await overlay('buyer');
		expect(buyer).toHaveAttribute('data-signer-id', 'buyer');
		expect(buyer.style.getPropertyValue('--es-field-color')).toBe(SIGNER_COLORS[0]);
		expect((await overlay('seller')).style.getPropertyValue('--es-field-color')).toBe('rgb(255, 0, 170)');
		expect(within(card('buyer')).getByText('Jordan Lee')).toBeVisible();
		expect(card('witness')).not.toHaveAttribute('data-signer-id');
	});

	it('acts as one signer: filters the panel and locks other signers’ fields', async () => {
		const onActiveSignerChange = vi.fn();
		render(ESignature, { file: SRC, fields: SIGNER_FIELDS, signers: SIGNERS, onActiveSignerChange });
		await viewerReady();

		await fireEvent.click(signerRadio('Jordan Lee'));

		expect(onActiveSignerChange).toHaveBeenLastCalledWith('buyer');
		expect(signerRadio('Jordan Lee')).toBeChecked();
		const cards = screen.getAllByTestId('e-signature-field-card').map((element) => element.dataset.fieldId);
		expect(cards).toEqual(['buyer', 'buyer-date', 'witness']);
		const seller = await overlay('seller');
		expect(seller).toBeDisabled();
		expect(seller).toHaveAccessibleName('Seller signature, assigned to Sam Patel');
		await fireEvent.click(seller);
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

		await fireEvent.click(signerRadio('All signers'));
		expect(onActiveSignerChange).toHaveBeenLastCalledWith(undefined);
		expect(screen.getAllByTestId('e-signature-field-card')).toHaveLength(4);
		expect(await overlay('seller')).toBeEnabled();
	});

	it('takes the active signer from the parent', async () => {
		const { rerender } = render(ESignature, {
			file: SRC,
			fields: SIGNER_FIELDS,
			signers: SIGNERS,
			activeSignerId: 'seller'
		});
		expect(signerRadio('Sam Patel')).toBeChecked();
		expect(await overlay('buyer')).toBeDisabled();

		await rerender({ file: SRC, fields: SIGNER_FIELDS, signers: SIGNERS, activeSignerId: 'buyer' });
		expect(signerRadio('Jordan Lee')).toBeChecked();
		expect(await overlay('buyer')).toBeEnabled();
	});

	it("auto-fills only the signing signer's date and exports every signer's fields", async () => {
		const { names } = stubDownloads();
		render(ESignature, { file: SRC, fields: SIGNER_FIELDS, signers: SIGNERS, formatDate: () => '12/3/2026' });

		await fireEvent.click(await screen.findByRole('radio', { name: 'Sam Patel' }));
		await signWith(await overlay('seller'));
		expect(await overlay('buyer-date')).toHaveAttribute('data-status', 'pending');
		expect(screen.getByRole('button', { name: 'Export signed PDF' })).toBeDisabled();

		await fireEvent.click(signerRadio('Jordan Lee'));
		await signWith(await overlay('buyer'));
		expect(await overlay('buyer-date')).toHaveTextContent('12/3/2026');
		// The witness initials are optional, so export opens without them.
		const exportButton = screen.getByRole('button', { name: 'Export signed PDF' });
		expect(exportButton).toBeEnabled();
		await fireEvent.click(exportButton);

		await waitFor(() => expect(names).toEqual(['contract-signed.pdf']));
		const stamped = stampGate.calls[0][1] as SignatureField[];
		expect(stamped.filter((field) => field.imageDataUrl || field.value).map((field) => field.id)).toEqual([
			'buyer',
			'seller',
			'buyer-date'
		]);
	});

	it('marks optional fields in the panel', async () => {
		render(ESignature, { file: SRC, fields: SIGNER_FIELDS, signers: SIGNERS });
		await viewerReady();

		expect(within(card('witness')).getByText('Optional')).toBeVisible();
		expect(within(card('buyer')).getByText('Unsigned')).toBeVisible();
		await signWith(within(card('witness')).getByRole('button', { name: 'Sign' }));
		expect(within(card('witness')).getByText('Signed')).toBeVisible();
	});
});

function signerRow(id: string): HTMLElement {
	const element = document.querySelector<HTMLElement>(`[data-testid="e-signature-signer"][data-signer-id="${id}"]`);
	if (!element) throw new Error(`no signer row for ${id}`);
	return element;
}

describe('ESignature status', () => {
	it('shows the document status and required progress as fields are signed', async () => {
		const onStatusChange = vi.fn();
		render(ESignature, { file: SRC, fields: TWO_FIELDS, onStatusChange });
		await viewerReady();
		const root = screen.getByTestId('e-signature');
		const badge = screen.getByTestId('e-signature-document-status');

		expect(root).toHaveAttribute('data-document-status', 'pending');
		expect(badge).toHaveTextContent('Awaiting signatures');
		expect(screen.getByText('0 of 2 required fields signed')).toBeVisible();

		await signWith(await overlay('buyer'));
		expect(root).toHaveAttribute('data-document-status', 'in-progress');
		expect(badge).toHaveTextContent('Partially signed');
		expect(screen.getByText('1 of 2 required fields signed')).toBeVisible();
		expect(onStatusChange).toHaveBeenLastCalledWith('in-progress');

		await signWith(await overlay('seller'));
		expect(root).toHaveAttribute('data-document-status', 'completed');
		expect(badge).toHaveTextContent('Completed');
		expect(screen.getByText('2 of 2 required fields signed')).toBeVisible();
		expect(onStatusChange).toHaveBeenLastCalledWith('completed');
		expect(onStatusChange).toHaveBeenCalledTimes(2);

		await fireEvent.click(within(card('seller')).getByRole('button', { name: 'Clear' }));
		expect(badge).toHaveTextContent('Partially signed');
		expect(onStatusChange).toHaveBeenLastCalledWith('in-progress');
	});

	it('explains why export is disabled until the required fields are signed', async () => {
		render(ESignature, { file: SRC, fields: SIGNER_FIELDS, signers: SIGNERS });
		await viewerReady();
		const exportButton = screen.getByRole('button', { name: 'Export signed PDF' });

		expect(exportButton).toBeDisabled();
		expect(exportButton).toHaveAccessibleDescription('Sign every required field to export.');
		await signWith(await overlay('buyer'));
		await signWith(await overlay('seller'));

		expect(exportButton).toBeEnabled();
		expect(exportButton).not.toHaveAccessibleDescription();
	});

	it('shows each signer as pending until their required fields are signed', async () => {
		render(ESignature, { file: SRC, fields: SIGNER_FIELDS, signers: SIGNERS, formatDate: () => '12/3/2026' });
		await viewerReady();

		expect(signerRow('buyer')).toHaveAttribute('data-status', 'pending');
		expect(within(signerRow('buyer')).getByText('Pending')).toBeVisible();
		expect(signerRadio('Jordan Lee')).toHaveAccessibleDescription(/Pending/);

		// The buyer's date fills itself when the buyer signs.
		await signWith(await overlay('buyer'));
		expect(signerRow('buyer')).toHaveAttribute('data-status', 'signed');
		expect(within(signerRow('buyer')).getByText('Signed')).toBeVisible();
		expect(signerRadio('Jordan Lee')).toHaveAccessibleDescription(/Signed/);
		expect(signerRow('seller')).toHaveAttribute('data-status', 'pending');
		expect(screen.getByTestId('e-signature-document-status')).toHaveTextContent('Partially signed');
	});
});

/** jsdom has no layout: give every page layer a 612x792 box at the origin (scale 1). */
function stubPageLayout() {
	const isLayer = (element: Element) => element.classList.contains('es-page-layer');
	vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
		return isLayer(this) ? new DOMRect(0, 0, 612, 792) : new DOMRect(0, 0, 0, 0);
	});
	vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
		return isLayer(this) ? 612 : 0;
	});
	vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
		return isLayer(this) ? 792 : 0;
	});
}

function pageLayer(page: number): HTMLElement {
	const element = document.querySelector<HTMLElement>(`.es-page-layer[data-layer-page="${page}"]`);
	if (!element) throw new Error(`no layer for page ${page}`);
	return element;
}

async function drag(element: Element, from: [number, number], to: [number, number]): Promise<void> {
	await fireEvent.pointerDown(element, { pointerId: 1, button: 0, clientX: from[0], clientY: from[1] });
	await fireEvent.pointerMove(element, { pointerId: 1, clientX: (from[0] + to[0]) / 2, clientY: (from[1] + to[1]) / 2 });
	await fireEvent.pointerMove(element, { pointerId: 1, clientX: to[0], clientY: to[1] });
	await fireEvent.pointerUp(element, { pointerId: 1, clientX: to[0], clientY: to[1] });
}

describe('ESignature editable fields', () => {
	beforeEach(() => stubPageLayout());

	it('keeps fields fixed unless editable, like the upstream block', async () => {
		const onFieldsChange = vi.fn();
		render(ESignature, { file: SRC, onFieldsChange });

		const field = await overlay('signature-1');
		await drag(field, [310, 514], [110, 110]);

		expect(field.style.left).toBe('49.0196%');
		expect(onFieldsChange).not.toHaveBeenCalled();
		expect(screen.queryByRole('button', { name: 'Draw' })).not.toBeInTheDocument();
	});

	it('drags a field to a new spot on its page (upstream docs block)', async () => {
		const onFieldsChange = vi.fn();
		render(ESignature, { file: SRC, editable: true, onFieldsChange });

		const field = await overlay('signature-1');
		await drag(field, [310, 514], [110, 110]);
		await fireEvent.click(field);

		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect([field.style.left, field.style.top]).toEqual(['16.3399%', '12.6263%']);
		expect(onFieldsChange).toHaveBeenCalledTimes(1);
		expect(onFieldsChange).toHaveBeenLastCalledWith([
			expect.objectContaining({ id: 'signature-1', page: 1, bbox: { x: 100, y: 100, width: 250, height: 58 } })
		]);
	});

	it('still signs on a plain click when editable', async () => {
		render(ESignature, { file: SRC, editable: true });

		const field = await overlay('signature-1');
		await fireEvent.pointerDown(field, { pointerId: 1, button: 0, clientX: 310, clientY: 514 });
		await fireEvent.pointerMove(field, { pointerId: 1, clientX: 311, clientY: 515 });
		await fireEvent.pointerUp(field, { pointerId: 1, clientX: 311, clientY: 515 });
		await fireEvent.click(field);

		expect(await screen.findByRole('dialog', { name: 'Add signature' })).toBeVisible();
		expect(field.style.left).toBe('49.0196%');
	});

	it('nudges the focused field with the arrow keys', async () => {
		const onFieldsChange = vi.fn();
		render(ESignature, { file: SRC, editable: true, onFieldsChange });

		const field = await overlay('signature-1');
		await fireEvent.keyDown(field, { key: 'ArrowRight' });
		await fireEvent.keyDown(field, { key: 'ArrowUp', shiftKey: true });

		expect(onFieldsChange).toHaveBeenLastCalledWith([
			expect.objectContaining({ bbox: { x: 301, y: 494, width: 250, height: 58 } })
		]);
	});

	it('draws a new box for the selected field on any page with the Draw toggle', async () => {
		const onFieldsChange = vi.fn();
		const { container } = render(ESignature, { file: SRC, editable: true, fields: TWO_FIELDS, onFieldsChange });
		await overlay('seller');

		const draw = screen.getByRole('button', { name: 'Draw' });
		expect(draw).toHaveAttribute('aria-pressed', 'false');
		expect(draw).toHaveAccessibleDescription('Draw a new box for Buyer signature');
		await fireEvent.focus(await overlay('seller'));
		expect(draw).toHaveAccessibleDescription('Draw a new box for Seller signature');

		await fireEvent.click(draw);
		expect(draw).toHaveAttribute('aria-pressed', 'true');
		const layer = pageLayer(3).querySelector('[data-testid="e-signature-draw-layer"]');
		expect(layer).not.toBeNull();
		await fireEvent.pointerDown(layer!, { pointerId: 2, button: 0, clientX: 100, clientY: 100 });
		await fireEvent.pointerMove(layer!, { pointerId: 2, clientX: 300, clientY: 200 });
		expect(pageLayer(3).querySelector('[data-testid="e-signature-draft"]')).not.toBeNull();
		await fireEvent.pointerUp(layer!, { pointerId: 2, clientX: 300, clientY: 200 });

		expect(draw).toHaveAttribute('aria-pressed', 'false');
		expect(container.querySelector('[data-testid="e-signature-draw-layer"]')).toBeNull();
		const seller = await overlay('seller');
		expect(container.querySelector('[data-page-number="3"]')?.contains(seller)).toBe(true);
		expect(within(card('seller')).getByText('200 x 100 on page 3')).toBeVisible();
		expect(onFieldsChange).toHaveBeenLastCalledWith([
			TWO_FIELDS[0],
			expect.objectContaining({ id: 'seller', page: 3, bbox: { x: 100, y: 100, width: 200, height: 100 } })
		]);
	});

	it('leaves Draw mode with Escape without changing the field', async () => {
		const onFieldsChange = vi.fn();
		render(ESignature, { file: SRC, editable: true, onFieldsChange });
		await overlay('signature-1');

		const draw = screen.getByRole('button', { name: 'Draw' });
		await fireEvent.click(draw);
		await fireEvent.keyDown(window, { key: 'Escape' });

		expect(draw).toHaveAttribute('aria-pressed', 'false');
		expect(document.querySelector('[data-testid="e-signature-draw-layer"]')).toBeNull();
		expect(onFieldsChange).not.toHaveBeenCalled();
	});
});

describe('ESignature contract', () => {
	it('shows an empty state without a source', async () => {
		render(ESignature, {});

		expect(await screen.findByText('Choose a PDF to sign')).toBeVisible();
		expect(screen.queryByTestId('pdf-viewport')).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Export signed PDF' })).toBeDisabled();
	});

	it('accepts src as an alias of the upstream file prop', async () => {
		render(ESignature, { src: SRC });
		await expectPageIndicator('Page 1 of 3');
	});

	it('reports the page count and the active page', async () => {
		const onDocumentLoadSuccess = vi.fn();
		render(ESignature, { file: SRC, onDocumentLoadSuccess });
		await waitFor(() => expect(onDocumentLoadSuccess).toHaveBeenCalledWith(3));
		expect(screen.getByTestId('e-signature')).toHaveAttribute('data-pdf-ready', 'true');
	});

	it('reflects the parent-controlled dark mode and renders no theme toggle', async () => {
		const onIsDarkChange = vi.fn();
		const { rerender } = render(ESignature, { file: SRC, isDark: false, onIsDarkChange });
		const root = screen.getByTestId('e-signature');
		expect(root).toHaveAttribute('data-dark', 'false');

		await rerender({ file: SRC, isDark: true, onIsDarkChange });
		expect(root).toHaveAttribute('data-dark', 'true');
		expect(root).toHaveClass('dark');
		expect(screen.queryByRole('switch')).not.toBeInTheDocument();
		expect(onIsDarkChange).not.toHaveBeenCalled();
	});

	it('accepts className as an alias of class on the root', async () => {
		render(ESignature, { file: SRC, class: 'one', className: 'two' });
		const root = screen.getByTestId('e-signature');
		expect(root).toHaveClass('one');
		expect(root).toHaveClass('two');
	});

	it("draws with upstream's black pen by default", async () => {
		render(ESignature, { file: SRC, isDark: true });
		await fireEvent.click(await overlay('signature-1'));
		await waitFor(() => expect(lastPad().options).toMatchObject({ penColor: '#000000' }));
	});

	it('adds no duplicate landmarks when several instances share a page (axe landmark-unique)', async () => {
		render(ESignature, { file: SRC });
		render(ESignature, { file: SRC });

		const roots = await screen.findAllByTestId('e-signature');
		expect(roots).toHaveLength(2);
		const landmarks = roots.flatMap((root) => [
			...root.querySelectorAll('section[aria-label], section[aria-labelledby], aside, nav, main, [role="region"]')
		]);
		expect(landmarks).toHaveLength(0);
		expect(screen.getAllByRole('group', { name: 'Signature fields' })).toHaveLength(2);
	});

	it('resizes the split with the keyboard and remembers it', async () => {
		render(ESignature, { file: SRC });
		const handle = screen.getByRole('separator', { name: 'Resize signature fields panel' });
		expect(handle).toHaveAttribute('aria-valuenow', '34');
		await fireEvent.keyDown(handle, { key: 'ArrowLeft' });
		expect(handle).toHaveAttribute('aria-valuenow', '36');
		expect(localStorage.getItem('pdf-block-e-signature')).toBe('36');
		await fireEvent.keyDown(handle, { key: 'End' });
		expect(handle).toHaveAttribute('aria-valuenow', '52');
		localStorage.removeItem('pdf-block-e-signature');
	});

	it('is exported under the upstream name ESignatureBlock', () => {
		expect(ESignatureBlock).toBe(ESignature);
	});
});

describe('e-signature docs', () => {
	it('lists every port-only export under Differences from upstream', async () => {
		const exports = Object.keys(await import('./index.js'));
		const page = (await import('../../../routes/e-signature/+page.svelte?raw')).default as string;
		const differences = page.slice(page.indexOf('Differences from upstream'));
		const upstream = new Set(['default', 'ESignatureBlock']);
		const missing = exports.filter(
			(name) => !upstream.has(name) && !differences.includes(`<code>${name}</code>`)
		);
		expect(missing).toEqual([]);
	});
});
