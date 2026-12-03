<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemListView: the list view, a windowed tree with Name, Date
	Modified, and Size columns. Ported from
	apps/v4/components/extend/file-system.tsx (FileSystemListView,
	FileSystemPierreTree). Upstream renders @pierre/trees; the port renders
	its own tree with the same behavior: folders first per level, column
	headers that toggle the sort, a click toggles a folder, double-click or
	Enter opens (folders navigate in), arrows move and select, letters type
	ahead, F2 renames (port addition). Searching or filtering opens every
	folder on the way to a match and highlights the matched text.
-->
<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import type { SvelteSet } from 'svelte/reactivity';
	import { computeWindow } from '../../virtual-list/window.js';
	import FileSystemIcon from './FileSystemIcon.svelte';
	import FileSystemRenameInput from './FileSystemRenameInput.svelte';
	import { elementForPath, observeScroll, observeSize } from './dom.js';
	import { formatByteSize, formatTimestamp } from './format.js';
	import { createTypeAhead, isTypeAheadKey, scrollOffsetToReveal } from './navigation.js';
	import { highlightMatch } from './search.js';
	import { listOrder, type FileSystemSortKey, type FileSystemSortState } from './sort.js';
	import { flattenVisibleEntries, folderHasChildren, pathParent } from './tree.js';
	import type { FileSystemEntry } from './types.js';
	import type { FileSystemViewProps } from './view-props.js';

	interface Props extends FileSystemViewProps {
		/** Accessible name of the tree (the open folder's name). */
		label: string;
		sort: FileSystemSortState;
		onSortColumnClick: (key: FileSystemSortKey) => void;
		/** The normalized search query, for match highlighting. */
		searchQuery: string;
		/** Non-empty while searching or filtering; changes with the query and filters. */
		revealKey: string;
		/** Folders the user expanded; owned by FileSystem so it survives view switches. */
		expanded: SvelteSet<string>;
		/** Called when a folder expands (lazy children load on demand). */
		onExpand?: (folderPath: string) => void;
	}

	let {
		currentPath,
		index,
		selectedPath,
		onSelect,
		onOpen,
		renamingPath,
		onRenameStart,
		onRenameCommit,
		onRenameCancel,
		label,
		sort,
		onSortColumnClick,
		searchQuery,
		revealKey,
		expanded,
		onExpand
	}: Props = $props();

	const ROW_HEIGHT = 28;
	const FALLBACK_VIEWPORT_HEIGHT = 480;
	const uid = $props.id();

	let viewport = $state<HTMLDivElement | null>(null);
	let viewportHeight = $state(0);
	let scrollTop = $state(0);
	let focusPath = $state<string | null>(null);
	const typeAhead = createTypeAhead();
	onDestroy(() => typeAhead.dispose());

	// While searching or filtering every folder on the way to a match opens,
	// like upstream's tree search; folders collapsed meanwhile are kept per
	// query, and the user's own disclosure returns once both clear.
	let revealCollapsed = $state.raw<{ key: string; paths: Set<string> }>({
		key: '',
		paths: new Set()
	});
	const openFolders: ReadonlySet<string> = $derived.by(() => {
		if (!revealKey) return expanded;
		const open = new Set<string>();
		for (const children of index.children.values()) {
			for (const child of children) {
				if (child.kind === 'folder' && child.path.startsWith(currentPath)) open.add(child.path);
			}
		}
		if (revealCollapsed.key === revealKey) {
			for (const path of revealCollapsed.paths) open.delete(path);
		}
		return open;
	});

	const rows = $derived(
		flattenVisibleEntries(index, openFolders, {
			rootPath: currentPath,
			order: (entries) => listOrder(entries, sort)
		})
	);
	const rowIndexByPath = $derived(new Map(rows.map((row, at) => [row.entry.path, at])));
	// aria-posinset/aria-setsize, since windowing keeps most rows out of the DOM.
	const positions = $derived.by(() => {
		const counts = new Map<string, number>();
		const position = new Map<string, number>();
		for (const row of rows) {
			const next = (counts.get(row.entry.parentPath) ?? 0) + 1;
			counts.set(row.entry.parentPath, next);
			position.set(row.entry.path, next);
		}
		return { counts, position };
	});
	const range = $derived(
		computeWindow({
			itemCount: rows.length,
			itemHeight: ROW_HEIGHT,
			viewportHeight: viewportHeight || FALLBACK_VIEWPORT_HEIGHT,
			scrollTop,
			overscan: 12
		})
	);
	const windowRows = $derived(
		rows.slice(range.start, range.end).map((row, offset) => ({ ...row, at: range.start + offset }))
	);
	// Roving tabindex: the focused row, or its nearest visible ancestor once a
	// folder above it collapses, so the tree always keeps one Tab stop.
	const tabbedPath = $derived.by(() => {
		let path = focusPath ?? selectedPath;
		while (path && !rowIndexByPath.has(path)) path = pathParent(path) || null;
		const at = path ? (rowIndexByPath.get(path) ?? -1) : -1;
		if (at >= range.start && at < range.end) return path;
		return windowRows[0]?.entry.path ?? null;
	});

	function isOpen(entry: FileSystemEntry): boolean {
		return entry.kind === 'folder' && openFolders.has(entry.path);
	}

	function setOpen(entry: FileSystemEntry, open: boolean): void {
		if (entry.kind !== 'folder') return;
		if (revealKey) {
			const paths = new Set(revealCollapsed.key === revealKey ? revealCollapsed.paths : []);
			if (open) paths.delete(entry.path);
			else paths.add(entry.path);
			revealCollapsed = { key: revealKey, paths };
			return;
		}
		if (open) {
			expanded.add(entry.path);
			onExpand?.(entry.path);
		} else {
			expanded.delete(entry.path);
		}
	}

	function toggle(entry: FileSystemEntry): void {
		setOpen(entry, !isOpen(entry));
	}

	function reveal(path: string): void {
		if (!viewport || viewport.clientHeight === 0) return;
		const offset = scrollOffsetToReveal({
			index: rowIndexByPath.get(path) ?? -1,
			itemSize: ROW_HEIGHT,
			itemStride: ROW_HEIGHT,
			scrollStart: viewport.scrollTop,
			viewportSize: viewport.clientHeight
		});
		if (offset !== null) viewport.scrollTop = offset;
	}

	async function focusRow(path: string): Promise<void> {
		focusPath = path;
		reveal(path);
		const element = elementForPath(viewport, path);
		if (element) {
			element.focus();
			return;
		}
		await tick();
		elementForPath(viewport, path)?.focus();
	}

	// Like upstream, keyboard moves select the entry they reach.
	function moveTo(entry: FileSystemEntry | undefined): void {
		if (!entry) return;
		void focusRow(entry.path);
		onSelect(entry);
	}

	function onRowKeyDown(event: KeyboardEvent, entry: FileSystemEntry): void {
		if (event.target instanceof HTMLInputElement) return;
		const at = rowIndexByPath.get(entry.path) ?? -1;
		switch (event.key) {
			case 'ArrowDown':
				event.preventDefault();
				moveTo(rows[at + 1]?.entry);
				break;
			case 'ArrowUp':
				event.preventDefault();
				moveTo(rows[at - 1]?.entry);
				break;
			case 'Home':
				event.preventDefault();
				moveTo(rows[0]?.entry);
				break;
			case 'End':
				event.preventDefault();
				moveTo(rows[rows.length - 1]?.entry);
				break;
			case 'ArrowRight': {
				if (entry.kind !== 'folder') break;
				event.preventDefault();
				if (!isOpen(entry)) setOpen(entry, true);
				else moveTo(rows[at + 1]?.depth === rows[at].depth + 1 ? rows[at + 1].entry : undefined);
				break;
			}
			case 'ArrowLeft': {
				event.preventDefault();
				if (isOpen(entry)) setOpen(entry, false);
				else if (entry.parentPath !== currentPath) moveTo(index.folders.get(entry.parentPath));
				break;
			}
			// Like upstream: Enter navigates into a folder or opens a file.
			case 'Enter':
				event.preventDefault();
				onSelect(entry);
				onOpen(entry);
				break;
			case 'F2':
				event.preventDefault();
				onRenameStart(entry);
				break;
			default: {
				if (!isTypeAheadKey(event)) return;
				event.preventDefault();
				const visible = rows.map((row) => row.entry);
				moveTo(typeAhead.next(event.key, visible, at) ?? undefined);
			}
		}
	}

	async function finishRename(entry: FileSystemEntry, name: string | null): Promise<void> {
		if (name === null) onRenameCancel();
		else onRenameCommit(entry, name);
		await tick();
		void focusRow(entry.path);
	}

	function dateCell(entry: FileSystemEntry): string {
		return formatTimestamp(entry.updatedAt ?? entry.createdAt) ?? '—';
	}

	function sizeCell(entry: FileSystemEntry): string {
		if (entry.kind === 'file') return formatByteSize(entry.size) ?? '—';
		const count = index.children.get(entry.path)?.length;
		if (count === undefined) return '—';
		return `${count} ${count === 1 ? 'item' : 'items'}`;
	}

	const COLUMNS: { key: FileSystemSortKey; label: string; class: string }[] = [
		{ key: 'name', label: 'Name', class: 'fs-col-name' },
		{ key: 'updatedAt', label: 'Date Modified', class: 'fs-col-date' },
		{ key: 'size', label: 'Size', class: 'fs-col-size' }
	];
</script>

<div class="fs-list">
	<div class="fs-list-header">
		{#each COLUMNS as column (column.key)}
			<button
				type="button"
				class={['fs-list-column', column.class]}
				class:active={sort.key === column.key}
				onclick={() => onSortColumnClick(column.key)}
			>
				{column.label}
				{#if sort.key === column.key}
					<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
						<path
							d={sort.direction === 'asc' ? 'm18 15-6-6-6 6' : 'm6 9 6 6 6-6'}
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				{/if}
			</button>
		{/each}
	</div>
	<div
		bind:this={viewport}
		class="fs-list-viewport"
		{@attach observeSize((size) => (viewportHeight = size.height))}
		{@attach observeScroll((offset) => (scrollTop = offset.top))}
	>
		<div role="tree" aria-label={label} class="fs-tree" style:height={`${rows.length * ROW_HEIGHT}px`}>
			{#each windowRows as row (row.entry.path)}
				{@const entry = row.entry}
				{@const isSelected = selectedPath === entry.path}
				{@const open = isOpen(entry)}
				<div
					role="treeitem"
					data-path={entry.path}
					aria-label={entry.name}
					aria-describedby={`${uid}-meta-${row.at}`}
					aria-selected={isSelected}
					aria-expanded={entry.kind === 'folder' ? open : undefined}
					aria-level={row.depth + 1}
					aria-setsize={positions.counts.get(entry.parentPath)}
					aria-posinset={positions.position.get(entry.path)}
					tabindex={tabbedPath === entry.path ? 0 : -1}
					class="fs-row"
					class:selected={isSelected}
					style:top={`${row.at * ROW_HEIGHT}px`}
					style:--fs-depth={row.depth}
					onclick={() => {
						onSelect(entry);
						if (entry.kind === 'folder') toggle(entry);
					}}
					ondblclick={() => onOpen(entry)}
					onfocus={() => {
						focusPath = entry.path;
					}}
					onkeydown={(event) => onRowKeyDown(event, entry)}
				>
					{#if entry.kind === 'folder' && (folderHasChildren(index, entry) || open)}
						<!-- Like upstream, the chevron is decoration: the row's aria-expanded
							carries the state and ArrowRight or ArrowLeft toggle it, so this
							mouse target stays out of the accessibility tree. -->
						<span
							class="fs-chevron"
							class:open
							aria-hidden="true"
							data-testid="file-system-toggle"
							onclick={(event) => {
								event.stopPropagation();
								toggle(entry);
							}}
							ondblclick={(event) => event.stopPropagation()}
						>
							<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
								<path d="m9 18 6-6-6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
							</svg>
						</span>
					{:else}
						<span class="fs-chevron-spacer" aria-hidden="true"></span>
					{/if}
					{#if entry.kind === 'folder'}
						<FileSystemIcon kind="folder" size="14px" />
					{:else if entry.previewImageUrls?.[0] ?? entry.previewImageUrl}
						<img
							class="fs-row-cover"
							src={entry.previewImageUrls?.[0] ?? entry.previewImageUrl}
							alt=""
							draggable="false"
						/>
					{:else}
						<FileSystemIcon fileName={entry.name} size="1rem" />
					{/if}
					{#if renamingPath === entry.path}
						<FileSystemRenameInput
							name={entry.name}
							onCommit={(name) => finishRename(entry, name)}
							onCancel={() => finishRename(entry, null)}
						/>
					{:else}
						<span class="fs-row-name">
							{#each highlightMatch(entry.name, searchQuery) as segment, segmentIndex (segmentIndex)}
								{#if segment.match}<mark>{segment.text}</mark>{:else}{segment.text}{/if}
							{/each}
						</span>
					{/if}
					<span class="fs-row-meta" id={`${uid}-meta-${row.at}`}>
						<span class="fs-col-date">{dateCell(entry)}</span>
						<span class="fs-col-size">{sizeCell(entry)}</span>
					</span>
				</div>
			{/each}
		</div>
	</div>
</div>

<style>
	.fs-list {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}

	.fs-list-header {
		display: flex;
		flex: none;
		align-items: center;
		padding: 0.25rem 1.5rem 0.25rem 46px;
		border-bottom: 1px solid var(--fs-border);
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--fs-muted);
	}

	.fs-list-column {
		display: flex;
		align-items: center;
		gap: 0.125rem;
		padding: 0.125rem 0;
		border: none;
		border-radius: 0.25rem;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.fs-list-column:hover,
	.fs-list-column.active {
		color: var(--fs-fg);
	}

	.fs-list-column:focus-visible {
		outline: 2px solid var(--fs-ring);
	}

	.fs-col-name {
		flex: 1;
		min-width: 0;
	}

	.fs-col-date {
		width: 11rem;
		flex: none;
		text-align: left;
	}

	.fs-col-size {
		width: 5rem;
		flex: none;
		text-align: right;
		justify-content: flex-end;
	}

	.fs-list-header .fs-col-size {
		justify-content: flex-start;
	}

	.fs-list-viewport {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
	}

	.fs-tree {
		position: relative;
		margin: 0 1rem;
	}

	.fs-row {
		position: absolute;
		inset-inline: 0;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		gap: 0.375rem;
		height: 28px;
		padding: 0 0.5rem 0 calc(var(--fs-depth, 0) * 1.25rem + 0.25rem);
		border-radius: 0.375rem;
		font-size: 0.8125rem;
		cursor: default;
		outline: none;
	}

	.fs-row:not(.selected):hover {
		background: color-mix(in oklab, var(--fs-accent) 50%, transparent);
	}

	.fs-row.selected {
		background: var(--fs-primary);
		color: var(--fs-primary-fg);
	}

	.fs-row:focus-visible {
		box-shadow: inset 0 0 0 2px var(--fs-ring);
	}

	.fs-chevron {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 16px;
		height: 16px;
		border-radius: 0.25rem;
		color: var(--fs-muted);
		cursor: pointer;
	}

	.fs-row.selected .fs-chevron {
		color: inherit;
	}

	.fs-chevron svg {
		transition: transform 0.1s ease-in-out;
	}

	.fs-chevron.open svg {
		transform: rotate(90deg);
	}

	.fs-chevron-spacer {
		flex: none;
		width: 16px;
	}

	.fs-row-cover {
		flex: none;
		width: 1rem;
		height: 1rem;
		border-radius: 3px;
		background: #ffffff;
		object-fit: cover;
	}

	.fs-row-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.fs-row-name mark {
		border-radius: 2px;
		background: var(--fs-highlight);
		color: inherit;
	}

	.fs-row-meta {
		display: flex;
		flex: none;
		font-size: 0.75rem;
		color: var(--fs-muted);
		white-space: nowrap;
	}

	.fs-row.selected .fs-row-meta {
		color: inherit;
	}
</style>
