// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Component tests for the "Add signature" dialog (jsdom; signature_pad mocked).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import SignatureDialog from './SignatureDialog.svelte';

const sigMock = vi.hoisted(() => ({
	instances: [] as MockPad[],
	failCreate: false,
	failLoad: false
}));

interface MockPad {
	empty: boolean;
	options: Record<string, unknown>;
	loaded: { dataUrl: string; options: unknown }[];
	cleared: number;
	emit(type: string): void;
}

vi.mock('signature_pad', () => {
	class MockSignaturePad {
		empty = true;
		options: Record<string, unknown>;
		loaded: { dataUrl: string; options: unknown }[] = [];
		cleared = 0;
		private listeners = new Map<string, Set<() => void>>();

		constructor(
			public canvas: HTMLCanvasElement,
			options: Record<string, unknown> = {}
		) {
			if (sigMock.failCreate) throw new Error('signature_pad failed to load');
			this.options = options;
			sigMock.instances.push(this as unknown as MockPad);
		}

		isEmpty(): boolean {
			return this.empty;
		}

		clear(): void {
			this.cleared += 1;
			this.empty = true;
		}

		async fromDataURL(dataUrl: string, options?: unknown): Promise<void> {
			if (sigMock.failLoad) throw new Error('undecodable image');
			this.loaded.push({ dataUrl, options });
			this.empty = false;
		}

		toDataURL(): string {
			return 'data:image/png;base64,SIGNED';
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

const BBOX = { x: 300, y: 504, width: 250, height: 58 };

function lastPad(): MockPad {
	const pad = sigMock.instances.at(-1);
	if (!pad) throw new Error('signature pad was not constructed');
	return pad;
}

async function openDialog(props: Record<string, unknown> = {}) {
	const onConfirm = vi.fn();
	const onOpenChange = vi.fn();
	const result = render(SignatureDialog, {
		open: true,
		fieldBbox: BBOX,
		onConfirm,
		onOpenChange,
		...props
	});
	const canvas = await screen.findByTestId('e-signature-pad');
	await waitFor(() => expect(canvas).toHaveAttribute('data-pad-ready', 'true'));
	return { ...result, onConfirm, onOpenChange, canvas };
}

beforeEach(() => {
	sigMock.instances.length = 0;
	sigMock.failCreate = false;
	sigMock.failLoad = false;
	vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
		{ setTransform() {}, scale() {} } as unknown as CanvasRenderingContext2D
	);
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('SignatureDialog', () => {
	it('renders nothing while closed', () => {
		render(SignatureDialog, { open: false, fieldBbox: BBOX, onConfirm: vi.fn() });
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it("shows upstream's title, description, and actions with Confirm disabled until drawn", async () => {
		await openDialog();

		const dialog = screen.getByRole('dialog', { name: 'Add signature' });
		expect(dialog).toHaveAttribute('aria-modal', 'true');
		expect(dialog).toHaveAccessibleDescription(
			'Draw a signature to place it into the selected PDF field.'
		);
		expect(screen.getByRole('button', { name: 'Clear' })).toBeEnabled();
		expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
		expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
	});

	it("draws with upstream's pen: black, 1-2 px wide", async () => {
		await openDialog();
		expect(lastPad().options).toMatchObject({ penColor: '#000000', minWidth: 1, maxWidth: 2 });
	});

	it('sizes the guide to the field aspect ratio', async () => {
		await openDialog();
		const guide = screen.getByTestId('e-signature-guide');
		const width = parseFloat(guide.style.width);
		const height = parseFloat(guide.style.height);
		expect(width).toBeGreaterThan(0);
		expect(width / height).toBeCloseTo(250 / 58, 2);
	});

	it('confirms the drawn signature and closes', async () => {
		const { onConfirm, onOpenChange } = await openDialog();

		lastPad().empty = false;
		lastPad().emit('endStroke');
		const confirm = screen.getByRole('button', { name: 'Confirm' });
		await waitFor(() => expect(confirm).toBeEnabled());
		await fireEvent.click(confirm);

		expect(onConfirm).toHaveBeenCalledWith('data:image/png;base64,SIGNED');
		expect(onOpenChange).toHaveBeenCalledWith(false);
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
	});

	it('clears the pad and disables Confirm again', async () => {
		await openDialog();
		lastPad().empty = false;
		lastPad().emit('endStroke');
		await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled());

		await fireEvent.click(screen.getByRole('button', { name: 'Clear' }));

		expect(lastPad().cleared).toBeGreaterThan(0);
		expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
	});

	it('cancels with Cancel, Escape, or the close button without confirming', async () => {
		const { onConfirm, onOpenChange, rerender } = await openDialog();

		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(onOpenChange).toHaveBeenLastCalledWith(false);
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

		await rerender({ open: true });
		await fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

		await rerender({ open: true });
		await fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(onConfirm).not.toHaveBeenCalled();
	});

	it('loads an existing signature for editing, so Confirm starts enabled', async () => {
		await openDialog({ initialValue: 'data:image/png;base64,OLD' });

		await waitFor(() => expect(lastPad().loaded.at(-1)?.dataUrl).toBe('data:image/png;base64,OLD'));
		expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
	});

	it('clears the pad and still gets ready when the saved signature cannot be loaded', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		sigMock.failLoad = true;
		const { onConfirm } = await openDialog({ initialValue: 'data:image/png;base64,BROKEN' });

		expect(screen.getByRole('alert')).toHaveTextContent('saved signature could not be loaded');
		expect(lastPad().cleared).toBeGreaterThan(0);
		expect(error).toHaveBeenCalled();
		expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();

		lastPad().empty = false;
		lastPad().emit('endStroke');
		const confirm = screen.getByRole('button', { name: 'Confirm' });
		await waitFor(() => expect(confirm).toBeEnabled());
		await fireEvent.click(confirm);
		expect(onConfirm).toHaveBeenCalledWith('data:image/png;base64,SIGNED');
	});

	it('shows an error when the drawing pad cannot be loaded', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		sigMock.failCreate = true;
		render(SignatureDialog, { open: true, fieldBbox: BBOX, onConfirm: vi.fn() });

		expect(await screen.findByRole('alert')).toHaveTextContent('drawing pad could not be loaded');
		expect(error).toHaveBeenCalled();
		expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
		expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
	});

	it('uses the given title and description, for initials', async () => {
		await openDialog({
			title: 'Add initials',
			description: 'Draw your initials to place them into the selected PDF field.'
		});
		expect(screen.getByRole('dialog', { name: 'Add initials' })).toHaveAccessibleDescription(
			'Draw your initials to place them into the selected PDF field.'
		);
	});
});
