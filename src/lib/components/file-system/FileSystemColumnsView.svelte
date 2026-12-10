<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemColumnsView: Finder's Miller columns. One windowed listbox per
	folder from the open folder down to the selection, then a preview pane
	with Information for a selected file. Ported from
	apps/v4/components/extend/file-system.tsx (FileSystemColumnsView).
	Up/Down move among siblings, Left goes to the parent folder, Right into
	a folder's first child, letters type ahead in the active column, Enter
	or double-click opens, F2 renames (port addition). Upstream defers the
	trailing column with useDeferredValue; the port renders it at once.
-->
<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import FileSystemColumn from './FileSystemColumn.svelte';
	import FileSystemFileVisual from './FileSystemFileVisual.svelte';
	import FileSystemInformation from './FileSystemInformation.svelte';
	import { elementForPath } from './dom.js';
	import { fileKindLabel, formatByteSize } from './format.js';
	import { columnPathsFor, columnsKeyTarget, createTypeAhead, isTypeAheadKey } from './navigation.js';
	import { pathParent } from './tree.js';
	import type { FileEntry, FileSystemEntry } from './types.js';
	import type { FileSystemViewProps } from './view-props.js';

	let {
		currentPath,
		index,
		selectedPath,
		selectedEntry,
		onSelect,
		onOpen,
		renderFilePreview,
		loadPreviewImageUrl,
		pageUrlCache,
		loadingFolders,
		renamingPath,
		onRenameStart,
		onRenameCommit,
		onRenameCancel
	}: FileSystemViewProps = $props();

	const ARROW_KEYS = new Set(['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp']);

	let container = $state<HTMLDivElement | null>(null);
	const typeAhead = createTypeAhead();
	onDestroy(() => typeAhead.dispose());

	const columnPaths = $derived(columnPathsFor(currentPath, selectedEntry));
	// Roving tabindex: all columns together form one Tab stop (the selected
	// row when its column is shown, else the first row).
	const tabStopPath = $derived.by(() => {
		if (selectedPath) {
			for (const columnPath of columnPaths) {
				if (index.children.get(columnPath)?.some((entry) => entry.path === selectedPath)) {
					return selectedPath;
				}
			}
		}
		return index.children.get(columnPaths[0] ?? '')?.[0]?.path ?? null;
	});
	const selectedFile = $derived(
		selectedEntry?.kind === 'file' && selectedEntry.path.startsWith(currentPath)
			? (selectedEntry as FileEntry)
			: null
	);
	const selectedFileSize = $derived(selectedFile ? formatByteSize(selectedFile.size) : null);

	// Keep the deepest column in view as the trail grows.
	$effect(() => {
		void columnPaths.length;
		void selectedPath;
		if (container) container.scrollLeft = container.scrollWidth;
	});

	async function selectAndFocus(entry: FileSystemEntry): Promise<void> {
		onSelect(entry);
		const element = elementForPath(container, entry.path);
		if (element) {
			element.focus();
			return;
		}
		await tick();
		elementForPath(container, entry.path)?.focus();
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (event.target instanceof HTMLInputElement) return;
		if (ARROW_KEYS.has(event.key)) {
			const target = columnsKeyTarget(index, currentPath, selectedEntry, event.key);
			if (!target) return;
			event.preventDefault();
			void selectAndFocus(target);
			return;
		}
		if (event.key === 'F2') {
			if (!selectedEntry) return;
			event.preventDefault();
			onRenameStart(selectedEntry);
			return;
		}
		if (!isTypeAheadKey(event)) return;
		// Type-ahead moves within the active column's rows, like Finder.
		const siblings =
			selectedEntry && selectedEntry.path.startsWith(currentPath)
				? (index.children.get(selectedEntry.parentPath) ?? [])
				: (index.children.get(currentPath) ?? []);
		event.preventDefault();
		const match = typeAhead.next(
			event.key,
			siblings,
			siblings.findIndex((sibling) => sibling.path === selectedPath)
		);
		if (match) void selectAndFocus(match);
	}
</script>

<!-- Keys bubble up from the listbox rows; the container itself never takes focus. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div bind:this={container} class="fs-columns" onkeydown={onKeyDown}>
	<div class="fs-columns-track">
		{#each columnPaths as columnPath, columnIndex (columnPath || '(root)')}
			<FileSystemColumn
				entries={index.children.get(columnPath) ?? []}
				{index}
				isLoading={loadingFolders.has(columnPath)}
				{onOpen}
				{onSelect}
				selectedChildPath={selectedPath && pathParent(selectedPath) === columnPath
					? selectedPath
					: null}
				tabStopChildPath={tabStopPath && pathParent(tabStopPath) === columnPath ? tabStopPath : null}
				trailChildPath={columnPaths[columnIndex + 1] ?? null}
				{renamingPath}
				{onRenameCommit}
				{onRenameCancel}
			/>
		{/each}
		{#if selectedFile}
			<div class="fs-columns-preview">
				<div class="fs-columns-preview-body">
					<!-- Width derives from the aspect ratio so the thumbnail grows with
						the pane up to a 20rem height cap. -->
					<div
						class="fs-columns-preview-visual"
						style:max-width={`min(100%, ${(selectedFile.previewAspectRatio ?? 0.78) * 20}rem)`}
					>
						<FileSystemFileVisual
							file={selectedFile}
							{loadPreviewImageUrl}
							pageable
							{pageUrlCache}
							previewAspectRatio={0.78}
							{renderFilePreview}
						/>
					</div>
					<div class="fs-columns-preview-caption">
						<div class="fs-columns-preview-name">{selectedFile.name}</div>
						<div class="fs-columns-preview-kind">
							{fileKindLabel(selectedFile)}{selectedFileSize ? ` - ${selectedFileSize}` : ''}
						</div>
					</div>
					<FileSystemInformation entry={selectedFile} {index} />
				</div>
			</div>
		{/if}
	</div>
</div>

<style>
	.fs-columns {
		height: 100%;
		overflow-x: auto;
		overflow-y: hidden;
		overscroll-behavior-x: contain;
	}

	.fs-columns-track {
		display: flex;
		width: max-content;
		min-width: 100%;
		height: 100%;
	}

	.fs-columns-preview {
		box-sizing: border-box;
		flex: 1;
		min-width: 15rem;
		height: 100%;
		padding: 1rem;
		overflow-y: auto;
		contain: inline-size;
	}

	.fs-columns-preview-body {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 0.75rem;
		width: 100%;
		max-width: 32rem;
		margin: 0 auto;
	}

	.fs-columns-preview-visual {
		flex: none;
		width: 100%;
		margin: 0 auto;
	}

	.fs-columns-preview-caption {
		text-align: center;
	}

	.fs-columns-preview-name {
		font-size: 0.875rem;
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.fs-columns-preview-kind {
		font-size: 0.75rem;
		color: var(--fs-muted);
	}
</style>
