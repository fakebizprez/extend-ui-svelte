<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemColumn: one windowed listbox column of the Miller columns view.
	Ported from apps/v4/components/extend/file-system.tsx (FileSystemColumn):
	w-60 columns, 28px rows with a 1px gap, overscan 10.
-->
<script lang="ts">
	import { computeWindow } from '../../virtual-list/window.js';
	import FileSystemIcon from './FileSystemIcon.svelte';
	import FileSystemRenameInput from './FileSystemRenameInput.svelte';
	import { observeScroll, observeSize } from './dom.js';
	import { scrollOffsetToReveal } from './navigation.js';
	import { folderHasChildren, type FileSystemIndex } from './tree.js';
	import type { FileSystemEntry } from './types.js';

	interface Props {
		entries: FileSystemEntry[];
		index: FileSystemIndex;
		isLoading: boolean;
		onOpen: (entry: FileSystemEntry) => void;
		onSelect: (entry: FileSystemEntry | null) => void;
		/** The selected entry when it is one of this column's rows. */
		selectedChildPath: string | null;
		/** The columns view's single Tab stop when it is one of this column's rows. */
		tabStopChildPath: string | null;
		/** The folder of this column that the next column shows. */
		trailChildPath: string | null;
		renamingPath: string | null;
		onRenameCommit: (entry: FileSystemEntry, name: string) => void;
		onRenameCancel: () => void;
	}

	let {
		entries,
		index,
		isLoading,
		onOpen,
		onSelect,
		selectedChildPath,
		tabStopChildPath,
		trailChildPath,
		renamingPath,
		onRenameCommit,
		onRenameCancel
	}: Props = $props();

	const COLUMN_PADDING = 6;
	const COLUMN_ROW_HEIGHT = 28;
	const COLUMN_ROW_GAP = 1;
	const COLUMN_ROW_STRIDE = COLUMN_ROW_HEIGHT + COLUMN_ROW_GAP;
	const FALLBACK_VIEWPORT_HEIGHT = 480;

	let viewport = $state<HTMLDivElement | null>(null);
	let viewportHeight = $state(0);
	let scrollTop = $state(0);

	const range = $derived(
		computeWindow({
			itemCount: entries.length,
			itemHeight: COLUMN_ROW_STRIDE,
			viewportHeight: viewportHeight || FALLBACK_VIEWPORT_HEIGHT,
			scrollTop: scrollTop - COLUMN_PADDING,
			overscan: 10
		})
	);

	// Keyboard navigation can select a row this column has not mounted;
	// scroll it into view so it mounts and can take focus.
	$effect(() => {
		if (!selectedChildPath || !viewport || viewport.clientHeight === 0) return;
		const offset = scrollOffsetToReveal({
			index: entries.findIndex((entry) => entry.path === selectedChildPath),
			itemSize: COLUMN_ROW_HEIGHT,
			itemStride: COLUMN_ROW_STRIDE,
			leadingPx: COLUMN_PADDING,
			scrollStart: viewport.scrollTop,
			viewportSize: viewport.clientHeight
		});
		if (offset !== null) viewport.scrollTop = offset;
	});

	function coverUrl(entry: FileSystemEntry): string | undefined {
		if (entry.kind !== 'file') return undefined;
		return entry.previewImageUrls?.[0] ?? entry.previewImageUrl ?? undefined;
	}
</script>

<div
	bind:this={viewport}
	role="listbox"
	aria-label="Files"
	tabindex="-1"
	class="fs-column"
	{@attach observeSize((size) => (viewportHeight = size.height))}
	{@attach observeScroll((offset) => (scrollTop = offset.top))}
>
	{#if isLoading && entries.length === 0}
		<div class="fs-column-loading">Loading…</div>
	{:else}
		<div
			class="fs-column-spacer"
			style:height={entries.length
				? `${entries.length * COLUMN_ROW_STRIDE - COLUMN_ROW_GAP}px`
				: undefined}
		>
			<div class="fs-column-rows" style:top={`${range.start * COLUMN_ROW_STRIDE}px`}>
				{#each entries.slice(range.start, range.end) as entry, offset (entry.path)}
					{@const isSelected = entry.path === selectedChildPath}
					{@const isOnTrail = entry.kind === 'folder' && entry.path === trailChildPath}
					{@const cover = coverUrl(entry)}
					<button
						type="button"
						role="option"
						aria-selected={isSelected}
						aria-setsize={entries.length}
						aria-posinset={range.start + offset + 1}
						tabindex={entry.path === tabStopChildPath ? 0 : -1}
						data-path={entry.path}
						class="fs-column-row"
						class:selected={isSelected}
						class:trail={isOnTrail && !isSelected}
						onpointerdown={(event) => {
							// Selecting on press (mouse only) starts mounting the child
							// column a beat before mouseup, like upstream.
							if (event.pointerType === 'mouse' && event.button === 0) onSelect(entry);
						}}
						onclick={() => onSelect(entry)}
						ondblclick={() => onOpen(entry)}
						onkeydown={(event) => {
							if (event.key === 'Enter' && !(event.target instanceof HTMLInputElement)) {
								event.preventDefault();
								onOpen(entry);
							}
						}}
					>
						{#if entry.kind === 'folder'}
							<FileSystemIcon kind="folder" size="14px" />
						{:else if cover}
							<img class="fs-column-cover" src={cover} alt="" draggable="false" />
						{:else}
							<FileSystemIcon fileName={entry.name} size="1rem" />
						{/if}
						{#if renamingPath === entry.path}
							<FileSystemRenameInput
								name={entry.name}
								onCommit={(name) => onRenameCommit(entry, name)}
								onCancel={onRenameCancel}
							/>
						{:else}
							<span class="fs-column-name">{entry.name}</span>
						{/if}
						{#if entry.kind === 'folder' && folderHasChildren(index, entry)}
							<svg class="fs-column-arrow" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
								<path d="M5 12h14m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
							</svg>
						{/if}
					</button>
				{/each}
			</div>
		</div>
	{/if}
</div>

<style>
	.fs-column {
		box-sizing: border-box;
		flex: none;
		width: 15rem;
		height: 100%;
		padding: 6px;
		overflow-y: auto;
		border-right: 1px solid var(--fs-border);
		outline: none;
	}

	.fs-column-loading {
		padding: 0.375rem 0.5rem;
		font-size: 0.75rem;
		color: var(--fs-muted);
	}

	.fs-column-spacer {
		position: relative;
	}

	.fs-column-rows {
		position: absolute;
		inset-inline: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.fs-column-row {
		box-sizing: border-box;
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.5rem;
		height: 28px;
		padding: 0.25rem 0.5rem;
		border: none;
		border-radius: 0.375rem;
		background: none;
		color: inherit;
		font: inherit;
		font-size: 0.875rem;
		text-align: left;
		outline: none;
		cursor: default;
	}

	.fs-column-row:not(.selected):not(.trail):hover {
		background: color-mix(in oklab, var(--fs-accent) 50%, transparent);
	}

	.fs-column-row.trail {
		background: var(--fs-accent);
	}

	.fs-column-row.selected {
		background: var(--fs-primary);
		color: var(--fs-primary-fg);
	}

	.fs-column-row:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-column-cover {
		flex: none;
		width: 1rem;
		height: 1rem;
		border-radius: 3px;
		background: #ffffff;
		object-fit: cover;
	}

	.fs-column-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.fs-column-arrow {
		flex: none;
		color: color-mix(in oklab, var(--fs-muted) 60%, transparent);
	}

	.fs-column-row.selected .fs-column-arrow {
		color: inherit;
	}
</style>
