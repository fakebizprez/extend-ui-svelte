// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// FileSystem root: toolbar, navigation, views, search, sort, status bar,
// lazy folders, and the public contract. Per-view behavior lives in the
// FileSystem*View tests; filters and the viewer have their own files.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import FileSystem from './FileSystem.svelte';
import { FileSystem as FileSystemExport } from './index.js';
import type { FileSystemItem, FileSystemLoadChildrenArgs } from './types.js';

const ITEMS: FileSystemItem[] = [
	{ kind: 'folder', path: 'invoices/' },
	{ kind: 'folder', path: 'invoices/2026/' },
	{ kind: 'file', path: 'invoices/2026/jan.pdf', contentType: 'application/pdf', size: 52000 },
	{ kind: 'file', path: 'invoices/2026/feb.pdf', contentType: 'application/pdf', size: 1000 },
	{ kind: 'file', path: 'readme.txt', contentType: 'text/plain', size: 300 }
];

function files(): HTMLElement {
	return screen.getByRole('listbox', { name: 'Files' });
}

/** Text a screen reader hears: drops aria-hidden thumbnails and badges. */
function visibleName(element: Element): string {
	const clone = element.cloneNode(true) as Element;
	clone.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
	return clone.textContent?.trim() ?? '';
}

function optionNames(): string[] {
	return within(files())
		.getAllByRole('option')
		.map(visibleName);
}

function status(): HTMLElement {
	return screen.getByText(/\d+ (items?|results?)/).parentElement!;
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('FileSystem', () => {
	it('opens in the icons view with the title as the folder name, like upstream', () => {
		render(FileSystem, { items: ITEMS, title: 'Sample files' });

		expect(screen.getByText('Sample files')).toBeInTheDocument();
		expect(optionNames()).toEqual(['invoices', 'readme.txt']);
		expect(screen.getByRole('tab', { name: 'Grid view' })).toHaveAttribute('aria-selected', 'true');
	});

	it('switches views with the view tabs and reports onViewChange', async () => {
		const onViewChange = vi.fn();
		render(FileSystem, { items: ITEMS, onViewChange });

		for (const [tab, view] of [
			['List view', 'list'],
			['Columns view', 'columns'],
			['Gallery view', 'gallery'],
			['Grid view', 'icons']
		] as const) {
			await fireEvent.click(screen.getByRole('tab', { name: tab }));
			expect(onViewChange).toHaveBeenLastCalledWith(view);
			expect(screen.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
		}
		await fireEvent.click(screen.getByRole('tab', { name: 'List view' }));
		expect(screen.getByRole('tree')).toBeInTheDocument();
	});

	it('moves between view tabs with the arrow keys', async () => {
		render(FileSystem, { items: ITEMS });

		await fireEvent.keyDown(screen.getByRole('tab', { name: 'Grid view' }), { key: 'ArrowRight' });
		expect(screen.getByRole('tab', { name: 'List view' })).toHaveAttribute('aria-selected', 'true');
		expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'List view' }));
		await fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
		expect(screen.getByRole('tab', { name: 'Grid view' })).toHaveAttribute('aria-selected', 'true');
	});

	it('follows a controlled view prop', async () => {
		const onViewChange = vi.fn();
		const { rerender } = render(FileSystem, { items: ITEMS, view: 'list', onViewChange });

		expect(screen.getByRole('tree')).toBeInTheDocument();
		await fireEvent.click(screen.getByRole('tab', { name: 'Columns view' }));
		expect(onViewChange).toHaveBeenCalledWith('columns');
		expect(screen.getByRole('tree')).toBeInTheDocument();

		await rerender({ view: 'columns' });
		expect(screen.queryByRole('tree')).not.toBeInTheDocument();
	});

	it('navigates into folders and back and forward, like upstream', async () => {
		render(FileSystem, { items: ITEMS, title: 'Files' });

		const back = screen.getByRole('button', { name: 'Back' });
		const forward = screen.getByRole('button', { name: 'Forward' });
		expect(back).toBeDisabled();
		expect(forward).toBeDisabled();

		await fireEvent.dblClick(within(files()).getByRole('option', { name: 'invoices' }));
		expect(optionNames()).toEqual(['2026']);
		expect(screen.getByText('invoices', { selector: '.fs-folder-name' })).toBeInTheDocument();
		expect(back).toBeEnabled();

		await fireEvent.click(back);
		expect(optionNames()).toEqual(['invoices', 'readme.txt']);
		expect(forward).toBeEnabled();

		await fireEvent.click(forward);
		expect(optionNames()).toEqual(['2026']);
	});

	it('shows the item count and selection in the status bar', async () => {
		render(FileSystem, { items: ITEMS });

		expect(status()).toHaveTextContent('2 items');
		expect(status()).toHaveAttribute('aria-live', 'polite');
		await fireEvent.click(within(files()).getByRole('option', { name: 'readme.txt' }));
		expect(status()).toHaveTextContent('2 items · “readme.txt” selected');
	});

	it('searches below the open folder and reports results', async () => {
		render(FileSystem, { items: ITEMS });

		const search = screen.getByRole('searchbox', { name: 'Search files' });
		expect(search).toHaveAttribute('placeholder', 'Search');
		await fireEvent.input(search, { target: { value: 'readme' } });
		expect(optionNames()).toEqual(['readme.txt']);
		expect(status()).toHaveTextContent('1 result');

		await fireEvent.input(search, { target: { value: 'zzz' } });
		expect(screen.getByText('No results for “zzz”')).toBeInTheDocument();
		expect(status()).toHaveTextContent('0 results');

		await fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
		expect(search).toHaveValue('');
		expect(optionNames()).toEqual(['invoices', 'readme.txt']);
	});

	it('keeps folders that lead to a match while searching', async () => {
		render(FileSystem, { items: ITEMS });

		await fireEvent.input(screen.getByRole('searchbox', { name: 'Search files' }), {
			target: { value: 'jan' }
		});
		expect(optionNames()).toEqual(['invoices']);
	});

	it('Escape clears the query, then leaves the field', async () => {
		render(FileSystem, { items: ITEMS });

		const search = screen.getByRole('searchbox', { name: 'Search files' });
		search.focus();
		await fireEvent.input(search, { target: { value: 'read' } });
		await fireEvent.keyDown(search, { key: 'Escape' });
		expect(search).toHaveValue('');
		await fireEvent.keyDown(search, { key: 'Escape' });
		expect(document.activeElement).not.toBe(search);
	});

	it('drops a selection the search hides, and navigation clears the search', async () => {
		const onSelectionChange = vi.fn();
		render(FileSystem, { items: ITEMS, onSelectionChange });

		await fireEvent.click(within(files()).getByRole('option', { name: 'readme.txt' }));
		const search = screen.getByRole('searchbox', { name: 'Search files' });
		await fireEvent.input(search, { target: { value: 'inv' } });
		expect(onSelectionChange).toHaveBeenLastCalledWith(null);

		await fireEvent.dblClick(within(files()).getByRole('option', { name: 'invoices' }));
		expect(search).toHaveValue('');
	});

	it('focuses the search with Cmd+F or Ctrl+F inside the component', async () => {
		render(FileSystem, { items: ITEMS });

		const option = within(files()).getByRole('option', { name: 'readme.txt' });
		option.focus();
		await fireEvent.keyDown(option, { key: 'f', ctrlKey: true });
		expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search files' }));
	});

	it('sorts with the "Sort by" select, like upstream', async () => {
		const items: FileSystemItem[] = [
			{ kind: 'file', path: 'a.txt', size: 10 },
			{ kind: 'file', path: 'b.txt', size: 3000 },
			{ kind: 'folder', path: 'c/' }
		];
		render(FileSystem, { items });

		const trigger = screen.getByRole('combobox', { name: 'Sort by' });
		expect(trigger).toHaveTextContent('Name');
		await fireEvent.click(trigger);
		const listbox = screen.getByRole('listbox', { name: 'Sort by' });
		expect(within(listbox).getAllByRole('option').map((option) => option.textContent?.trim())).toEqual([
			'Name',
			'Kind',
			'Date created',
			'Date modified',
			'Size'
		]);
		await fireEvent.click(within(listbox).getByRole('option', { name: 'Size' }));

		expect(screen.queryByRole('listbox', { name: 'Sort by' })).not.toBeInTheDocument();
		expect(trigger).toHaveTextContent('Size');
		expect(optionNames()).toEqual(['b.txt', 'a.txt', 'c']);
	});

	it('picks a sort option with the keyboard', async () => {
		render(FileSystem, { items: ITEMS });

		const trigger = screen.getByRole('combobox', { name: 'Sort by' });
		await fireEvent.keyDown(trigger, { key: 'ArrowDown' });
		const listbox = screen.getByRole('listbox', { name: 'Sort by' });
		await vi.waitFor(() =>
			expect(document.activeElement).toBe(within(listbox).getByRole('option', { name: 'Name' }))
		);
		await fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
		expect(document.activeElement).toBe(within(listbox).getByRole('option', { name: 'Kind' }));
		await fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
		expect(trigger).toHaveTextContent('Kind');
		expect(document.activeElement).toBe(trigger);
	});

	it('shows an empty state for an empty folder', () => {
		render(FileSystem, { items: [] });

		expect(screen.getByText('This folder is empty')).toBeInTheDocument();
		expect(status()).toHaveTextContent('0 items');
	});

	it('loads lazy folders page by page through loadChildren, like upstream', async () => {
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => (release = resolve));
		const loadChildren = vi.fn(async ({ cursor, path }: FileSystemLoadChildrenArgs) => {
			await gate;
			return cursor
				? { items: [{ kind: 'file' as const, path: `${path}b.txt` }] }
				: { items: [{ kind: 'file' as const, path: `${path}a.txt` }], nextCursor: 'page-2' };
		});
		render(FileSystem, {
			items: [{ kind: 'folder', path: 'remote/', hasChildren: true }],
			loadChildren
		});

		await fireEvent.dblClick(within(files()).getByRole('option', { name: 'remote' }));
		expect(screen.getByText('Loading…')).toBeInTheDocument();
		release();

		await vi.waitFor(() => expect(optionNames()).toEqual(['a.txt', 'b.txt']));
		expect(loadChildren).toHaveBeenCalledWith({ cursor: null, path: 'remote/' });
		expect(loadChildren).toHaveBeenCalledWith({ cursor: 'page-2', path: 'remote/' });
	});

	it('shows a retry when a later page of a lazy folder fails, and resumes from that page', async () => {
		let failPage2 = true;
		const loadChildren = vi.fn(async ({ cursor, path }: FileSystemLoadChildrenArgs) => {
			if (!cursor) return { items: [{ kind: 'file' as const, path: `${path}a.txt` }], nextCursor: 'page-2' };
			if (failPage2) throw new Error('network');
			return { items: [{ kind: 'file' as const, path: `${path}b.txt` }] };
		});
		render(FileSystem, {
			items: [{ kind: 'folder', path: 'remote/', hasChildren: true }],
			loadChildren
		});

		await fireEvent.dblClick(within(files()).getByRole('option', { name: 'remote' }));
		const alert = await screen.findByRole('alert');
		expect(alert).toHaveTextContent(/could not be loaded/i);
		expect(optionNames()).toEqual(['a.txt']);

		failPage2 = false;
		await fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
		await vi.waitFor(() => expect(optionNames()).toEqual(['a.txt', 'b.txt']));
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		expect(loadChildren).toHaveBeenLastCalledWith({ cursor: 'page-2', path: 'remote/' });
		expect(loadChildren).toHaveBeenCalledTimes(3);
	});

	it('retries an incomplete lazy folder when it is opened again', async () => {
		let fail = true;
		const loadChildren = vi.fn(async ({ cursor, path }: FileSystemLoadChildrenArgs) => {
			if (!cursor) return { items: [{ kind: 'file' as const, path: `${path}a.txt` }], nextCursor: 'page-2' };
			if (fail) throw new Error('network');
			return { items: [{ kind: 'file' as const, path: `${path}b.txt` }] };
		});
		render(FileSystem, {
			items: [{ kind: 'folder', path: 'remote/', hasChildren: true }],
			loadChildren
		});

		await fireEvent.dblClick(within(files()).getByRole('option', { name: 'remote' }));
		await screen.findByRole('alert');
		await fireEvent.click(screen.getByRole('button', { name: 'Back' }));
		fail = false;
		await fireEvent.dblClick(within(files()).getByRole('option', { name: 'remote' }));
		await vi.waitFor(() => expect(optionNames()).toEqual(['a.txt', 'b.txt']));
	});

	it('ignores a file URL that resolves after a newer open or after navigation', async () => {
		const pending = new Map<string, (url: string) => void>();
		const getFileUrl = vi.fn(
			(file: { path: string }) =>
				new Promise<string>((resolve) => pending.set(file.path, resolve))
		);
		const onFileOpen = vi.fn();
		render(FileSystem, {
			items: [
				{ kind: 'folder', path: 'docs/' },
				{ kind: 'file', path: 'slow.pdf' },
				{ kind: 'file', path: 'fast.pdf' },
				{ kind: 'file', path: 'third.pdf' }
			],
			getFileUrl,
			onFileOpen
		});

		await fireEvent.dblClick(within(files()).getByRole('option', { name: 'slow.pdf' }));
		await fireEvent.dblClick(within(files()).getByRole('option', { name: 'fast.pdf' }));
		pending.get('fast.pdf')!('/signed/fast.pdf');
		await vi.waitFor(() => expect(onFileOpen).toHaveBeenCalledTimes(1));
		pending.get('slow.pdf')!('/signed/slow.pdf');
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(onFileOpen).toHaveBeenCalledTimes(1);
		expect(onFileOpen.mock.calls[0][1]).toBe('/signed/fast.pdf');

		// A third file opens, then the user navigates away before it resolves.
		pending.clear();
		getFileUrl.mockClear();
		await fireEvent.dblClick(within(files()).getByRole('option', { name: 'docs' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Back' }));
		await fireEvent.dblClick(within(files()).getByRole('option', { name: 'third.pdf' }));
		await fireEvent.dblClick(within(files()).getByRole('option', { name: 'docs' }));
		pending.get('third.pdf')!('/signed/third.pdf');
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(onFileOpen).toHaveBeenCalledTimes(1);
	});

	it('collapses the toolbar below 560px: a View select and a Search button', async () => {
		vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500);
		render(FileSystem, { items: ITEMS });

		expect(screen.queryByRole('tab', { name: 'Grid view' })).not.toBeInTheDocument();
		const viewSelect = screen.getByRole('combobox', { name: 'View' });
		await fireEvent.click(viewSelect);
		await fireEvent.click(screen.getByRole('option', { name: 'List' }));
		expect(screen.getByRole('tree')).toBeInTheDocument();

		expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
		await fireEvent.click(screen.getByRole('button', { name: 'Search' }));
		await vi.waitFor(() =>
			expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search files' }))
		);
	});

	it('dark-mode contract: isDark sets the dark class and renders no theme toggle', () => {
		const onIsDarkChange = vi.fn();
		render(FileSystem, { items: ITEMS, isDark: true, onIsDarkChange });

		expect(screen.getByTestId('file-system')).toHaveClass('dark');
		expect(screen.queryByRole('button', { name: /dark mode/i })).not.toBeInTheDocument();
		expect(onIsDarkChange).not.toHaveBeenCalled();
	});

	it('accepts class alongside the upstream className on the root', () => {
		render(FileSystem, { items: ITEMS, class: 'from-class', className: 'from-class-name' });

		expect(screen.getByTestId('file-system')).toHaveClass(
			'file-system',
			'from-class',
			'from-class-name'
		);
	});

	it('is exported under the upstream name FileSystem', () => {
		expect(FileSystemExport).toBe(FileSystem);
	});
});

describe('file-system docs', () => {
	it('lists every port-only export under Differences from upstream', async () => {
		const exports = Object.keys(await import('./index.js'));
		const page = (await import('../../../routes/file-system/+page.svelte?raw')).default as string;
		const differences = page.slice(page.indexOf('Differences from upstream'));
		const upstream = new Set(['default', 'FileSystem']);
		const missing = exports.filter(
			(name) => !upstream.has(name) && !differences.includes(`<code>${name}</code>`)
		);
		expect(missing).toEqual([]);
	});
});
