// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// The Create signature dialog when signature_pad fails to load (jsdom).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import PdfEditorSignatureDialog from './PdfEditorSignatureDialog.svelte';

vi.mock('signature_pad', () => {
	throw new Error('chunk failed to load');
});

beforeEach(() => {
	vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
		{ setTransform() {}, scale() {} } as unknown as CanvasRenderingContext2D
	);
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('PdfEditorSignatureDialog', () => {
	it('shows an error and logs when the drawing pad cannot be loaded', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		render(PdfEditorSignatureDialog, {
			fontsStylesheetUrl: null,
			onSave: vi.fn(),
			onClose: vi.fn()
		});

		expect(await screen.findByRole('alert')).toHaveTextContent('drawing pad could not be loaded');
		expect(error).toHaveBeenCalled();
		expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
	});
});
