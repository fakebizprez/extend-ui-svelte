<!--
	MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
	WorkbookTableHeaderMenu: the column menu XlsxViewer shows in an Excel
	table's header cells, with "Sort ascending" and "Sort descending" radio
	items that call sortAscending or sortDescending and close the menu, as
	upstream's DropdownMenu does. It takes the render props XlsxViewer passes
	to renderTableHeaderMenu (react-xlsx's XlsxTableHeaderMenuRenderProps).
	Differences from upstream: the menu is the port's own role="menu" (arrows,
	Home, End, Escape) at a fixed position under the trigger instead of a
	Radix portal; it closes on an outside press or a scroll. Presses on the
	trigger and the menu do not reach the grid cell around them.
-->
<script module lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import type { XlsxTable } from '../../engines/xlsx/formatting.js';
	import type { GridPosition } from './grid-navigation.js';
	import type { TableSortDirection } from './table-sort.js';

	/** What XlsxViewer passes to renderTableHeaderMenu, as react-xlsx's XlsxTableHeaderMenuRenderProps. */
	export interface XlsxTableHeaderMenuRenderProps {
		/** Zero-based position of the table header cell that owns this menu. */
		cell: GridPosition;
		/** The table column: its name and zero-based index within the table. */
		column: { name: string; index: number };
		/** The current sort of this column, or null when unsorted. */
		direction: TableSortDirection | null;
		/** Sorts the table by this column in ascending order. */
		sortAscending: () => void;
		/** Sorts the table by this column in descending order. */
		sortDescending: () => void;
		/** The table the header belongs to. */
		table: XlsxTable;
		/** Replaces the trigger's ellipsis icon. */
		triggerIcon?: Snippet;
		/** Props for the trigger button. */
		triggerProps?: HTMLButtonAttributes;
	}
</script>

<script lang="ts">
	import type { Attachment } from 'svelte/attachments';

	type Props = Partial<Pick<XlsxTableHeaderMenuRenderProps, 'cell' | 'column' | 'table'>> &
		Pick<
			XlsxTableHeaderMenuRenderProps,
			'direction' | 'sortAscending' | 'sortDescending' | 'triggerIcon' | 'triggerProps'
		>;

	let { direction, sortAscending, sortDescending, triggerIcon, triggerProps = {} }: Props = $props();

	const menuId = $props.id();
	let open = $state(false);
	let position = $state({ top: 0, left: 0 });
	let trigger: HTMLButtonElement | null = $state(null);
	let panel: HTMLDivElement | null = $state(null);

	const MENU_WIDTH = 160;

	function openMenu(): void {
		const rect = trigger?.getBoundingClientRect();
		if (rect) position = { top: rect.bottom + 4, left: Math.max(4, rect.right - MENU_WIDTH) };
		open = true;
	}

	function close(returnFocus: boolean): void {
		open = false;
		if (returnFocus) trigger?.focus();
	}

	function choose(value: TableSortDirection): void {
		if (value === 'ascending') sortAscending();
		else sortDescending();
		close(true);
	}

	function items(): HTMLButtonElement[] {
		return Array.from(panel?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
	}

	function handleMenuKey(event: KeyboardEvent): void {
		const list = items();
		const index = list.indexOf(document.activeElement as HTMLButtonElement);
		let next: HTMLButtonElement | undefined;
		if (event.key === 'ArrowDown') next = list[(index + 1) % list.length];
		else if (event.key === 'ArrowUp') next = list[(index - 1 + list.length) % list.length];
		else if (event.key === 'Home') next = list[0];
		else if (event.key === 'End') next = list.at(-1);
		else if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			close(true);
			return;
		} else if (event.key === 'Tab') {
			close(false);
			return;
		} else return;
		event.preventDefault();
		next?.focus();
	}

	/** Focus the checked item, else the first, once the menu opens. */
	const focusChecked: Attachment<HTMLDivElement> = (node) => {
		const list = Array.from(node.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
		(list.find((item) => item.getAttribute('aria-checked') === 'true') ?? list[0])?.focus();
	};

	// Close on a press outside the menu, or when anything scrolls under it.
	$effect(() => {
		if (!open) return;
		const press = (event: PointerEvent) => {
			const target = event.target as Node | null;
			if (target && (panel?.contains(target) || trigger?.contains(target))) return;
			open = false;
		};
		const scroll = (event: Event) => {
			if (!panel?.contains(event.target as Node)) open = false;
		};
		document.addEventListener('pointerdown', press);
		window.addEventListener('scroll', scroll, true);
		return () => {
			document.removeEventListener('pointerdown', press);
			window.removeEventListener('scroll', scroll, true);
		};
	});

	const stop = (event: Event) => event.stopPropagation();
</script>

<button
	{...triggerProps}
	bind:this={trigger}
	type="button"
	class={['xlsx-table-menu-button', triggerProps.class]}
	aria-label="Column menu"
	aria-haspopup="menu"
	aria-expanded={open}
	aria-controls={open ? menuId : undefined}
	onpointerdown={stop}
	onclick={(event) => {
		event.stopPropagation();
		if (open) close(false);
		else openMenu();
	}}
	onkeydown={(event) => {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		event.preventDefault();
		event.stopPropagation();
		openMenu();
	}}
>
	{#if triggerIcon}
		{@render triggerIcon()}
	{:else}
		<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
			<circle cx="5" cy="12" r="1.75" fill="currentColor" />
			<circle cx="12" cy="12" r="1.75" fill="currentColor" />
			<circle cx="19" cy="12" r="1.75" fill="currentColor" />
		</svg>
	{/if}
</button>
{#if open}
	<div
		bind:this={panel}
		{@attach focusChecked}
		id={menuId}
		class="xlsx-table-menu"
		role="menu"
		aria-label="Column menu"
		tabindex="-1"
		style={`top: ${position.top}px; left: ${position.left}px; width: ${MENU_WIDTH}px;`}
		onkeydown={handleMenuKey}
		onpointerdown={stop}
		onclick={stop}
	>
		{#each [['ascending', 'Sort ascending'], ['descending', 'Sort descending']] as const as [value, label] (value)}
			<button
				type="button"
				role="menuitemradio"
				aria-checked={direction === value}
				tabindex="-1"
				class="xlsx-table-menu-item"
				onclick={() => choose(value)}
			>
				<span class="xlsx-table-menu-check" aria-hidden="true">{direction === value ? '●' : ''}</span>
				{label}
			</button>
		{/each}
	</div>
{/if}

<style>
	.xlsx-table-menu-button {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 1.5rem;
		height: 1.5rem;
		padding: 0;
		border: 0;
		border-radius: 0.25rem;
		background: transparent;
		color: inherit;
		cursor: pointer;
	}

	.xlsx-table-menu-button:hover,
	.xlsx-table-menu-button[aria-expanded='true'] {
		background: color-mix(in srgb, currentColor 12%, transparent);
	}

	.xlsx-table-menu-button:focus-visible {
		outline: 2px solid var(--xlsx-selected-border, #2563eb);
		outline-offset: 1px;
	}

	.xlsx-table-menu {
		position: fixed;
		z-index: 50;
		display: flex;
		flex-direction: column;
		padding: 0.25rem;
		border: 1px solid var(--xlsx-border, #e5e5e5);
		border-radius: 0.5rem;
		background: var(--xlsx-bg, #ffffff);
		color: var(--xlsx-fg, #171717);
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.16);
		font-size: 13px;
		font-weight: 400;
		font-style: normal;
		text-decoration: none;
	}

	.xlsx-table-menu:focus {
		outline: none;
	}

	.xlsx-table-menu-item {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.375rem 0.5rem;
		border: 0;
		border-radius: 0.25rem;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.xlsx-table-menu-item:hover,
	.xlsx-table-menu-item:focus-visible {
		background: color-mix(in srgb, currentColor 10%, transparent);
		outline: none;
	}

	.xlsx-table-menu-check {
		width: 0.75rem;
		font-size: 0.5rem;
	}
</style>
