<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystem: a Finder-style browser for a flat file manifest (S3/R2
	listings). Icons, list, columns, and gallery views; back/forward
	navigation; search; sort; filters (file type, date modified, date
	created); lazy folders (loadChildren); page thumbnails with a pager; and
	a built-in viewer. Ported from apps/v4/components/extend/file-system.tsx
	(FileSystem).

	Props match upstream: items, className, title, defaultView, view,
	onViewChange, defaultPath, onSelectionChange, onFileOpen, getFileUrl,
	loadChildren, renderFilePreview, loadPreviewImageUrl.

	Deliberate changes vs the React version:
	- renderFilePreview is a Svelte snippet taking the file instead of a
	  function returning React nodes. `class` is accepted alongside className.
	- The list view renders the port's own windowed tree (folders first per
	  level, like @pierre/trees) instead of @pierre/trees; clicking a folder
	  row selects it and toggles it.
	- The built-in viewer uses the port's PdfViewer, DocxViewer, PptxViewer,
	  XlsxViewer, and (port addition) CsvTsvViewer, loaded with dynamic
	  import(). Text and code files also open in the viewer as plain text
	  (port addition); upstream opens them in a new tab. Like upstream, the
	  four most recently shown previews stay mounted in a keep-alive pool
	  shared by the gallery stage and the viewer dialog. Idle ones wait in a
	  hidden holder instead of upstream's detached nodes, and all four stay
	  there (upstream keeps three attached to the gallery).
	  The port's XlsxViewer has no toolbarActions slot, so the XLSX, CSV, and
	  text dialogs show a title bar with the name and close button, and the
	  XLSX viewer's own toolbar (row count, theme switch) is hidden there.
	- getFileUrl results are not cached for the component's lifetime, since
	  presigned URLs expire. A preview still mounted in the pool keeps its
	  URL (no reload); a fresh open (no mounted preview, or onFileOpen)
	  calls getFileUrl again, and an evicted preview's URL is dropped.
	- The columns view renders the trailing column at once (no deferral).
	- The header layout follows the root's measured width at upstream's
	  breakpoints instead of container queries, so the viewer dialog (fixed
	  position) is not clipped by a container.
	- Dark mode is parent-controlled (isDark). The viewers follow isDark and
	  report their own theme toggles through onIsDarkChange; the file system
	  itself renders no theme switch.
	- File-type icons are the port's own small set instead of the
	  @pierre/trees sprite sheet; the folder glyph matches upstream.
	- Port additions: bind:selectedPath, onRename, renamable (inline F2
	  rename in every view), and Home/End in the icon grid.
-->
<script lang="ts">
	import { tick, untrack, type Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { resolveIsDark } from '../../dark-mode.js';
	import FileSystemColumnsView from './FileSystemColumnsView.svelte';
	import FileSystemDateRangeDialog from './FileSystemDateRangeDialog.svelte';
	import FileSystemFilterMenu from './FileSystemFilterMenu.svelte';
	import FileSystemFilterPill from './FileSystemFilterPill.svelte';
	import FileSystemGalleryStage from './FileSystemGalleryStage.svelte';
	import FileSystemGalleryView from './FileSystemGalleryView.svelte';
	import FileSystemIconsView from './FileSystemIconsView.svelte';
	import FileSystemListView from './FileSystemListView.svelte';
	import FileSystemModal from './FileSystemModal.svelte';
	import FileSystemSearchField from './FileSystemSearchField.svelte';
	import FileSystemSelect from './FileSystemSelect.svelte';
	import FileSystemViewer from './FileSystemViewer.svelte';
	import { elementForPath, observeSize } from './dom.js';
	import {
		applyCustomDateRange,
		createFileFilter,
		fileTypeOptions as buildFileTypeOptions,
		isCustomDateRangeValue,
		removeFilter,
		setDatePresetFilter,
		setFilterDatePreset,
		setFilterOperator,
		toggleFileTypeFilter,
		type FileSystemDateFilterType,
		type FileSystemFilter,
		type FileSystemFilterOperator
	} from './filters.js';
	import { fileIconColorVariables } from './icons.js';
	import {
		createHistory,
		goBackHistory,
		goForwardHistory,
		headerLayoutForWidth,
		IPAD_MIN_WIDTH,
		navigateHistory
	} from './navigation.js';
	import { computeVisiblePaths, filterIndex, normalizeSearchQuery } from './search.js';
	import {
		applySortKey,
		DEFAULT_SORT,
		SORT_OPTIONS,
		sortIndex,
		toggleSortColumn,
		type FileSystemSortKey,
		type FileSystemSortState
	} from './sort.js';
	import { buildFileSystemIndex, normalizeFolderPath, pathName, renameEntries } from './tree.js';
	import type {
		FileEntry,
		FileSystemEntry,
		FileSystemFileItem,
		FileSystemItem,
		FileSystemLoadChildrenArgs,
		FileSystemLoadChildrenResult,
		FileSystemView
	} from './types.js';
	import {
		resolveFileUrl,
		viewerKindForFile,
		type FileSystemGetFileUrl,
		type FileSystemViewerKind
	} from './viewer.js';
	import type { FileSystemViewProps } from './view-props.js';

	interface Props {
		/** Flat manifest. Folders are optional; missing prefixes are inferred from file paths. */
		items: FileSystemItem[];
		className?: string;
		/** Alias of the upstream `className`. */
		class?: string;
		/** Label for the root folder. */
		title?: string;
		/** Initial view when `view` is not controlled. Defaults to `"icons"`. */
		defaultView?: FileSystemView;
		/** Controlled view. */
		view?: FileSystemView;
		onViewChange?: (view: FileSystemView) => void;
		/** Folder prefix to open initially, e.g. `"invoices/"`. */
		defaultPath?: string;
		/** Path of the selected entry. Two-way bindable (port addition). */
		selectedPath?: string | null;
		onSelectionChange?: (item: FileSystemItem | null) => void;
		/**
		 * Called when a file is opened (double-click or Enter) with its `url` or
		 * the getFileUrl result. Replaces the built-in viewer when given.
		 */
		onFileOpen?: (file: FileSystemFileItem, url: string | null) => void;
		/** Resolve a URL (e.g. presigned) for a file without one. */
		getFileUrl?: FileSystemGetFileUrl;
		/** Load a lazy folder's children (`hasChildren: true`), page by page. */
		loadChildren?: (args: FileSystemLoadChildrenArgs) => Promise<FileSystemLoadChildrenResult>;
		/** Custom thumbnail for files without preview images. */
		renderFilePreview?: Snippet<[FileSystemFileItem]>;
		/** Load a page thumbnail past the eager `previewImageUrls` (pager). */
		loadPreviewImageUrl?: (file: FileSystemFileItem, pageIndex: number) => Promise<string | null>;
		/** Called when an inline rename commits; the name applies locally (port addition). */
		onRename?: (item: FileSystemItem, name: string) => void;
		/** Whether inline rename (F2) is available. Defaults to `true` (port addition). */
		renamable?: boolean;
		isDark?: boolean;
		/** Called when a viewer's own theme toggle changes the theme. */
		onIsDarkChange?: (isDark: boolean) => void;
	}

	let {
		items,
		className = '',
		class: classProp = '',
		title = 'Files',
		defaultView = 'icons',
		view,
		onViewChange,
		defaultPath = '',
		selectedPath = $bindable(null),
		onSelectionChange,
		onFileOpen,
		getFileUrl,
		loadChildren,
		renderFilePreview,
		loadPreviewImageUrl,
		onRename,
		renamable = true,
		isDark = false,
		onIsDarkChange
	}: Props = $props();

	const VIEW_OPTIONS: { value: FileSystemView; label: string }[] = [
		{ value: 'icons', label: 'Grid' },
		{ value: 'list', label: 'List' },
		{ value: 'columns', label: 'Columns' },
		{ value: 'gallery', label: 'Gallery' }
	];

	// `defaultView` seeds the uncontrolled view once.
	// svelte-ignore state_referenced_locally
	let internalView = $state<FileSystemView>(defaultView);
	const currentView = $derived(view ?? internalView);

	let loadedItems = $state.raw<FileSystemItem[]>([]);
	const renames = new SvelteMap<string, string>();
	const index = $derived(
		renameEntries(
			buildFileSystemIndex(loadedItems.length ? [...items, ...loadedItems] : items),
			renames
		)
	);

	// `defaultPath` seeds the history once.
	// svelte-ignore state_referenced_locally
	let history = $state.raw(createHistory(normalizeFolderPath(defaultPath)));
	const currentPath = $derived(history.stack[history.index] ?? '');
	const canGoBack = $derived(history.index > 0);
	const canGoForward = $derived(history.index < history.stack.length - 1);

	const selectedEntry = $derived(
		selectedPath === null
			? null
			: (index.files.get(selectedPath) ?? index.folders.get(selectedPath) ?? null)
	);

	let searchInput = $state('');
	let searchExpanded = $state(false);
	let searchField = $state<ReturnType<typeof FileSystemSearchField> | null>(null);
	const searchQuery = $derived(normalizeSearchQuery(searchInput));
	const isSearching = $derived(searchQuery.length > 0);

	let sort = $state.raw<FileSystemSortState>(DEFAULT_SORT);
	let filters = $state.raw<FileSystemFilter[]>([]);
	let filterId = 0;
	const hasActiveFilters = $derived(filters.length > 0);
	const fileFilter = $derived(createFileFilter(filters));
	const visiblePaths = $derived(
		computeVisiblePaths({ index, currentPath, query: searchQuery, fileFilter })
	);
	const viewIndex = $derived(sortIndex(filterIndex(index, visiblePaths), sort));
	const currentEntries = $derived(viewIndex.children.get(currentPath) ?? []);
	const fileTypeOptions = $derived(buildFileTypeOptions(index));
	const revealKey = $derived(
		isSearching || hasActiveFilters
			? `${currentPath}\n${searchQuery}\n${JSON.stringify(filters)}`
			: ''
	);
	const listExpanded = new SvelteSet<string>();

	let renamingPath = $state<string | null>(null);
	const pageUrlCache = new Map<string, string>();
	const urlCache = new Map<string, string>();
	let openedFile = $state.raw<{ file: FileEntry; kind: FileSystemViewerKind; url: string } | null>(
		null
	);
	// A file whose getFileUrl lookup failed: the dialog shows the error instead.
	let failedFile = $state.raw<FileEntry | null>(null);
	// Upstream GALLERY_STAGE_POOL_SIZE: recently shown previews stay mounted,
	// so returning to one skips the download and parse.
	const STAGE_POOL_SIZE = 4;
	// Insertion order; recency lives apart so admissions never reorder the pool.
	let stagePool = $state.raw<string[]>([]);
	const stageRecency = new Map<string, number>();
	let stageClock = 0;
	const stageHosts = new SvelteMap<string, HTMLElement>();
	let dialogStageHost = $state<HTMLElement | null>(null);
	const dialogStagePath = $derived(
		openedFile && openedFile.kind !== 'image' ? openedFile.file.path : null
	);
	let dateRangeDialog = $state.raw<{
		type: FileSystemDateFilterType;
		initialRange?: { from: Date; to: Date };
	} | null>(null);

	let root = $state<HTMLDivElement | null>(null);
	let width = $state(0);
	const headerLayout = $derived(headerLayoutForWidth(width));
	const isBelowIpadWidth = $derived(width > 0 && width < IPAD_MIN_WIDTH);
	const dark = $derived(resolveIsDark(isDark));
	const currentFolderName = $derived(currentPath === '' ? title : pathName(currentPath) || title);

	// Lazy folders: children load on navigation, expansion, or selection.
	const requestedFolders = new Set<string>();
	const loading = new SvelteSet<string>();
	// Folders whose load failed, with the cursor of the page to resume from.
	const failedFolders = new SvelteMap<string, string | null>();
	const isLoadingCurrentFolder = $derived(loading.has(currentPath));
	const currentFolderFailed = $derived(failedFolders.has(currentPath) && !isLoadingCurrentFolder);

	function ensureChildren(folderPath: string): void {
		if (!loadChildren) return;
		const folder = index.folders.get(folderPath);
		if (!folder?.hasChildren) return;
		const resumeCursor = failedFolders.get(folderPath);
		// Children already present mean the folder is complete, unless a page failed.
		if (resumeCursor === undefined && index.children.get(folderPath)?.length) return;
		if (requestedFolders.has(folderPath)) return;
		requestedFolders.add(folderPath);
		failedFolders.delete(folderPath);
		loading.add(folderPath);
		const load = loadChildren;
		void (async () => {
			let cursor: string | null = resumeCursor ?? null;
			try {
				do {
					const result: FileSystemLoadChildrenResult = await load({ cursor, path: folderPath });
					if (result.items.length) loadedItems = [...loadedItems, ...result.items];
					cursor = result.nextCursor ?? null;
				} while (cursor);
			} catch (error) {
				console.error(`FileSystem: loadChildren failed for "${folderPath}"`, error);
				requestedFolders.delete(folderPath);
				failedFolders.set(folderPath, cursor);
			} finally {
				loading.delete(folderPath);
			}
		})();
	}

	// The open folder's children load whenever it changes (async I/O).
	$effect(() => {
		const path = currentPath;
		untrack(() => ensureChildren(path));
	});

	function setView(next: FileSystemView): void {
		internalView = next;
		onViewChange?.(next);
	}

	// Like upstream: re-selecting the same entry is a no-op.
	function select(entry: FileSystemEntry | null): void {
		const path = entry?.path ?? null;
		if (selectedPath === path) return;
		selectedPath = path;
		onSelectionChange?.(entry);
	}

	// Selecting a lazy folder (columns view, keyboard) prefetches its children.
	function selectAndPrefetch(entry: FileSystemEntry | null): void {
		select(entry);
		if (entry?.kind === 'folder') ensureChildren(entry.path);
	}

	// A query or filter change can hide the selected entry out from under the views.
	function dropHiddenSelection(): void {
		if (visiblePaths && selectedPath !== null && !visiblePaths.has(selectedPath)) select(null);
	}

	function setSearch(value: string): void {
		searchInput = value;
		dropHiddenSelection();
	}

	function setFilters(next: FileSystemFilter[]): void {
		filters = next;
		dropHiddenSelection();
	}

	function nextFilterId(): string {
		filterId += 1;
		return `filter-${filterId}`;
	}

	// Navigation unmounts the focused entry, dropping focus to <body> and the
	// ⌘F shortcut with it; reclaim focus onto the root when that happens.
	async function reclaimFocus(): Promise<void> {
		await tick();
		if (root && (document.activeElement === document.body || !document.activeElement)) {
			root.focus({ preventScroll: true });
		}
	}

	function navigateTo(folderPath: string): void {
		openRequest += 1;
		const path = normalizeFolderPath(folderPath);
		history = navigateHistory(history, path);
		// Navigation exits search, like Finder.
		searchInput = '';
		select(null);
		ensureChildren(path);
		void reclaimFocus();
	}

	function goBack(): void {
		openRequest += 1;
		history = goBackHistory(history);
		searchInput = '';
		select(null);
	}

	function goForward(): void {
		openRequest += 1;
		history = goForwardHistory(history);
		searchInput = '';
		select(null);
	}

	/** Admits a file to the pool, evicting the least recently shown beyond the cap. */
	function poolStagePath(path: string): void {
		untrack(() => {
			if (!index.files.has(path)) return;
			stageRecency.set(path, ++stageClock);
			if (stagePool.includes(path)) return;
			const next = [...stagePool, path];
			if (next.length > STAGE_POOL_SIZE) {
				const evicted = next.reduce((oldest, candidate) =>
					(stageRecency.get(candidate) ?? 0) < (stageRecency.get(oldest) ?? 0) ? candidate : oldest
				);
				stageRecency.delete(evicted);
				// Its URL may expire before it mounts again, so the next open presigns.
				urlCache.delete(evicted);
				next.splice(next.indexOf(evicted), 1);
			}
			stagePool = next;
		});
	}

	/** The gallery's stage element for `path`: pools the file and hosts its preview. */
	function stageHost(path: string): Attachment<HTMLElement> {
		return (element) => {
			poolStagePath(path);
			untrack(() => stageHosts.set(path, element));
			return () => {
				if (untrack(() => stageHosts.get(path)) === element) stageHosts.delete(path);
			};
		};
	}

	const dialogHost: Attachment<HTMLElement> = (element) => {
		dialogStageHost = element;
		return () => {
			if (dialogStageHost === element) dialogStageHost = null;
		};
	};

	/** Moves a pooled preview into its current host; without one it waits in the hidden holder. */
	function placeStage(path: string): Attachment<HTMLElement> {
		return (container) => {
			const slot = container.parentElement;
			const host = dialogStagePath === path ? dialogStageHost : stageHosts.get(path);
			host?.appendChild(container);
			return () => slot?.appendChild(container);
		};
	}

	// Bumped by each open, close, and navigation; a URL that resolves late is dropped.
	let openRequest = 0;

	function closeFile(): void {
		openRequest += 1;
		openedFile = null;
		failedFile = null;
	}

	async function openFile(file: FileEntry): Promise<void> {
		const request = ++openRequest;
		failedFile = null;
		const kind = viewerKindForFile(file);
		// Port divergence: presigned URLs expire, so only a preview still mounted
		// in the pool reuses its URL (no reload); every other open presigns again.
		const refresh = Boolean(onFileOpen) || !stagePool.includes(file.path);
		let url: string | null;
		try {
			url = await resolveFileUrl(file, getFileUrl, urlCache, { refresh });
		} catch {
			// resolveFileUrl logged it; onFileOpen never sees a failed lookup as a null URL.
			if (request === openRequest) failedFile = file;
			return;
		}
		const isCurrent = request === openRequest;
		const willPool = isCurrent && !onFileOpen && kind !== null && kind !== 'image' && url !== null;
		// The cache serves mounted previews only, so a gallery stage mounted later presigns afresh.
		if (!willPool && !stagePool.includes(file.path)) urlCache.delete(file.path);
		if (!isCurrent) return;
		if (onFileOpen) {
			onFileOpen(file, url);
			return;
		}
		if (kind && url) {
			// The dialog reuses an already mounted preview (and leaves it to the gallery).
			if (kind !== 'image') poolStagePath(file.path);
			openedFile = { file, kind, url };
		} else if (url && typeof window !== 'undefined') {
			window.open(url, '_blank', 'noopener,noreferrer');
		}
	}

	function openEntry(entry: FileSystemEntry): void {
		if (entry.kind === 'folder') navigateTo(entry.path);
		else void openFile(entry);
	}

	function startRename(entry: FileSystemEntry): void {
		if (renamable) renamingPath = entry.path;
	}

	async function finishRename(entry: FileSystemEntry, name: string | null): Promise<void> {
		renamingPath = null;
		const next = name?.trim();
		if (next && next !== entry.name) {
			renames.set(entry.path, next);
			onRename?.(entry, next);
		}
		await tick();
		if (root && !root.contains(document.activeElement)) elementForPath(root, entry.path)?.focus();
	}

	function openDateRangeDialog(type: FileSystemDateFilterType): void {
		const existing = filters.find((filter) => filter.type === type);
		dateRangeDialog = {
			type,
			initialRange:
				existing && isCustomDateRangeValue(existing.value)
					? { from: new Date(existing.value[0]), to: new Date(existing.value[1]) }
					: undefined
		};
	}

	function onRootKeyDown(event: KeyboardEvent): void {
		// ⌘F focuses the toolbar search while focus is inside the component.
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
			event.preventDefault();
			void searchField?.focus();
		}
	}

	function onTabKeyDown(event: KeyboardEvent, at: number): void {
		const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
		let next = -1;
		if (step) next = (at + step + VIEW_OPTIONS.length) % VIEW_OPTIONS.length;
		else if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = VIEW_OPTIONS.length - 1;
		if (next === -1) return;
		event.preventDefault();
		setView(VIEW_OPTIONS[next].value);
		const tabs = (event.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLElement>(
			'[role="tab"]'
		);
		tabs?.[next]?.focus();
	}

	const viewProps: FileSystemViewProps = $derived({
		currentPath,
		entries: currentEntries,
		index: viewIndex,
		selectedPath,
		selectedEntry,
		onSelect: selectAndPrefetch,
		onOpen: openEntry,
		renderFilePreview,
		loadPreviewImageUrl,
		pageUrlCache,
		loadingFolders: loading,
		renamingPath,
		onRenameStart: startRename,
		onRenameCommit: (entry, name) => void finishRename(entry, name),
		onRenameCancel: () => {
			const entry = renamingPath ? (index.files.get(renamingPath) ?? index.folders.get(renamingPath)) : null;
			if (entry) void finishRename(entry, null);
			else renamingPath = null;
		}
	});
</script>

{#snippet viewIcon(value: FileSystemView)}
	<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
		{#if value === 'icons'}
			<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" />
		{:else if value === 'list'}
			<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
		{:else if value === 'columns'}
			<path d="M4 4h16v16H4zM9.5 4v16M14.5 4v16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" />
		{:else}
			<path d="M4 4h16v11H4zM4 19h3M10.5 19h3M17 19h3" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
		{/if}
	</svg>
{/snippet}

{#snippet closePreview()}
	<button
		type="button"
		aria-label="Close preview"
		class="fs-icon-button fs-close-preview"
		onclick={closeFile}
	>
		<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
			<path d="M18 6 6 18M6 6l12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
		</svg>
	</button>
{/snippet}

<!-- The root only catches ⌘F from its focused descendants. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	bind:this={root}
	tabindex="-1"
	data-slot="file-system"
	data-testid="file-system"
	data-header-layout={headerLayout}
	class={['file-system', classProp, className]}
	class:dark
	data-theme={dark ? 'dark' : 'light'}
	style={fileIconColorVariables(dark ? 1 : 0)}
	onkeydown={onRootKeyDown}
	{@attach observeSize((size) => (width = size.width))}
>
	<div class="fs-header">
		<div class="fs-header-start">
			<button
				type="button"
				aria-label="Back"
				title="Back"
				class="fs-icon-button"
				disabled={!canGoBack}
				onclick={goBack}
			>
				<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
					<path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
			<button
				type="button"
				aria-label="Forward"
				title="Forward"
				class="fs-icon-button"
				disabled={!canGoForward}
				onclick={goForward}
			>
				<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
					<path d="m9 18 6-6-6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</button>
			{#if headerLayout !== 'minimal'}
				<span class="fs-folder-name">{currentFolderName}</span>
			{/if}
		</div>
		{#if headerLayout !== 'full' || isBelowIpadWidth}
			<FileSystemSelect
				label="View"
				value={currentView}
				options={VIEW_OPTIONS}
				onValueChange={setView}
				align="start"
			>
				{#snippet triggerContent()}
					{@render viewIcon(currentView)}
				{/snippet}
				{#snippet optionContent(option)}
					{@render viewIcon(option.value)}
					{option.label}
				{/snippet}
			</FileSystemSelect>
		{:else}
			<div role="tablist" aria-label="View" class="fs-tabs">
				{#each VIEW_OPTIONS as option, at (option.value)}
					<button
						type="button"
						role="tab"
						aria-label={`${option.label} view`}
						aria-selected={currentView === option.value}
						tabindex={currentView === option.value ? 0 : -1}
						title={option.label}
						class="fs-tab"
						class:active={currentView === option.value}
						onclick={() => setView(option.value)}
						onkeydown={(event) => onTabKeyDown(event, at)}
					>
						{@render viewIcon(option.value)}
					</button>
				{/each}
			</div>
		{/if}
		<div class="fs-header-end">
			<FileSystemSelect
				label="Sort by"
				value={sort.key}
				options={SORT_OPTIONS.map((option) => ({ value: option.key, label: option.label }))}
				onValueChange={(key: FileSystemSortKey) => (sort = applySortKey(sort, key))}
				align="end"
			>
				{#snippet triggerContent()}
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
						<path d="M3 7h10M3 12h7M3 17h4M17 4v16m0 0-3-3m3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
					</svg>
					{#if headerLayout === 'full' && !isBelowIpadWidth}
						{SORT_OPTIONS.find((option) => option.key === sort.key)?.triggerLabel}
					{/if}
				{/snippet}
			</FileSystemSelect>
			<FileSystemFilterMenu
				{fileTypeOptions}
				{filters}
				onOpenCustomRange={openDateRangeDialog}
				onSelectDatePreset={(type, preset) =>
					setFilters(setDatePresetFilter(filters, type, preset, nextFilterId()))}
				onToggleFileType={(mime, checked) =>
					setFilters(toggleFileTypeFilter(filters, mime, checked, nextFilterId()))}
			/>
			<FileSystemSearchField
				bind:this={searchField}
				bind:expanded={searchExpanded}
				layout={headerLayout}
				value={searchInput}
				onValueChange={setSearch}
			/>
		</div>
	</div>
	{#if hasActiveFilters}
		<div class="fs-filter-bar">
			{#each filters as filter (filter.id)}
				<FileSystemFilterPill
					{fileTypeOptions}
					{filter}
					onOpenCustomRange={filter.type === 'fileType'
						? undefined
						: () => openDateRangeDialog(filter.type as FileSystemDateFilterType)}
					onOperatorChange={(operator: FileSystemFilterOperator) =>
						setFilters(setFilterOperator(filters, filter.id, operator))}
					onRemove={() => setFilters(removeFilter(filters, filter.id))}
					onSelectDatePreset={(preset) => setFilters(setFilterDatePreset(filters, filter.id, preset))}
					onToggleFileType={(mime, checked) =>
						setFilters(toggleFileTypeFilter(filters, mime, checked, nextFilterId()))}
				/>
			{/each}
			<button type="button" class="fs-clear-filters" onclick={() => setFilters([])}>Clear</button>
		</div>
	{/if}
	{#if currentFolderFailed}
		<div class="fs-load-error" role="alert">
			<span>
				{currentEntries.length
					? 'Some items in this folder could not be loaded.'
					: 'This folder could not be loaded.'}
			</span>
			<button type="button" class="fs-clear-filters" onclick={() => ensureChildren(currentPath)}>
				Retry
			</button>
		</div>
	{/if}
	<div class="fs-body">
		{#if isLoadingCurrentFolder && currentEntries.length === 0}
			<div class="fs-empty fs-loading">Loading…</div>
		{:else if currentEntries.length === 0 && !currentFolderFailed && (currentView !== 'columns' || isSearching || hasActiveFilters)}
			<div class="fs-empty">
				{isSearching
					? `No results for “${searchInput.trim()}”`
					: hasActiveFilters
						? 'No items match the active filters'
						: 'This folder is empty'}
			</div>
		{:else if currentView === 'icons'}
			<FileSystemIconsView {...viewProps} />
		{:else if currentView === 'list'}
			<FileSystemListView
				{...viewProps}
				label={currentFolderName}
				{sort}
				onSortColumnClick={(key) => (sort = toggleSortColumn(sort, key))}
				{searchQuery}
				{revealKey}
				expanded={listExpanded}
				onExpand={ensureChildren}
			/>
		{:else if currentView === 'columns'}
			<FileSystemColumnsView {...viewProps} />
		{:else}
			<FileSystemGalleryView {...viewProps} {stageHost} />
		{/if}
	</div>
	<div class="fs-status" aria-live="polite">
		<span>
			{currentEntries.length}
			{isSearching
				? currentEntries.length === 1
					? 'result'
					: 'results'
				: currentEntries.length === 1
					? 'item'
					: 'items'}
		</span>
		{#if selectedEntry}
			<span>· “{selectedEntry.name}” selected</span>
		{/if}
	</div>
	{#if openedFile}
		{@const opened = openedFile}
		<FileSystemModal
			label={opened.file.name}
			onClose={closeFile}
			class={`fs-viewer-dialog fs-viewer-dialog-${opened.kind}`}
		>
			{@const inToolbar = opened.kind === 'pdf' || opened.kind === 'docx' || opened.kind === 'pptx'}
			{#if !inToolbar && opened.kind !== 'image'}
				<!-- Viewers without a toolbarActions slot get a title bar for the close button. -->
				<div class="fs-dialog-bar">
					<span class="fs-dialog-title">{opened.file.name}</span>
					{@render closePreview()}
				</div>
			{/if}
			{#if opened.kind === 'image'}
				<FileSystemViewer
					file={opened.file}
					kind={opened.kind}
					url={opened.url}
					variant="dialog"
					isDark={dark}
					{onIsDarkChange}
				/>
				<div class="fs-dialog-close">{@render closePreview()}</div>
			{:else}
				<!-- The pooled preview moves in here, so a loaded viewer carries over live. -->
				<div class="fs-dialog-stage" {@attach dialogHost}></div>
			{/if}
		</FileSystemModal>
	{:else if failedFile}
		{@const failed = failedFile}
		<FileSystemModal label={failed.name} onClose={closeFile} class="fs-viewer-dialog fs-viewer-dialog-error">
			<div class="fs-dialog-bar">
				<span class="fs-dialog-title">{failed.name}</span>
				{@render closePreview()}
			</div>
			<div class="fs-dialog-error" role="alert">Could not open {failed.name}</div>
		</FileSystemModal>
	{/if}
	<!-- The keep-alive pool. Each preview stays mounted while it moves between hosts. -->
	<div class="fs-stage-pool" hidden>
		{#each stagePool as path (path)}
			{@const file = index.files.get(path)}
			{@const inDialog = dialogStagePath === path}
			<div>
				{#if file}
					<div class="fs-stage-container" {@attach placeStage(path)}>
						<FileSystemGalleryStage
							{file}
							{getFileUrl}
							{urlCache}
							isDark={dark}
							{onIsDarkChange}
							{loadPreviewImageUrl}
							{pageUrlCache}
							{renderFilePreview}
							variant={inDialog ? 'dialog' : 'stage'}
							toolbarActions={inDialog && openedFile && ['pdf', 'docx', 'pptx'].includes(openedFile.kind)
								? closePreview
								: undefined}
						/>
					</div>
				{/if}
			</div>
		{/each}
	</div>
	{#if dateRangeDialog}
		{@const dialog = dateRangeDialog}
		<FileSystemDateRangeDialog
			initialRange={dialog.initialRange}
			onApply={(from, to) => {
				setFilters(applyCustomDateRange(filters, dialog.type, from, to, nextFilterId()));
				dateRangeDialog = null;
			}}
			onClose={() => (dateRangeDialog = null)}
		/>
	{/if}
</div>

<style>
	.file-system {
		--fs-bg: #ffffff;
		--fs-fg: #0a0a0a;
		--fs-muted: #737373;
		--fs-border: #e5e5e5;
		--fs-input: #e5e5e5;
		--fs-accent: #f5f5f5;
		--fs-primary: #171717;
		--fs-primary-fg: #fafafa;
		--fs-ring: #a3a3a3;
		--fs-popover: #ffffff;
		--fs-chrome: #fafafa;
		--fs-highlight: rgb(250 204 21 / 0.45);
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		height: 480px;
		min-height: 0;
		overflow: hidden;
		border: 1px solid var(--fs-border);
		border-radius: 0.75rem;
		background: var(--fs-bg);
		color: var(--fs-fg);
		font-size: 0.875rem;
		outline: none;
	}

	.file-system.dark {
		--fs-bg: #0a0a0a;
		--fs-fg: #fafafa;
		--fs-muted: #a3a3a3;
		--fs-border: rgb(255 255 255 / 0.1);
		--fs-input: rgb(255 255 255 / 0.15);
		--fs-accent: #262626;
		--fs-primary: #e5e5e5;
		--fs-primary-fg: #171717;
		--fs-ring: #737373;
		--fs-popover: #171717;
		--fs-chrome: #141414;
		--fs-highlight: rgb(250 204 21 / 0.35);
	}

	.fs-header {
		position: relative;
		z-index: 2;
		display: grid;
		flex: none;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
		align-items: center;
		gap: 0.5rem;
		height: 3rem;
		padding: 0 0.5rem;
		border-bottom: 1px solid var(--fs-border);
		background: var(--fs-chrome);
	}

	.fs-header-start {
		display: flex;
		align-items: center;
		gap: 0.125rem;
		min-width: 0;
	}

	.fs-header-end {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 0.25rem;
		min-width: 0;
	}

	.fs-folder-name {
		margin-left: 0.375rem;
		overflow: hidden;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.fs-icon-button {
		display: flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 1.75rem;
		height: 1.75rem;
		padding: 0;
		border: none;
		border-radius: 0.375rem;
		background: none;
		color: var(--fs-muted);
		cursor: pointer;
		outline: none;
		transition: background-color 0.1s, color 0.1s;
	}

	.fs-icon-button:hover {
		background: var(--fs-accent);
		color: var(--fs-fg);
	}

	.fs-icon-button:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-icon-button:disabled {
		opacity: 0.4;
		pointer-events: none;
	}

	.fs-tabs {
		display: flex;
		height: 2rem;
		padding: 0.125rem;
		box-sizing: border-box;
		border-radius: 0.5rem;
		background: color-mix(in oklab, var(--fs-accent) 80%, var(--fs-border));
	}

	.fs-tab {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 1.75rem;
		padding: 0 0.625rem;
		border: none;
		border-radius: 0.375rem;
		background: none;
		color: var(--fs-muted);
		cursor: pointer;
		outline: none;
	}

	.fs-tab.active {
		background: var(--fs-bg);
		color: var(--fs-fg);
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.08);
	}

	.fs-tab:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-filter-bar {
		display: flex;
		flex: none;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem;
		padding: 0.375rem 0.5rem;
		border-bottom: 1px solid var(--fs-border);
		background: color-mix(in oklab, var(--fs-chrome) 50%, transparent);
		font-size: 0.75rem;
		color: var(--fs-muted);
		position: relative;
		z-index: 1;
	}

	.fs-clear-filters {
		padding: 0.125rem 0.375rem;
		border: none;
		border-radius: 0.375rem;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
		outline: none;
	}

	.fs-clear-filters:hover {
		color: var(--fs-fg);
	}

	.fs-clear-filters:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-body {
		position: relative;
		flex: 1;
		min-height: 0;
	}

	.fs-load-error {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.375rem 0.75rem;
		border-bottom: 1px solid var(--fs-border);
		color: var(--fs-muted);
	}

	.fs-empty {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
		color: var(--fs-muted);
	}

	.fs-loading {
		animation: fs-pulse 1.5s ease-in-out infinite;
	}

	@media (prefers-reduced-motion: reduce) {
		.fs-loading {
			animation: none;
		}
	}

	@keyframes fs-pulse {
		50% {
			opacity: 0.5;
		}
	}

	.fs-status {
		display: flex;
		flex: none;
		align-items: center;
		justify-content: center;
		gap: 0.25rem;
		height: 1.75rem;
		padding: 0 0.75rem;
		border-top: 1px solid var(--fs-border);
		background: var(--fs-chrome);
		font-size: 0.75rem;
		color: var(--fs-muted);
	}

	.fs-dialog-stage {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}

	.fs-stage-container {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 100%;
		min-width: 0;
		min-height: 0;
		/* Work inside one preview never invalidates the page (upstream contain-layout contain-paint). */
		contain: layout paint;
	}

	.file-system :global(.fs-modal.fs-viewer-dialog) {
		padding: 0;
		overflow: hidden;
	}

	.file-system :global(.fs-viewer-dialog-pdf),
	.file-system :global(.fs-viewer-dialog-docx) {
		width: min(96vw, 68rem);
		height: 88vh;
	}

	.file-system :global(.fs-viewer-dialog-pptx) {
		width: min(96vw, 84rem);
		height: 88vh;
	}

	.file-system :global(.fs-viewer-dialog-xlsx),
	.file-system :global(.fs-viewer-dialog-csv) {
		width: min(96vw, 100rem);
		height: 85vh;
	}

	.file-system :global(.fs-viewer-dialog-text) {
		width: min(96vw, 68rem);
		height: 85vh;
	}

	.file-system :global(.fs-viewer-dialog-error) {
		width: min(96vw, 28rem);
	}

	.fs-dialog-error {
		padding: 1.5rem 1rem;
		color: var(--fs-muted);
		text-align: center;
	}

	.file-system :global(.fs-viewer-dialog-image) {
		width: fit-content;
		max-width: min(96vw, 64rem);
		max-height: 88vh;
	}

	.fs-dialog-bar {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.5rem;
		height: 2.75rem;
		padding: 0 0.5rem 0 1rem;
		border-bottom: 1px solid var(--fs-border);
	}

	.fs-dialog-title {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		font-size: 0.8125rem;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.fs-dialog-close {
		position: absolute;
		top: 0.5rem;
		right: 0.5rem;
		z-index: 1;
		border-radius: 0.375rem;
		background: var(--fs-popover);
	}
</style>
