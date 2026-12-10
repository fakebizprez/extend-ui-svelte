// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// The icons, columns, and gallery views of FileSystem: roles, keyboard,
// rename, and windowing, ported from apps/v4/components/extend/file-system.tsx
// (FileSystemIconsView, FileSystemColumnsView, FileSystemGalleryView). The
// list view has its own file.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import FileSystem from './FileSystem.svelte';
import type { FileSystemItem } from './types.js';

vi.mock('../pdf-viewer/PdfViewer.svelte', async () => ({
	default: (await import('./ViewerStubHarness.svelte')).default
}));

const ITEMS: FileSystemItem[] = [
	{ kind: 'folder', path: 'contracts/' },
	{ kind: 'folder', path: 'contracts/2026/' },
	{ kind: 'file', path: 'contracts/2026/lease.pdf', contentType: 'application/pdf', size: 2048 },
	{ kind: 'file', path: 'contracts/nda.pdf', contentType: 'application/pdf', size: 1024 },
	{ kind: 'file', path: 'alpha.txt', size: 10 },
	{ kind: 'file', path: 'beta.txt', size: 20 },
	{ kind: 'file', path: 'gamma.txt', size: 30 },
	{ kind: 'file', path: 'delta.txt', size: 40 }
];

function manyFiles(count: number): FileSystemItem[] {
	return Array.from({ length: count }, (_, at) => ({
		kind: 'file' as const,
		path: `file-${String(at).padStart(4, '0')}.txt`
	}));
}

function visibleName(element: Element): string {
	const clone = element.cloneNode(true) as Element;
	clone.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
	return clone.textContent?.trim() ?? '';
}

function listboxes(): HTMLElement[] {
	return screen.getAllByRole('listbox', { name: 'Files' });
}

function selectedName(listbox: HTMLElement): string | undefined {
	const selected = within(listbox)
		.getAllByRole('option')
		.find((option) => option.getAttribute('aria-selected') === 'true');
	return selected ? (selected.getAttribute('aria-label') ?? visibleName(selected)) : undefined;
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('FileSystem icons view', () => {
	it('is a listbox of tiles with one Tab stop', () => {
		render(FileSystem, { items: ITEMS });

		const [grid] = listboxes();
		const options = within(grid).getAllByRole('option');
		// Sorted by name with folders mixed in, like upstream.
		expect(options.map(visibleName)).toEqual([
			'alpha.txt',
			'beta.txt',
			'contracts',
			'delta.txt',
			'gamma.txt'
		]);
		expect(options.filter((option) => option.tabIndex === 0)).toHaveLength(1);
		expect(options[0]).toHaveAttribute('aria-setsize', '5');
		expect(options[0]).toHaveAttribute('aria-posinset', '1');
	});

	it('moves by row and column with the arrow keys, Home, and End', async () => {
		// 348px fits three 104px tiles per row.
		vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(348);
		render(FileSystem, { items: ITEMS });
		const [grid] = listboxes();

		// Rows: alpha beta contracts / delta gamma.
		const first = within(grid).getByRole('option', { name: 'alpha.txt' });
		await fireEvent.click(first);
		await fireEvent.keyDown(first, { key: 'ArrowDown' });
		expect(selectedName(grid)).toBe('delta.txt');
		expect(document.activeElement).toBe(within(grid).getByRole('option', { name: 'delta.txt' }));
		await fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
		expect(selectedName(grid)).toBe('gamma.txt');
		await fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
		expect(selectedName(grid)).toBe('beta.txt');
		await fireEvent.keyDown(document.activeElement!, { key: 'Home' });
		expect(selectedName(grid)).toBe('alpha.txt');
		await fireEvent.keyDown(document.activeElement!, { key: 'End' });
		expect(selectedName(grid)).toBe('gamma.txt');
	});

	it('types ahead to a matching tile', async () => {
		render(FileSystem, { items: ITEMS });
		const [grid] = listboxes();

		const first = within(grid).getByRole('option', { name: 'contracts' });
		first.focus();
		await fireEvent.keyDown(first, { key: 'g' });
		expect(selectedName(grid)).toBe('gamma.txt');
	});

	it('clears the selection on a background click', async () => {
		const onSelectionChange = vi.fn();
		render(FileSystem, { items: ITEMS, onSelectionChange });
		const [grid] = listboxes();

		await fireEvent.click(within(grid).getByRole('option', { name: 'beta.txt' }));
		await fireEvent.click(grid);
		expect(onSelectionChange).toHaveBeenLastCalledWith(null);
	});

	it('renames a tile with F2 (port addition)', async () => {
		const onRename = vi.fn();
		render(FileSystem, { items: ITEMS, onRename });
		const [grid] = listboxes();

		const tile = within(grid).getByRole('option', { name: 'beta.txt' });
		await fireEvent.click(tile);
		await fireEvent.keyDown(tile, { key: 'F2' });
		const input = screen.getByRole('textbox', { name: 'Rename beta.txt' });
		await fireEvent.input(input, { target: { value: 'bravo.txt' } });
		await fireEvent.keyDown(input, { key: 'Enter' });

		expect(onRename).toHaveBeenCalledWith(expect.objectContaining({ path: 'beta.txt' }), 'bravo.txt');
		expect(within(grid).getByRole('option', { name: 'bravo.txt' })).toBeInTheDocument();
	});

	it('renders only a window of rows for large folders', () => {
		render(FileSystem, { items: manyFiles(3000) });
		const [grid] = listboxes();

		const options = within(grid).getAllByRole('option');
		expect(options.length).toBeLessThan(100);
		expect(options[0]).toHaveAttribute('aria-setsize', '3000');
	});
});

describe('FileSystem columns view', () => {
	it('shows one listbox per folder down to the selection', async () => {
		render(FileSystem, { items: ITEMS, defaultView: 'columns' });

		expect(listboxes()).toHaveLength(1);
		await fireEvent.click(within(listboxes()[0]).getByRole('option', { name: 'contracts' }));
		expect(listboxes()).toHaveLength(2);
		expect(within(listboxes()[1]).getAllByRole('option').map(visibleName)).toEqual([
			'2026',
			'nda.pdf'
		]);
		await fireEvent.click(within(listboxes()[1]).getByRole('option', { name: '2026' }));
		expect(listboxes()).toHaveLength(3);
	});

	it('walks the columns with the arrow keys, like Finder', async () => {
		render(FileSystem, { items: ITEMS, defaultView: 'columns' });

		const contracts = within(listboxes()[0]).getByRole('option', { name: 'contracts' });
		await fireEvent.click(contracts);
		await fireEvent.keyDown(contracts, { key: 'ArrowRight' });
		expect(selectedName(listboxes()[1])).toBe('2026');
		expect(document.activeElement).toBe(within(listboxes()[1]).getByRole('option', { name: '2026' }));

		await fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
		expect(selectedName(listboxes()[1])).toBe('nda.pdf');
		await fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
		expect(selectedName(listboxes()[0])).toBe('contracts');
		await fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
		expect(selectedName(listboxes()[0])).toBe('delta.txt');
		expect(listboxes()).toHaveLength(1);
	});

	it('previews a selected file with its kind, size, and Information', async () => {
		render(FileSystem, { items: ITEMS, defaultView: 'columns' });

		await fireEvent.click(within(listboxes()[0]).getByRole('option', { name: 'contracts' }));
		await fireEvent.click(within(listboxes()[1]).getByRole('option', { name: 'nda.pdf' }));

		expect(screen.getByText(/^PDF.* - 1\.02 KB$/)).toBeInTheDocument();
		expect(screen.getByText('Information')).toBeInTheDocument();
	});

	it('opens a folder with Enter', async () => {
		render(FileSystem, { items: ITEMS, defaultView: 'columns' });

		const contracts = within(listboxes()[0]).getByRole('option', { name: 'contracts' });
		await fireEvent.keyDown(contracts, { key: 'Enter' });
		expect(screen.getByText('contracts', { selector: '.fs-folder-name' })).toBeInTheDocument();
		expect(within(listboxes()[0]).getAllByRole('option').map(visibleName)).toEqual([
			'2026',
			'nda.pdf'
		]);
	});

	it('renders only a window of rows in a large column', () => {
		render(FileSystem, { items: manyFiles(3000), defaultView: 'columns' });

		const options = within(listboxes()[0]).getAllByRole('option');
		expect(options.length).toBeLessThan(100);
		expect(options[0]).toHaveAttribute('aria-setsize', '3000');
	});
});

describe('FileSystem gallery view', () => {
	it('is a horizontal filmstrip with a Details sidebar for the active item', async () => {
		render(FileSystem, { items: ITEMS, defaultView: 'gallery' });

		const [strip] = listboxes();
		expect(strip).toHaveAttribute('aria-orientation', 'horizontal');
		// With no selection the first item is active, like upstream.
		expect(selectedName(strip)).toBe('alpha.txt');
		const details = screen.getByRole('complementary', { name: 'Details' });
		expect(details).toHaveTextContent('alpha.txt');
		await fireEvent.click(within(strip).getByRole('option', { name: 'contracts' }));
		expect(details).toHaveTextContent('contracts');
		expect(details).toHaveTextContent('Folder');
	});

	it('scrubs with Left and Right', async () => {
		render(FileSystem, { items: ITEMS, defaultView: 'gallery' });
		const [strip] = listboxes();

		const first = within(strip).getByRole('option', { name: 'alpha.txt' });
		first.focus();
		await fireEvent.keyDown(first, { key: 'ArrowRight' });
		expect(selectedName(strip)).toBe('beta.txt');
		expect(document.activeElement).toBe(within(strip).getByRole('option', { name: 'beta.txt' }));
		await fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
		expect(selectedName(strip)).toBe('alpha.txt');
		await fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
		expect(selectedName(strip)).toBe('alpha.txt');
	});

	it('opens a folder with Enter or a double-click', async () => {
		render(FileSystem, { items: ITEMS, defaultView: 'gallery' });

		await fireEvent.dblClick(within(listboxes()[0]).getByRole('option', { name: 'contracts' }));
		expect(within(listboxes()[0]).getAllByRole('option').map((option) => option.getAttribute('aria-label'))).toEqual([
			'2026',
			'nda.pdf'
		]);
	});

	it('renames the active item with F2 (port addition)', async () => {
		const onRename = vi.fn();
		render(FileSystem, { items: ITEMS, defaultView: 'gallery', onRename });
		const [strip] = listboxes();

		const alpha = within(strip).getByRole('option', { name: 'alpha.txt' });
		await fireEvent.click(alpha);
		await fireEvent.keyDown(alpha, { key: 'F2' });
		const input = screen.getByRole('textbox', { name: 'Rename alpha.txt' });
		await fireEvent.input(input, { target: { value: 'first.txt' } });
		await fireEvent.keyDown(input, { key: 'Enter' });
		expect(onRename).toHaveBeenCalledWith(expect.objectContaining({ path: 'alpha.txt' }), 'first.txt');
	});

	it('renders only a window of the filmstrip for large folders', () => {
		render(FileSystem, { items: manyFiles(3000), defaultView: 'gallery' });

		const options = within(listboxes()[0]).getAllByRole('option');
		expect(options.length).toBeLessThan(100);
		expect(options[0]).toHaveAttribute('aria-setsize', '3000');
	});
});

describe('FileSystem keep-alive preview pool', () => {
	const PDFS: FileSystemItem[] = ['a', 'b', 'c', 'd', 'e'].map((name) => ({
		kind: 'file',
		path: `${name}.pdf`,
		contentType: 'application/pdf',
		url: `https://files.test/${name}.pdf`
	}));

	/** The viewer shown on the gallery stage once the selection settles. */
	async function stageViewer(name: string): Promise<HTMLElement> {
		let viewer: HTMLElement | null = null;
		await vi.waitFor(() => {
			viewer = document.querySelector<HTMLElement>(
				`.fs-gallery-stage [data-testid="viewer-stub"][data-src="https://files.test/${name}.pdf"]`
			);
			expect(viewer).not.toBeNull();
		});
		return viewer!;
	}

	async function show(name: string): Promise<HTMLElement> {
		await fireEvent.click(within(listboxes()[0]).getByRole('option', { name: `${name}.pdf` }));
		return stageViewer(name);
	}

	it('reuses the mounted viewer when the gallery returns to a recent file', async () => {
		render(FileSystem, { items: PDFS, defaultView: 'gallery' });

		const first = await stageViewer('a');
		await show('b');
		expect(document.querySelectorAll('.fs-gallery-stage [data-testid="viewer-stub"]')).toHaveLength(1);
		expect(await show('a')).toBe(first);
	});

	it('keeps four viewers: the least recently shown one is dropped', async () => {
		render(FileSystem, { items: PDFS, defaultView: 'gallery' });

		const first = await stageViewer('a');
		const second = await show('b');
		await show('c');
		await show('d');
		await show('e');
		expect(first.isConnected).toBe(false);
		expect(await show('b')).toBe(second);
		expect(await show('a')).not.toBe(first);
	});

	it('opens the dialog on the viewer the gallery already mounted', async () => {
		render(FileSystem, { items: PDFS, defaultView: 'gallery' });

		const stage = await stageViewer('a');
		expect(stage).toHaveAttribute('data-toolbar', 'hidden');
		await fireEvent.dblClick(within(listboxes()[0]).getByRole('option', { name: 'a.pdf' }));
		const dialog = await screen.findByRole('dialog', { name: 'a.pdf' });
		expect(within(dialog).getByTestId('viewer-stub')).toBe(stage);
		expect(stage).toHaveAttribute('data-toolbar', 'shown');

		await fireEvent.click(within(dialog).getByRole('button', { name: 'Close preview' }));
		expect(await stageViewer('a')).toBe(stage);
		expect(stage).toHaveAttribute('data-toolbar', 'hidden');
	});
});
