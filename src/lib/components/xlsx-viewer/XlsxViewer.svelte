<!--
	MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
	Exported as XlsxViewer and under the upstream name XlsxViewerPreview.
	Like upstream, the grid shows column letters and row numbers from A1, with
	row 1 as data and blank rows kept. Differences from upstream (keep in sync
	with the docs page, src/routes/xlsx-viewer/+page.svelte):
	- The grid is a row-virtualized native grid over SheetJS values instead of
	  @extend-ai/react-xlsx, which is React-only.
	- Added props: data (workbook bytes), rowHeight, height, overscan; the
	  toolbar shows a row count.
	- The dark-mode control is a toolbar switch, not an item in a workbook
	  actions menu; it only calls onIsDarkChange.
	- Cell formatting is read from the file by the port's own reader
	  (engines/xlsx/formatting.ts), because SheetJS Community Edition does not
	  expose fonts, borders or frozen panes: number formats, fonts (bold,
	  italic, underline, strikethrough, color, size, family), solid fills,
	  borders, alignment, wrap, indent, merged cells, column widths and frozen
	  rows and columns. Plain black text and white fills follow the viewer's
	  theme so dark mode stays readable. Not ported: custom row heights (rows
	  keep the fixed rowHeight that virtualization needs), hidden rows and
	  columns, conditional formats, rich text runs, and text spilling into
	  empty neighbor cells.
	- Zoom and search follow upstream: zoom steps through 10% to 400% and
	  resets to 100% for each workbook (the zoom picker is a native select);
	  "Search workbook" finds text in every sheet's shown values and formulas
	  after a 300 ms pause, Enter and Shift+Enter step through results with
	  wrap-around, and Clear also clears the selection. Unlike upstream,
	  switching sheets by hand after a result is shown does not jump back.
	- Not ported: column resize, sheet thumbnails, formula display mode, and
	  the upload/download menu (showDownload, showUpload, toolbarActions).
	- Like upstream's read-only grid, cells can be selected and the grid (one
	  Tab stop) navigates with the arrows, Ctrl/Cmd+arrows, Home/End,
	  PageUp/PageDown, Tab, and Enter. Not ported: range selection
	  (Shift+arrows move instead of extending) and copy.
	- Exports: WorkbookSheetTabs is ported (it takes sheets, activeSheetIndex,
	  and onActiveSheetIndexChange instead of workbookIdentity plus the
	  react-xlsx context, and has no hover thumbnails). Not ported:
	  renderXlsxScroller (a react-xlsx scroll-area render helper),
	  WorkbookTableHeaderMenu (the column sort menu; the port has no sorting),
	  and XlsxWorkbookSurface (a context surface; XlsxViewer is self-contained).
-->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { computeWindow } from '../../virtual-list/window.js';
	import WorkbookSheetTabs from './WorkbookSheetTabs.svelte';
	import { navigateGrid, usedRange, type GridPosition } from './grid-navigation.js';
	import {
		alignmentCss,
		cellStyleView,
		CELL_PADDING,
		BASE_FONT_SIZE,
		generalJustify
	} from './cell-format.js';
	import {
		cellStyleIndex,
		emptySheetFormatting,
		type XlsxMergeRange,
		type XlsxWorkbookFormatting
	} from '../../engines/xlsx/formatting.js';
	import type { WorkBook, XlsxSheetGrid } from '../../engines/xlsx/index.js';

	type EngineModule = typeof import('../../engines/xlsx/index.js');

	/** Zero-based column index to spreadsheet letters (0 is A, 26 is AA). */
	function columnIndexToLetter(index: number): string {
		let letters = '';
		for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
			letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
		}
		return letters;
	}

	interface Props {
		/** Parent-controlled dark mode flag. Required, like upstream. */
		isDark: boolean;
		/** Called when the user toggles dark mode in the toolbar. Required, like upstream. */
		onIsDarkChange: (isDark: boolean) => void;
		/** Workbook URL. Loaded with fetch on the client. */
		src?: string;
		/** Workbook bytes. Takes precedence over src when both are given. */
		data?: ArrayBuffer | Uint8Array;
		/** Display name shown in the toolbar. Defaults to the src basename. */
		fileName?: string;
		/** Show the toolbar (file name, row count, zoom, search, theme toggle). */
		showToolbar?: boolean;
		/** Fixed row height in px at 100% zoom; required for virtualization math. */
		rowHeight?: number;
		/** Height of the row area in px (the column header row is added on top). */
		height?: number;
		/** Extra rows rendered above/below the visible window. */
		overscan?: number;
		class?: string;
		/** Alias of `class`, matching the React prop name. Both are applied. */
		className?: string;
	}

	let {
		src,
		data,
		fileName,
		isDark = false,
		onIsDarkChange,
		showToolbar = true,
		rowHeight = 34,
		height = 480,
		overscan = 5,
		class: classProp = '',
		className = ''
	}: Props = $props();

	/** Zoom levels, as in upstream. */
	const ZOOM_OPTIONS = [10, 25, 50, 75, 100, 125, 150, 175, 200, 400] as const;
	const SEARCH_DEBOUNCE_MS = 300;
	const ROWNUM_WIDTH = 48;
	const HEADER_HEIGHT = 28;
	/** Width of a column the file gives no width for, at 100% zoom. */
	const DEFAULT_COLUMN_WIDTH = 100;
	const EMPTY_SHEET = emptySheetFormatting();

	type Status = 'empty' | 'loading' | 'ready' | 'error';

	let status = $state<Status>('empty');
	let errorMessage = $state('');
	let sheetNames = $state<string[]>([]);
	let activeSheetIndex = $state(0);
	// Raw state: parsed workbooks and grids can be huge and need no deep reactivity.
	let workbookCache = $state.raw<{
		key: unknown;
		workbook: WorkBook;
		formatting: XlsxWorkbookFormatting;
	} | null>(null);
	let loadedSheet = $state.raw<{ name: string; grid: XlsxSheetGrid } | null>(null);
	let loadingSheet = $state(false);
	// Grids per sheet name for the current workbook, shared by the grid and search.
	let gridCache = new Map<string, Promise<XlsxSheetGrid>>();

	// Like upstream's readOnly grid: one Tab stop, a selectable active cell,
	// and keyboard navigation, but no editing.
	const uid = $props.id();
	let selected = $state<GridPosition | null>(null);
	let gridEl: HTMLDivElement | null = $state(null);
	let scrollEl: HTMLDivElement | null = $state(null);
	let scrollTop = $state(0);
	let zoom = $state(100);

	const rows = $derived(loadedSheet?.grid.values ?? []);
	const activeSheetName = $derived(sheetNames[activeSheetIndex] ?? '');
	const sheetFormat = $derived(
		(loadedSheet && workbookCache?.formatting.sheets[loadedSheet.name]) || EMPTY_SHEET
	);
	const scale = $derived(zoom / 100);
	const rowH = $derived(rowHeight * scale);
	const headerH = $derived(HEADER_HEIGHT * scale);
	const rowHeaderW = $derived(ROWNUM_WIDTH * scale);
	const viewportHeight = $derived(height + HEADER_HEIGHT);
	const colCount = $derived(rows.reduce((max, row) => Math.max(max, row.length), 0));
	const columns = $derived(Array.from({ length: colCount }, (_, index) => columnIndexToLetter(index)));
	const colWidths = $derived(
		columns.map(
			(_, col) =>
				(sheetFormat.columnWidths[col] ?? sheetFormat.defaultColumnWidth ?? DEFAULT_COLUMN_WIDTH) *
				scale
		)
	);
	/** Left edge of each column; the last entry is the grid's total width. */
	const colLefts = $derived.by(() => {
		const lefts: number[] = [];
		let x = rowHeaderW;
		for (const width of colWidths) {
			lefts.push(x);
			x += width;
		}
		lefts.push(x);
		return lefts;
	});
	const totalWidth = $derived(colLefts[colLefts.length - 1] ?? rowHeaderW);
	const gridTemplate = $derived(
		`${rowHeaderW}px ${colWidths.map((width) => `${width}px`).join(' ')}`
	);
	const frozenColumns = $derived(Math.min(sheetFormat.frozenColumns, colCount));
	// Frozen rows never take more than three quarters of the viewport.
	const frozenRows = $derived(
		Math.min(
			sheetFormat.frozenRows,
			rows.length,
			Math.max(0, Math.floor((viewportHeight * 0.75 - headerH) / rowH))
		)
	);
	const stickyHeight = $derived(headerH + frozenRows * rowH);
	const frozenWidth = $derived(colLefts[frozenColumns] ?? rowHeaderW);

	const merges = $derived.by(() => {
		const anchors = new Map<string, XlsxMergeRange>();
		const covered = new Map<string, XlsxMergeRange>();
		const list: XlsxMergeRange[] = [];
		for (const merge of sheetFormat.merges) {
			if (merge.startRow >= rows.length || merge.startCol >= colCount) continue;
			const range = {
				...merge,
				endRow: Math.min(merge.endRow, rows.length - 1),
				endCol: Math.min(merge.endCol, colCount - 1)
			};
			if (range.endRow === range.startRow && range.endCol === range.startCol) continue;
			list.push(range);
			anchors.set(`${range.startRow}:${range.startCol}`, range);
			for (let row = range.startRow; row <= range.endRow; row += 1) {
				for (let col = range.startCol; col <= range.endCol; col += 1) {
					if (row !== range.startRow || col !== range.startCol) covered.set(`${row}:${col}`, range);
				}
			}
		}
		return { anchors, covered, list };
	});

	const styleViews = $derived(
		(workbookCache?.formatting.styles ?? []).map((style) => cellStyleView(style, scale))
	);

	// Rows below the frozen ones are windowed; frozen rows always render.
	const bodyCount = $derived(Math.max(0, rows.length - frozenRows));
	const windowRange = $derived(
		computeWindow({
			itemCount: bodyCount,
			itemHeight: rowH,
			viewportHeight: Math.max(rowH, viewportHeight - stickyHeight),
			scrollTop,
			overscan
		})
	);
	const bodyRows = $derived.by(() => {
		const indexes = new Set<number>();
		const first = frozenRows + windowRange.start;
		for (let index = first; index < frozenRows + windowRange.end; index += 1) indexes.add(index);
		// A tall merged cell draws from its top row, so keep that row rendered
		// while any part of the merge is in the window.
		for (const merge of merges.list) {
			if (merge.startRow >= frozenRows && merge.startRow < first && merge.endRow >= first) {
				indexes.add(merge.startRow);
			}
		}
		return [...indexes].sort((a, b) => a - b);
	});

	const rootClass = $derived(
		['xlsx-viewer', isDark ? 'dark' : '', classProp, className].filter(Boolean).join(' ')
	);
	const displayName = $derived.by(() => {
		if (fileName?.trim()) return fileName;
		if (src) {
			const raw = (src.split('?')[0] ?? '').split('/').pop() || 'workbook.xlsx';
			try {
				return decodeURIComponent(raw);
			} catch {
				return raw;
			}
		}
		return 'workbook.xlsx';
	});
	const rowCountLabel = $derived(`${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`);

	/** The merge anchor for a covered cell; the cell itself otherwise. */
	function anchorOf(position: GridPosition): GridPosition {
		const merge = merges.covered.get(`${position.row}:${position.col}`);
		return merge ? { row: merge.startRow, col: merge.startCol } : position;
	}
	const selectedAnchor = $derived(selected ? anchorOf(selected) : null);

	function formatCell(value: unknown): string {
		if (value === null || value === undefined) return '';
		if (typeof value === 'string') return value;
		// Excel shows booleans as TRUE/FALSE; error cells print their code.
		if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
		return String(value);
	}

	/** What a cell shows: its number-format text, else its value. */
	function displayText(grid: XlsxSheetGrid, row: number, col: number): string {
		return grid.formatted[`${row}:${col}`] ?? formatCell(grid.values[row]?.[col]);
	}

	interface CellView {
		col: number;
		/** A cell, or a blank placeholder under a merge that started in a row above. */
		kind: 'cell' | 'covered';
		colSpan: number;
		rowSpan: number;
		text: string;
		style: string;
		wrap: boolean;
		/** Pinned by the frozen columns. */
		frozen: boolean;
	}

	function rowCells(row: number): CellView[] {
		const grid = loadedSheet?.grid;
		if (!grid) return [];
		const values = rows[row] ?? [];
		const cells: CellView[] = [];
		for (let col = 0; col < colCount; col += 1) {
			const key = `${row}:${col}`;
			const cover = merges.covered.get(key);
			if (cover) {
				if (cover.startRow < row && col === cover.startCol) {
					const colSpan = cover.endCol - cover.startCol + 1;
					cells.push({
						col,
						kind: 'covered',
						colSpan,
						rowSpan: 1,
						text: '',
						style: `grid-column: span ${colSpan}`,
						wrap: false,
						frozen: false
					});
				}
				continue;
			}
			const merge = merges.anchors.get(key);
			const colSpan = merge ? merge.endCol - merge.startCol + 1 : 1;
			const rowSpan = merge ? merge.endRow - merge.startRow + 1 : 1;
			const view = styleViews[cellStyleIndex(sheetFormat, row, col)];
			const parts: string[] = [];
			if (colSpan > 1) parts.push(`grid-column: span ${colSpan}`);
			if (rowSpan > 1) parts.push(`height: ${rowSpan * rowH}px`, 'align-self: start');
			// Only cells wholly inside the frozen columns stay pinned.
			const frozen = col + colSpan <= frozenColumns;
			if (frozen) parts.push(`left: ${colLefts[col]}px`);
			if (view?.css) parts.push(view.css);
			parts.push(alignmentCss(view?.justify ?? generalJustify(values[col]), view?.align));
			cells.push({
				col,
				kind: 'cell',
				colSpan,
				rowSpan,
				text: displayText(grid, row, col),
				style: parts.join('; '),
				wrap: Boolean(view?.wrap),
				frozen
			});
		}
		return cells;
	}

	function resetSheetView(): void {
		selected = null;
		scrollTop = 0;
	}

	// Client-only loading: $effect never runs on the server, and the engine
	// (with SheetJS and jszip inside it) is loaded through a dynamic import.
	$effect(() => {
		const sourceKey: unknown = data ?? src ?? null;
		// A new source is a new workbook: drop the sheet, rows, selection, zoom
		// and search, as upstream does by remounting with key={src}.
		sheetNames = [];
		activeSheetIndex = 0;
		loadedSheet = null;
		gridCache = new Map();
		errorMessage = '';
		zoom = 100;
		resetSheetView();
		untrack(() => resetSearch());
		searchOpen = false;
		if (sourceKey === null || sourceKey === undefined) {
			workbookCache = null;
			status = 'empty';
			return;
		}
		let cancelled = false;
		status = 'loading';
		(async () => {
			try {
				const engine: EngineModule = await import('../../engines/xlsx/index.js');
				if (cancelled) return;
				let cached = workbookCache?.key === sourceKey ? workbookCache : null;
				if (!cached) {
					const bytes =
						data !== undefined && data !== null
							? data
							: await engine.fetchWorkbookBytes(src as string);
					if (cancelled) return;
					const [workbook, formatting] = await Promise.all([
						engine.loadWorkbookFromBytes(bytes),
						engine.readWorkbookFormatting(bytes)
					]);
					if (cancelled) return;
					cached = { key: sourceKey, workbook, formatting };
					workbookCache = cached;
				}
				sheetNames = engine.listSheetNames(cached.workbook);
				activeSheetIndex = 0;
				status = 'ready';
			} catch (failure) {
				if (cancelled) return;
				sheetNames = [];
				loadedSheet = null;
				errorMessage = failure instanceof Error ? failure.message : 'Could not load workbook.';
				status = 'error';
			}
		})();
		return () => {
			cancelled = true;
		};
	});

	/** One sheet's grid, read once per workbook and shared by the grid and search. */
	function gridFor(workbook: WorkBook, sheetName: string): Promise<XlsxSheetGrid> {
		const cache = gridCache;
		let pending = cache.get(sheetName);
		if (!pending) {
			pending = import('../../engines/xlsx/index.js').then((engine) =>
				engine.sheetToGrid(workbook, sheetName)
			);
			cache.set(sheetName, pending);
			pending.catch(() => cache.delete(sheetName));
		}
		return pending;
	}

	// Load the active sheet's grid whenever the workbook or tab changes.
	$effect(() => {
		const cached = workbookCache;
		const names = sheetNames;
		const index = activeSheetIndex;
		if (!cached || names.length === 0) return;
		const sheetName = names[Math.min(index, names.length - 1)] as string;
		let cancelled = false;
		loadingSheet = true;
		gridFor(cached.workbook, sheetName)
			.then((grid) => {
				if (cancelled) return;
				loadedSheet = { name: sheetName, grid };
				// The scroller remounts after "Loading sheet…", at the top.
				scrollTop = 0;
			})
			.catch((failure) => {
				if (cancelled) return;
				loadedSheet = null;
				errorMessage = failure instanceof Error ? failure.message : 'Could not load sheet.';
				status = 'error';
			})
			.finally(() => {
				if (!cancelled) loadingSheet = false;
			});
		return () => {
			cancelled = true;
		};
	});

	function selectSheet(index: number): void {
		activeSheetIndex = index;
		resetSheetView();
	}

	function cellId(row: number, col: number): string {
		return `${uid}-r${row}c${col}`;
	}

	function selectCell(row: number, col: number): void {
		selected = { row, col };
		gridEl?.focus({ preventScroll: true });
	}

	/** Scrolls so a cell (or the merge it belongs to) clears the frozen panes. */
	function revealCell(position: GridPosition): void {
		const el = scrollEl;
		if (!el) return;
		const { row, col } = anchorOf(position);
		if (row >= frozenRows) {
			const top = headerH + row * rowH;
			const visible = el.clientHeight || viewportHeight;
			let next = el.scrollTop;
			if (top < el.scrollTop + stickyHeight) next = top - stickyHeight;
			else if (top + rowH > el.scrollTop + visible) next = top + rowH - visible;
			if (next !== el.scrollTop) {
				el.scrollTop = next;
				scrollTop = el.scrollTop;
			}
		}
		const width = el.clientWidth;
		if (col >= frozenColumns && width > 0) {
			const left = colLefts[col] ?? 0;
			const right = left + (colWidths[col] ?? 0);
			if (left < el.scrollLeft + frozenWidth) el.scrollLeft = Math.max(0, left - frozenWidth);
			else if (right > el.scrollLeft + width) el.scrollLeft = right - width;
		}
	}

	function handleGridKeydown(event: KeyboardEvent): void {
		if (event.target !== gridEl || rows.length === 0 || colCount === 0) return;
		const averageWidth = (totalWidth - rowHeaderW) / Math.max(1, colCount);
		// With no active cell, keys act from A1, as upstream does.
		const next = navigateGrid(event, selected ?? { row: 0, col: 0 }, {
			rowCount: rows.length,
			colCount,
			pageRows: Math.max(1, Math.floor((viewportHeight - stickyHeight) / rowH)),
			pageCols: Math.max(1, Math.floor((scrollEl?.clientWidth ?? 0) / averageWidth)),
			used: usedRange(rows)
		});
		if (!next) return;
		event.preventDefault();
		selected = next;
		revealCell(next);
	}

	// Zoom (upstream useXlsxViewerZoom): steps through ZOOM_OPTIONS and keeps
	// the same part of the sheet in view.
	const canZoomIn = $derived(zoom < ZOOM_OPTIONS[ZOOM_OPTIONS.length - 1]);
	const canZoomOut = $derived(zoom > ZOOM_OPTIONS[0]);

	function setZoom(next: number): void {
		if (!Number.isFinite(next) || next === zoom) return;
		const el = scrollEl;
		const ratio = next / zoom;
		zoom = next;
		if (!el) return;
		const top = el.scrollTop * ratio;
		const left = el.scrollLeft * ratio;
		void tick().then(() => {
			el.scrollTop = top;
			el.scrollLeft = left;
			scrollTop = el.scrollTop;
		});
	}

	function stepZoom(direction: 1 | -1): void {
		const next =
			direction > 0
				? ZOOM_OPTIONS.find((value) => value > zoom)
				: [...ZOOM_OPTIONS].reverse().find((value) => value < zoom);
		if (next !== undefined) setZoom(next);
	}

	// Search (upstream WorkbookSearchPopover).
	interface SearchResult {
		sheetIndex: number;
		sheetName: string;
		row: number;
		col: number;
	}

	let searchOpen = $state(false);
	let searchDraft = $state('');
	let searchQuery = $state('');
	let searchResults = $state.raw<SearchResult[]>([]);
	let activeResultIndex = $state(0);
	let isSearching = $state(false);
	let searchRequest = 0;
	let appliedResultKey = '';
	let searchRoot: HTMLDivElement | null = $state(null);
	let searchButton: HTMLButtonElement | null = $state(null);

	const activeResult = $derived(searchResults[activeResultIndex] ?? null);
	const resultLabel = $derived(
		isSearching
			? 'Searching'
			: !searchQuery
				? 'No search'
				: searchResults.length
					? `${activeResultIndex + 1} / ${searchResults.length}`
					: 'No results'
	);

	async function findResults(query: string): Promise<SearchResult[]> {
		const cached = workbookCache;
		if (!cached) return [];
		const needle = query.toLowerCase();
		const results: SearchResult[] = [];
		for (const [sheetIndex, sheetName] of sheetNames.entries()) {
			const grid = await gridFor(cached.workbook, sheetName);
			grid.values.forEach((values, row) => {
				for (let col = 0; col < values.length; col += 1) {
					const shown = displayText(grid, row, col).toLowerCase();
					const formula = (grid.formulas[`${row}:${col}`] ?? '').toLowerCase();
					if (shown.includes(needle) || formula.includes(needle)) {
						results.push({ sheetIndex, sheetName, row, col });
					}
				}
			});
		}
		return results;
	}

	function runSearch(raw: string): void {
		const query = raw.trim();
		searchRequest += 1;
		const request = searchRequest;
		appliedResultKey = '';
		searchQuery = query;
		activeResultIndex = 0;
		if (!query) {
			searchResults = [];
			isSearching = false;
			return;
		}
		isSearching = true;
		findResults(query)
			.then((results) => {
				if (request === searchRequest) searchResults = results;
			})
			.catch(() => {
				if (request === searchRequest) searchResults = [];
			})
			.finally(() => {
				if (request === searchRequest) isSearching = false;
			});
	}

	function handleSearchInput(value: string): void {
		searchRequest += 1;
		if (!value.trim()) {
			runSearch('');
			return;
		}
		isSearching = true;
	}

	// Debounce: search once typing pauses.
	$effect(() => {
		const draft = searchDraft;
		if (!draft.trim()) return;
		const timer = setTimeout(() => runSearch(draft), SEARCH_DEBOUNCE_MS);
		return () => clearTimeout(timer);
	});

	function resetSearch(): void {
		searchRequest += 1;
		searchDraft = '';
		searchQuery = '';
		searchResults = [];
		activeResultIndex = 0;
		isSearching = false;
		appliedResultKey = '';
	}

	function clearSearch(): void {
		resetSearch();
		selected = null;
	}

	function goToRelativeResult(direction: 1 | -1): void {
		const count = searchResults.length;
		if (!count) return;
		activeResultIndex = (activeResultIndex + direction + count) % count;
	}

	function handleSearchKeydown(event: KeyboardEvent): void {
		if (event.key !== 'Enter') return;
		event.preventDefault();
		if (event.shiftKey && searchResults.length) goToRelativeResult(-1);
		else if (searchResults.length) goToRelativeResult(1);
		else if (searchDraft.trim()) runSearch(searchDraft);
	}

	function closeSearch(restoreFocus: boolean): void {
		searchOpen = false;
		if (restoreFocus) searchButton?.focus();
	}

	// Show each new active result once: open its sheet, select and reveal it.
	$effect(() => {
		const result = activeResult;
		const loaded = loadedSheet;
		if (!result) return;
		const key = `${result.sheetIndex}:${result.row}:${result.col}`;
		if (appliedResultKey === key) return;
		if (!loaded || loaded.name !== result.sheetName) {
			if (untrack(() => activeSheetIndex) !== result.sheetIndex) {
				untrack(() => selectSheet(result.sheetIndex));
			}
			return;
		}
		appliedResultKey = key;
		const position = { row: result.row, col: result.col };
		selected = position;
		void tick().then(() => revealCell(position));
	});

	// Close the search popover on a press outside it.
	$effect(() => {
		if (!searchOpen) return;
		const handlePointerDown = (event: PointerEvent) => {
			if (searchRoot && !searchRoot.contains(event.target as Node)) closeSearch(false);
		};
		document.addEventListener('pointerdown', handlePointerDown);
		return () => document.removeEventListener('pointerdown', handlePointerDown);
	});

	function focusOnMount(node: HTMLInputElement): void {
		node.focus();
	}
</script>

{#snippet gridRow(index: number, position: string)}
	<div
		role="row"
		class="xlsx-row"
		class:xlsx-frozen-row={index < frozenRows}
		class:freeze-edge-row={index === frozenRows - 1}
		data-row-index={index}
		data-virtual-index={index}
		aria-rowindex={index + 2}
		style={`grid-template-columns: ${gridTemplate}; height: ${rowH}px; ${position}`}
	>
		<div role="rowheader" class="xlsx-rownum">{index + 1}</div>
		{#each rowCells(index) as cell (cell.col)}
			{#if cell.kind === 'covered'}
				<div class="xlsx-covered" aria-hidden="true" style={cell.style}></div>
			{:else}
				{@const isSelected = selectedAnchor?.row === index && selectedAnchor?.col === cell.col}
				<!-- Keyboard use goes through the grid, the single Tab stop, which
					points at the active cell with aria-activedescendant. -->
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
				<div
					role="gridcell"
					id={cellId(index, cell.col)}
					class="xlsx-cell"
					class:selected={isSelected}
					class:frozen={cell.frozen}
					class:freeze-edge={cell.col + cell.colSpan === frozenColumns}
					class:merged={cell.rowSpan > 1}
					class:wrap={cell.wrap}
					aria-selected={isSelected}
					aria-colspan={cell.colSpan > 1 ? cell.colSpan : undefined}
					aria-rowspan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
					data-cell={`${columns[cell.col]}${index + 1}`}
					style={cell.style}
					onclick={() => selectCell(index, cell.col)}
				>
					<span class="xlsx-cell-text">{cell.text}</span>
				</div>
			{/if}
		{/each}
	</div>
{/snippet}

<div class={rootClass} data-dark={String(isDark)} data-testid="xlsx-viewer">
	{#if showToolbar}
		<div class="xlsx-toolbar">
			<span class="xlsx-name" data-testid="workbook-name">{displayName}</span>
			{#if status === 'ready'}
				<span class="xlsx-count" data-testid="row-count">{rowCountLabel}</span>
			{/if}
			<div class="xlsx-tools">
				<div class="xlsx-zoom">
					<button
						type="button"
						class="xlsx-button"
						aria-label="Zoom out"
						title="Zoom out"
						disabled={status !== 'ready' || !canZoomOut}
						onclick={() => stepZoom(-1)}
					>
						−
					</button>
					<select
						class="xlsx-select"
						aria-label="Zoom level"
						disabled={status !== 'ready'}
						value={String(zoom)}
						onchange={(event) => setZoom(Number(event.currentTarget.value))}
					>
						{#each ZOOM_OPTIONS as value (value)}
							<option value={String(value)}>{value}%</option>
						{/each}
					</select>
					<button
						type="button"
						class="xlsx-button"
						aria-label="Zoom in"
						title="Zoom in"
						disabled={status !== 'ready' || !canZoomIn}
						onclick={() => stepZoom(1)}
					>
						+
					</button>
				</div>
				<span class="xlsx-separator" aria-hidden="true"></span>
				<div class="xlsx-search" bind:this={searchRoot}>
					<button
						type="button"
						class="xlsx-button"
						aria-label="Search workbook"
						title="Search workbook"
						aria-haspopup="dialog"
						aria-expanded={searchOpen}
						aria-controls={searchOpen ? `${uid}-search` : undefined}
						disabled={status !== 'ready'}
						bind:this={searchButton}
						onclick={() => (searchOpen ? closeSearch(false) : (searchOpen = true))}
					>
						<svg
							viewBox="0 0 24 24"
							width="16"
							height="16"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							aria-hidden="true"
						>
							<circle cx="11" cy="11" r="7" />
							<path d="m20 20-3.5-3.5" />
						</svg>
					</button>
					{#if searchOpen}
						<div
							class="xlsx-search-popover"
							id={`${uid}-search`}
							role="dialog"
							aria-label="Search workbook"
							tabindex="-1"
							onkeydown={(event) => {
								if (event.key === 'Escape') {
									event.preventDefault();
									closeSearch(true);
								}
							}}
						>
							<input
								type="search"
								class="xlsx-search-input"
								placeholder="Search workbook"
								aria-label="Search workbook"
								bind:value={searchDraft}
								oninput={(event) => handleSearchInput(event.currentTarget.value)}
								onkeydown={handleSearchKeydown}
								{@attach focusOnMount}
							/>
							<div class="xlsx-search-row">
								<div class="xlsx-search-status" role="status" data-testid="search-status">
									<div class="xlsx-search-count">
										{#if searchResults.length && !isSearching}
											<span class="xlsx-search-current">{activeResultIndex + 1}</span> / {searchResults.length}
										{:else}
											{resultLabel}
										{/if}
									</div>
									{#if activeResult && !isSearching}
										<div class="xlsx-search-location" data-testid="search-location">
											{activeResult.sheetName}!{columnIndexToLetter(activeResult.col)}{activeResult.row + 1}
										</div>
									{/if}
								</div>
								<button
									type="button"
									class="xlsx-button outline"
									aria-label="Previous result"
									disabled={isSearching || searchResults.length === 0}
									onclick={() => goToRelativeResult(-1)}
								>
									‹
								</button>
								<button
									type="button"
									class="xlsx-button outline"
									aria-label="Next result"
									disabled={isSearching || searchResults.length === 0}
									onclick={() => goToRelativeResult(1)}
								>
									›
								</button>
							</div>
							<div class="xlsx-search-actions">
								<button type="button" class="xlsx-button outline text" onclick={clearSearch}>
									Clear
								</button>
							</div>
						</div>
					{/if}
				</div>
				<span class="xlsx-separator" aria-hidden="true"></span>
				<button
					type="button"
					class="xlsx-theme-toggle"
					role="switch"
					aria-checked={isDark}
					aria-label="Toggle dark mode"
					onclick={() => onIsDarkChange?.(!isDark)}
				>
					{isDark ? 'Light' : 'Dark'}
				</button>
			</div>
		</div>
	{/if}

	{#if status === 'loading'}
		<div class="xlsx-state" role="status">Loading workbook…</div>
	{:else if status === 'error'}
		<div class="xlsx-state xlsx-error" role="alert">{errorMessage}</div>
	{:else if status === 'empty'}
		<div class="xlsx-state">
			<p class="xlsx-state-title">No workbook to preview</p>
			<p class="xlsx-state-hint">Pass a workbook URL with src or bytes with data.</p>
		</div>
	{:else if loadingSheet}
		<div class="xlsx-state" role="status">Loading sheet…</div>
	{:else if rows.length === 0}
		<div class="xlsx-state">
			<p class="xlsx-state-title">This sheet is empty.</p>
		</div>
	{:else}
		<div
			class="xlsx-scroll"
			data-testid="xlsx-viewport"
			style={`height: ${viewportHeight}px;`}
			bind:this={scrollEl}
			onscroll={(event) => (scrollTop = event.currentTarget.scrollTop)}
		>
			<div
				class="xlsx-grid"
				role="grid"
				tabindex="0"
				aria-readonly="true"
				aria-label={activeSheetName}
				aria-rowcount={rows.length + 1}
				aria-colcount={colCount + 1}
				aria-activedescendant={selectedAnchor
					? cellId(selectedAnchor.row, selectedAnchor.col)
					: undefined}
				data-zoom={zoom}
				style={`width: ${totalWidth}px; --xlsx-scale: ${scale}; --xlsx-font-size: ${BASE_FONT_SIZE * scale}px; --xlsx-cell-padding: ${CELL_PADDING * scale}px;`}
				bind:this={gridEl}
				onkeydown={handleGridKeydown}
			>
				<div
					role="row"
					class="xlsx-header-row"
					aria-rowindex={1}
					style={`grid-template-columns: ${gridTemplate}; height: ${headerH}px;`}
				>
					<div role="columnheader" class="xlsx-rownum xlsx-corner" aria-label="Row numbers"></div>
					{#each columns as column, col (column)}
						<div
							role="columnheader"
							class="xlsx-header-cell"
							class:frozen={col < frozenColumns}
							class:freeze-edge={col === frozenColumns - 1}
							style={col < frozenColumns ? `left: ${colLefts[col]}px;` : undefined}
						>
							{column}
						</div>
					{/each}
				</div>
				{#each { length: frozenRows }, index (index)}
					{@render gridRow(index, `top: ${headerH + index * rowH}px;`)}
				{/each}
				<div class="xlsx-body" style={`height: ${bodyCount * rowH}px;`}>
					{#each bodyRows as index (index)}
						{@render gridRow(index, `position: absolute; top: ${(index - frozenRows) * rowH}px;`)}
					{/each}
				</div>
			</div>
		</div>
	{/if}
	<!-- Outside the state branches so the tabs (and their focus) survive sheet loads. -->
	{#if status === 'ready'}
		<WorkbookSheetTabs
			sheets={sheetNames}
			{activeSheetIndex}
			onActiveSheetIndexChange={selectSheet}
		/>
	{/if}
</div>

<style>
	.xlsx-viewer {
		--xlsx-bg: #ffffff;
		--xlsx-fg: #171717;
		--xlsx-muted: #525252;
		--xlsx-border: #e5e5e5;
		--xlsx-header-bg: #fafafa;
		--xlsx-row-alt: #fafafa;
		--xlsx-tab-active: #171717;
		--xlsx-selected: #dbeafe;
		--xlsx-selected-border: #2563eb;
		--xlsx-freeze: #a3a3a3;
		--xlsx-font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
		display: flex;
		flex-direction: column;
		width: 100%;
		overflow: hidden;
		background: var(--xlsx-bg);
		color: var(--xlsx-fg);
		border: 1px solid var(--xlsx-border);
		border-radius: 0.75rem;
		font-family: var(--xlsx-font-family);
		font-size: 13px;
	}

	.xlsx-viewer.dark {
		--xlsx-bg: #0a0a0a;
		--xlsx-fg: #e5e5e5;
		--xlsx-muted: #a3a3a3;
		--xlsx-border: #262626;
		--xlsx-header-bg: #171717;
		--xlsx-row-alt: #111111;
		--xlsx-tab-active: #ffffff;
		--xlsx-selected: #1e3a8a;
		--xlsx-selected-border: #60a5fa;
		--xlsx-freeze: #525252;
	}

	.xlsx-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--xlsx-border);
	}

	.xlsx-name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 600;
	}

	.xlsx-count {
		margin-left: auto;
		white-space: nowrap;
		color: var(--xlsx-muted);
		font-size: 12px;
	}

	.xlsx-tools {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		margin-left: auto;
	}

	.xlsx-count + .xlsx-tools {
		margin-left: 0;
	}

	.xlsx-zoom {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	.xlsx-separator {
		width: 1px;
		height: 1rem;
		margin: 0 0.25rem;
		background: var(--xlsx-border);
	}

	.xlsx-button,
	.xlsx-select,
	.xlsx-theme-toggle {
		flex: none;
		min-width: 1.875rem;
		height: 1.875rem;
		padding: 0 0.5rem;
		border: 1px solid transparent;
		border-radius: 0.375rem;
		background: transparent;
		color: var(--xlsx-fg);
		font: inherit;
		cursor: pointer;
	}

	.xlsx-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0;
		font-size: 16px;
	}

	.xlsx-button.outline,
	.xlsx-select,
	.xlsx-theme-toggle {
		border-color: var(--xlsx-border);
	}

	.xlsx-button.text {
		padding: 0 0.75rem;
		font-size: 13px;
	}

	.xlsx-select {
		width: 5.25rem;
		background: var(--xlsx-bg);
	}

	.xlsx-button:hover:not(:disabled),
	.xlsx-theme-toggle:hover {
		background: var(--xlsx-header-bg);
	}

	.xlsx-button:disabled,
	.xlsx-select:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.xlsx-button[aria-expanded='true'] {
		background: var(--xlsx-header-bg);
		border-color: var(--xlsx-border);
	}

	.xlsx-search {
		position: relative;
	}

	.xlsx-search-popover {
		position: absolute;
		top: calc(100% + 0.375rem);
		right: 0;
		z-index: 20;
		display: grid;
		gap: 0.75rem;
		width: 18rem;
		padding: 0.75rem;
		border: 1px solid var(--xlsx-border);
		border-radius: 0.5rem;
		background: var(--xlsx-bg);
		box-shadow: 0 10px 30px rgb(0 0 0 / 0.15);
	}

	.xlsx-search-input {
		width: 100%;
		box-sizing: border-box;
		height: 2.125rem;
		padding: 0 0.625rem;
		border: 1px solid var(--xlsx-border);
		border-radius: 0.375rem;
		background: var(--xlsx-bg);
		color: var(--xlsx-fg);
		font: inherit;
	}

	.xlsx-search-row {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	.xlsx-search-status {
		flex: 1;
		min-width: 0;
		color: var(--xlsx-muted);
		font-size: 12px;
	}

	.xlsx-search-status > div {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.xlsx-search-location {
		margin-top: 0.125rem;
	}

	.xlsx-search-current {
		color: var(--xlsx-selected-border);
	}

	.xlsx-search-actions {
		display: flex;
		justify-content: flex-end;
	}

	.xlsx-state {
		display: grid;
		place-items: center;
		align-content: center;
		gap: 0.25rem;
		min-height: 200px;
		padding: 1rem;
		text-align: center;
	}

	.xlsx-state-title {
		margin: 0;
		font-weight: 600;
	}

	.xlsx-state-hint {
		margin: 0;
		color: var(--xlsx-muted);
	}

	.xlsx-error {
		color: #b91c1c;
	}

	.dark .xlsx-error {
		color: #f87171;
	}

	/* One scroller for both axes, so the header row, frozen rows, row numbers
	   and frozen columns can all stay put with position: sticky. */
	.xlsx-scroll {
		position: relative;
		overflow: auto;
	}

	.xlsx-grid {
		position: relative;
		min-width: 100%;
		font-size: var(--xlsx-font-size);
	}

	.xlsx-header-row,
	.xlsx-row {
		display: grid;
		box-sizing: border-box;
	}

	.xlsx-header-row {
		position: sticky;
		top: 0;
		z-index: 4;
		background: var(--xlsx-header-bg);
		border-bottom: 1px solid var(--xlsx-border);
		font-weight: 600;
	}

	.xlsx-header-cell,
	.xlsx-corner {
		display: flex;
		align-items: center;
		padding: 0 var(--xlsx-cell-padding);
		background: var(--xlsx-header-bg);
		border-right: 1px solid var(--xlsx-border);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.xlsx-header-cell {
		justify-content: center;
	}

	.xlsx-header-cell.frozen,
	.xlsx-corner {
		position: sticky;
		z-index: 1;
	}

	.xlsx-corner {
		left: 0;
	}

	.xlsx-body {
		position: relative;
	}

	.xlsx-body > .xlsx-row {
		left: 0;
		right: 0;
	}

	.xlsx-row {
		border-bottom: 1px solid var(--xlsx-border);
		align-items: stretch;
	}

	.xlsx-frozen-row {
		position: sticky;
		z-index: 3;
		background: var(--xlsx-bg);
	}

	.xlsx-row.freeze-edge-row {
		border-bottom: 2px solid var(--xlsx-freeze);
	}

	.xlsx-rownum {
		position: sticky;
		left: 0;
		z-index: 2;
		display: flex;
		align-items: center;
		padding: 0 var(--xlsx-cell-padding);
		background: var(--xlsx-header-bg);
		border-right: 1px solid var(--xlsx-border);
		color: var(--xlsx-muted);
		font-weight: 400;
	}

	.xlsx-cell {
		display: flex;
		align-items: center;
		box-sizing: border-box;
		min-width: 0;
		padding: 0 var(--xlsx-cell-padding);
		border-right: 1px solid var(--xlsx-border);
		overflow: hidden;
		cursor: cell;
	}

	.xlsx-cell-text {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.xlsx-cell.wrap .xlsx-cell-text {
		white-space: normal;
		overflow-wrap: anywhere;
		max-height: 100%;
	}

	.xlsx-cell.frozen {
		position: sticky;
		z-index: 2;
		background: var(--xlsx-bg);
	}

	.xlsx-cell.merged {
		position: relative;
		z-index: 1;
		background: var(--xlsx-bg);
	}

	.xlsx-cell.frozen.merged {
		position: sticky;
		z-index: 2;
	}

	.xlsx-cell.freeze-edge,
	.xlsx-header-cell.freeze-edge {
		border-right: 2px solid var(--xlsx-freeze);
	}

	.xlsx-covered {
		pointer-events: none;
	}

	.xlsx-cell.selected {
		background: var(--xlsx-selected);
		outline: 2px solid var(--xlsx-selected-border);
		outline-offset: -2px;
	}

	.xlsx-grid:focus {
		outline: none;
	}

	.xlsx-grid:focus-visible {
		box-shadow: inset 0 0 0 2px var(--xlsx-selected-border);
	}
</style>
