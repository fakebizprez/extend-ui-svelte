// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// The list view (a windowed tree), rendered through FileSystem.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import FileSystem from './FileSystem.svelte';
import type { FileSystemFileItem, FileSystemItem } from './types.js';

const ITEMS: FileSystemItem[] = [
	{ kind: 'folder', path: 'invoices/' },
	{ kind: 'folder', path: 'invoices/2026/' },
	{ kind: 'file', path: 'invoices/2026/jan.pdf', contentType: 'application/pdf' },
	{ kind: 'file', path: 'readme.txt', contentType: 'text/plain', size: 1200 }
];

type Props = Parameters<typeof render<typeof FileSystem>>[1];

function renderList(props: Partial<Exclude<Props, undefined>> & { items?: FileSystemItem[] } = {}) {
	return render(FileSystem, { items: ITEMS, defaultView: 'list', ...props });
}

function treeitem(name: string): HTMLElement {
	return screen.getByRole('treeitem', { name: new RegExp(name) });
}

/** The row's mouse-only disclosure chevron (hidden from assistive tech, like upstream). */
function chevron(name: string): HTMLElement {
	return within(treeitem(name)).getByTestId('file-system-toggle');
}

describe('FileSystem list view', () => {
	it('renders a tree named after the open folder with its entries, folders first', () => {
		renderList({ title: 'Files' });

		const tree = screen.getByRole('tree', { name: 'Files' });
		const rows = within(tree).getAllByRole('treeitem');
		expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual(['invoices', 'readme.txt']);
		expect(screen.queryByRole('treeitem', { name: /jan\.pdf/ })).not.toBeInTheDocument();
	});

	it('shows Name, Date Modified, and Size column headers that sort, like upstream', async () => {
		const items: FileSystemItem[] = [
			{ kind: 'file', path: 'a.txt', size: 10 },
			{ kind: 'file', path: 'b.txt', size: 3000 },
			{ kind: 'file', path: 'c.txt', size: 200 }
		];
		renderList({ items });
		const names = () =>
			screen.getAllByRole('treeitem').map((row) => row.getAttribute('aria-label'));

		await fireEvent.click(screen.getByRole('button', { name: 'Size' }));
		expect(names()).toEqual(['b.txt', 'c.txt', 'a.txt']);
		await fireEvent.click(screen.getByRole('button', { name: 'Size' }));
		expect(names()).toEqual(['a.txt', 'c.txt', 'b.txt']);
		await fireEvent.click(screen.getByRole('button', { name: 'Name' }));
		expect(names()).toEqual(['a.txt', 'b.txt', 'c.txt']);
		expect(screen.getByRole('button', { name: 'Date Modified' })).toBeInTheDocument();
	});

	it('describes each row with its size or item count', () => {
		renderList();

		expect(treeitem('readme.txt')).toHaveAccessibleDescription(/1\.2 KB/);
		expect(treeitem('invoices')).toHaveAccessibleDescription(/1 item/);
	});

	it('expands and collapses a folder, revealing its children', async () => {
		renderList();

		expect(treeitem('invoices')).toHaveAttribute('aria-expanded', 'false');
		await fireEvent.click(chevron('invoices'));
		expect(treeitem('invoices')).toHaveAttribute('aria-expanded', 'true');
		expect(treeitem('2026')).toHaveAttribute('aria-level', '2');

		await fireEvent.click(chevron('invoices'));
		expect(treeitem('invoices')).toHaveAttribute('aria-expanded', 'false');
		expect(screen.queryByRole('treeitem', { name: /2026/ })).not.toBeInTheDocument();
	});

	it('clicking a folder row selects and toggles it', async () => {
		const onSelectionChange = vi.fn();
		renderList({ onSelectionChange });

		await fireEvent.click(treeitem('invoices'));

		expect(onSelectionChange).toHaveBeenCalledWith(
			expect.objectContaining({ kind: 'folder', path: 'invoices/' })
		);
		expect(treeitem('invoices')).toHaveAttribute('aria-selected', 'true');
		expect(treeitem('invoices')).toHaveAttribute('aria-expanded', 'true');
	});

	it('opens defaultPath as the current folder, like upstream', () => {
		renderList({ defaultPath: 'invoices/2026/' });

		expect(screen.getByRole('tree', { name: '2026' })).toBeInTheDocument();
		expect(treeitem('jan.pdf')).toHaveAttribute('aria-level', '1');
		expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
	});

	it('moves focus and selection with ArrowDown, ArrowUp, Home, and End, like upstream', async () => {
		const onSelectionChange = vi.fn();
		renderList({ onSelectionChange });

		const first = treeitem('invoices');
		first.focus();
		await fireEvent.keyDown(first, { key: 'ArrowDown' });
		expect(document.activeElement).toBe(treeitem('readme.txt'));
		expect(onSelectionChange).toHaveBeenLastCalledWith(
			expect.objectContaining({ path: 'readme.txt' })
		);

		await fireEvent.keyDown(treeitem('readme.txt'), { key: 'ArrowUp' });
		expect(document.activeElement).toBe(treeitem('invoices'));
		await fireEvent.keyDown(treeitem('invoices'), { key: 'End' });
		expect(document.activeElement).toBe(treeitem('readme.txt'));
		await fireEvent.keyDown(treeitem('readme.txt'), { key: 'Home' });
		expect(document.activeElement).toBe(treeitem('invoices'));
	});

	it('expands and collapses with ArrowRight and ArrowLeft', async () => {
		renderList();

		const folder = treeitem('invoices');
		folder.focus();
		await fireEvent.keyDown(folder, { key: 'ArrowRight' });
		expect(treeitem('invoices')).toHaveAttribute('aria-expanded', 'true');

		await fireEvent.keyDown(treeitem('invoices'), { key: 'ArrowRight' });
		expect(document.activeElement).toBe(treeitem('2026'));

		await fireEvent.keyDown(treeitem('2026'), { key: 'ArrowLeft' });
		expect(document.activeElement).toBe(treeitem('invoices'));

		await fireEvent.keyDown(treeitem('invoices'), { key: 'ArrowLeft' });
		expect(treeitem('invoices')).toHaveAttribute('aria-expanded', 'false');
	});

	it('Enter on a folder navigates into it, like upstream', async () => {
		const onFileOpen = vi.fn();
		renderList({ onFileOpen });

		await fireEvent.keyDown(treeitem('invoices'), { key: 'Enter' });

		expect(screen.getByRole('tree', { name: 'invoices' })).toBeInTheDocument();
		expect(treeitem('2026')).toHaveAttribute('aria-level', '1');
		expect(onFileOpen).not.toHaveBeenCalled();
		expect(screen.getByRole('button', { name: 'Back' })).toBeEnabled();
	});

	it('double-clicking a file calls onFileOpen with its url', async () => {
		const onFileOpen = vi.fn();
		const items: FileSystemItem[] = [
			{ kind: 'file', path: 'contract.pdf', url: 'https://cdn.example.com/contract.pdf' }
		];
		renderList({ items, onFileOpen });

		await fireEvent.dblClick(treeitem('contract.pdf'));

		await vi.waitFor(() => expect(onFileOpen).toHaveBeenCalledTimes(1));
		const [file, url] = onFileOpen.mock.calls[0] as [FileSystemFileItem, string | null];
		expect(file.path).toBe('contract.pdf');
		expect(url).toBe('https://cdn.example.com/contract.pdf');
	});

	it('resolves a missing file url through getFileUrl before onFileOpen', async () => {
		const onFileOpen = vi.fn();
		const getFileUrl = vi.fn(async (file: FileSystemFileItem) => `https://signed/${file.path}`);
		renderList({ defaultPath: 'invoices/2026/', onFileOpen, getFileUrl });

		await fireEvent.keyDown(treeitem('jan.pdf'), { key: 'Enter' });

		await vi.waitFor(() =>
			expect(onFileOpen).toHaveBeenCalledWith(
				expect.objectContaining({ path: 'invoices/2026/jan.pdf' }),
				'https://signed/invoices/2026/jan.pdf'
			)
		);
	});

	it('renames inline: F2 opens the editor, Enter commits and emits onRename', async () => {
		const onRename = vi.fn();
		renderList({ onRename });

		const row = treeitem('readme.txt');
		row.focus();
		await fireEvent.keyDown(row, { key: 'F2' });

		const input = screen.getByRole('textbox', { name: 'Rename readme.txt' });
		expect(input).toHaveValue('readme.txt');
		await fireEvent.input(input, { target: { value: 'notes.txt' } });
		await fireEvent.keyDown(input, { key: 'Enter' });

		expect(onRename).toHaveBeenCalledWith(
			expect.objectContaining({ kind: 'file', path: 'readme.txt' }),
			'notes.txt'
		);
		expect(treeitem('notes.txt')).toBeInTheDocument();
		expect(screen.queryByRole('textbox', { name: /Rename/ })).not.toBeInTheDocument();
	});

	it('cancels a rename with Escape without emitting onRename', async () => {
		const onRename = vi.fn();
		renderList({ onRename });

		const row = treeitem('readme.txt');
		row.focus();
		await fireEvent.keyDown(row, { key: 'F2' });
		const input = screen.getByRole('textbox', { name: 'Rename readme.txt' });
		await fireEvent.input(input, { target: { value: 'notes.txt' } });
		await fireEvent.keyDown(input, { key: 'Escape' });

		expect(onRename).not.toHaveBeenCalled();
		expect(treeitem('readme.txt')).toBeInTheDocument();
	});

	it('does not offer rename when renamable is false', async () => {
		renderList({ renamable: false });

		const row = treeitem('readme.txt');
		row.focus();
		await fireEvent.keyDown(row, { key: 'F2' });

		expect(screen.queryByRole('textbox', { name: /Rename/ })).not.toBeInTheDocument();
	});

	it('reports a selection only when it changes, like upstream', async () => {
		const onSelectionChange = vi.fn();
		renderList({ onSelectionChange });

		await fireEvent.click(treeitem('readme.txt'));
		await fireEvent.click(treeitem('readme.txt'));

		expect(onSelectionChange).toHaveBeenCalledTimes(1);
	});

	it('keeps the selection quietly when the selected entry leaves the items', async () => {
		const onSelectionChange = vi.fn();
		const { rerender } = renderList({ onSelectionChange });

		await fireEvent.click(treeitem('readme.txt'));
		await rerender({ items: ITEMS.filter((item) => item.path !== 'readme.txt') });

		expect(onSelectionChange).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole('treeitem', { selected: true })).not.toBeInTheDocument();

		await rerender({ items: ITEMS });
		expect(screen.getByRole('treeitem', { selected: true })).toHaveAccessibleName('readme.txt');
	});

	it('keeps a parent-set selection while items are still loading', async () => {
		const onSelectionChange = vi.fn();
		const { rerender } = renderList({ items: [], selectedPath: 'readme.txt', onSelectionChange });

		await rerender({ items: ITEMS, selectedPath: 'readme.txt' });

		expect(onSelectionChange).not.toHaveBeenCalled();
		expect(screen.getByRole('treeitem', { selected: true })).toHaveAccessibleName('readme.txt');
	});

	it('type-ahead focuses the next visible entry by name prefix, like upstream', async () => {
		vi.useFakeTimers();
		try {
			const items: FileSystemItem[] = [
				{ kind: 'folder', path: 'reports/' },
				{ kind: 'file', path: 'readme.txt' },
				{ kind: 'file', path: 'receipt.pdf' },
				{ kind: 'file', path: 'zeta.csv' }
			];
			renderList({ items });
			const start = treeitem('zeta.csv');
			start.focus();

			await fireEvent.keyDown(start, { key: 'r' });
			expect(document.activeElement).toBe(treeitem('reports'));
			await fireEvent.keyDown(document.activeElement!, { key: 'e' });
			expect(document.activeElement).toBe(treeitem('reports'));
			await fireEvent.keyDown(document.activeElement!, { key: 'a' });
			expect(document.activeElement).toBe(treeitem('readme.txt'));

			vi.advanceTimersByTime(800);
			await fireEvent.keyDown(document.activeElement!, { key: 'r' });
			expect(document.activeElement).toBe(treeitem('receipt.pdf'));
		} finally {
			vi.useRealTimers();
		}
	});

	it('moves the Tab stop to the collapsed ancestor of the focused row', async () => {
		renderList();

		await fireEvent.click(chevron('invoices'));
		const folder = treeitem('2026');
		folder.focus();
		await fireEvent.focus(folder);
		await fireEvent.click(chevron('invoices'));

		const stops = screen.getAllByRole('treeitem').filter((row) => row.tabIndex === 0);
		expect(stops).toEqual([treeitem('invoices')]);
	});

	it('keeps the disclosure chevrons out of the Tab order and the accessibility tree', async () => {
		renderList();
		await fireEvent.click(chevron('invoices'));

		const tree = screen.getByRole('tree');
		expect(within(tree).queryAllByRole('button')).toHaveLength(0);
		const chevrons = within(tree).getAllByTestId('file-system-toggle');
		expect(chevrons.length).toBeGreaterThan(1);
		for (const toggle of chevrons) {
			expect(toggle).toHaveAttribute('aria-hidden', 'true');
			expect(toggle.tabIndex).toBe(-1);
		}
	});

	it('names rows by their name only; aria-expanded carries the state', async () => {
		renderList();
		await fireEvent.click(chevron('invoices'));

		expect(screen.getByRole('treeitem', { name: 'invoices' })).toHaveAttribute(
			'aria-expanded',
			'true'
		);
		expect(screen.getByRole('treeitem', { name: '2026' })).toHaveAttribute(
			'aria-expanded',
			'false'
		);
		expect(screen.getByRole('treeitem', { name: 'readme.txt' })).not.toHaveAttribute(
			'aria-expanded'
		);
	});

	it('opens every folder on the way to a search match and highlights the match', async () => {
		renderList();

		await fireEvent.input(screen.getByRole('searchbox', { name: 'Search files' }), {
			target: { value: 'jan' }
		});

		expect(treeitem('invoices')).toHaveAttribute('aria-expanded', 'true');
		expect(treeitem('2026')).toHaveAttribute('aria-expanded', 'true');
		const match = treeitem('jan.pdf');
		expect(match.querySelector('mark')).toHaveTextContent('jan');
		expect(screen.queryByRole('treeitem', { name: 'readme.txt' })).not.toBeInTheDocument();
	});

	it('windows large folders instead of rendering every row', () => {
		const items: FileSystemItem[] = Array.from({ length: 2000 }, (_, at) => ({
			kind: 'file',
			path: `file-${String(at).padStart(4, '0')}.txt`
		}));
		renderList({ items });

		const rows = screen.getAllByRole('treeitem');
		expect(rows.length).toBeLessThan(100);
		expect(rows[0]).toHaveAttribute('aria-setsize', '2000');
		expect(rows[0]).toHaveAttribute('aria-posinset', '1');
	});
});
