// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// FileSystem filters: the Filter menu, filter pills, and the custom date
// range dialog, ported from apps/v4/components/extend/file-system.tsx.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import FileSystem from './FileSystem.svelte';
import type { FileSystemItem } from './types.js';

const HOUR = 60 * 60 * 1000;
const recent = new Date(Date.now() - HOUR).toISOString();

const ITEMS: FileSystemItem[] = [
	{ kind: 'file', path: 'contract.pdf', contentType: 'application/pdf', updatedAt: recent, createdAt: '2020-01-15T12:00:00Z' },
	{ kind: 'file', path: 'notes.txt', contentType: 'text/plain', updatedAt: '2020-03-10T12:00:00Z', createdAt: '2020-03-10T12:00:00Z' },
	{ kind: 'file', path: 'deck.pptx', updatedAt: '2019-06-01T12:00:00Z' },
	{ kind: 'folder', path: 'archive/' },
	{ kind: 'file', path: 'archive/old.pdf', contentType: 'application/pdf', updatedAt: '2018-01-01T12:00:00Z' }
];

function visibleName(element: Element): string {
	const clone = element.cloneNode(true) as Element;
	clone.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
	return clone.textContent?.trim() ?? '';
}

function optionNames(): string[] {
	return within(screen.getByRole('listbox', { name: 'Files' }))
		.getAllByRole('option')
		.map(visibleName);
}

async function openFilterSubmenu(label: string): Promise<void> {
	await fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
	const menu = screen.getByRole('menu', { name: 'Filter' });
	await fireEvent.click(within(menu).getByRole('menuitem', { name: label }));
}

describe('FileSystem filters', () => {
	it('offers File type, Date modified, and Date created, like upstream', async () => {
		render(FileSystem, { items: ITEMS });

		const trigger = screen.getByRole('button', { name: 'Filter' });
		expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
		await fireEvent.click(trigger);
		const menu = screen.getByRole('menu', { name: 'Filter' });
		expect(within(menu).getAllByRole('menuitem').map(visibleName)).toEqual([
			'File type',
			'Date modified',
			'Date created'
		]);
		await vi.waitFor(() =>
			expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: 'File type' }))
		);
	});

	it('filters by file type from the searchable checklist and shows a pill', async () => {
		render(FileSystem, { items: ITEMS });
		await openFilterSubmenu('File type');

		const types = screen.getByRole('listbox', { name: 'File types' });
		expect(types).toHaveAttribute('aria-multiselectable', 'true');
		const search = screen.getByRole('combobox', { name: 'Search file types' });
		await fireEvent.input(search, { target: { value: 'pd' } });
		expect(within(types).getAllByRole('option').map(visibleName)).toEqual(['PDF']);
		await fireEvent.click(within(types).getByRole('option', { name: 'PDF' }));
		expect(within(types).getByRole('option', { name: 'PDF' })).toHaveAttribute('aria-selected', 'true');

		// Folders stay when they hold a match, like upstream.
		expect(optionNames()).toEqual(['archive', 'contract.pdf']);
		const pill = document.querySelector('[data-filter-type="fileType"]') as HTMLElement;
		expect(pill).toHaveTextContent(/File type\s*is\s*PDF/);
		expect(screen.getByText('2 items')).toBeInTheDocument();
	});

	it('reports an empty checklist search', async () => {
		render(FileSystem, { items: ITEMS });
		await openFilterSubmenu('File type');

		await fireEvent.input(screen.getByRole('combobox', { name: 'Search file types' }), {
			target: { value: 'zzz' }
		});
		expect(screen.getByText('No file types found.')).toBeInTheDocument();
	});

	it('toggles types with the keyboard from the checklist search', async () => {
		render(FileSystem, { items: ITEMS });
		await openFilterSubmenu('File type');

		const search = screen.getByRole('combobox', { name: 'Search file types' });
		await fireEvent.input(search, { target: { value: 'plain' } });
		expect(search.getAttribute('aria-activedescendant')).toBeTruthy();
		await fireEvent.keyDown(search, { key: 'Enter' });
		expect(optionNames()).toEqual(['notes.txt']);
	});

	it('changes the operator and removes a filter from its pill', async () => {
		render(FileSystem, { items: ITEMS });
		await openFilterSubmenu('File type');
		await fireEvent.click(
			within(screen.getByRole('listbox', { name: 'File types' })).getByRole('option', { name: 'PDF' })
		);
		await fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search file types' }), {
			key: 'Escape'
		});

		const pill = document.querySelector('[data-filter-type="fileType"]') as HTMLElement;
		await fireEvent.click(within(pill).getByRole('button', { name: 'is' }));
		const operators = screen.getByRole('menu', { name: 'Operator' });
		expect(within(operators).getAllByRole('menuitem').map(visibleName)).toEqual(['is', 'is not']);
		await fireEvent.click(within(operators).getByRole('menuitem', { name: 'is not' }));
		expect(optionNames()).toEqual(['deck.pptx', 'notes.txt']);

		await fireEvent.click(screen.getByRole('button', { name: 'Remove File type filter' }));
		expect(document.querySelector('[data-filter-type]')).toBeNull();
		expect(optionNames()).toEqual(['archive', 'contract.pdf', 'deck.pptx', 'notes.txt']);
	});

	it('applies a date preset and clears all filters with Clear', async () => {
		render(FileSystem, { items: ITEMS });
		await openFilterSubmenu('Date modified');

		const presets = screen.getByRole('menu', { name: 'Date modified' });
		expect(within(presets).getAllByRole('menuitem').map(visibleName)).toContain('Custom date range…');
		await fireEvent.click(within(presets).getByRole('menuitem', { name: '1 week ago' }));
		expect(screen.queryByRole('menu', { name: 'Filter' })).not.toBeInTheDocument();
		expect(optionNames()).toEqual(['contract.pdf']);

		const pill = document.querySelector('[data-filter-type="dateModified"]') as HTMLElement;
		expect(pill).toHaveTextContent(/Date modified\s*after\s*1 week ago/);

		await fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
		expect(document.querySelector('[data-filter-type]')).toBeNull();
		expect(optionNames()).toHaveLength(4);
	});

	it('shows the filtered empty state when nothing matches', async () => {
		render(FileSystem, { items: ITEMS });
		await openFilterSubmenu('Date created');
		await fireEvent.click(
			within(screen.getByRole('menu', { name: 'Date created' })).getByRole('menuitem', {
				name: '1 day ago'
			})
		);

		expect(screen.getByText('No items match the active filters')).toBeInTheDocument();
	});

	it('applies a custom date range from the dialog', async () => {
		render(FileSystem, { items: ITEMS });
		await openFilterSubmenu('Date modified');
		await fireEvent.click(
			within(screen.getByRole('menu', { name: 'Date modified' })).getByRole('menuitem', {
				name: 'Custom date range…'
			})
		);

		const dialog = screen.getByRole('dialog', { name: 'Custom date range' });
		expect(dialog).toHaveAttribute('aria-modal', 'true');
		const apply = within(dialog).getByRole('button', { name: 'Apply' });
		expect(apply).toBeDisabled();
		await fireEvent.input(within(dialog).getByRole('textbox', { name: 'From date' }), {
			target: { value: '2020-01-01' }
		});
		await fireEvent.input(within(dialog).getByRole('textbox', { name: 'To date' }), {
			target: { value: '2020-12-31' }
		});
		expect(apply).toBeEnabled();
		await fireEvent.click(apply);

		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(optionNames()).toEqual(['notes.txt']);
		const pill = document.querySelector('[data-filter-type="dateModified"]') as HTMLElement;
		expect(pill).toHaveTextContent(/in range\s*1\/1\/2020 – 12\/31\/2020/);
	});

	it('applies a typed date range given in either order', async () => {
		render(FileSystem, { items: ITEMS });
		await openFilterSubmenu('Date modified');
		await fireEvent.click(
			within(screen.getByRole('menu', { name: 'Date modified' })).getByRole('menuitem', {
				name: 'Custom date range…'
			})
		);
		const dialog = screen.getByRole('dialog', { name: 'Custom date range' });
		await fireEvent.input(within(dialog).getByRole('textbox', { name: 'From date' }), {
			target: { value: '2020-12-31' }
		});
		await fireEvent.input(within(dialog).getByRole('textbox', { name: 'To date' }), {
			target: { value: '2020-01-01' }
		});
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
		expect(optionNames()).toEqual(['notes.txt']);
	});

	it('closes the date range dialog with Cancel or Escape without filtering', async () => {
		render(FileSystem, { items: ITEMS });
		await openFilterSubmenu('Date created');
		await fireEvent.click(
			within(screen.getByRole('menu', { name: 'Date created' })).getByRole('menuitem', {
				name: 'Custom date range…'
			})
		);
		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

		await openFilterSubmenu('Date created');
		await fireEvent.click(
			within(screen.getByRole('menu', { name: 'Date created' })).getByRole('menuitem', {
				name: 'Custom date range…'
			})
		);
		await fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(document.querySelector('[data-filter-type]')).toBeNull();
	});

	it('opens submenus with ArrowRight and closes them with ArrowLeft', async () => {
		render(FileSystem, { items: ITEMS });
		await fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
		const menu = screen.getByRole('menu', { name: 'Filter' });
		const dateModified = within(menu).getByRole('menuitem', { name: 'Date modified' });

		dateModified.focus();
		await fireEvent.keyDown(dateModified, { key: 'ArrowRight' });
		expect(dateModified).toHaveAttribute('aria-expanded', 'true');
		await vi.waitFor(() =>
			expect(document.activeElement).toBe(
				within(screen.getByRole('menu', { name: 'Date modified' })).getByRole('menuitem', {
					name: '1 day ago'
				})
			)
		);
		await fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
		expect(screen.queryByRole('menu', { name: 'Date modified' })).not.toBeInTheDocument();
		expect(document.activeElement).toBe(dateModified);
	});
});
