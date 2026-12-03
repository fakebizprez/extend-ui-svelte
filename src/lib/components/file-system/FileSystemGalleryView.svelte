<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemGalleryView: Finder's gallery. A large preview stage, an
	Information sidebar, and a windowed filmstrip listbox. Ported from
	apps/v4/components/extend/file-system.tsx (FileSystemGalleryView).
	Left/Right scrub the strip, letters type ahead, Enter or double-click
	opens, F2 renames (port addition). The stage mounts a viewer only once
	the selection has settled for 200ms, like upstream.
-->
<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import { computeWindow } from '../../virtual-list/window.js';
	import FileSystemFileVisual from './FileSystemFileVisual.svelte';
	import FileSystemGalleryStage from './FileSystemGalleryStage.svelte';
	import FileSystemIcon from './FileSystemIcon.svelte';
	import FileSystemInformation from './FileSystemInformation.svelte';
	import FileSystemRenameInput from './FileSystemRenameInput.svelte';
	import { elementForPath, observeScroll, observeSize } from './dom.js';
	import { fileKindLabel, formatByteSize } from './format.js';
	import { createTypeAhead, isTypeAheadKey, scrollOffsetToReveal } from './navigation.js';
	import type { FileEntry, FileSystemEntry } from './types.js';
	import type { FileSystemGetFileUrl } from './viewer.js';
	import type { FileSystemViewProps } from './view-props.js';

	interface Props extends FileSystemViewProps {
		getFileUrl?: FileSystemGetFileUrl;
		urlCache: Map<string, string>;
		isDark?: boolean;
		onIsDarkChange?: (isDark: boolean) => void;
	}

	let {
		entries,
		index,
		selectedEntry,
		onSelect,
		onOpen,
		renderFilePreview,
		loadPreviewImageUrl,
		pageUrlCache,
		renamingPath,
		onRenameStart,
		onRenameCommit,
		onRenameCancel,
		getFileUrl,
		urlCache,
		isDark = false,
		onIsDarkChange
	}: Props = $props();

	const GALLERY_STRIP_PADDING = 8;
	const GALLERY_TILE_SIZE = 56;
	const GALLERY_TILE_GAP = 6;
	const GALLERY_TILE_STRIDE = GALLERY_TILE_SIZE + GALLERY_TILE_GAP;
	const SETTLE_DELAY_MS = 200;
	const FALLBACK_VIEWPORT_WIDTH = 640;

	let strip = $state<HTMLDivElement | null>(null);
	let stripWidth = $state(0);
	let scrollLeft = $state(0);
	let settledPath = $state<string | null>(null);
	const typeAhead = createTypeAhead();
	onDestroy(() => typeAhead.dispose());

	const activeEntry = $derived(
		selectedEntry && entries.some((entry) => entry.path === selectedEntry.path)
			? selectedEntry
			: (entries[0] ?? null)
	);
	const activeFile = $derived(activeEntry?.kind === 'file' ? (activeEntry as FileEntry) : null);
	const activeFileSize = $derived(activeFile ? formatByteSize(activeFile.size) : null);
	const activePath = $derived(activeEntry?.path ?? null);
	const range = $derived(
		computeWindow({
			itemCount: entries.length,
			itemHeight: GALLERY_TILE_STRIDE,
			viewportHeight: stripWidth || FALLBACK_VIEWPORT_WIDTH,
			scrollTop: scrollLeft - GALLERY_STRIP_PADDING,
			overscan: 8
		})
	);

	// While arrow keys scrub the strip the stage shows a spinner; the viewer
	// mounts (and resolves its URL) once the selection settles.
	$effect(() => {
		const path = activePath;
		if (path === settledPath) return;
		const timer = setTimeout(() => (settledPath = path), SETTLE_DELAY_MS);
		return () => clearTimeout(timer);
	});

	// Keep the active tile mounted and visible while scrubbing or when the
	// selection arrives from another view.
	$effect(() => {
		if (!activePath || !strip || strip.clientWidth === 0) return;
		const offset = scrollOffsetToReveal({
			index: entries.findIndex((entry) => entry.path === activePath),
			itemSize: GALLERY_TILE_SIZE,
			itemStride: GALLERY_TILE_STRIDE,
			leadingPx: GALLERY_STRIP_PADDING,
			scrollStart: strip.scrollLeft,
			viewportSize: strip.clientWidth
		});
		if (offset !== null) strip.scrollLeft = offset;
	});

	async function selectAndFocus(entry: FileSystemEntry): Promise<void> {
		onSelect(entry);
		const element = elementForPath(strip, entry.path);
		if (element) {
			element.focus();
			return;
		}
		await tick();
		elementForPath(strip, entry.path)?.focus();
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (entries.length === 0 || event.target instanceof HTMLInputElement) return;
		const currentIndex = activeEntry
			? entries.findIndex((entry) => entry.path === activeEntry.path)
			: -1;
		if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			const next =
				entries[currentIndex === -1 ? 0 : currentIndex + (event.key === 'ArrowLeft' ? -1 : 1)];
			if (!next) return;
			event.preventDefault();
			void selectAndFocus(next);
			return;
		}
		if (event.key === 'F2') {
			if (!activeEntry) return;
			event.preventDefault();
			onRenameStart(activeEntry);
			return;
		}
		if (!isTypeAheadKey(event)) return;
		event.preventDefault();
		const match = typeAhead.next(event.key, entries, currentIndex);
		if (match) void selectAndFocus(match);
	}
</script>

<!-- Keys bubble up from the filmstrip options; the wrapper never takes focus. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="fs-gallery" onkeydown={onKeyDown}>
	<!-- The strip comes first in DOM order (shown last via `order`) so the
		filmstrip is the view's single Tab stop and Shift+Tab returns to the
		toolbar instead of landing inside the embedded viewer. -->
	<div
		bind:this={strip}
		class="fs-gallery-strip"
		{@attach observeSize((size) => (stripWidth = size.width))}
		{@attach observeScroll((offset) => (scrollLeft = offset.left))}
	>
		<div
			class="fs-gallery-strip-track"
			style:width={entries.length
				? `${entries.length * GALLERY_TILE_STRIDE - GALLERY_TILE_GAP}px`
				: undefined}
		>
			<div
				role="listbox"
				aria-label="Files"
				aria-orientation="horizontal"
				class="fs-gallery-strip-tiles"
				style:left={`${range.start * GALLERY_TILE_STRIDE}px`}
			>
				{#each entries.slice(range.start, range.end) as entry, offset (entry.path)}
					{@const isActive = entry.path === activePath}
					<button
						type="button"
						role="option"
						aria-selected={isActive}
						aria-setsize={entries.length}
						aria-posinset={range.start + offset + 1}
						tabindex={isActive ? 0 : -1}
						data-path={entry.path}
						title={entry.name}
						aria-label={entry.name}
						class="fs-gallery-tile"
						class:active={isActive}
						onclick={() => onSelect(entry)}
						ondblclick={() => onOpen(entry)}
						onkeydown={(event) => {
							if (event.key === 'Enter') {
								event.preventDefault();
								onOpen(entry);
							}
						}}
					>
						{#if entry.kind === 'folder'}
							<FileSystemIcon kind="folder" size="2.25rem" />
						{:else}
							<FileSystemFileVisual
								file={entry}
								width="2.25rem"
								previewAspectRatio={0.78}
								{renderFilePreview}
							/>
						{/if}
					</button>
				{/each}
			</div>
		</div>
	</div>
	<div class="fs-gallery-body">
		<div class="fs-gallery-stage">
			{#if activeEntry?.kind === 'folder'}
				<FileSystemIcon kind="folder" size="10rem" class="fs-gallery-folder" />
			{:else if activeFile && settledPath !== activeFile.path}
				<span class="fs-gallery-spinner" role="status" aria-label="Loading preview"></span>
			{:else if activeFile}
				{#key activeFile.path}
					<div class="fs-gallery-stage-host">
						<FileSystemGalleryStage
							file={activeFile}
							{getFileUrl}
							{urlCache}
							{isDark}
							{onIsDarkChange}
							{loadPreviewImageUrl}
							{pageUrlCache}
							{renderFilePreview}
						/>
					</div>
				{/key}
			{/if}
		</div>
		{#if activeEntry}
			<aside class="fs-gallery-sidebar" aria-label="Details">
				<div class="fs-gallery-summary">
					{#if activeFile}
						<FileSystemFileVisual
							file={activeFile}
							width={(activeFile.previewAspectRatio ?? 0.78) > 1.2 ? '4rem' : '2.25rem'}
							previewAspectRatio={0.78}
							{renderFilePreview}
						/>
					{:else}
						<FileSystemIcon kind="folder" size="2rem" />
					{/if}
					<div class="fs-gallery-summary-text">
						{#if renamingPath === activeEntry.path}
							<FileSystemRenameInput
								name={activeEntry.name}
								onCommit={(name) => onRenameCommit(activeEntry, name)}
								onCancel={onRenameCancel}
							/>
						{:else}
							<div class="fs-gallery-name">{activeEntry.name}</div>
						{/if}
						<div class="fs-gallery-kind">
							{activeFile ? fileKindLabel(activeFile) : 'Folder'}{activeFileSize
								? ` - ${activeFileSize}`
								: ''}
						</div>
					</div>
				</div>
				<FileSystemInformation entry={activeEntry} {index} />
			</aside>
		{/if}
	</div>
</div>

<style>
	.fs-gallery {
		display: flex;
		flex-direction: column;
		height: 100%;
	}

	.fs-gallery-strip {
		box-sizing: border-box;
		order: 1;
		flex: none;
		width: 100%;
		padding: 0.5rem;
		overflow-x: auto;
		overflow-y: hidden;
		border-top: 1px solid var(--fs-border);
	}

	.fs-gallery-strip-track {
		position: relative;
		min-width: 100%;
		height: 3.5rem;
	}

	.fs-gallery-strip-tiles {
		position: absolute;
		inset-block: 0;
		display: flex;
		align-items: center;
		gap: 0.375rem;
	}

	.fs-gallery-tile {
		box-sizing: border-box;
		display: flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 3.5rem;
		height: 3.5rem;
		padding: 0.25rem;
		border: 1px solid transparent;
		border-radius: 0.375rem;
		background: none;
		color: inherit;
		outline: none;
		cursor: default;
	}

	.fs-gallery-tile.active {
		border-color: color-mix(in oklab, var(--fs-ring) 40%, transparent);
		background: var(--fs-accent);
	}

	.fs-gallery-tile:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-gallery-body {
		display: flex;
		flex: 1;
		min-height: 0;
	}

	.fs-gallery-stage {
		position: relative;
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		min-width: 0;
		min-height: 0;
		padding: 0.75rem;
	}

	.fs-gallery-stage-host {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0.75rem;
	}

	.fs-gallery-stage :global(.fs-gallery-folder) {
		max-height: 100%;
		filter: drop-shadow(0 4px 3px rgb(0 0 0 / 0.07));
	}

	.fs-gallery-spinner {
		width: 1.5rem;
		height: 1.5rem;
		border: 2px solid var(--fs-border);
		border-top-color: var(--fs-muted);
		border-radius: 999px;
		animation: fs-gallery-spin 0.8s linear infinite;
	}

	@media (prefers-reduced-motion: reduce) {
		.fs-gallery-spinner {
			animation: none;
		}
	}

	@keyframes fs-gallery-spin {
		to {
			transform: rotate(360deg);
		}
	}

	.fs-gallery-sidebar {
		box-sizing: border-box;
		display: none;
		flex: none;
		flex-direction: column;
		gap: 0.75rem;
		width: 16rem;
		padding: 1rem;
		overflow-y: auto;
		border-left: 1px solid var(--fs-border);
	}

	/* Upstream's sm:block: the sidebar follows the viewport, not the component. */
	@media (min-width: 640px) {
		.fs-gallery-sidebar {
			display: flex;
		}
	}

	.fs-gallery-summary {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	.fs-gallery-summary-text {
		flex: 1;
		min-width: 0;
	}

	.fs-gallery-name {
		font-size: 0.875rem;
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.fs-gallery-kind {
		font-size: 0.75rem;
		color: var(--fs-muted);
	}
</style>
