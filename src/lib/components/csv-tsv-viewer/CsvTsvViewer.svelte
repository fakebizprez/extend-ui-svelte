<!--
	MIT License — Svelte 5 port of Extend UI csv-viewer. Upstream: extend-hq/ui (MIT).
	Exported as CsvTsvViewer and under the upstream name CsvViewer.
	search={true} opens a find popover like upstream: next/previous (Enter /
	Shift+Enter) step through matching cells, the active match's cell is
	selected and scrolled into view, and the popover closes on an outside
	press, on Escape, or when the data changes. Differences from upstream
	(keep in sync with the docs page, src/routes/csv-tsv-viewer/+page.svelte):
	- Dark mode is parent-controlled (isDark; onIsDarkChange is accepted but
	  never called); upstream reads the .dark class from the document.
	- The grid is a native <table> windowed locally instead of glide-data-grid.
	  The shared VirtualList renders div rows, which a table body cannot hold.
	- Zoom, upload and download follow upstream: zoom out/in and a zoom menu
	  step through 75–200% and scale row height, header height, column widths
	  and text; the "Open CSV actions" menu downloads the table (Papa.unparse)
	  as data.csv or the uploaded file's name, and uploads a .csv or .tsv file
	  in place of `data` until `data` changes. A .tsv upload downloads
	  tab-separated; upstream writes commas whatever the name.
	- Columns can be resized: drag a header's right edge, or focus it and use
	  the arrow keys (Shift for bigger steps); double-click resets it. Upstream's
	  glide-data-grid keeps no resized width because it is given no
	  onColumnResize.
	- Added props: delimiter, isDark, onIsDarkChange, rowHeight, height,
	  overscan; the toolbar shows a row count.
	- Cell selection stands in for glide-data-grid's: press a cell to select
	  it, Shift+press or drag for a range, a row number for its row (Shift
	  extends) and a header for its column. With a cell selected, the arrows,
	  Ctrl/Cmd+arrows, Home/End and PageUp/PageDown on the focused table move
	  it and Shift extends it; without one they scroll. Ctrl/Cmd+A selects
	  all, Escape clears, and Ctrl/Cmd+C copies the range as tab-separated
	  text and an HTML table. The active search match is selected, as
	  upstream. Ctrl/Cmd+click on row numbers picks several rows (glide's
	  multi-row selection) and copies them in order.
-->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { parseDelimitedText, unparseDelimitedText } from './parse.js';
	import {
		clipboardHtml,
		clipboardText,
		columnLetters,
		moveCell,
		normalizeRange,
		rangeAddress,
		rangeContains,
		type CellPosition
	} from './selection.js';
	import type { ParsedTable } from './parse.js';
	import {
		CELL_PADDING_X,
		clampColumnWidth,
		COLUMN_RESIZE_STEP,
		CSV_ZOOM_OPTIONS,
		csvDownloadName,
		DEFAULT_CSV_ZOOM,
		defaultColumnWidth,
		downloadFormat,
		FONT_SIZE,
		HEADER_HEIGHT,
		isCsvZoom,
		MAX_COLUMN_WIDTH,
		MIN_COLUMN_WIDTH,
		ROW_NUMBER_FONT_SIZE,
		rowNumberColumnWidth,
		scaleSize,
		stepCsvZoom,
		type CsvZoom
	} from './table-layout.js';

	const SEARCH_DEBOUNCE_MS = 300;
	const UPLOAD_ACCEPT = '.csv,.tsv,text/csv,text/tab-separated-values';

	interface SearchResult {
		row: number;
		col: number;
	}

	interface Props {
		/** Raw CSV/TSV text. Parsed with papaparse (delimiter auto-detected). */
		data?: string;
		/** Show the find popover (matches, next/previous, scroll to match). */
		search?: boolean;
		/** Explicit delimiter (e.g. "\t"). Empty means auto-detect. */
		delimiter?: string;
		/** Parent-controlled dark mode flag. */
		isDark?: boolean;
		/** Accepted for contract parity; never called (no in-component theme control). */
		onIsDarkChange?: (isDark: boolean) => void;
		/** Fixed row height in px at 100% zoom; required for windowing math. */
		rowHeight?: number;
		/** Viewport height in px. */
		height?: number;
		/** Extra rows rendered above/below the visible window. */
		overscan?: number;
		class?: string;
		/** Alias of `class`, matching the React prop name. Both are applied. */
		className?: string;
	}

	let {
		data = '',
		search = false,
		delimiter = '',
		isDark = false,
		rowHeight = 34,
		height = 560,
		overscan = 5,
		class: classProp = '',
		className = ''
	}: Props = $props();

	const menuId = $props.id();

	/** An uploaded file replaces `data` until `data` changes, as upstream. */
	let upload = $state.raw<{ name: string; text: string; error: string | null } | null>(null);
	let pending = $state(false);
	let downloading = $state(false);
	/** The last download failure and the text it was for; new data hides it. */
	let downloadFailure = $state<{ text: string; message: string } | null>(null);
	let fileInput = $state<HTMLInputElement | null>(null);
	let menuOpen = $state(false);
	let menuTrigger = $state<HTMLButtonElement | null>(null);
	let menuPanel = $state<HTMLDivElement | null>(null);
	let zoom = $state<CsvZoom>(DEFAULT_CSV_ZOOM);
	/** Widths the user resized, at 100% zoom, by column index. */
	let columnWidths = $state<Record<number, number>>({});
	let resizingColumn = $state<number | null>(null);
	let resizeDrag: { index: number; pointerId: number; startX: number; startWidth: number } | null =
		null;

	// Like upstream, new non-empty data replaces an upload; empty data keeps it.
	let previousData = untrack(() => data);
	$effect.pre(() => {
		const next = data;
		if (Object.is(next, previousData)) return;
		previousData = next;
		if (next) upload = null;
	});
	const sourceText = $derived(upload ? upload.text : data);
	const downloadError = $derived(downloadFailure && downloadFailure.text === sourceText ? downloadFailure.message : '');
	// Uploads are auto-detected, so a .tsv file parses whatever `delimiter` says.
	const sourceDelimiter = $derived(upload ? '' : delimiter);
	const sourceError = $derived(upload?.error ?? null);

	// Raw state: parsed tables can be huge and need no deep reactivity.
	let parsed: ParsedTable = $state.raw({ headers: [], rows: [], error: null });
	let parsing = $state(false);
	let searchOpen = $state(false);
	let searchTrigger: HTMLButtonElement | null = $state(null);
	let searchPanel: HTMLDivElement | null = $state(null);
	let searchDraft = $state('');
	let searchQuery = $state('');
	let searching = $state(false);
	let results = $state.raw<SearchResult[]>([]);
	let activeResultIndex = $state(0);
	let scrollTop = $state(0);
	let viewportHeight = $state(0);
	let viewport: HTMLDivElement | null = $state(null);
	// The active cell (the corner that moves) and the anchor (the corner that
	// stays; null for a single cell), as a spreadsheet selects.
	let selectionFocus = $state<CellPosition | null>(null);
	let selectionAnchor = $state<CellPosition | null>(null);
	// Rows picked one by one with Ctrl/Cmd+click on row numbers (glide's multi-row selection).
	let pickedRows = $state.raw<number[]>([]);
	let dragSelecting = false;
	const selectedRange = $derived(
		selectionFocus ? normalizeRange(selectionAnchor ?? selectionFocus, selectionFocus) : null
	);

	// Client-only parsing: $effect never runs on the server, and papaparse is
	// loaded through a dynamic import inside parseDelimitedText.
	$effect(() => {
		const text = sourceText;
		const delim = sourceDelimiter;
		const failure = sourceError;
		if (failure) {
			parsed = { headers: [], rows: [], error: failure };
			parsing = false;
			return;
		}
		if (!text.trim()) {
			parsed = { headers: [], rows: [], error: null };
			parsing = false;
			return;
		}
		let cancelled = false;
		parsing = true;
		parseDelimitedText(text, delim).then(
			(result) => {
				if (cancelled) return;
				parsed = result;
				parsing = false;
			},
			(failure: unknown) => {
				if (cancelled) return;
				parsed = {
					headers: [],
					rows: [],
					error: failure instanceof Error ? failure.message : 'Could not parse CSV file.'
				};
				parsing = false;
			}
		);
		return () => {
			cancelled = true;
		};
	});

	// New input (data or an upload) resets the scroll position, any search, like
	// upstream's per-data search popover, and resized columns.
	$effect(() => {
		void data;
		void upload;
		untrack(() => {
			scrollTop = 0;
			if (viewport) {
				viewport.scrollTop = 0;
				viewport.scrollLeft = 0;
			}
			searchOpen = false;
			clearSearch();
			columnWidths = {};
			clearSelection();
		});
	});

	// Close on a press outside the popover, as upstream's Radix popover does.
	$effect(() => {
		if (!searchOpen) return;
		const close = (event: PointerEvent) => {
			const target = event.target as Node | null;
			if (target && (searchPanel?.contains(target) || searchTrigger?.contains(target))) return;
			searchOpen = false;
		};
		document.addEventListener('pointerdown', close);
		return () => document.removeEventListener('pointerdown', close);
	});

	function runSearch(raw: string): void {
		const q = raw.trim().toLowerCase();
		searchQuery = q;
		activeResultIndex = 0;
		searching = false;
		if (!q) {
			results = [];
			return;
		}
		// ponytail: one synchronous scan; upstream yields every 500 rows. Batch
		// it if multi-hundred-thousand-row files stall typing.
		const next: SearchResult[] = [];
		parsed.rows.forEach((row, rowIndex) => {
			row.forEach((cell, col) => {
				if (cell.toLowerCase().includes(q)) next.push({ row: rowIndex, col });
			});
		});
		results = next;
	}

	// Debounced search while typing, as upstream does.
	$effect(() => {
		const draft = searchDraft;
		if (!draft.trim()) return;
		const timer = setTimeout(() => runSearch(draft), SEARCH_DEBOUNCE_MS);
		return () => clearTimeout(timer);
	});

	function handleSearchInput(value: string): void {
		searchDraft = value;
		if (value.trim()) searching = true;
		else runSearch('');
	}

	function clearSearch(): void {
		searchDraft = '';
		searchQuery = '';
		results = [];
		activeResultIndex = 0;
		searching = false;
	}

	function goToRelativeResult(direction: 1 | -1): void {
		if (results.length === 0) return;
		activeResultIndex = (activeResultIndex + direction + results.length) % results.length;
	}

	const activeResult = $derived(results[activeResultIndex] ?? null);
	const resultLabel = $derived(
		searching
			? 'Searching'
			: !searchQuery
				? 'No search'
				: results.length
					? `${activeResultIndex + 1} / ${results.length}`
					: 'No results'
	);

	// Scroll the active match to the centre of the viewport, then bring its
	// column into view.
	$effect(() => {
		const result = activeResult;
		const element = viewport;
		if (!result) return;
		// Only a new result or viewport re-runs this: zoom and resize must not
		// pull the selection and scroll back to the match.
		untrack(() => {
			// Like upstream, the active result's cell is selected.
			selectionAnchor = null;
			pickedRows = [];
			selectionFocus = { row: result.row, col: result.col };
			if (!element) return;
			const target = Math.max(0, result.row * rowPx - (effectiveViewportHeight - rowPx) / 2);
			element.scrollTop = target;
			scrollTop = target;
			void tick().then(() => {
				element
					.querySelector('td[data-search-active]')
					?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
			});
		});
	});

	$effect(() => {
		const element = viewport;
		if (!element) return;
		const measure = () => {
			viewportHeight = element.clientHeight;
		};
		measure();
		if (typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	});


	// Falls back to the height prop when layout is unmeasurable (SSR, jsdom).
	const effectiveViewportHeight = $derived(viewportHeight > 0 ? viewportHeight : height);
	// Grid sizes at the current zoom, rounded as upstream's scale().
	const rowPx = $derived(Math.max(1, scaleSize(rowHeight, zoom)));
	const headerPx = $derived(scaleSize(HEADER_HEIGHT, zoom));
	const rowNumberPx = $derived(scaleSize(rowNumberColumnWidth(parsed.rows.length), zoom));
	const columnPx = $derived(
		parsed.headers.map((_, index) =>
			scaleSize(columnWidths[index] ?? defaultColumnWidth(index), zoom)
		)
	);
	const tableWidth = $derived(columnPx.reduce((total, width) => total + width, rowNumberPx));

	const startIndex = $derived.by(() => {
		const raw = Math.floor(scrollTop / rowPx) - overscan;
		return Math.min(Math.max(0, raw), Math.max(0, parsed.rows.length - 1));
	});
	const visibleCount = $derived(Math.ceil(effectiveViewportHeight / rowPx) + overscan * 2);
	const endIndex = $derived(Math.min(parsed.rows.length, startIndex + visibleCount));
	const visibleRows = $derived(parsed.rows.slice(startIndex, endIndex));
	const topPad = $derived(startIndex * rowPx);
	const bottomPad = $derived((parsed.rows.length - endIndex) * rowPx);
	const columnCount = $derived(parsed.headers.length + 1);
	const rowCountLabel = $derived(`${parsed.rows.length} ${parsed.rows.length === 1 ? 'row' : 'rows'}`);
	const searchDisabled = $derived(
		parsing || pending || Boolean(parsed.error) || parsed.rows.length === 0
	);
	const downloadDisabled = $derived(
		parsing ||
			pending ||
			downloading ||
			Boolean(parsed.error) ||
			(parsed.headers.length === 0 && parsed.rows.length === 0)
	);

	function handleScroll(event: Event) {
		scrollTop = (event.currentTarget as HTMLDivElement).scrollTop;
	}

	// Keep the place when zooming: every size scales by the same ratio.
	let anchorZoom = untrack(() => zoom);
	$effect(() => {
		const next = zoom;
		const element = viewport;
		untrack(() => {
			const previous = anchorZoom;
			anchorZoom = next;
			if (!element || previous === next) return;
			const ratio = next / previous;
			element.scrollTop = element.scrollTop * ratio;
			element.scrollLeft = element.scrollLeft * ratio;
			scrollTop = element.scrollTop;
		});
	});

	function clearSelection(): void {
		pickedRows = [];
		selectionFocus = null;
		selectionAnchor = null;
	}

	/** Moves the active cell; `extend` keeps the anchor so a range grows. */
	function selectTo(position: CellPosition, extend: boolean): void {
		pickedRows = [];
		if (extend) selectionAnchor ??= selectionFocus ?? position;
		else selectionAnchor = null;
		selectionFocus = position;
	}

	function selectRows(row: number, extend: boolean): void {
		pickedRows = [];
		const lastCol = Math.max(0, parsed.headers.length - 1);
		const from = extend && selectionAnchor ? selectionAnchor.row : row;
		selectionAnchor = { row: from, col: 0 };
		selectionFocus = { row, col: lastCol };
	}

	/** Adds a row to the picked rows, or takes it out; a whole-row selection becomes picked rows first. */
	function toggleRow(row: number): void {
		const range = selectedRange;
		const lastCol = Math.max(0, parsed.headers.length - 1);
		const start =
			pickedRows.length > 0 || !range || range.start.col !== 0 || range.end.col !== lastCol
				? pickedRows
				: Array.from({ length: range.end.row - range.start.row + 1 }, (_, i) => range.start.row + i);
		selectionAnchor = null;
		selectionFocus = null;
		pickedRows = start.includes(row) ? start.filter((r) => r !== row) : [...start, row].sort((a, b) => a - b);
	}

	function selectColumns(col: number, extend: boolean): void {
		pickedRows = [];
		const lastRow = Math.max(0, parsed.rows.length - 1);
		const from = extend && selectionAnchor ? selectionAnchor.col : col;
		selectionAnchor = { row: 0, col: from };
		selectionFocus = { row: lastRow, col };
	}

	// Presses are delegated from the viewport: cells, row numbers and headers.
	function handlePointerDown(event: PointerEvent): void {
		if (event.button !== 0) return;
		const target = event.target as Element;
		if (target.closest('.csv-resize-handle')) return;
		const cell = target.closest<HTMLElement>('td[data-col]');
		const rowHeader = target.closest<HTMLElement>('th[data-row-header]');
		const columnHeader = target.closest<HTMLElement>('th[data-column-index]');
		if (cell) {
			selectTo({ row: Number(cell.dataset.row), col: Number(cell.dataset.col) }, event.shiftKey);
			dragSelecting = true;
		} else if (rowHeader && (event.ctrlKey || event.metaKey)) {
			toggleRow(Number(rowHeader.dataset.rowHeader));
		} else if (rowHeader) {
			selectRows(Number(rowHeader.dataset.rowHeader), event.shiftKey);
		} else if (columnHeader) {
			selectColumns(Number(columnHeader.dataset.columnIndex), event.shiftKey);
		} else return;
		event.preventDefault();
		viewport?.focus({ preventScroll: true });
	}

	function handlePointerOver(event: PointerEvent): void {
		if (!dragSelecting) return;
		if (event.buttons !== 1) {
			dragSelecting = false;
			return;
		}
		const cell = (event.target as Element).closest<HTMLElement>('td[data-col]');
		if (cell) selectTo({ row: Number(cell.dataset.row), col: Number(cell.dataset.col) }, true);
	}

	$effect(() => {
		const stop = () => (dragSelecting = false);
		window.addEventListener('pointerup', stop);
		return () => window.removeEventListener('pointerup', stop);
	});

	/** Scrolls the viewport so a cell shows below the sticky header. */
	function revealCell(position: CellPosition): void {
		const element = viewport;
		if (!element) return;
		const top = position.row * rowPx;
		const visible = effectiveViewportHeight - headerPx;
		let next = element.scrollTop;
		if (top < next) next = top;
		else if (top + rowPx > next + visible) next = top + rowPx - visible;
		element.scrollTop = next;
		scrollTop = next;
		void tick().then(() => {
			element
				.querySelector('td[data-active-cell]')
				?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
		});
	}

	function handleViewportKey(event: KeyboardEvent): void {
		if (event.target !== viewport) return;
		const rowCount = parsed.rows.length;
		const colCount = parsed.headers.length;
		if (rowCount === 0 || colCount === 0) return;
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
			pickedRows = [];
			event.preventDefault();
			selectionAnchor = { row: 0, col: 0 };
			selectionFocus = { row: rowCount - 1, col: colCount - 1 };
			return;
		}
		if (!selectionFocus && pickedRows.length === 0) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			clearSelection();
			return;
		}
		if (!selectionFocus) return;
		const pageRows = Math.max(1, Math.floor((effectiveViewportHeight - headerPx) / rowPx));
		const next = moveCell(event, selectionFocus, { rowCount, colCount, pageRows });
		if (!next) return;
		event.preventDefault();
		selectTo(next, event.shiftKey);
		revealCell(next);
	}

	function handleCopy(event: ClipboardEvent): void {
		if (!event.clipboardData) return;
		const range = selectedRange;
		const table: string[][] = pickedRows.map((row) => [...(parsed.rows[row] ?? [])]);
		if (table.length === 0) {
			if (!range) return;
			for (let row = range.start.row; row <= range.end.row; row += 1) {
				const line: string[] = [];
				for (let col = range.start.col; col <= range.end.col; col += 1) {
					line.push(parsed.rows[row]?.[col] ?? '');
				}
				table.push(line);
			}
		}
		event.preventDefault();
		event.clipboardData.setData('text/plain', clipboardText(table));
		event.clipboardData.setData('text/html', clipboardHtml(table));
	}

	function setZoom(value: number): void {
		if (isCsvZoom(value)) zoom = value;
	}

	function setColumnWidth(index: number, displayWidth: number): void {
		columnWidths[index] = clampColumnWidth(displayWidth / zoom);
	}

	function resetColumnWidth(index: number): void {
		delete columnWidths[index];
	}

	function startColumnResize(event: PointerEvent, index: number): void {
		if (event.button !== 0) return;
		event.preventDefault();
		(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
		resizeDrag = {
			index,
			pointerId: event.pointerId,
			startX: event.clientX,
			startWidth: columnPx[index] ?? 0
		};
		resizingColumn = index;
	}

	function moveColumnResize(event: PointerEvent): void {
		const drag = resizeDrag;
		if (!drag || drag.pointerId !== event.pointerId) return;
		setColumnWidth(drag.index, drag.startWidth + event.clientX - drag.startX);
	}

	function endColumnResize(event: PointerEvent): void {
		if (!resizeDrag || resizeDrag.pointerId !== event.pointerId) return;
		resizeDrag = null;
		resizingColumn = null;
	}

	function handleResizeKey(event: KeyboardEvent, index: number): void {
		const step = scaleSize(COLUMN_RESIZE_STEP * (event.shiftKey ? 4 : 1), zoom);
		const current = columnPx[index] ?? 0;
		if (event.key === 'ArrowRight') setColumnWidth(index, current + step);
		else if (event.key === 'ArrowLeft') setColumnWidth(index, current - step);
		else if (event.key === 'Home') setColumnWidth(index, scaleSize(MIN_COLUMN_WIDTH, zoom));
		else if (event.key === 'End') setColumnWidth(index, scaleSize(MAX_COLUMN_WIDTH, zoom));
		else return;
		event.preventDefault();
	}

	// Close the actions menu on a press outside it, as upstream's Radix menu does.
	$effect(() => {
		if (!menuOpen) return;
		const close = (event: PointerEvent) => {
			const target = event.target as Node | null;
			if (target && (menuPanel?.contains(target) || menuTrigger?.contains(target))) return;
			menuOpen = false;
		};
		document.addEventListener('pointerdown', close);
		return () => document.removeEventListener('pointerdown', close);
	});

	function menuItems(): HTMLButtonElement[] {
		return Array.from(
			menuPanel?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []
		);
	}

	/** Focus the first (or last) enabled item once the menu opens. */
	function focusMenuItem(which: 'first' | 'last'): Attachment<HTMLDivElement> {
		return (panel) => {
			const items = Array.from(
				panel.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
			);
			(which === 'first' ? items[0] : items.at(-1))?.focus();
		};
	}
	let menuFocus = $state<'first' | 'last'>('first');

	function openMenu(focus: 'first' | 'last'): void {
		menuFocus = focus;
		menuOpen = true;
	}

	function closeMenu(returnFocus: boolean): void {
		menuOpen = false;
		if (returnFocus) menuTrigger?.focus();
	}

	function handleMenuKey(event: KeyboardEvent): void {
		const items = menuItems();
		const index = items.indexOf(document.activeElement as HTMLButtonElement);
		let next: HTMLButtonElement | undefined;
		if (event.key === 'ArrowDown') next = items[(index + 1) % items.length];
		else if (event.key === 'ArrowUp') next = items[(index - 1 + items.length) % items.length];
		else if (event.key === 'Home') next = items[0];
		else if (event.key === 'End') next = items.at(-1);
		else if (event.key === 'Escape') {
			event.preventDefault();
			closeMenu(true);
			return;
		} else if (event.key === 'Tab') {
			closeMenu(false);
			return;
		} else return;
		event.preventDefault();
		next?.focus();
	}

	function chooseUpload(): void {
		closeMenu(true);
		fileInput?.click();
	}

	async function readFileText(file: File): Promise<string> {
		if (typeof file.text === 'function') return file.text();
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result ?? ''));
			reader.onerror = () => reject(reader.error ?? new Error('Could not read CSV file.'));
			reader.readAsText(file);
		});
	}

	async function handleUpload(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		pending = true;
		try {
			upload = { name: file.name, text: await readFileText(file), error: null };
		} catch (failure: unknown) {
			upload = {
				name: file.name,
				text: '',
				error: failure instanceof Error ? failure.message : 'Could not read CSV file.'
			};
		} finally {
			input.value = '';
			pending = false;
		}
	}

	function downloadTextFile(text: string, fileName: string, type: string): void {
		const url = URL.createObjectURL(new Blob([text], { type }));
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = fileName;
		anchor.rel = 'noopener';
		document.body.append(anchor);
		anchor.click();
		anchor.remove();
		window.setTimeout(() => URL.revokeObjectURL(url), 0);
	}

	async function handleDownload(): Promise<void> {
		closeMenu(true);
		if (downloadDisabled) return;
		const name = csvDownloadName(upload && !upload.error ? upload.name : null);
		const format = downloadFormat(name);
		downloading = true;
		downloadFailure = null;
		const text = sourceText;
		try {
			const text = await unparseDelimitedText(parsed.headers, parsed.rows, format.delimiter);
			downloadTextFile(text, name, format.type);
		} catch (failure) {
			downloadFailure = { text, message: failure instanceof Error ? failure.message : 'Could not download CSV file.' };
		} finally {
			downloading = false;
		}
	}
</script>

<div
	class={['csv-tsv-viewer', isDark ? 'dark' : '', classProp, className].filter(Boolean).join(' ')}
	data-dark={String(isDark)}
	data-testid="csv-tsv-viewer"
>
	<input
		bind:this={fileInput}
		type="file"
		accept={UPLOAD_ACCEPT}
		hidden
		data-testid="csv-file-input"
		onchange={handleUpload}
	/>
	<div class="csv-toolbar" role="toolbar" aria-label="CSV viewer toolbar">
		<span class="csv-count" data-testid="row-count">{rowCountLabel}</span>
		<button
			type="button"
			class="csv-tool"
			aria-label="Zoom out"
			title="Zoom out"
			disabled={zoom <= CSV_ZOOM_OPTIONS[0]}
			onclick={() => (zoom = stepCsvZoom(zoom, -1))}
		>
			<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
				<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" />
				<path d="M8 12h8" fill="none" stroke="currentColor" stroke-width="2" />
			</svg>
		</button>
		<select
			class="csv-zoom"
			aria-label="Zoom level"
			value={String(zoom)}
			onchange={(event) => setZoom(Number(event.currentTarget.value))}
		>
			{#each CSV_ZOOM_OPTIONS as option (option)}
				<option value={String(option)}>{Math.round(option * 100)}%</option>
			{/each}
		</select>
		<button
			type="button"
			class="csv-tool"
			aria-label="Zoom in"
			title="Zoom in"
			disabled={zoom >= CSV_ZOOM_OPTIONS[CSV_ZOOM_OPTIONS.length - 1]}
			onclick={() => (zoom = stepCsvZoom(zoom, 1))}
		>
			<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
				<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" />
				<path d="M8 12h8M12 8v8" fill="none" stroke="currentColor" stroke-width="2" />
			</svg>
		</button>
		{#if search}
			<span class="csv-separator" aria-hidden="true"></span>
			<button
				type="button"
				class="csv-tool"
				aria-label="Search CSV"
				title="Search CSV"
				aria-expanded={searchOpen}
				disabled={searchDisabled}
				bind:this={searchTrigger}
				onclick={() => (searchOpen = !searchOpen)}
			>
				<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
					<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2" />
					<path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" />
				</svg>
			</button>
		{/if}
		{#if search && searchOpen}
			<div
				class="csv-search-panel"
				role="dialog"
				aria-label="Search CSV"
				tabindex="-1"
				bind:this={searchPanel}
				onkeydown={(event) => {
					if (event.key !== 'Escape') return;
					// Like upstream's popover, Escape hands focus back to the trigger.
					searchOpen = false;
					searchTrigger?.focus();
				}}
			>
				<!-- Focus on open, as upstream's popover does. -->
				<input
					type="search"
					class="csv-search"
					aria-label="Search CSV"
					placeholder="Search CSV"
					{@attach (input) => input.focus()}
					value={searchDraft}
					oninput={(event) => handleSearchInput(event.currentTarget.value)}
					onkeydown={(event) => {
						if (event.key !== 'Enter') return;
						event.preventDefault();
						if (results.length) goToRelativeResult(event.shiftKey ? -1 : 1);
						else if (searchDraft.trim()) runSearch(searchDraft);
					}}
				/>
				<div class="csv-search-status">
					<div class="csv-search-text">
						<div data-testid="search-result-label">{resultLabel}</div>
						{#if activeResult}
							<div data-testid="search-result-address">
								{parsed.headers[activeResult.col] ?? `Column ${activeResult.col + 1}`}!{columnLetters(
									activeResult.col
								)}{activeResult.row + 1}
							</div>
						{/if}
					</div>
					<button
						type="button"
						class="csv-tool"
						aria-label="Previous result"
						disabled={searching || results.length === 0}
						onclick={() => goToRelativeResult(-1)}>‹</button
					>
					<button
						type="button"
						class="csv-tool"
						aria-label="Next result"
						disabled={searching || results.length === 0}
						onclick={() => goToRelativeResult(1)}>›</button
					>
				</div>
				<button type="button" class="csv-tool csv-clear" onclick={clearSearch}>Clear</button>
			</div>
		{/if}
		<span class="csv-separator" aria-hidden="true"></span>
		<button
			bind:this={menuTrigger}
			type="button"
			class="csv-tool"
			aria-label="Open CSV actions"
			title="Open CSV actions"
			aria-haspopup="menu"
			aria-expanded={menuOpen}
			aria-controls={menuOpen ? menuId : undefined}
			disabled={pending}
			onclick={() => (menuOpen ? closeMenu(false) : openMenu('first'))}
			onkeydown={(event) => {
				if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
				event.preventDefault();
				openMenu(event.key === 'ArrowDown' ? 'first' : 'last');
			}}
		>
			<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
				<circle cx="5" cy="12" r="1.75" fill="currentColor" />
				<circle cx="12" cy="12" r="1.75" fill="currentColor" />
				<circle cx="19" cy="12" r="1.75" fill="currentColor" />
			</svg>
		</button>
		{#if menuOpen}
			<div
				bind:this={menuPanel}
				{@attach focusMenuItem(menuFocus)}
				id={menuId}
				class="csv-menu"
				role="menu"
				aria-label="CSV actions"
				tabindex="-1"
				onkeydown={handleMenuKey}
			>
				<button
					type="button"
					role="menuitem"
					tabindex="-1"
					class="csv-menu-item"
					disabled={downloadDisabled}
					onclick={handleDownload}
				>
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
						<path d="M12 4v11m-5-5 5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2" />
					</svg>
					Download
				</button>
				<button
					type="button"
					role="menuitem"
					tabindex="-1"
					class="csv-menu-item"
					disabled={pending}
					onclick={chooseUpload}
				>
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
						<path d="M12 20V9m-5 5 5-5 5 5M5 4h14" fill="none" stroke="currentColor" stroke-width="2" />
					</svg>
					Upload
				</button>
			</div>
		{/if}
	</div>

	{#if downloadError}
		<div class="csv-download-error csv-error" role="alert" data-testid="csv-download-error">
			{downloadError}
		</div>
	{/if}

	{#if parsing}
		<div class="csv-state" role="status">Parsing…</div>
	{:else if parsed.error}
		<div class="csv-state csv-error" role="alert">{parsed.error}</div>
	{:else if parsed.rows.length === 0}
		<div class="csv-state">
			<p class="csv-state-title">Upload a CSV to preview</p>
			<p class="csv-state-hint">
				Pass delimited text with the <code>data</code> prop or upload a CSV file.
			</p>
			<button
				type="button"
				class="csv-tool csv-upload"
				disabled={pending}
				aria-busy={pending || undefined}
				onclick={() => fileInput?.click()}
			>
				<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
					<path d="M12 20V9m-5 5 5-5 5 5M5 4h14" fill="none" stroke="currentColor" stroke-width="2" />
				</svg>
				Upload CSV
			</button>
		</div>
	{:else}
		<p class="csv-sr-only" aria-live="polite" data-testid="csv-selection">
			{pickedRows.length > 0
				? `${pickedRows.length} ${pickedRows.length === 1 ? 'row' : 'rows'} selected`
				: selectedRange
					? `${rangeAddress(selectedRange)} selected`
					: ''}
		</p>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (Keyboard users focus this viewport to scroll the table and move the selection; presses on its cells select.) -->
		<div
			class="csv-viewport"
			data-testid="csv-viewport"
			role="group"
			aria-label="CSV table"
			tabindex="0"
			style:height={`${height}px`}
			style:--csv-font-size={`${scaleSize(FONT_SIZE, zoom)}px`}
			style:--csv-rownum-font-size={`${scaleSize(ROW_NUMBER_FONT_SIZE, zoom)}px`}
			style:--csv-cell-padding={`${scaleSize(CELL_PADDING_X, zoom)}px`}
			style:--csv-header-height={`${headerPx}px`}
			data-zoom={zoom}
			bind:this={viewport}
			onscroll={handleScroll}
			onpointerdown={handlePointerDown}
			onpointerover={handlePointerOver}
			onkeydown={handleViewportKey}
			oncopy={handleCopy}
		>
			<table class="csv-table" style:width={`${tableWidth}px`}>
				<colgroup>
					<col style:width={`${rowNumberPx}px`} />
					{#each columnPx as width, i (i)}
						<col style:width={`${width}px`} />
					{/each}
				</colgroup>
				<thead>
					<tr>
						<th scope="col" class="csv-rownum" aria-label="Row number">#</th>
						{#each parsed.headers as header, i (i)}
							<!-- Named explicitly so the resize handle's label stays out of the header's name. -->
							<th
								scope="col"
								aria-label={header}
								class:resizing={resizingColumn === i}
								data-column-index={i}
							>
								<span class="csv-header-label">{header}</span>
								<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (A focusable separator is the ARIA splitter widget: arrow keys resize the column.) -->
								<div
									class="csv-resize-handle"
									role="separator"
									aria-orientation="vertical"
									aria-label={`Resize column ${header}`}
									aria-valuemin={scaleSize(MIN_COLUMN_WIDTH, zoom)}
									aria-valuemax={scaleSize(MAX_COLUMN_WIDTH, zoom)}
									aria-valuenow={columnPx[i]}
									tabindex="0"
									data-testid="csv-column-resize"
									onpointerdown={(event) => startColumnResize(event, i)}
									onpointermove={moveColumnResize}
									onpointerup={endColumnResize}
									onpointercancel={endColumnResize}
									ondblclick={() => resetColumnWidth(i)}
									onkeydown={(event) => handleResizeKey(event, i)}
								></div>
							</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#if topPad > 0}
						<tr class="csv-spacer" aria-hidden="true">
							<td colspan={columnCount} style={`height: ${topPad}px; padding: 0; border: 0;`}></td>
						</tr>
					{/if}
					{#each visibleRows as row, i (startIndex + i)}
						<tr data-row-index={startIndex + i} style:height={`${rowPx}px`}>
							<th scope="row" class="csv-rownum" data-row-header={startIndex + i}>
								{startIndex + i + 1}
							</th>
							{#each row as cell, j (j)}
								{@const rowIndex = startIndex + i}
								{@const isActive =
									activeResult !== null && activeResult.row === rowIndex && activeResult.col === j}
								{@const isSelected =
									pickedRows.includes(rowIndex) ||
									(selectedRange !== null && rangeContains(selectedRange, rowIndex, j))}
								{@const isFocus = selectionFocus?.row === rowIndex && selectionFocus?.col === j}
								<td
									class:active-match={isActive}
									class:selected={isSelected}
									class:active-cell={isFocus}
									data-row={rowIndex}
									data-col={j}
									data-search-active={isActive ? '' : undefined}
									data-selected={isSelected ? '' : undefined}
									data-active-cell={isFocus ? '' : undefined}
								>
									{cell}
								</td>
							{/each}
						</tr>
					{/each}
					{#if bottomPad > 0}
						<tr class="csv-spacer" aria-hidden="true">
							<td colspan={columnCount} style={`height: ${bottomPad}px; padding: 0; border: 0;`}></td>
						</tr>
					{/if}
				</tbody>
			</table>
		</div>
	{/if}
</div>

<style>
	.csv-tsv-viewer {
		--csv-bg: #ffffff;
		--csv-fg: #171717;
		--csv-muted: #525252;
		--csv-border: #e5e5e5;
		--csv-header-bg: #fafafa;
		--csv-row-alt: #fafafa;
		--csv-accent: #2563eb;
		--csv-match-active: #dbeafe;
		display: flex;
		flex-direction: column;
		width: 100%;
		overflow: hidden;
		background: var(--csv-bg);
		color: var(--csv-fg);
		border: 1px solid var(--csv-border);
		border-radius: 0.75rem;
		font-family:
			system-ui,
			-apple-system,
			'Segoe UI',
			sans-serif;
		font-size: 13px;
	}

	.csv-tsv-viewer.dark {
		--csv-bg: #0a0a0a;
		--csv-fg: #e5e5e5;
		--csv-muted: #a3a3a3;
		--csv-border: #262626;
		--csv-header-bg: #171717;
		--csv-row-alt: #111111;
		--csv-accent: #60a5fa;
		--csv-match-active: #1d4ed826;
	}

	.csv-toolbar {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--csv-border);
	}

	.csv-toolbar {
		position: relative;
		justify-content: flex-end;
		flex-wrap: wrap;
		gap: 0.25rem;
	}

	.csv-separator {
		width: 1px;
		height: 1rem;
		margin-inline: 0.25rem;
		background: var(--csv-border);
	}

	.csv-zoom {
		height: 28px;
		min-width: 84px;
		padding: 0 0.375rem;
		border: 1px solid var(--csv-border);
		border-radius: 0.375rem;
		background: var(--csv-bg);
		color: var(--csv-fg);
		font: inherit;
		font-variant-numeric: tabular-nums;
	}

	.csv-menu {
		position: absolute;
		top: calc(100% + 4px);
		right: 0.75rem;
		z-index: 3;
		display: grid;
		width: 10rem;
		padding: 0.25rem;
		border: 1px solid var(--csv-border);
		border-radius: 0.5rem;
		background: var(--csv-bg);
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
	}

	.csv-menu-item {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.375rem 0.5rem;
		border: 0;
		border-radius: 0.25rem;
		background: transparent;
		color: var(--csv-fg);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.csv-menu-item:hover:not(:disabled),
	.csv-menu-item:focus-visible {
		outline: none;
		background: var(--csv-header-bg);
	}

	.csv-menu-item:disabled {
		opacity: 0.5;
		cursor: default;
	}

	/* Doubled class so it wins over .csv-tool's grid, declared later. */
	.csv-tool.csv-upload {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		margin-top: 0.75rem;
		padding: 0 0.75rem;
	}

	.csv-tool {
		display: inline-grid;
		place-items: center;
		min-width: 28px;
		height: 28px;
		padding: 0 0.375rem;
		border: 1px solid var(--csv-border);
		border-radius: 0.375rem;
		background: transparent;
		color: var(--csv-fg);
		font: inherit;
		cursor: pointer;
	}

	.csv-tool:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.csv-search-panel {
		position: absolute;
		top: calc(100% + 4px);
		right: 0.75rem;
		z-index: 3;
		display: grid;
		gap: 0.75rem;
		width: min(18rem, calc(100% - 1.5rem));
		padding: 0.75rem;
		border: 1px solid var(--csv-border);
		border-radius: 0.5rem;
		background: var(--csv-bg);
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
	}

	.csv-search-status {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	.csv-search-text {
		flex: 1;
		min-width: 0;
		color: var(--csv-muted);
		font-size: 12px;
	}

	.csv-search-text > div {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.csv-clear {
		justify-self: end;
	}

	.csv-table td.selected {
		background: color-mix(in srgb, var(--csv-accent) 12%, transparent);
	}

	.csv-table td.active-cell {
		box-shadow: inset 0 0 0 2px var(--csv-accent);
	}

	.csv-table td.active-match {
		background: var(--csv-match-active);
		box-shadow: inset 0 0 0 2px var(--csv-accent);
	}

	/* Presses select cells, so they do not start a text selection. */
	.csv-table tbody,
	.csv-table thead th {
		user-select: none;
	}

	.csv-sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		padding: 0;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
		border: 0;
	}

	.csv-search {
		flex: 1;
		min-width: 0;
		padding: 0.375rem 0.625rem;
		border: 1px solid var(--csv-border);
		border-radius: 0.375rem;
		background: var(--csv-bg);
		color: var(--csv-fg);
		font: inherit;
	}

	.csv-count {
		margin-right: auto;
		white-space: nowrap;
		color: var(--csv-muted);
		font-size: 12px;
	}


	.csv-state {
		display: grid;
		place-items: center;
		align-content: center;
		gap: 0.25rem;
		min-height: 200px;
		padding: 1rem;
		text-align: center;
	}

	.csv-state-title {
		margin: 0;
		font-weight: 600;
	}

	.csv-state-hint {
		margin: 0;
		color: var(--csv-muted);
	}

	.csv-error {
		color: #b91c1c;
	}

	.dark .csv-error {
		color: #f87171;
	}

	.csv-download-error {
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--csv-border);
	}

	.csv-viewport {
		overflow: auto;
	}

	.csv-viewport:focus-visible {
		outline: 2px solid var(--csv-accent);
		outline-offset: -2px;
	}

	.csv-table {
		border-collapse: collapse;
		table-layout: fixed;
		font-size: var(--csv-font-size, 13px);
	}

	.csv-table th,
	.csv-table td {
		padding: 0 var(--csv-cell-padding, 8px);
		border-bottom: 1px solid var(--csv-border);
		text-align: left;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.csv-table thead th {
		position: sticky;
		top: 0;
		z-index: 1;
		height: var(--csv-header-height, 36px);
		background: var(--csv-header-bg);
		font-weight: 600;
	}

	.csv-header-label {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.csv-resize-handle {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		width: 8px;
		cursor: col-resize;
		touch-action: none;
	}

	.csv-resize-handle::after {
		content: '';
		position: absolute;
		top: 20%;
		bottom: 20%;
		right: 0;
		width: 1px;
		background: var(--csv-border);
	}

	.csv-resize-handle:hover::after,
	.csv-resize-handle:focus-visible::after,
	th.resizing .csv-resize-handle::after {
		top: 0;
		bottom: 0;
		width: 2px;
		background: var(--csv-accent);
	}

	.csv-resize-handle:focus-visible {
		outline: none;
	}

	.csv-table tbody tr:nth-child(even of tr[data-row-index]) {
		background: var(--csv-row-alt);
	}

	.csv-table .csv-rownum {
		padding: 0 2px;
		color: var(--csv-muted);
		font-size: var(--csv-rownum-font-size, 11px);
		font-weight: 400;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}
</style>
