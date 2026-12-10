<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemIconsView: the Finder-style icon grid (listbox of tiles),
	windowed by rows. Ported from apps/v4/components/extend/file-system.tsx
	(FileSystemIconsView). Arrow keys move by tile and by row, Home/End jump
	(port addition), Enter or double-click opens, letters type ahead, F2
	renames (port addition).
-->
<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import { computeWindow } from '../../virtual-list/window.js';
	import FileSystemFileVisual from './FileSystemFileVisual.svelte';
	import FileSystemIcon from './FileSystemIcon.svelte';
	import FileSystemRenameInput from './FileSystemRenameInput.svelte';
	import { elementForPath, observeScroll, observeSize } from './dom.js';
	import {
		createTypeAhead,
		gridColumnCount,
		gridNeighborIndex,
		ICON_GRID_PADDING,
		ICON_ROW_GAP,
		ICON_ROW_STRIDE,
		ICON_TILE_HEIGHT,
		isTypeAheadKey,
		scrollOffsetToReveal
	} from './navigation.js';
	import type { FileSystemEntry } from './types.js';
	import type { FileSystemViewProps } from './view-props.js';

	let {
		entries,
		selectedPath,
		onSelect,
		onOpen,
		renderFilePreview,
		pageUrlCache,
		renamingPath,
		onRenameStart,
		onRenameCommit,
		onRenameCancel
	}: FileSystemViewProps = $props();

	/** Viewport height used before the first measure (SSR, jsdom). */
	const FALLBACK_VIEWPORT_HEIGHT = 480;
	const ARROW_KEYS = new Set(['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp']);

	let viewport = $state<HTMLDivElement | null>(null);
	let size = $state({ width: 0, height: 0 });
	let scrollTop = $state(0);
	const typeAhead = createTypeAhead();
	onDestroy(() => typeAhead.dispose());

	const columnCount = $derived(gridColumnCount(size.width));
	const rowCount = $derived(Math.ceil(entries.length / columnCount));
	const range = $derived(
		computeWindow({
			itemCount: rowCount,
			itemHeight: ICON_ROW_STRIDE,
			viewportHeight: size.height || FALLBACK_VIEWPORT_HEIGHT,
			scrollTop: scrollTop - ICON_GRID_PADDING,
			overscan: 4
		})
	);
	const firstIndex = $derived(range.start * columnCount);
	const visibleEntries = $derived(entries.slice(firstIndex, range.end * columnCount));
	// Roving tabindex: the grid is a single Tab stop (the selected tile when
	// rendered, else the first rendered one).
	const tabStopPath = $derived(
		visibleEntries.some((entry) => entry.path === selectedPath)
			? selectedPath
			: (visibleEntries[0]?.path ?? null)
	);

	function reveal(path: string | null): void {
		if (!viewport || !path || viewport.clientHeight === 0) return;
		const at = entries.findIndex((entry) => entry.path === path);
		const offset = scrollOffsetToReveal({
			index: Math.floor(at / columnCount),
			itemSize: ICON_TILE_HEIGHT,
			itemStride: ICON_ROW_STRIDE,
			leadingPx: ICON_GRID_PADDING,
			scrollStart: viewport.scrollTop,
			viewportSize: viewport.clientHeight
		});
		if (offset !== null) viewport.scrollTop = offset;
	}

	// Selection can land outside the window (view switches, shrinking
	// results); bring its row back so the tile mounts and can take focus.
	$effect(() => {
		void columnCount;
		void entries;
		reveal(selectedPath);
	});

	async function selectAndFocus(entry: FileSystemEntry): Promise<void> {
		onSelect(entry);
		reveal(entry.path);
		const element = elementForPath(viewport, entry.path);
		if (element) {
			element.focus();
			return;
		}
		await tick();
		elementForPath(viewport, entry.path)?.focus();
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (event.target instanceof HTMLInputElement) return;
		const current = entries.findIndex((entry) => entry.path === selectedPath);
		if (ARROW_KEYS.has(event.key)) {
			const next = gridNeighborIndex(current, event.key, columnCount, entries.length);
			if (next !== null) {
				event.preventDefault();
				void selectAndFocus(entries[next]);
			}
			return;
		}
		if (event.key === 'Home' || event.key === 'End') {
			const target = event.key === 'Home' ? entries[0] : entries[entries.length - 1];
			if (target) {
				event.preventDefault();
				void selectAndFocus(target);
			}
			return;
		}
		if (event.key === 'F2') {
			const entry = entries[current];
			if (entry) {
				event.preventDefault();
				onRenameStart(entry);
			}
			return;
		}
		if (!isTypeAheadKey(event)) return;
		event.preventDefault();
		const match = typeAhead.next(event.key, entries, current);
		if (match) void selectAndFocus(match);
	}
</script>

<!-- A background press clears the selection; the keyboard has Escape-free equivalents in the tiles. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	bind:this={viewport}
	class="fs-icons-viewport"
	{@attach observeSize((next) => (size = next))}
	{@attach observeScroll((offset) => (scrollTop = offset.top))}
	onclick={(event) => {
		const target = event.target as HTMLElement;
		if (target === event.currentTarget || target.dataset.background !== undefined) onSelect(null);
	}}
>
	<div
		class="fs-icons-spacer"
		data-background=""
		style:height={rowCount ? `${rowCount * ICON_ROW_STRIDE - ICON_ROW_GAP}px` : undefined}
	>
		<div
			role="listbox"
			aria-label="Files"
			tabindex="-1"
			class="fs-icons-grid"
			data-background=""
			style:top={`${range.start * ICON_ROW_STRIDE}px`}
			onkeydown={onKeyDown}
		>
			{#each visibleEntries as entry, offset (entry.path)}
				{@const isSelected = entry.path === selectedPath}
				{@const landscape = entry.kind === 'file' && (entry.previewAspectRatio ?? 0.78) > 1.2}
				<div
					role="option"
					aria-selected={isSelected}
					aria-setsize={entries.length}
					aria-posinset={firstIndex + offset + 1}
					tabindex={entry.path === tabStopPath ? 0 : -1}
					data-path={entry.path}
					class="fs-tile"
					class:selected={isSelected}
					onclick={() => onSelect(entry)}
					ondblclick={() => onOpen(entry)}
					onkeydown={(event) => {
						if (event.key === 'Enter' && !(event.target instanceof HTMLInputElement)) {
							event.preventDefault();
							onOpen(entry);
						}
					}}
				>
					<span class="fs-tile-visual">
						{#if entry.kind === 'folder'}
							<FileSystemIcon kind="folder" size="3.25rem" class="fs-tile-folder" />
						{:else}
							<FileSystemFileVisual
								file={entry}
								width={landscape ? '4.75rem' : '3rem'}
								previewAspectRatio={0.78}
								{pageUrlCache}
								{renderFilePreview}
							/>
						{/if}
					</span>
					{#if renamingPath === entry.path}
						<FileSystemRenameInput
							name={entry.name}
							onCommit={(name) => onRenameCommit(entry, name)}
							onCancel={onRenameCancel}
						/>
					{:else}
						<span class="fs-tile-label"><span class="fs-tile-name">{entry.name}</span></span>
					{/if}
				</div>
			{/each}
		</div>
	</div>
</div>

<style>
	.fs-icons-viewport {
		box-sizing: border-box;
		height: 100%;
		overflow-y: auto;
		padding: 0.75rem;
	}

	.fs-icons-spacer {
		position: relative;
	}

	.fs-icons-grid {
		position: absolute;
		inset-inline: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
		column-gap: 0.25rem;
		row-gap: 0.75rem;
		outline: none;
	}

	.fs-tile {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.375rem;
		height: 6.375rem;
		min-width: 0;
		outline: none;
		cursor: default;
	}

	.fs-tile-visual {
		display: flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 5rem;
		height: 4rem;
		padding: 0.25rem;
		box-sizing: border-box;
		border-radius: 0.5rem;
		transition: background-color 0.1s;
	}

	.fs-tile.selected .fs-tile-visual {
		background: var(--fs-accent);
	}

	.fs-tile:focus-visible .fs-tile-visual {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-tile-label {
		max-width: 100%;
		padding: 1px 0.375rem;
		border-radius: 0.25rem;
		font-size: 0.75rem;
		line-height: 1.25;
		text-align: center;
		overflow-wrap: anywhere;
	}

	.fs-tile.selected .fs-tile-label {
		background: var(--fs-primary);
		color: var(--fs-primary-fg);
	}

	.fs-tile-name {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.fs-tile :global(.fs-tile-folder) {
		filter: drop-shadow(0 1px 1px rgb(0 0 0 / 0.08));
	}
</style>
