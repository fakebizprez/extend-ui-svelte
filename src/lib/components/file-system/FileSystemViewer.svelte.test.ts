// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// The built-in viewer dialog: FileSystem opens files in the port's own
// viewers (lazily imported), images as <img>, and text as plain text.
// The heavy viewers are replaced by ViewerStubHarness so jsdom never loads
// PDF.js, SheetJS, or docx-preview.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import FileSystem from './FileSystem.svelte';
import FileSystemViewer from './FileSystemViewer.svelte';
import type { FileSystemItem } from './types.js';

vi.mock('../pdf-viewer/PdfViewer.svelte', async () => ({
	default: (await import('./ViewerStubHarness.svelte')).default
}));
vi.mock('../docx-viewer/DocxViewer.svelte', async () => ({
	default: (await import('./ViewerStubHarness.svelte')).default
}));
vi.mock('../xlsx-viewer/XlsxViewer.svelte', async () => ({
	default: (await import('./ViewerStubHarness.svelte')).default
}));
vi.mock('../pptx-viewer/PptxViewer.svelte', async () => ({
	default: (await import('./ViewerStubHarness.svelte')).default
}));
vi.mock('../csv-tsv-viewer/CsvTsvViewer.svelte', async () => ({
	default: (await import('./ViewerStubHarness.svelte')).default
}));

const ITEMS: FileSystemItem[] = [
	{ kind: 'file', path: 'report.pdf', url: '/files/report.pdf' },
	{ kind: 'file', path: 'memo.docx', url: '/files/memo.docx' },
	{ kind: 'file', path: 'budget.xlsx', url: '/files/budget.xlsx' },
	{ kind: 'file', path: 'deck.pptx', url: '/files/deck.pptx' },
	{ kind: 'file', path: 'photo.png', url: '/files/photo.png' },
	{ kind: 'file', path: 'notes.txt', url: '/files/notes.txt' },
	{ kind: 'file', path: 'rows.csv', url: '/files/rows.csv' },
	{ kind: 'file', path: 'archive.zip', url: '/files/archive.zip' },
	{ kind: 'file', path: 'signed.pdf' }
];

function tile(name: string): HTMLElement {
	return within(screen.getByRole('listbox', { name: 'Files' })).getByRole('option', { name });
}

function mockFetch(body: string): void {
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response(body, { status: 200 }))
	);
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('FileSystem built-in viewer', () => {
	it('opens a PDF in PdfViewer inside a dialog with Close preview in its toolbar', async () => {
		render(FileSystem, { items: ITEMS });

		await fireEvent.dblClick(tile('report.pdf'));
		const dialog = await screen.findByRole('dialog', { name: 'report.pdf' });
		expect(dialog).toHaveAttribute('aria-modal', 'true');
		const stub = await within(dialog).findByTestId('viewer-stub');
		expect(stub).toHaveAttribute('data-src', '/files/report.pdf');
		expect(stub).toHaveAttribute('data-toolbar', 'shown');
		expect(stub).toHaveTextContent('report.pdf');

		await fireEvent.click(within(stub).getByRole('button', { name: 'Close preview' }));
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it.each([
		['memo.docx', 'docx'],
		['budget.xlsx', 'xlsx'],
		['deck.pptx', 'pptx']
	])('opens %s in the %s viewer', async (name, kind) => {
		render(FileSystem, { items: ITEMS });

		await fireEvent.keyDown(tile(name), { key: 'Enter' });
		const dialog = await screen.findByRole('dialog', { name });
		expect(dialog).toHaveClass(`fs-viewer-dialog-${kind}`);
		expect(await within(dialog).findByTestId('viewer-stub')).toHaveAttribute(
			'data-src',
			`/files/${name}`
		);
		expect(within(dialog).getByRole('button', { name: 'Close preview' })).toBeInTheDocument();
	});

	it('shows an image as <img> and closes with Escape', async () => {
		render(FileSystem, { items: ITEMS });

		await fireEvent.dblClick(tile('photo.png'));
		const dialog = await screen.findByRole('dialog', { name: 'photo.png' });
		expect(within(dialog).getByRole('img', { name: 'photo.png' })).toHaveAttribute(
			'src',
			'/files/photo.png'
		);
		await fireEvent.keyDown(dialog, { key: 'Escape' });
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('shows text files as plain text (port addition)', async () => {
		mockFetch('hello from notes');
		render(FileSystem, { items: ITEMS });

		await fireEvent.dblClick(tile('notes.txt'));
		const dialog = await screen.findByRole('dialog', { name: 'notes.txt' });
		expect(await within(dialog).findByText('hello from notes')).toBeInTheDocument();
		expect(fetch).toHaveBeenCalledWith('/files/notes.txt');
	});

	it('passes fetched CSV text to CsvTsvViewer (port addition)', async () => {
		mockFetch('a,b\n1,2');
		render(FileSystem, { items: ITEMS });

		await fireEvent.dblClick(tile('rows.csv'));
		const dialog = await screen.findByRole('dialog', { name: 'rows.csv' });
		const stub = await within(dialog).findByTestId('viewer-stub');
		expect(stub.querySelector('pre')?.textContent).toBe('a,b\n1,2');
	});

	it('reports a failed text load', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('', { status: 404 }))
		);
		render(FileSystem, { items: ITEMS });

		await fireEvent.dblClick(tile('notes.txt'));
		expect(await screen.findByRole('alert')).toHaveTextContent('Could not load notes.txt');
	});

	it('recovers from a failed text load when the viewer gets a new URL', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) =>
				url === '/bad.txt' ? new Response('', { status: 404 }) : new Response('second try')
			)
		);
		const file = { kind: 'file' as const, path: 'notes.txt', key: 'notes.txt', name: 'notes.txt', parentPath: '' };
		const view = render(FileSystemViewer, { file, kind: 'text', url: '/bad.txt' });
		expect(await screen.findByRole('alert')).toHaveTextContent('Could not load notes.txt');

		await view.rerender({ file, kind: 'text', url: '/good.txt' });
		expect(await screen.findByText('second try')).toBeInTheDocument();
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('does not open a slow file after a newer one was opened and closed', async () => {
		const pending = new Map<string, (url: string) => void>();
		const getFileUrl = vi.fn(
			(file: { path: string }) => new Promise<string>((resolve) => pending.set(file.path, resolve))
		);
		render(FileSystem, {
			items: [
				{ kind: 'file', path: 'slow.png' },
				{ kind: 'file', path: 'fast.png' }
			],
			getFileUrl
		});

		await fireEvent.dblClick(tile('slow.png'));
		await fireEvent.dblClick(tile('fast.png'));
		pending.get('fast.png')!('/signed/fast.png');
		const dialog = await screen.findByRole('dialog', { name: 'fast.png' });
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Close preview' }));
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

		pending.get('slow.png')!('/signed/slow.png');
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('opens files without a built-in viewer in a new tab, like upstream', async () => {
		const open = vi.spyOn(window, 'open').mockReturnValue(null);
		render(FileSystem, { items: ITEMS });

		await fireEvent.dblClick(tile('archive.zip'));
		await vi.waitFor(() =>
			expect(open).toHaveBeenCalledWith('/files/archive.zip', '_blank', 'noopener,noreferrer')
		);
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('reuses the URL of a preview still mounted in the pool instead of presigning again', async () => {
		const getFileUrl = vi.fn(async () => '/signed/signed.pdf');
		render(FileSystem, { items: ITEMS, getFileUrl });

		await fireEvent.dblClick(tile('signed.pdf'));
		const dialog = await screen.findByRole('dialog', { name: 'signed.pdf' });
		expect(await within(dialog).findByTestId('viewer-stub')).toHaveAttribute(
			'data-src',
			'/signed/signed.pdf'
		);
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Close preview' }));
		await fireEvent.dblClick(tile('signed.pdf'));
		await screen.findByRole('dialog', { name: 'signed.pdf' });
		expect(getFileUrl).toHaveBeenCalledTimes(1);
	});

	// Port divergence: upstream caches presigned URLs for the component's lifetime.
	// Here a fresh open (no mounted preview, or onFileOpen) presigns again.
	function countingGetFileUrl() {
		const counts = new Map<string, number>();
		return vi.fn(async (file: { path: string }) => {
			const count = (counts.get(file.path) ?? 0) + 1;
			counts.set(file.path, count);
			return `/signed/${file.path}?v=${count}`;
		});
	}

	function callsFor(getFileUrl: ReturnType<typeof countingGetFileUrl>, path: string): number {
		return getFileUrl.mock.calls.filter(([file]) => file.path === path).length;
	}

	it('presigns again on every open handled by onFileOpen', async () => {
		const getFileUrl = countingGetFileUrl();
		const onFileOpen = vi.fn();
		render(FileSystem, { items: ITEMS, getFileUrl, onFileOpen });

		await fireEvent.dblClick(tile('signed.pdf'));
		await vi.waitFor(() => expect(onFileOpen).toHaveBeenCalledTimes(1));
		await fireEvent.dblClick(tile('signed.pdf'));
		await vi.waitFor(() => expect(onFileOpen).toHaveBeenCalledTimes(2));
		expect(onFileOpen.mock.calls.map(([, url]) => url)).toEqual([
			'/signed/signed.pdf?v=1',
			'/signed/signed.pdf?v=2'
		]);
	});

	it('presigns again when an image, which mounts no pooled preview, is reopened', async () => {
		const getFileUrl = countingGetFileUrl();
		render(FileSystem, { items: [{ kind: 'file', path: 'scan.png' }], getFileUrl });

		await fireEvent.dblClick(tile('scan.png'));
		let dialog = await screen.findByRole('dialog', { name: 'scan.png' });
		expect(within(dialog).getByRole('img')).toHaveAttribute('src', '/signed/scan.png?v=1');
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Close preview' }));

		await fireEvent.dblClick(tile('scan.png'));
		dialog = await screen.findByRole('dialog', { name: 'scan.png' });
		await vi.waitFor(() =>
			expect(within(dialog).getByRole('img')).toHaveAttribute('src', '/signed/scan.png?v=2')
		);
		expect(callsFor(getFileUrl, 'scan.png')).toBe(2);
	});

	it('presigns again when a preview evicted from the pool is reopened', async () => {
		const getFileUrl = countingGetFileUrl();
		const names = ['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf', 'e.pdf'];
		render(FileSystem, {
			items: names.map((path) => ({ kind: 'file' as const, path })),
			getFileUrl
		});

		// Five opens: the pool keeps four, so a.pdf's preview is unmounted.
		for (const name of names) {
			await fireEvent.dblClick(tile(name));
			const dialog = await screen.findByRole('dialog', { name });
			await within(dialog).findByTestId('viewer-stub');
			await fireEvent.click(within(dialog).getByRole('button', { name: 'Close preview' }));
		}
		expect(callsFor(getFileUrl, 'a.pdf')).toBe(1);

		await fireEvent.dblClick(tile('a.pdf'));
		const dialog = await screen.findByRole('dialog', { name: 'a.pdf' });
		expect(await within(dialog).findByTestId('viewer-stub')).toHaveAttribute(
			'data-src',
			'/signed/a.pdf?v=2'
		);
		expect(callsFor(getFileUrl, 'a.pdf')).toBe(2);
	});

	it('does not hand a URL presigned for onFileOpen to a gallery preview mounted later', async () => {
		const getFileUrl = countingGetFileUrl();
		const onFileOpen = vi.fn();
		render(FileSystem, { items: ITEMS, getFileUrl, onFileOpen });

		await fireEvent.dblClick(tile('signed.pdf'));
		await vi.waitFor(() => expect(onFileOpen).toHaveBeenCalledTimes(1));

		await fireEvent.click(screen.getByRole('tab', { name: 'Gallery view' }));
		const strip = screen.getByRole('listbox', { name: 'Files' });
		await fireEvent.click(within(strip).getByRole('option', { name: 'signed.pdf' }));
		const stub = await screen.findByTestId('viewer-stub', {}, { timeout: 2000 });
		expect(stub).toHaveAttribute('data-src', '/signed/signed.pdf?v=2');
		expect(callsFor(getFileUrl, 'signed.pdf')).toBe(2);
	});

	it('hands opening to onFileOpen instead of the viewer, like upstream', async () => {
		const onFileOpen = vi.fn();
		render(FileSystem, { items: ITEMS, onFileOpen });

		await fireEvent.dblClick(tile('report.pdf'));
		await vi.waitFor(() =>
			expect(onFileOpen).toHaveBeenCalledWith(
				expect.objectContaining({ path: 'report.pdf' }),
				'/files/report.pdf'
			)
		);
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('shows an error and logs when getFileUrl rejects', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const getFileUrl = vi.fn(async () => {
			throw new Error('denied');
		});
		render(FileSystem, { items: ITEMS, getFileUrl });

		await fireEvent.dblClick(tile('signed.pdf'));
		const dialog = await screen.findByRole('dialog', { name: 'signed.pdf' });
		expect(within(dialog).getByRole('alert')).toHaveTextContent('Could not open signed.pdf');
		expect(String(error.mock.calls[0]?.[0])).toContain('signed.pdf');
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Close preview' }));
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('does not call onFileOpen with a null url when getFileUrl rejects', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const onFileOpen = vi.fn();
		const getFileUrl = vi.fn(async () => {
			throw new Error('denied');
		});
		render(FileSystem, { items: ITEMS, getFileUrl, onFileOpen });

		await fireEvent.dblClick(tile('signed.pdf'));
		const dialog = await screen.findByRole('dialog', { name: 'signed.pdf' });
		expect(within(dialog).getByRole('alert')).toHaveTextContent('Could not open signed.pdf');
		expect(onFileOpen).not.toHaveBeenCalled();
	});

	it('shows an error in the gallery stage when getFileUrl rejects', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const getFileUrl = vi.fn(async () => {
			throw new Error('denied');
		});
		render(FileSystem, { items: ITEMS, defaultView: 'gallery', getFileUrl });

		const strip = screen.getByRole('listbox', { name: 'Files' });
		await fireEvent.click(within(strip).getByRole('option', { name: 'signed.pdf' }));
		expect(
			await screen.findByText('Could not open signed.pdf', {}, { timeout: 2000 })
		).toHaveAttribute('role', 'alert');
	});

	it('passes the parent-controlled isDark to the viewer', async () => {
		render(FileSystem, { items: ITEMS, isDark: true });

		await fireEvent.dblClick(tile('report.pdf'));
		const stub = await screen.findByTestId('viewer-stub');
		expect(stub).toHaveAttribute('data-dark', 'dark');
	});

	it('previews the settled file in the gallery stage without the viewer toolbar', async () => {
		render(FileSystem, { items: ITEMS, defaultView: 'gallery' });

		const strip = screen.getByRole('listbox', { name: 'Files' });
		expect(strip).toHaveAttribute('aria-orientation', 'horizontal');
		await fireEvent.click(within(strip).getByRole('option', { name: 'report.pdf' }));
		const stub = await screen.findByTestId('viewer-stub', {}, { timeout: 2000 });
		expect(stub).toHaveAttribute('data-src', '/files/report.pdf');
		expect(stub).toHaveAttribute('data-toolbar', 'hidden');
	});
});
