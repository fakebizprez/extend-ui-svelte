// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Regression: a failed export (e.g. a form field pdf-lib could not write) used to show
// only a generic notice, hiding which fields failed. The engine and exporter are mocked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { PDFDocument } from 'pdf-lib';
import PdfEditor from './PdfEditor.svelte';

const FIELD_ERROR = 'Could not write form field(s) "a", "b".';

vi.mock('../../engines/pdf/index.js', () => ({
	createPdfEngine: () => ({
		pageCount: 2,
		currentPage: 0,
		load: async () => 2,
		getPageSizes: async () => [
			{ width: 612, height: 792 },
			{ width: 612, height: 792 }
		],
		getTextItems: async () => [],
		renderTextLayer: async () => {},
		renderPage: async () => ({ width: 612, height: 792 }),
		setCurrentPage: () => {},
		onPageChange: () => () => {},
		destroy: async () => {}
	})
}));

vi.mock('./export-pdf.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('./export-pdf.js')>()),
	exportEditorPdf: async () => {
		throw new Error(FIELD_ERROR);
	}
}));

beforeEach(() => {
	Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:x'), writable: true, configurable: true });
	Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true, configurable: true });
	vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
	vi.restoreAllMocks();
});

async function open(props: Record<string, unknown> = {}): Promise<void> {
	const pdf = await PDFDocument.create();
	pdf.addPage([612, 792]);
	pdf.addPage([612, 792]);
	render(PdfEditor, { src: await pdf.save(), defaultZoom: 1, ...props });
	await screen.findAllByRole('option', { name: /^Page \d+$/ });
}

describe('export failures name their cause', () => {
	it('Download shows which form fields could not be written', async () => {
		const onSave = vi.fn();
		await open({ onSave });
		await fireEvent.click(screen.getByRole('button', { name: 'Download' }));
		expect(await screen.findByRole('alert')).toHaveTextContent(`The document could not be saved. ${FIELD_ERROR}`);
		expect(onSave).not.toHaveBeenCalled();
	});

	it('Extract selected pages shows which form fields could not be written', async () => {
		const onToast = vi.fn();
		await open({ onToast });
		await fireEvent.click(screen.getByRole('option', { name: 'Page 2' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Extract selected pages' }));
		await waitFor(() =>
			expect(onToast).toHaveBeenCalledWith({ message: `Extract pages failed. ${FIELD_ERROR}`, tone: 'error' })
		);
	});
});
