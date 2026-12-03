// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import { fireEvent, render, screen } from '@testing-library/svelte';
import PdfBlockResizableShell from './PdfBlockResizableShell.svelte';

const left = createRawSnippet(() => ({ render: () => '<p>Left content</p>' }));
const right = createRawSnippet(() => ({ render: () => '<p>Right content</p>' }));

function separator(): HTMLElement {
	return screen.getByRole('separator');
}

// This jsdom has no localStorage: give each test an empty one.
beforeEach(() => {
	const items = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => items.set(key, value)
	});
});

describe('PdfBlockResizableShell', () => {
	it('renders both panels beside a separator at upstream default sizes', () => {
		render(PdfBlockResizableShell, { autoSaveId: 'test-shell', left, right });

		expect(screen.getByText('Left content')).toBeInTheDocument();
		expect(screen.getByText('Right content')).toBeInTheDocument();
		expect(separator()).toHaveAttribute('aria-orientation', 'vertical');
		expect(separator()).toHaveAttribute('aria-valuenow', '34');
		expect(separator()).toHaveAttribute('aria-valuemin', '24');
		expect(separator()).toHaveAttribute('aria-valuemax', '52');
		expect(screen.getByTestId('pdf-block-resizable-shell')).toHaveStyle({ height: '680px' });
	});

	it('resizes with the keyboard within the limits and saves the layout', async () => {
		render(PdfBlockResizableShell, { autoSaveId: 'test-shell', left, right });

		await fireEvent.keyDown(separator(), { key: 'ArrowLeft' });
		expect(separator()).toHaveAttribute('aria-valuenow', '36');
		await fireEvent.keyDown(separator(), { key: 'End' });
		expect(separator()).toHaveAttribute('aria-valuenow', '52');
		await fireEvent.keyDown(separator(), { key: 'ArrowLeft' });
		expect(separator()).toHaveAttribute('aria-valuenow', '52');
		await fireEvent.keyDown(separator(), { key: 'Home' });
		expect(separator()).toHaveAttribute('aria-valuenow', '24');
		expect(localStorage.getItem('test-shell-horizontal')).toBe('24');
	});

	it('restores a saved layout', () => {
		localStorage.setItem('test-shell-horizontal', '45');
		render(PdfBlockResizableShell, { autoSaveId: 'test-shell', left, right });
		expect(separator()).toHaveAttribute('aria-valuenow', '45');
	});

	it('resizes by dragging the separator', async () => {
		render(PdfBlockResizableShell, { autoSaveId: 'test-shell', left, right });
		const shell = screen.getByTestId('pdf-block-resizable-shell');
		shell.getBoundingClientRect = () =>
			({ left: 0, top: 0, right: 1000, bottom: 680, width: 1000, height: 680 }) as DOMRect;

		await fireEvent.pointerDown(separator(), { button: 0, pointerId: 1, clientX: 660 });
		await fireEvent.pointerMove(separator(), { pointerId: 1, clientX: 600 });
		await fireEvent.pointerUp(separator(), { pointerId: 1, clientX: 600 });
		expect(separator()).toHaveAttribute('aria-valuenow', '40');
		await fireEvent.pointerMove(separator(), { pointerId: 1, clientX: 100 });
		expect(separator()).toHaveAttribute('aria-valuenow', '40');
	});

	it('stacks vertically with upstream vertical sizes', async () => {
		render(PdfBlockResizableShell, {
			autoSaveId: 'test-shell',
			initialOrientation: 'vertical',
			heightClassName: 'h-tall',
			left,
			right
		});

		const shell = screen.getByTestId('pdf-block-resizable-shell');
		expect(shell).toHaveClass('h-tall');
		expect(shell.style.height).toBe('');
		expect(separator()).toHaveAttribute('aria-orientation', 'horizontal');
		expect(separator()).toHaveAttribute('aria-valuenow', '38');
		expect(separator()).toHaveAttribute('aria-valuemax', '66');
		await fireEvent.keyDown(separator(), { key: 'ArrowUp' });
		expect(separator()).toHaveAttribute('aria-valuenow', '40');
		expect(localStorage.getItem('test-shell-vertical')).toBe('40');
	});
});
