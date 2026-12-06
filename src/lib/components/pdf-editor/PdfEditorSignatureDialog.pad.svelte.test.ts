// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// The Create signature dialog's drawing pads (jsdom; signature_pad and ResizeObserver mocked).
// jsdom has no layout, so offsetWidth/offsetHeight are stubbed: 0 inside a [hidden]
// wrapper (display: none), a fixed size otherwise.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import PdfEditorSignatureDialog from './PdfEditorSignatureDialog.svelte';

const mocks = vi.hoisted(() => ({
	pads: [] as {
		canvas: HTMLCanvasElement;
		data: unknown[];
		fromData: ReturnType<typeof vi.fn>;
	}[],
	observers: [] as { callback: () => void; targets: Set<Element>; disconnected: boolean }[],
	size: { width: 400, height: 144 }
}));

vi.mock('signature_pad', () => {
	class MockSignaturePad {
		penColor: string;
		data: unknown[] = [];
		fromData = vi.fn((data: unknown[]) => {
			this.data = data;
		});
		constructor(
			public canvas: HTMLCanvasElement,
			options: { penColor: string }
		) {
			this.penColor = options.penColor;
			mocks.pads.push(this);
		}
		toData(): unknown[] {
			return this.data;
		}
		clear(): void {
			this.data = [];
		}
		isEmpty(): boolean {
			return this.data.length === 0;
		}
		off(): void {}
		addEventListener(): void {}
	}
	return { default: MockSignaturePad };
});

class MockResizeObserver {
	entry = { callback: () => {}, targets: new Set<Element>(), disconnected: false };
	constructor(callback: () => void) {
		this.entry.callback = callback;
		mocks.observers.push(this.entry);
	}
	observe(target: Element): void {
		this.entry.targets.add(target);
	}
	unobserve(target: Element): void {
		this.entry.targets.delete(target);
	}
	disconnect(): void {
		this.entry.disconnected = true;
		this.entry.targets.clear();
	}
}

/** Run the callbacks of every live observer watching `element`, as a layout change would. */
function notifyResize(element: Element): void {
	for (const observer of mocks.observers) {
		if (!observer.disconnected && observer.targets.has(element)) observer.callback();
	}
}

const scale = vi.fn();

beforeEach(() => {
	mocks.pads.length = 0;
	mocks.observers.length = 0;
	mocks.size = { width: 400, height: 144 };
	scale.mockClear();
	vi.stubGlobal('ResizeObserver', MockResizeObserver);
	vi.stubGlobal('devicePixelRatio', 2);
	vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
		setTransform() {},
		scale
	} as unknown as CanvasRenderingContext2D);
	vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
		return this.closest('[hidden]') ? 0 : mocks.size.width;
	});
	vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
		return this.closest('[hidden]') ? 0 : mocks.size.height;
	});
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderDialog() {
	return render(PdfEditorSignatureDialog, { fontsStylesheetUrl: null, onSave: vi.fn(), onClose: vi.fn() });
}

function pad(kind: 'signature' | 'initials'): HTMLCanvasElement {
	return screen.getByTestId(`pdf-editor-signature-pad-${kind}`) as HTMLCanvasElement;
}

describe('PdfEditorSignatureDialog drawing pads', () => {
	it('marks each pad busy until signature_pad has loaded, then ready', async () => {
		renderDialog();
		const canvas = pad('signature');
		expect(canvas).toHaveAttribute('data-pad-ready', 'false');
		expect(canvas).toHaveAttribute('aria-busy', 'true');
		const wrapper = within(canvas.parentElement!);
		expect(wrapper.getByText(/Loading/)).toBeInTheDocument();

		await waitFor(() => expect(canvas).toHaveAttribute('data-pad-ready', 'true'));
		expect(canvas).toHaveAttribute('aria-busy', 'false');
		expect(wrapper.queryByText(/Loading/)).not.toBeInTheDocument();
	});

	it('sizes the visible pad to its displayed box at the device pixel ratio', async () => {
		renderDialog();
		const canvas = pad('signature');
		await waitFor(() => expect(canvas).toHaveAttribute('data-pad-ready', 'true'));
		expect(canvas.width).toBe(800);
		expect(canvas.height).toBe(288);
		expect(scale).toHaveBeenCalledWith(2, 2);
	});

	it('does not size the hidden initials pad to 1x1, and sizes it when it is shown', async () => {
		renderDialog();
		await waitFor(() => expect(mocks.pads).toHaveLength(2));
		const initials = pad('initials');
		// Hidden: no size to take, so it is left alone and not ready.
		expect(initials.width).not.toBe(2);
		expect(initials).toHaveAttribute('data-pad-ready', 'false');

		await fireEvent.click(screen.getByRole('button', { name: 'Initials' }));
		notifyResize(initials);
		await waitFor(() => expect(initials).toHaveAttribute('data-pad-ready', 'true'));
		expect(initials.width).toBe(800);
		expect(initials.height).toBe(288);
	});

	it('sizes the signature pad when it is shown after a tab switch remounted it hidden', async () => {
		renderDialog();
		await waitFor(() => expect(mocks.pads).toHaveLength(2));
		await fireEvent.click(screen.getByRole('button', { name: 'Initials' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Type' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Draw' }));
		await waitFor(() => expect(mocks.pads).toHaveLength(4));
		const signature = pad('signature');
		expect(signature).toHaveAttribute('data-pad-ready', 'false');

		await fireEvent.click(screen.getByRole('button', { name: 'Signature' }));
		notifyResize(signature);
		await waitFor(() => expect(signature).toHaveAttribute('data-pad-ready', 'true'));
		expect(signature.width).toBe(800);
	});

	it('keeps the strokes when the pad is resized', async () => {
		renderDialog();
		const canvas = pad('signature');
		await waitFor(() => expect(canvas).toHaveAttribute('data-pad-ready', 'true'));
		const instance = mocks.pads.find((p) => p.canvas === canvas)!;
		const strokes = [{ points: [{ x: 1, y: 2, time: 0, pressure: 0.5 }], penColor: '#000' }];
		instance.data = strokes;

		mocks.size = { width: 500, height: 144 };
		notifyResize(canvas);
		expect(canvas.width).toBe(1000);
		expect(instance.fromData).toHaveBeenCalledWith(strokes);
	});

	it('skips resizing when the pad has no size', async () => {
		renderDialog();
		const canvas = pad('signature');
		await waitFor(() => expect(canvas).toHaveAttribute('data-pad-ready', 'true'));
		mocks.size = { width: 0, height: 0 };
		notifyResize(canvas);
		expect(canvas.width).toBe(800);
		expect(canvas.height).toBe(288);
	});

	it('stops observing when the pads unmount', async () => {
		const { unmount } = renderDialog();
		await waitFor(() => expect(mocks.pads).toHaveLength(2));
		await waitFor(() => expect(mocks.observers.length).toBeGreaterThan(0));
		unmount();
		expect(mocks.observers.every((observer) => observer.disconnected)).toBe(true);
	});
});
