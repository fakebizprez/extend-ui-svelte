<!--
	MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
	Exported as XlsxViewer and under the upstream name XlsxViewerPreview.
	Like upstream, the grid shows column letters and row numbers from A1, with
	row 1 as data and blank rows kept. Differences from upstream (keep in sync
	with the docs page, src/routes/xlsx-viewer/+page.svelte):
	- The grid is a row-virtualized native grid over SheetJS values instead of
	  @extend-ai/react-xlsx, which is React-only.
	- Added props: data (workbook bytes), rowHeight (the height of rows the
	  file gives no height), height, overscan; the toolbar shows a row count.
	  Also taken from upstream XlsxWorkbookSurface and react-xlsx:
	  renderScroller, renderTableHeaderMenu, onDownload, onUploadClick and
	  showNightRenderToggle.
	- Like upstream, the toolbar ends with toolbarActions and an "Open
	  workbook actions" menu: a Dark mode switch item (it only calls
	  onIsDarkChange), Download (the workbook's original bytes, named with an
	  .xlsx or .xls extension) and Upload (an .xlsx or .xls file, shown in
	  place of src or data until either changes). showDownload and
	  showUpload hide those items. Without a workbook, or after a load error,
	  the viewer prompts for an upload; unlike upstream, showUpload={false}
	  also hides that prompt's button.
	- Cell formatting is read from the file by the port's own reader
	  (engines/xlsx/formatting.ts), because SheetJS Community Edition does not
	  expose fonts, borders or frozen panes: number formats, fonts (bold,
	  italic, underline, strikethrough, color, size, family), solid fills,
	  borders, alignment, wrap, indent, merged cells, column widths and frozen
	  rows and columns. Plain black text and white fills follow the viewer's
	  theme so dark mode stays readable. Row heights come from the file too:
	  each row's stored height (SheetJS `!rows`, read in points) and the
	  sheet's default row height, with rows drawn at least 16px tall as
	  upstream does; rows are windowed by their offsets. Also read: hidden
	  rows and columns (drawn zero-size and skipped by the keyboard), rich
	  text runs, and conditional formats (cell value and formula expression
	  rules, text, blank, error, date period, top/bottom, average, duplicate
	  and unique rules, color scales, data bars and icon sets, by priority
	  with stopIfTrue). Formulas run on a small evaluator: same-sheet
	  references and ranges, arithmetic, comparisons and common functions
	  (AND, OR, IF, MOD, ROW, ISBLANK, SEARCH, SUM, TODAY and others; see
	  conditional-format.ts); a formula it cannot read formats nothing. Icons
	  are drawn as colored text glyphs at the cell's left edge. Wrapped rows
	  that store no height grow to fit their text, like Excel's auto-fit
	  (cells wrapped by their own, row or column format; merged cells
	  skipped). Text that is not wrapped or merged spills over empty neighbor
	  cells as in Excel: right from left-aligned text, left from
	  right-aligned, both ways when centered, within its frozen pane.
	- Zoom and search follow upstream: zoom steps through 10% to 400% and
	  resets to 100% for each workbook (the zoom picker is a native select);
	  "Search workbook" finds text in every sheet's shown values and formulas
	  after a 300 ms pause, Enter and Shift+Enter step through results with
	  wrap-around, and Clear also clears the selection. Unlike upstream,
	  switching sheets by hand after a result is shown does not jump back.
	- Columns resize as in upstream's preview (allowResizeInReadOnly): drag a
	  column header's right edge, and double-click it to fit the column to its
	  text. Added: the edge is a focusable separator that the arrow keys
	  resize (Shift for bigger steps; Home and End for the narrowest and
	  widest). Widths are kept per sheet until another workbook loads. Rows
	  resize the same way: drag a row number's bottom edge, use the arrow keys
	  on that separator, or double-click it to fit the row.
	- Sheet thumbnails as upstream: hovering a sheet tab for 500 ms shows a
	  picture of that sheet, painted on a canvas the way react-xlsx's
	  useXlsxViewerThumbnails does (the used range from its first cell, with
	  fills, borders, text and headers, at up to 560x360). Pictures are made
	  on first hover and kept per theme until the workbook, a column width, a
	  row height or a table sort changes. Conditional fills and hidden rows
	  and columns are drawn; rich text runs and data bars are drawn plain.
	  Not drawn: images, charts, shapes and sparklines, which the port does
	  not read.
	- Added (react-xlsx has none): formula display mode, as Excel's Show
	  Formulas. The "Show formulas" item of the actions menu and Ctrl+` on
	  the grid show each formula, left-aligned, instead of its result; it
	  resets for each workbook.
	- Like upstream's read-only grid, cells can be selected and the grid (one
	  Tab stop) navigates with the arrows, Ctrl/Cmd+arrows, Home/End,
	  PageUp/PageDown, Tab, and Enter. Ranges are selected as upstream:
	  Shift+click, Shift with the arrows, Home/End and PageUp/PageDown,
	  dragging, and Ctrl/Cmd+A. Ctrl/Cmd+C copies the range as shown, as
	  tab-separated text and an HTML table (not react-xlsx's own format).
	- Exports: WorkbookSheetTabs is ported (it takes sheets, activeSheetIndex,
	  and onActiveSheetIndexChange instead of workbookIdentity plus the
	  react-xlsx context, and takes its previews from getThumbnail).
	  renderXlsxScroller is a snippet exported from XlsxScroller.svelte that
	  spreads viewportProps (an attachment stands in for React's ref) on a
	  plain scrolling div, as the port has no ScrollArea.
	  WorkbookTableHeaderMenu is the column menu of Excel tables (read from
	  the file's table parts): it sorts the table's data rows in view.
	  XlsxWorkbookSurface wraps XlsxViewer with upstream's props and loads its
	  own workbook, as there is no react-xlsx provider.
-->
<script lang="ts">
	import { tick, untrack, type Snippet } from 'svelte';
	import { createAttachmentKey, type Attachment } from 'svelte/attachments';
	import { renderXlsxScroller, type XlsxScrollerRenderProps } from './XlsxScroller.svelte';
	import WorkbookTableHeaderMenu, {
		type XlsxTableHeaderMenuRenderProps
	} from './WorkbookTableHeaderMenu.svelte';
	import {
		evaluateConditionalFormats,
		iconGlyph,
		type ConditionalCellFormat
	} from './conditional-format.js';
	import {
		clipboardHtml,
		clipboardText,
		normalizeRange,
		rangeContains,
		type CellRange
	} from './cell-range.js';
	import {
		applyRowOrder,
		tableHeaderCells,
		tableRowOrder,
		type TableSortDirection
	} from './table-sort.js';
	import { computeVariableWindow, prefixOffsets } from '../../virtual-list/window.js';
	import WorkbookSheetTabs from './WorkbookSheetTabs.svelte';
	import { navigateGrid, usedRange, type GridPosition } from './grid-navigation.js';
	import {
		alignmentCss,
		cellFont,
		cellFontSize,
		cellStyleView,
		cellTextInset,
		CELL_PADDING,
		BASE_FONT_SIZE,
		generalJustify
	} from './cell-format.js';
	import {
		autofitColumnWidth,
		clampColumnWidth,
		clampRowHeight,
		createTextMeasurer,
		keyboardColumnWidth,
		keyboardRowHeight,
		MAX_COLUMN_WIDTH,
		MAX_ROW_HEIGHT,
		MIN_COLUMN_WIDTH,
		MIN_ROW_HEIGHT,
		WRAP_LINE_HEIGHT,
		wrappedLineCount,
		wrappedRowHeight,
		type AutofitCell,
		type MeasureText
	} from './column-sizing.js';
	import { downloadWorkbookBytes, readFileBytes, WORKBOOK_UPLOAD_ACCEPT } from './workbook-file.js';
	import {
		columnLetter,
		paintSheetThumbnail,
		planSheetThumbnail,
		THUMBNAIL_PALETTES,
		type ThumbnailPalette
	} from './sheet-thumbnail.js';
	import {
		cellStyleIndex,
		emptySheetFormatting,
		type XlsxCellStyle,
		type XlsxMergeRange,
		type XlsxSheetFormatting,
		type XlsxWorkbookFormatting
	} from '../../engines/xlsx/formatting.js';
	import type { WorkBook, XlsxSheetGrid } from '../../engines/xlsx/index.js';

	type EngineModule = typeof import('../../engines/xlsx/index.js');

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
		/** Show the toolbar (file name, row count, zoom, search, actions menu). */
		showToolbar?: boolean;
		/** Show Download in the workbook actions menu. Defaults to true, like upstream. */
		showDownload?: boolean;
		/** Show Upload in the workbook actions menu. Defaults to true, like upstream. */
		showUpload?: boolean;
		/** Extra toolbar content, rendered before the workbook actions menu. */
		toolbarActions?: Snippet;
		/**
		 * Height in px at 100% zoom of rows the file gives no height. Defaults to
		 * the sheet's default row height, else 34. Rows the file sizes keep their
		 * own height.
		 */
		rowHeight?: number;
		/** Height of the row area in px (the column header row is added on top). */
		height?: number;
		/** Extra rows rendered above/below the visible window. */
		overscan?: number;
		/**
		 * Renders the grid's scroll viewport (react-xlsx's renderScroller):
		 * spread `viewportProps` on the scrolling element and render
		 * `children` inside. Defaults to renderXlsxScroller.
		 */
		renderScroller?: Snippet<[XlsxScrollerRenderProps]>;
		/**
		 * Renders the column menu in an Excel table's header cells
		 * (react-xlsx's renderTableHeaderMenu). Defaults to WorkbookTableHeaderMenu.
		 */
		renderTableHeaderMenu?: Snippet<[XlsxTableHeaderMenuRenderProps]>;
		/** Replaces the built-in Download action (upstream XlsxWorkbookSurface's onDownload). */
		onDownload?: () => void;
		/** Replaces opening the file picker for Upload (upstream XlsxWorkbookSurface's onUploadClick). */
		onUploadClick?: () => void;
		/** Show the Dark mode item of the workbook actions menu. Defaults to true. */
		showNightRenderToggle?: boolean;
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
		showDownload = true,
		showUpload = true,
		toolbarActions,
		rowHeight,
		height = 480,
		overscan = 5,
		renderScroller = renderXlsxScroller,
		renderTableHeaderMenu,
		onDownload,
		onUploadClick,
		showNightRenderToggle = true,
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
	/** Height of a row when neither the file nor rowHeight gives one, at 100% zoom. */
	const DEFAULT_ROW_HEIGHT = 34;
	const EMPTY_SHEET = emptySheetFormatting();

	type Status = 'empty' | 'loading' | 'ready' | 'error';

	let status = $state<Status>('empty');
	let errorMessage = $state('');
	let sheetNames = $state<string[]>([]);
	let activeSheetIndex = $state(0);
	// Derived, so the workbook reloads only when the source itself changes,
	// not when a parent passes the same value again.
	const propSource = $derived(data ?? src ?? null);
	type WorkbookUpload = { bytes: ArrayBuffer; name: string; replaces: unknown };
	// Like upstream, an uploaded file replaces src or data until either changes.
	let uploaded = $state.raw<WorkbookUpload | null>(null);
	const upload = $derived(
		uploaded !== null && Object.is(uploaded.replaces, propSource) ? uploaded : null
	);
	const workbookSource = $derived<WorkbookUpload | ArrayBuffer | Uint8Array | string | null>(
		upload ?? propSource
	);
	let fileInput = $state<HTMLInputElement | null>(null);

	// Raw state: parsed workbooks and grids can be huge and need no deep reactivity.
	let workbookCache = $state.raw<{
		key: unknown;
		/** The file's bytes, for Download. */
		bytes: ArrayBuffer | Uint8Array;
		workbook: WorkBook;
		formatting: XlsxWorkbookFormatting;
	} | null>(null);
	let loadedSheet = $state.raw<{ name: string; grid: XlsxSheetGrid } | null>(null);
	let loadingSheet = $state(false);
	// Grids per sheet name for the current workbook, shared by the grid and search.
	let gridCache = new Map<string, Promise<XlsxSheetGrid>>();
	// Sheet pictures for the tab previews, by sheet index and theme.
	let thumbnailCache = new Map<string, Promise<string | null>>();
	let rootEl: HTMLDivElement | null = $state(null);

	// Like upstream's readOnly grid: one Tab stop, a selectable active cell,
	// and keyboard navigation, but no editing.
	const uid = $props.id();
	let selected = $state<GridPosition | null>(null);
	let gridEl: HTMLDivElement | null = $state(null);
	let scrollEl: HTMLDivElement | null = $state(null);
	let scrollTop = $state(0);
	let zoom = $state(100);
	// Column widths the user resized, at 100% zoom, per sheet name; like
	// upstream's per-sheet overrides they last until another workbook loads.
	let resizedWidths = $state.raw<Record<string, Record<number, number>>>({});
	let resizingColumn = $state<number | null>(null);
	let resizeDrag: { col: number; pointerId: number; startX: number; startWidth: number } | null =
		null;
	// Row heights the user resized, at 100% zoom, per sheet name, like the widths.
	let resizedHeights = $state.raw<Record<string, Record<number, number>>>({});
	let resizingRow = $state<number | null>(null);
	let rowResizeDrag: { row: number; pointerId: number; startY: number; startHeight: number } | null =
		null;
	// Range selection, as upstream: `selected` is the active cell (the corner
	// that moves); the anchor is the corner that stays, null for one cell.
	let selectionAnchor = $state<GridPosition | null>(null);
	let dragSelecting = false;
	// Formula display mode (Excel's Show Formulas): cells show formulas, not results.
	let showFormulas = $state(false);
	// Table sorts in view, per sheet name and table name, oldest first. Each
	// sort runs on the order the ones before it left, so ties keep that order,
	// as in Excel; the last is the table's current sort.
	let tableSorts = $state.raw<
		Record<string, Record<string, { col: number; direction: TableSortDirection }[]>>
	>({});

	/** A sheet's grid and formatting as shown: with its table sorts applied. */
	function sheetView(
		sheetName: string,
		grid: XlsxSheetGrid
	): { grid: XlsxSheetGrid; format: XlsxSheetFormatting } {
		const format = workbookCache?.formatting.sheets[sheetName] ?? EMPTY_SHEET;
		let view = { grid, format };
		for (const [name, sorts] of Object.entries(tableSorts[sheetName] ?? {})) {
			const table = format.tables.find((candidate) => candidate.name === name);
			if (!table) continue;
			for (const sort of sorts) {
				const order = tableRowOrder(view.grid.values, table, sort.col, sort.direction);
				view = applyRowOrder(view.grid, view.format, order, table.range);
			}
		}
		return view;
	}

	const shown = $derived(loadedSheet ? sheetView(loadedSheet.name, loadedSheet.grid) : null);
	const rows = $derived(shown?.grid.values ?? []);
	const activeSheetName = $derived(sheetNames[activeSheetIndex] ?? '');
	const sheetFormat = $derived(shown?.format ?? EMPTY_SHEET);
	const scale = $derived(zoom / 100);
	/** Unzoomed height of a sheet's rows that the file gives no height. */
	function defaultRowHeightOf(format: XlsxSheetFormatting): number {
		return (
			rowHeight ??
			(format.defaultRowHeight === undefined
				? DEFAULT_ROW_HEIGHT
				: Math.max(MIN_ROW_HEIGHT, format.defaultRowHeight))
		);
	}
	/**
	 * A row's unzoomed height: 0 when hidden, else the user's, the file's own,
	 * the height its wrapped text needs, or the default.
	 */
	function rowHeightOf(
		grid: XlsxSheetGrid | undefined,
		format: XlsxSheetFormatting,
		resized: Record<number, number>,
		fitted: Record<number, number>,
		row: number,
		fallback: number
	): number {
		if (format.hiddenRows[row]) return 0;
		const height = resized[row] ?? grid?.rowHeights[row];
		if (height !== undefined) return Math.max(MIN_ROW_HEIGHT, height);
		return Math.max(fallback, fitted[row] ?? 0);
	}
	const defaultRowHeight = $derived(defaultRowHeightOf(sheetFormat));
	const sheetResizedHeights = $derived(
		(loadedSheet && resizedHeights[loadedSheet.name]) || ({} as Record<number, number>)
	);
	const sheetResizedWidths = $derived(
		(loadedSheet && resizedWidths[loadedSheet.name]) || ({} as Record<number, number>)
	);
	let measurer: MeasureText | null = null;
	/**
	 * Unzoomed heights that wrapped text needs in rows the file gives no
	 * height, like Excel's auto-fit row height. A cell wraps by its own
	 * format, else its row's, else its column's; merged cells are skipped as
	 * Excel does.
	 */
	function fittedRowHeights(
		grid: XlsxSheetGrid,
		format: XlsxSheetFormatting,
		resizedCols: Record<number, number>
	): Record<number, number> {
		const styles = workbookCache?.formatting.styles ?? [];
		const fitted: Record<number, number> = {};
		if (!styles.some((style) => style?.wrap)) return fitted;
		// Merged cells, clamped to the grid, so each wrapped cell is one lookup.
		const merged = new Set<string>();
		for (const merge of format.merges) {
			for (let row = merge.startRow; row <= Math.min(merge.endRow, grid.values.length - 1); row += 1) {
				const width = grid.values[row]?.length ?? 0;
				for (let col = merge.startCol; col <= Math.min(merge.endCol, width - 1); col += 1) {
					merged.add(`${row}:${col}`);
				}
			}
		}
		for (const [row, values] of grid.values.entries()) {
			if (grid.rowHeights[row] !== undefined) continue;
			for (const col of values.keys()) {
				const style = styles[cellStyleIndex(format, row, col)];
				if (!style?.wrap) continue;
				if (merged.has(`${row}:${col}`)) continue;
				const text = displayText(grid, row, col);
				if (!text) continue;
				measurer ??= createTextMeasurer();
				const width = columnWidthOf(format, resizedCols, col) - cellTextInset(style);
				const lines = wrappedLineCount(text, width, cellFont(style), measurer);
				// One line fits the default height, so a wrap column does not grow every row.
				if (lines < 2) continue;
				fitted[row] = Math.max(fitted[row] ?? 0, wrappedRowHeight(lines, cellFontSize(style)));
			}
		}
		return fitted;
	}
	const fittedHeights = $derived(
		shown ? fittedRowHeights(shown.grid, sheetFormat, sheetResizedWidths) : {}
	);
	/** Each row's height at the current zoom. */
	const rowHeights = $derived(
		rows.map(
			(_, row) =>
				rowHeightOf(shown?.grid, sheetFormat, sheetResizedHeights, fittedHeights, row, defaultRowHeight) *
				scale
		)
	);
	/** Top of each row below the column header; the last entry is all rows' height. */
	const rowTops = $derived(prefixOffsets(rowHeights));
	const headerH = $derived(HEADER_HEIGHT * scale);
	const rowHeaderW = $derived(ROWNUM_WIDTH * scale);
	const viewportHeight = $derived(height + HEADER_HEIGHT);
	const colCount = $derived(rows.reduce((max, row) => Math.max(max, row.length), 0));
	const columns = $derived(Array.from({ length: colCount }, (_, index) => columnLetter(index)));
	/** A column's width at 100% zoom: resized, else the file's, else the default. */
	function columnWidthOf(
		format: XlsxSheetFormatting,
		resized: Record<number, number>,
		col: number
	): number {
		if (format.hiddenColumns[col]) return 0;
		return resized[col] ?? format.columnWidths[col] ?? format.defaultColumnWidth ?? DEFAULT_COLUMN_WIDTH;
	}
	function baseColumnWidth(col: number): number {
		return columnWidthOf(sheetFormat, sheetResizedWidths, col);
	}
	const colWidths = $derived(columns.map((_, col) => baseColumnWidth(col) * scale));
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
	const frozenRows = $derived.by(() => {
		let count = Math.min(sheetFormat.frozenRows, rows.length);
		while (count > 0 && (rowTops[count] ?? 0) > viewportHeight * 0.75 - headerH) count -= 1;
		return count;
	});
	/** Where the windowed body starts, below the frozen rows. */
	const bodyStart = $derived(rowTops[frozenRows] ?? 0);
	const bodyHeight = $derived((rowTops[rows.length] ?? 0) - bodyStart);
	const stickyHeight = $derived(headerH + bodyStart);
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
	/** Whether the workbook counts date serials from 1904-01-01 (Mac Excel's date system). */
	const date1904 = $derived(Boolean(workbookCache?.workbook.Workbook?.WBProps?.date1904));
	/** Conditional formats of the shown sheet, by `row:col`. */
	const conditional = $derived(
		shown
			? evaluateConditionalFormats(
					sheetFormat.conditionalFormats,
					(row, col) => shown.grid.values[row]?.[col] ?? null,
					rows.length,
					colCount,
					undefined,
					date1904
				)
			: new Map<string, ConditionalCellFormat>()
	);
	/** Header cells of the shown sheet's Excel tables, by `row:col`. */
	const tableHeaders = $derived(tableHeaderCells(sheetFormat.tables));
	const isRowHidden = (row: number) => Boolean(sheetFormat.hiddenRows[row]);
	const isColHidden = (col: number) => Boolean(sheetFormat.hiddenColumns[col]);

	// Rows below the frozen ones are windowed by their offsets; frozen rows
	// always render.
	const bodyCount = $derived(Math.max(0, rows.length - frozenRows));
	const bodyOffsets = $derived(
		frozenRows === 0 ? rowTops : rowTops.slice(frozenRows).map((top) => top - bodyStart)
	);
	const windowRange = $derived(
		computeVariableWindow({
			offsets: bodyOffsets,
			viewportHeight: Math.max(1, viewportHeight - stickyHeight),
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
		if (upload) return upload.name;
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
	/** The selected range, or null for a single cell (or none). */
	const selectedRange = $derived<CellRange | null>(
		selected && selectionAnchor && (selectionAnchor.row !== selected.row || selectionAnchor.col !== selected.col)
			? normalizeRange(selectionAnchor, selected)
			: null
	);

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

	/** What the grid shows in a cell: its formula in formula display mode, else displayText. */
	function shownText(grid: XlsxSheetGrid, row: number, col: number): string {
		const formula = showFormulas ? grid.formulas[`${row}:${col}`] : undefined;
		return formula === undefined ? displayText(grid, row, col) : `=${formula}`;
	}

	/** True when a cell shows nothing, so text from a neighbour may spill over it. */
	function isEmptyCell(grid: XlsxSheetGrid, row: number, col: number): boolean {
		const key = `${row}:${col}`;
		return (
			!shownText(grid, row, col) &&
			!merges.covered.has(key) &&
			!merges.anchors.has(key) &&
			!tableHeaders.has(key)
		);
	}

	/** `#rrggbb` only, so file colors never inject other CSS. */
	const safeHex = (color: string) => (/^#[0-9a-f]{6}$/i.test(color) ? color : null);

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
		/** In a hidden column: drawn zero-wide and empty. */
		hidden?: boolean;
		/** Rich text runs with their CSS, when the cell holds rich text. */
		runs?: { text: string; css: string }[];
		/** Width in px of text that spills into empty neighbours, and which way. */
		spill?: { width: number; side: 'left' | 'right' | 'both' };
		/** The Excel table header this cell is, for its column menu. */
		header?: { table: (typeof sheetFormat.tables)[number]; index: number };
		/** A conditional format icon set icon, drawn at the cell's left edge. */
		icon?: { glyph: string; color: string };
	}

	/** How far text in a cell can spill into empty neighbours, as Excel draws it. */
	function spillOf(
		grid: XlsxSheetGrid,
		row: number,
		col: number,
		justify: string
	): CellView['spill'] {
		const paneStart = col < frozenColumns ? 0 : frozenColumns;
		const paneEnd = col < frozenColumns ? frozenColumns - 1 : colCount - 1;
		let left = 0;
		let right = 0;
		if (justify !== 'flex-start') {
			for (let c = col - 1; c >= paneStart && isEmptyCell(grid, row, c); c -= 1) left += colWidths[c] ?? 0;
		}
		if (justify !== 'flex-end') {
			for (let c = col + 1; c <= paneEnd && isEmptyCell(grid, row, c); c += 1) right += colWidths[c] ?? 0;
		}
		if (justify === 'center') left = right = Math.min(left, right);
		if (left + right === 0) return undefined;
		const own = (colWidths[col] ?? 0) - 2 * CELL_PADDING * scale;
		return {
			width: own + left + right,
			side: justify === 'flex-end' ? 'left' : justify === 'center' ? 'both' : 'right'
		};
	}

	function rowCells(row: number): CellView[] {
		const grid = shown?.grid;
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
			if (isColHidden(col) && colSpan === 1) {
				cells.push({ col, kind: 'cell', colSpan, rowSpan, text: '', style: '', wrap: false, frozen: false, hidden: true });
				continue;
			}
			const styleIndex = cellStyleIndex(sheetFormat, row, col);
			const cf = conditional.get(key);
			const view = cf?.style
				? cellStyleView({ ...workbookCache?.formatting.styles[styleIndex], ...cf.style }, scale)
				: styleViews[styleIndex];
			const parts: string[] = [];
			if (colSpan > 1) parts.push(`grid-column: span ${colSpan}`);
			if (rowSpan > 1) {
				const spanHeight = (rowTops[row + rowSpan] ?? 0) - (rowTops[row] ?? 0);
				parts.push(`height: ${spanHeight}px`, 'align-self: start');
			}
			// Only cells wholly inside the frozen columns stay pinned.
			const frozen = col + colSpan <= frozenColumns;
			if (frozen) parts.push(`left: ${colLefts[col]}px`);
			if (view?.css) parts.push(view.css);
			const bar = cf?.dataBar && safeHex(cf.dataBar.color);
			if (bar && cf?.dataBar) {
				const percent = cf.dataBar.percent;
				parts.push(`background-image: linear-gradient(90deg, ${bar} ${percent}%, transparent ${percent}%)`);
			}
			const formulaShown = showFormulas && grid.formulas[key] !== undefined;
			// Formula view shows the formula, without the icon, as Excel does.
			const icon = formulaShown ? undefined : cf?.icon;
			const hideValue = Boolean(icon?.hideValue);
			const text = hideValue ? '' : shownText(grid, row, col);
			// Formulas are left-aligned in formula display mode, as in Excel.
			const justify =
				view?.justify ?? (formulaShown ? 'flex-start' : generalJustify(values[col]));
			parts.push(alignmentCss(justify, view?.align));
			const wrap = Boolean(view?.wrap);
			const richRuns = formulaShown || hideValue ? undefined : sheetFormat.richText[key];
			// Only text spills (numbers never do), and not from wrapped or merged cells.
			const spills =
				text !== '' &&
				!wrap &&
				colSpan === 1 &&
				rowSpan === 1 &&
				(formulaShown || typeof values[col] === 'string');
			cells.push({
				col,
				kind: 'cell',
				colSpan,
				rowSpan,
				text,
				style: parts.join('; '),
				wrap,
				frozen,
				runs: richRuns?.map((run) => ({ text: run.text, css: cellStyleView(run.font, scale).css })),
				spill: spills ? spillOf(grid, row, col, justify) : undefined,
				header: tableHeaders.get(key),
				icon: icon ? iconGlyph(icon) : undefined
			});
		}
		return cells;
	}

	function resetSheetView(): void {
		selected = null;
		selectionAnchor = null;
		scrollTop = 0;
	}

	// Client-only loading: $effect never runs on the server, and the engine
	// (with SheetJS and jszip inside it) is loaded through a dynamic import.
	$effect(() => {
		const sourceKey = workbookSource;
		// Once its source changes the upload is gone for good, even if the old
		// source comes back, as upstream's remount with key={src} drops it.
		untrack(() => {
			if (uploaded !== null && upload === null) uploaded = null;
		});
		// A new source is a new workbook: drop the sheet, rows, selection, zoom
		// and search, as upstream does by remounting with key={src}.
		sheetNames = [];
		activeSheetIndex = 0;
		loadedSheet = null;
		gridCache = new Map();
		thumbnailCache = new Map();
		errorMessage = '';
		zoom = 100;
		resizedWidths = {};
		resizeDrag = null;
		resizingColumn = null;
		resizedHeights = {};
		rowResizeDrag = null;
		resizingRow = null;
		showFormulas = false;
		tableSorts = {};
		resetSheetView();
		untrack(() => resetSearch());
		searchOpen = false;
		menuOpen = false;
		if (sourceKey === null) {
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
						typeof sourceKey === 'string'
							? await engine.fetchWorkbookBytes(sourceKey)
							: 'replaces' in sourceKey
								? sourceKey.bytes
								: sourceKey;
					if (cancelled) return;
					const [workbook, formatting] = await Promise.all([
						engine.loadWorkbookFromBytes(bytes),
						engine.readWorkbookFormatting(bytes)
					]);
					if (cancelled) return;
					cached = { key: sourceKey, bytes, workbook, formatting };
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

	/**
	 * One sheet's grid, read once per workbook and shared by the grid and search.
	 * A caller that awaits between reads passes the cache it started with, so a
	 * grid from the old workbook never lands in a new workbook's cache.
	 */
	function gridFor(
		workbook: WorkBook,
		sheetName: string,
		cache: Map<string, Promise<XlsxSheetGrid>> = gridCache
	): Promise<XlsxSheetGrid> {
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

	/** The viewer's theme colors, from its CSS so hosts' overrides apply. */
	function thumbnailPalette(): ThumbnailPalette {
		const fallback = THUMBNAIL_PALETTES[isDark ? 'dark' : 'light'];
		const css = rootEl ? getComputedStyle(rootEl) : null;
		const read = (name: string, value: string) => css?.getPropertyValue(name).trim() || value;
		return {
			surface: read('--xlsx-bg', fallback.surface),
			text: read('--xlsx-fg', fallback.text),
			border: read('--xlsx-border', fallback.border),
			headerSurface: read('--xlsx-header-bg', fallback.headerSurface),
			headerText: read('--xlsx-muted', fallback.headerText)
		};
	}

	/** Paints a sheet's picture for its tab preview, like react-xlsx's thumbnails. */
	function paintThumbnail(
		formatting: XlsxWorkbookFormatting,
		sheetName: string,
		grid: XlsxSheetGrid
	): string | null {
		const { grid: sheetGrid, format } = sheetView(sheetName, grid);
		grid = sheetGrid;
		const resized = resizedWidths[sheetName] ?? {};
		const fallbackHeight = defaultRowHeightOf(format);
		const fitted = fittedRowHeights(grid, format, resized);
		const conditionalFormats = evaluateConditionalFormats(
			format.conditionalFormats,
			(row, col) => grid.values[row]?.[col] ?? null,
			grid.values.length,
			grid.values.reduce((max, values) => Math.max(max, values.length), 0),
			undefined,
			date1904
		);
		const plan = planSheetThumbnail({
			used: usedRange(grid.values),
			rowHeight: (row) =>
				rowHeightOf(grid, format, resizedHeights[sheetName] ?? {}, fitted, row, fallbackHeight),
			colWidth: (col) => columnWidthOf(format, resized, col)
		});
		const ratio = Math.max(1, window.devicePixelRatio || 1);
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(plan.width * ratio);
		canvas.height = Math.round(plan.height * ratio);
		const context = canvas.getContext('2d');
		if (!context) return null;
		paintSheetThumbnail(context, plan, {
			cell: (row, col) => {
				if (format.hiddenRows[row] || format.hiddenColumns[col]) return null;
				const own = formatting.styles[cellStyleIndex(format, row, col)];
				const extra = conditionalFormats.get(`${row}:${col}`)?.style;
				const style: XlsxCellStyle | undefined = extra ? { ...own, ...extra } : own;
				const text = displayText(grid, row, col);
				return text || style ? { text, value: grid.values[row]?.[col], style } : null;
			},
			merges: format.merges,
			palette: thumbnailPalette(),
			pixelRatio: ratio
		});
		return canvas.toDataURL('image/png');
	}

	function sheetThumbnail(index: number): Promise<string | null> {
		const cached = workbookCache;
		const sheetName = sheetNames[index];
		if (!cached || sheetName === undefined) return Promise.resolve(null);
		const cache = thumbnailCache;
		const key = `${index}:${isDark ? 'dark' : 'light'}`;
		let pending = cache.get(key);
		if (!pending) {
			pending = gridFor(cached.workbook, sheetName).then((grid) =>
				paintThumbnail(cached.formatting, sheetName, grid)
			);
			cache.set(key, pending);
			pending.catch(() => cache.delete(key));
		}
		return pending;
	}

	function selectSheet(index: number): void {
		activeSheetIndex = index;
		resetSheetView();
	}

	function cellId(row: number, col: number): string {
		return `${uid}-r${row}c${col}`;
	}

	function selectCell(row: number, col: number, extend = false): void {
		if (extend && selected) selectionAnchor ??= selected;
		else selectionAnchor = null;
		selected = { row, col };
		gridEl?.focus({ preventScroll: true });
	}

	// Drag to select a range, as upstream's pointer selection does.
	function startCellDrag(event: PointerEvent, row: number, col: number): void {
		if (event.button !== 0) return;
		selectCell(row, col, event.shiftKey);
		dragSelecting = true;
	}

	function extendCellDrag(event: PointerEvent, row: number, col: number): void {
		if (!dragSelecting) return;
		if (event.buttons !== 1) {
			dragSelecting = false;
			return;
		}
		selectionAnchor ??= selected;
		selected = { row, col };
	}

	$effect(() => {
		const stop = () => (dragSelecting = false);
		window.addEventListener('pointerup', stop);
		return () => window.removeEventListener('pointerup', stop);
	});

	/** Copies the selected cells as they are shown: tab-separated text and an HTML table. */
	function handleCopy(event: ClipboardEvent): void {
		const grid = shown?.grid;
		if (!grid || !selectedAnchor || !event.clipboardData) return;
		// A single cell copies from its merge's anchor, where the value lives.
		const range = selectedRange ?? normalizeRange(selectedAnchor, selectedAnchor);
		const table: string[][] = [];
		for (let row = range.start.row; row <= range.end.row; row += 1) {
			const line: string[] = [];
			for (let col = range.start.col; col <= range.end.col; col += 1) line.push(shownText(grid, row, col));
			table.push(line);
		}
		event.preventDefault();
		event.clipboardData.setData('text/plain', clipboardText(table));
		event.clipboardData.setData('text/html', clipboardHtml(table));
	}

	function toggleFormulas(): void {
		showFormulas = !showFormulas;
	}

	/** Sorts an Excel table's data rows in view, from its header menu. */
	function sortTable(tableName: string, col: number, direction: TableSortDirection): void {
		const sheet = loadedSheet?.name;
		if (sheet === undefined) return;
		const sorts = tableSorts[sheet]?.[tableName] ?? [];
		const last = sorts.at(-1);
		// Repeating the current sort changes nothing.
		if (last?.col === col && last.direction === direction) return;
		tableSorts = {
			...tableSorts,
			[sheet]: { ...tableSorts[sheet], [tableName]: [...sorts, { col, direction }] }
		};
		thumbnailCache = new Map();
	}

	/** Scrolls so a cell (or the merge it belongs to) clears the frozen panes. */
	function revealCell(position: GridPosition): void {
		const el = scrollEl;
		if (!el) return;
		const { row, col } = anchorOf(position);
		if (row >= frozenRows) {
			const top = headerH + (rowTops[row] ?? 0);
			const bottom = top + (rowHeights[row] ?? 0);
			const visible = el.clientHeight || viewportHeight;
			let next = el.scrollTop;
			if (top < el.scrollTop + stickyHeight) next = top - stickyHeight;
			else if (bottom > el.scrollTop + visible) next = bottom - visible;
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

	/**
	 * Where a move starts from: inside a merge, its far edge in the direction
	 * of the key, so one press leaves the merge as in Excel.
	 */
	function mergeEdge(event: KeyboardEvent, position: GridPosition): GridPosition {
		const key = `${position.row}:${position.col}`;
		const merge = merges.covered.get(key) ?? merges.anchors.get(key);
		if (!merge) return position;
		const back = event.shiftKey;
		switch (event.key) {
			case 'ArrowRight':
				return { ...position, col: merge.endCol };
			case 'ArrowLeft':
				return { ...position, col: merge.startCol };
			case 'ArrowDown':
				return { ...position, row: merge.endRow };
			case 'ArrowUp':
				return { ...position, row: merge.startRow };
			case 'Tab':
				return { ...position, col: back ? merge.startCol : merge.endCol };
			case 'Enter':
				return { ...position, row: back ? merge.startRow : merge.endRow };
			default:
				return position;
		}
	}

	function handleGridKeydown(event: KeyboardEvent): void {
		if (event.target !== gridEl || rows.length === 0 || colCount === 0) return;
		const command = event.ctrlKey || event.metaKey;
		// Ctrl+` switches formula display mode, as in Excel.
		if (command && (event.key === '`' || event.code === 'Backquote')) {
			event.preventDefault();
			toggleFormulas();
			return;
		}
		if (command && event.key.toLowerCase() === 'a') {
			event.preventDefault();
			selectionAnchor = { row: 0, col: 0 };
			selected = { row: rows.length - 1, col: colCount - 1 };
			return;
		}
		const averageWidth = (totalWidth - rowHeaderW) / Math.max(1, colCount);
		const averageHeight = bodyHeight / Math.max(1, bodyCount) || 1;
		// With no active cell, keys act from A1, as upstream does.
		const next = navigateGrid(event, mergeEdge(event, selected ?? { row: 0, col: 0 }), {
			rowCount: rows.length,
			colCount,
			pageRows: Math.max(1, Math.floor((viewportHeight - stickyHeight) / averageHeight)),
			pageCols: Math.max(1, Math.floor((scrollEl?.clientWidth ?? 0) / averageWidth)),
			used: usedRange(rows),
			isRowHidden,
			isColHidden
		});
		if (!next) return;
		event.preventDefault();
		// Shift with the arrows, Home/End and PageUp/PageDown extends the range,
		// as upstream does; Shift+Tab and Shift+Enter move back instead.
		const extend = event.shiftKey && event.key !== 'Tab' && event.key !== 'Enter';
		if (extend) selectionAnchor ??= selected ?? { row: 0, col: 0 };
		else selectionAnchor = null;
		selected = next;
		revealCell(next);
	}

	// Column resize (upstream allowResizeInReadOnly): drag a header's right
	// edge, or focus it and use the arrow keys; double-click fits the column.
	function setColumnWidth(col: number, width: number | null): void {
		const sheet = loadedSheet?.name;
		if (sheet === undefined) return;
		const widths = { ...(resizedWidths[sheet] ?? {}) };
		if (width === null) delete widths[col];
		else widths[col] = clampColumnWidth(width);
		resizedWidths = { ...resizedWidths, [sheet]: widths };
		thumbnailCache = new Map();
	}

	function startColumnResize(event: PointerEvent, col: number): void {
		if (event.button !== 0) return;
		event.preventDefault();
		(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
		resizeDrag = {
			col,
			pointerId: event.pointerId,
			startX: event.clientX,
			startWidth: baseColumnWidth(col)
		};
		resizingColumn = col;
	}

	function moveColumnResize(event: PointerEvent): void {
		const drag = resizeDrag;
		if (!drag || drag.pointerId !== event.pointerId) return;
		// The pointer moves in zoomed pixels; widths are kept at 100%.
		setColumnWidth(drag.col, drag.startWidth + (event.clientX - drag.startX) / scale);
	}

	function endColumnResize(event: PointerEvent): void {
		if (!resizeDrag || resizeDrag.pointerId !== event.pointerId) return;
		resizeDrag = null;
		resizingColumn = null;
	}

	function handleResizeKey(event: KeyboardEvent, col: number): void {
		const next = keyboardColumnWidth(event.key, event.shiftKey, baseColumnWidth(col));
		if (next === null) return;
		event.preventDefault();
		setColumnWidth(col, next);
	}

	// Row resize (upstream allowResizeInReadOnly): drag a row number's bottom
	// edge, or focus it and use the arrow keys; double-click fits the row.
	function baseRowHeight(row: number): number {
		return rowHeightOf(shown?.grid, sheetFormat, sheetResizedHeights, fittedHeights, row, defaultRowHeight);
	}

	function setRowHeight(row: number, height: number | null): void {
		const sheet = loadedSheet?.name;
		if (sheet === undefined) return;
		const heights = { ...(resizedHeights[sheet] ?? {}) };
		if (height === null) delete heights[row];
		else heights[row] = clampRowHeight(height);
		resizedHeights = { ...resizedHeights, [sheet]: heights };
		thumbnailCache = new Map();
	}

	function startRowResize(event: PointerEvent, row: number): void {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
		rowResizeDrag = { row, pointerId: event.pointerId, startY: event.clientY, startHeight: baseRowHeight(row) };
		resizingRow = row;
	}

	function moveRowResize(event: PointerEvent): void {
		const drag = rowResizeDrag;
		if (!drag || drag.pointerId !== event.pointerId) return;
		setRowHeight(drag.row, drag.startHeight + (event.clientY - drag.startY) / scale);
	}

	function endRowResize(event: PointerEvent): void {
		if (!rowResizeDrag || rowResizeDrag.pointerId !== event.pointerId) return;
		rowResizeDrag = null;
		resizingRow = null;
	}

	function handleRowResizeKey(event: KeyboardEvent, row: number): void {
		const next = keyboardRowHeight(event.key, event.shiftKey, baseRowHeight(row));
		if (next === null) return;
		event.preventDefault();
		setRowHeight(row, next);
	}

	/** Fits a row to its wrapped text, else the default height, as Excel's double-click does. */
	function autofitRow(row: number): void {
		const grid = shown?.grid;
		if (!grid) return;
		const fitted = fittedRowHeights({ ...grid, rowHeights: {} }, sheetFormat, sheetResizedWidths);
		setRowHeight(row, Math.max(defaultRowHeight, fitted[row] ?? 0));
	}

	/** Fits a column to the widest text it shows, skipping merges across columns. */
	function autofitColumn(col: number): void {
		const grid = shown?.grid;
		if (!grid) return;
		const styles = workbookCache?.formatting.styles ?? [];
		const cells: AutofitCell[] = [];
		for (let row = 0; row < rows.length; row += 1) {
			const key = `${row}:${col}`;
			const merge = merges.anchors.get(key);
			if (merges.covered.has(key) || (merge && merge.endCol > merge.startCol)) continue;
			const text = shownText(grid, row, col);
			if (!text) continue;
			const style = styles[cellStyleIndex(sheetFormat, row, col)];
			cells.push({ text, font: cellFont(style), extra: cellTextInset(style) });
		}
		setColumnWidth(col, autofitColumnWidth(cells, createTextMeasurer()));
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

	// Workbook actions menu (upstream WorkbookFileActionsMenu): Dark mode,
	// Download and Upload, with menu keyboard support.
	let menuOpen = $state(false);
	let menuFocus = $state<'first' | 'last'>('first');
	let menuTrigger: HTMLButtonElement | null = $state(null);
	let menuPanel: HTMLDivElement | null = $state(null);
	const canDownload = $derived(showDownload && status === 'ready' && workbookCache !== null);

	function openMenu(focus: 'first' | 'last'): void {
		menuFocus = focus;
		menuOpen = true;
	}

	function closeMenu(returnFocus: boolean): void {
		menuOpen = false;
		if (returnFocus) menuTrigger?.focus();
	}

	function menuItems(): HTMLButtonElement[] {
		return Array.from(menuPanel?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? []);
	}

	/** Focus the first (or last) item once the menu opens. */
	function focusMenuItem(which: 'first' | 'last'): Attachment<HTMLDivElement> {
		return (panel) => {
			const items = Array.from(panel.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]'));
			(which === 'first' ? items[0] : items.at(-1))?.focus();
		};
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

	function toggleDarkMode(): void {
		closeMenu(true);
		onIsDarkChange?.(!isDark);
	}

	function handleDownload(): void {
		closeMenu(true);
		const cached = workbookCache;
		if (!canDownload || !cached) return;
		if (onDownload) onDownload();
		else downloadWorkbookBytes(cached.bytes, displayName);
	}

	function openFilePicker(): void {
		if (onUploadClick) onUploadClick();
		else fileInput?.click();
	}

	function chooseUpload(): void {
		closeMenu(true);
		openFilePicker();
	}

	function chooseShowFormulas(): void {
		closeMenu(true);
		toggleFormulas();
	}

	async function handleUpload(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		try {
			const bytes = await readFileBytes(file);
			uploaded = { bytes, name: file.name, replaces: propSource };
		} catch (failure) {
			errorMessage = failure instanceof Error ? failure.message : 'Could not read the workbook file.';
			status = 'error';
		} finally {
			input.value = '';
		}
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
	let searchFailed = $state(false);
	let searchRequest = 0;
	let appliedResultKey = '';
	let searchRoot: HTMLDivElement | null = $state(null);
	let searchButton: HTMLButtonElement | null = $state(null);

	const activeResult = $derived(searchResults[activeResultIndex] ?? null);
	const resultLabel = $derived(
		isSearching
			? 'Searching'
			: searchFailed
				? 'Search failed'
				: !searchQuery
					? 'No search'
					: searchResults.length
						? `${activeResultIndex + 1} / ${searchResults.length}`
						: 'No results'
	);

	async function findResults(query: string, request: number): Promise<SearchResult[]> {
		// Bind the search to the workbook it started on. A new source swaps the
		// cache and bumps searchRequest; a stale search stops at its next await.
		const cached = workbookCache;
		const cache = gridCache;
		const names = sheetNames;
		if (!cached) return [];
		const needle = query.toLowerCase();
		const results: SearchResult[] = [];
		for (const [sheetIndex, sheetName] of names.entries()) {
			if (request !== searchRequest) return results;
			const sheetGrid = await gridFor(cached.workbook, sheetName, cache);
			if (request !== searchRequest) return results;
			const { grid } = sheetView(sheetName, sheetGrid);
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
		searchFailed = false;
		if (!query) {
			searchResults = [];
			isSearching = false;
			return;
		}
		isSearching = true;
		findResults(query, request)
			.then((results) => {
				if (request === searchRequest) searchResults = results;
			})
			.catch(() => {
				if (request !== searchRequest) return;
				searchResults = [];
				searchFailed = true;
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
		searchFailed = false;
		appliedResultKey = '';
	}

	function clearSearch(): void {
		resetSearch();
		selected = null;
		selectionAnchor = null;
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
		selectionAnchor = null;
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

	// The grid's scroll viewport, as react-xlsx hands it to renderScroller.
	const scrollerRef = createAttachmentKey();
	function attachScroller(node: HTMLDivElement) {
		scrollEl = node;
		return () => {
			if (scrollEl === node) scrollEl = null;
		};
	}
	const viewportProps = $derived<XlsxScrollerRenderProps['viewportProps']>({
		class: 'xlsx-scroll',
		'data-testid': 'xlsx-viewport',
		style: `height: ${viewportHeight}px;`,
		onscroll: (event: Event) => (scrollTop = (event.currentTarget as HTMLElement).scrollTop),
		[scrollerRef]: attachScroller
	});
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
		style={`grid-template-columns: ${gridTemplate}; height: ${rowHeights[index]}px; ${position}`}
	>
		<!-- Named explicitly so the resize handle's label stays out of the header's name. -->
		<div
			role="rowheader"
			class="xlsx-rownum"
			class:resizing={resizingRow === index}
			aria-label={String(index + 1)}
		>
			{index + 1}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (A focusable separator is the ARIA splitter widget: arrow keys resize the row.) -->
			<div
				class="xlsx-row-resize-handle"
				role="separator"
				aria-orientation="horizontal"
				aria-label={`Resize row ${index + 1}`}
				aria-valuemin={Math.round(MIN_ROW_HEIGHT * scale)}
				aria-valuemax={Math.round(MAX_ROW_HEIGHT * scale)}
				aria-valuenow={Math.round(rowHeights[index] ?? 0)}
				tabindex="0"
				data-testid="xlsx-row-resize"
				onpointerdown={(event) => startRowResize(event, index)}
				onpointermove={moveRowResize}
				onpointerup={endRowResize}
				onpointercancel={endRowResize}
				ondblclick={() => autofitRow(index)}
				onkeydown={(event) => handleRowResizeKey(event, index)}
			></div>
		</div>
		{#each rowCells(index) as cell (cell.col)}
			{#if cell.kind === 'covered'}
				<div class="xlsx-covered" aria-hidden="true" style={cell.style}></div>
			{:else if cell.hidden}
				<div class="xlsx-hidden-cell" aria-hidden="true"></div>
			{:else}
				{@const isActive = selectedAnchor?.row === index && selectedAnchor?.col === cell.col}
				{@const inRange = selectedRange !== null && rangeContains(selectedRange, index, cell.col)}
				<!-- Keyboard use goes through the grid, the single Tab stop, which
					points at the active cell with aria-activedescendant. -->
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
				<div
					role="gridcell"
					id={cellId(index, cell.col)}
					class="xlsx-cell"
					class:selected={isActive}
					class:in-range={inRange}
					class:frozen={cell.frozen}
					class:freeze-edge={cell.col + cell.colSpan === frozenColumns}
					class:merged={cell.rowSpan > 1}
					class:wrap={cell.wrap}
					class:spill={cell.spill !== undefined}
					class:table-header={cell.header !== undefined}
					class:has-icon={cell.icon !== undefined}
					aria-selected={isActive || inRange}
					aria-colspan={cell.colSpan > 1 ? cell.colSpan : undefined}
					aria-rowspan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
					data-cell={`${columns[cell.col]}${index + 1}`}
					data-spill={cell.spill?.side}
					style={cell.style}
					onpointerdown={(event) => startCellDrag(event, index, cell.col)}
					onpointerenter={(event) => extendCellDrag(event, index, cell.col)}
					onclick={(event) => selectCell(index, cell.col, event.shiftKey)}
				>
					{#if cell.icon}<span
							class="xlsx-cell-icon"
							aria-hidden="true"
							style={`color: ${cell.icon.color}`}>{cell.icon.glyph}</span
						>{/if}<span
						class="xlsx-cell-text"
						style={cell.spill ? `width: ${cell.spill.width}px` : undefined}
						>{#if cell.runs}{#each cell.runs as run, runIndex (runIndex)}<span
									class="xlsx-run"
									style={run.css || undefined}>{run.text}</span
								>{/each}{:else}{cell.text}{/if}</span
					>{#if cell.header}
						{@const header = cell.header}
						{@const sort = tableSorts[activeSheetName]?.[header.table.name]?.at(-1)}
						{@render (renderTableHeaderMenu ?? defaultTableHeaderMenu)({
							cell: { row: index, col: cell.col },
							column: { name: header.table.columns[header.index] ?? cell.text, index: header.index },
							table: header.table,
							direction: sort && sort.col === cell.col ? sort.direction : null,
							sortAscending: () => sortTable(header.table.name, cell.col, 'ascending'),
							sortDescending: () => sortTable(header.table.name, cell.col, 'descending'),
							triggerProps: { class: 'xlsx-table-menu-trigger' }
						})}
					{/if}
				</div>
			{/if}
		{/each}
	</div>
{/snippet}

{#snippet defaultTableHeaderMenu(props: XlsxTableHeaderMenuRenderProps)}
	<WorkbookTableHeaderMenu {...props} />
{/snippet}

{#snippet uploadButton()}
	{#if showUpload}
		<button type="button" class="xlsx-button outline text xlsx-upload" onclick={openFilePicker}>
			<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
				<path d="M12 20V9m-5 5 5-5 5 5M5 4h14" fill="none" stroke="currentColor" stroke-width="2" />
			</svg>
			Upload XLSX
		</button>
	{/if}
{/snippet}

<div class={rootClass} data-dark={String(isDark)} data-testid="xlsx-viewer" bind:this={rootEl}>
	<input
		bind:this={fileInput}
		type="file"
		accept={WORKBOOK_UPLOAD_ACCEPT}
		hidden
		data-testid="xlsx-file-input"
		onchange={handleUpload}
	/>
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
											{activeResult.sheetName}!{columnLetter(activeResult.col)}{activeResult.row + 1}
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
				{#if toolbarActions}
					{@render toolbarActions()}
					<span class="xlsx-separator" aria-hidden="true"></span>
				{/if}
				<div class="xlsx-actions">
					<button
						bind:this={menuTrigger}
						type="button"
						class="xlsx-button"
						aria-label="Open workbook actions"
						title="Open workbook actions"
						aria-haspopup="menu"
						aria-expanded={menuOpen}
						aria-controls={menuOpen ? `${uid}-actions` : undefined}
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
							id={`${uid}-actions`}
							class="xlsx-menu"
							role="menu"
							aria-label="Workbook actions"
							tabindex="-1"
							onkeydown={handleMenuKey}
						>
							{#if showNightRenderToggle}
								<button
									type="button"
									role="menuitemcheckbox"
									aria-checked={isDark}
									tabindex="-1"
									class="xlsx-menu-item"
									onclick={toggleDarkMode}
								>
									<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
										<path
											d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"
											fill="none"
											stroke="currentColor"
											stroke-width="2"
											stroke-linejoin="round"
										/>
									</svg>
									<span class="xlsx-menu-label">Dark mode</span>
									<span class="xlsx-menu-switch" class:on={isDark} aria-hidden="true"></span>
								</button>
							{/if}
							<button
								type="button"
								role="menuitemcheckbox"
								aria-checked={showFormulas}
								tabindex="-1"
								class="xlsx-menu-item"
								disabled={status !== 'ready'}
								onclick={chooseShowFormulas}
							>
								<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
									<path
										d="M15 4h-3a2 2 0 0 0-2 2v12a2 2 0 0 1-2 2H5M7 11h7"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
									/>
								</svg>
								<span class="xlsx-menu-label">Show formulas</span>
								<span class="xlsx-menu-switch" class:on={showFormulas} aria-hidden="true"></span>
							</button>
							{#if canDownload || showUpload}
								<div class="xlsx-menu-separator" role="separator"></div>
							{/if}
							{#if canDownload}
								<button
									type="button"
									role="menuitem"
									tabindex="-1"
									class="xlsx-menu-item"
									onclick={handleDownload}
								>
									<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
										<path
											d="M12 4v11m-5-5 5 5 5-5M5 20h14"
											fill="none"
											stroke="currentColor"
											stroke-width="2"
										/>
									</svg>
									<span class="xlsx-menu-label">Download</span>
								</button>
							{/if}
							{#if showUpload}
								<button
									type="button"
									role="menuitem"
									tabindex="-1"
									class="xlsx-menu-item"
									onclick={chooseUpload}
								>
									<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
										<path
											d="M12 20V9m-5 5 5-5 5 5M5 4h14"
											fill="none"
											stroke="currentColor"
											stroke-width="2"
										/>
									</svg>
									<span class="xlsx-menu-label">Upload</span>
								</button>
							{/if}
						</div>
					{/if}
				</div>
			</div>
		</div>
	{/if}

	{#if status === 'loading'}
		<div class="xlsx-state" role="status">Loading workbook…</div>
	{:else if status === 'error'}
		<div class="xlsx-state">
			<p class="xlsx-state-title">Unable to display workbook</p>
			<p class="xlsx-state-hint xlsx-error" role="alert">{errorMessage}</p>
			{@render uploadButton()}
		</div>
	{:else if status === 'empty'}
		<div class="xlsx-state">
			<p class="xlsx-state-title">Upload a workbook to preview</p>
			<p class="xlsx-state-hint">Pass an XLSX URL with the <code>src</code> prop or upload a file.</p>
			{@render uploadButton()}
		</div>
	{:else if loadingSheet}
		<div class="xlsx-state" role="status">Loading sheet…</div>
	{:else if rows.length === 0}
		<div class="xlsx-state">
			<p class="xlsx-state-title">This sheet is empty.</p>
		</div>
	{:else}
		{@render renderScroller({ children: gridContent, viewportProps })}
	{/if}
	<!-- Outside the state branches so the tabs (and their focus) survive sheet loads. -->
	{#if status === 'ready'}
		<WorkbookSheetTabs
			sheets={sheetNames}
			{activeSheetIndex}
			onActiveSheetIndexChange={selectSheet}
			getThumbnail={sheetThumbnail}
		/>
	{/if}
</div>

{#snippet gridContent()}
			<div
				class="xlsx-grid"
				role="grid"
				tabindex="0"
				aria-readonly="true"
				aria-multiselectable="true"
				aria-label={activeSheetName}
				aria-rowcount={rows.length + 1}
				aria-colcount={colCount + 1}
				aria-activedescendant={selectedAnchor
					? cellId(selectedAnchor.row, selectedAnchor.col)
					: undefined}
				data-zoom={zoom}
				style={`width: ${totalWidth}px; --xlsx-scale: ${scale}; --xlsx-font-size: ${BASE_FONT_SIZE * scale}px; --xlsx-cell-padding: ${CELL_PADDING * scale}px; --xlsx-wrap-line-height: ${WRAP_LINE_HEIGHT};`}
				bind:this={gridEl}
				onkeydown={handleGridKeydown}
				oncopy={handleCopy}
			>
				<div
					role="row"
					class="xlsx-header-row"
					aria-rowindex={1}
					style={`grid-template-columns: ${gridTemplate}; height: ${headerH}px;`}
				>
					<div role="columnheader" class="xlsx-rownum xlsx-corner" aria-label="Row numbers"></div>
					{#each columns as column, col (column)}
						<!-- Named explicitly so the resize handle's label stays out of the header's name. -->
						<div
							role="columnheader"
							aria-label={column}
							aria-hidden={isColHidden(col) || undefined}
							class="xlsx-header-cell"
							class:hidden-column={isColHidden(col)}
							class:frozen={col < frozenColumns}
							class:freeze-edge={col === frozenColumns - 1}
							class:resizing={resizingColumn === col}
							style={col < frozenColumns ? `left: ${colLefts[col]}px;` : undefined}
						>
							<span class="xlsx-header-label">{column}</span>
							<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (A focusable separator is the ARIA splitter widget: arrow keys resize the column.) -->
							<div
								class="xlsx-resize-handle"
								role="separator"
								aria-orientation="vertical"
								aria-label={`Resize column ${column}`}
								aria-valuemin={Math.round(MIN_COLUMN_WIDTH * scale)}
								aria-valuemax={Math.round(MAX_COLUMN_WIDTH * scale)}
								aria-valuenow={Math.round(colWidths[col] ?? 0)}
								tabindex="0"
								data-testid="xlsx-column-resize"
								onpointerdown={(event) => startColumnResize(event, col)}
								onpointermove={moveColumnResize}
								onpointerup={endColumnResize}
								onpointercancel={endColumnResize}
								ondblclick={() => autofitColumn(col)}
								onkeydown={(event) => handleResizeKey(event, col)}
							></div>
						</div>
					{/each}
				</div>
				{#each { length: frozenRows }, index (index)}
					{#if !isRowHidden(index)}
						{@render gridRow(index, `top: ${headerH + (rowTops[index] ?? 0)}px;`)}
					{/if}
				{/each}
				<div class="xlsx-body" style={`height: ${bodyHeight}px;`}>
					{#each bodyRows as index (index)}
						{#if !isRowHidden(index)}
							{@render gridRow(
								index,
								`position: absolute; top: ${(rowTops[index] ?? 0) - bodyStart}px;`
							)}
						{/if}
					{/each}
				</div>
			</div>
{/snippet}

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
	.xlsx-select {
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
	.xlsx-select {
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

	.xlsx-button:hover:not(:disabled) {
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

	.xlsx-search,
	.xlsx-actions {
		position: relative;
	}

	.xlsx-menu {
		position: absolute;
		top: calc(100% + 0.375rem);
		right: 0;
		z-index: 20;
		display: grid;
		width: 13rem;
		padding: 0.25rem;
		border: 1px solid var(--xlsx-border);
		border-radius: 0.5rem;
		background: var(--xlsx-bg);
		box-shadow: 0 10px 30px rgb(0 0 0 / 0.15);
	}

	.xlsx-menu:focus {
		outline: none;
	}

	.xlsx-menu-item {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.375rem 0.5rem;
		border: 0;
		border-radius: 0.25rem;
		background: transparent;
		color: var(--xlsx-fg);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.xlsx-menu-item:hover,
	.xlsx-menu-item:focus-visible {
		outline: none;
		background: var(--xlsx-header-bg);
	}

	.xlsx-menu-label {
		flex: 1;
	}

	.xlsx-menu-switch {
		position: relative;
		width: 1.75rem;
		height: 1rem;
		border-radius: 999px;
		background: var(--xlsx-border);
	}

	.xlsx-menu-switch::after {
		content: '';
		position: absolute;
		top: 2px;
		left: 2px;
		width: 12px;
		height: 12px;
		border-radius: 50%;
		background: var(--xlsx-bg);
		transition: transform 120ms ease;
	}

	.xlsx-menu-switch.on {
		background: var(--xlsx-selected-border);
	}

	.xlsx-menu-switch.on::after {
		transform: translateX(12px);
	}

	.xlsx-menu-separator {
		height: 1px;
		margin: 0.25rem -0.25rem;
		background: var(--xlsx-border);
	}

	/* Doubled class so it wins over .xlsx-button's padding, declared earlier. */
	.xlsx-button.xlsx-upload {
		gap: 0.375rem;
		margin-top: 0.75rem;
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
	/* Global: renderScroller may draw the viewport from another component. */
	.xlsx-viewer :global(.xlsx-scroll) {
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
		position: relative;
		justify-content: center;
	}

	.xlsx-header-label {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.xlsx-resize-handle {
		position: absolute;
		top: 0;
		right: -1px;
		bottom: 0;
		width: 8px;
		cursor: col-resize;
		touch-action: none;
	}

	.xlsx-resize-handle::after {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		right: 0;
		width: 2px;
		background: transparent;
	}

	.xlsx-resize-handle:hover::after,
	.xlsx-resize-handle:focus-visible::after,
	.xlsx-header-cell.resizing .xlsx-resize-handle::after {
		background: var(--xlsx-selected-border);
	}

	.xlsx-resize-handle:focus-visible {
		outline: none;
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
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		max-height: 100%;
		line-height: var(--xlsx-wrap-line-height);
	}

	/* Text spills over empty neighbours, as in Excel: it draws above them. */
	.xlsx-cell.spill {
		position: relative;
		z-index: 1;
		overflow: visible;
	}

	.xlsx-cell.spill .xlsx-cell-text {
		flex: none;
		overflow: hidden;
		text-overflow: clip;
	}

	.xlsx-hidden-cell,
	.xlsx-header-cell.hidden-column {
		overflow: hidden;
		padding: 0;
		border: 0;
		visibility: hidden;
	}

	.xlsx-cell.table-header {
		gap: 0.25rem;
	}

	/* Icon set icons sit at the cell's left edge, as in Excel, whatever the text alignment. */
	.xlsx-cell.has-icon {
		padding-left: calc(var(--xlsx-cell-padding) + 1.25em);
	}

	.xlsx-cell.has-icon:not(.frozen) {
		position: relative;
	}

	.xlsx-cell-icon {
		position: absolute;
		left: var(--xlsx-cell-padding);
		top: 50%;
		transform: translateY(-50%);
		line-height: 1;
	}

	.xlsx-cell.table-header .xlsx-cell-text {
		flex: 1 1 auto;
	}

	.xlsx-row-resize-handle {
		position: absolute;
		left: 0;
		right: 0;
		bottom: -1px;
		height: 6px;
		cursor: row-resize;
		touch-action: none;
	}

	.xlsx-row-resize-handle:hover,
	.xlsx-row-resize-handle:focus-visible,
	.xlsx-rownum.resizing .xlsx-row-resize-handle {
		background: linear-gradient(to top, var(--xlsx-selected-border) 2px, transparent 2px);
		outline: none;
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

	/* A tint over the cell's own fill marks the selected range. */
	.xlsx-cell.in-range {
		box-shadow: inset 0 0 0 100vmax color-mix(in srgb, var(--xlsx-selected-border) 14%, transparent);
	}

	.xlsx-cell.selected {
		background: var(--xlsx-selected);
		outline: 2px solid var(--xlsx-selected-border);
		outline-offset: -2px;
	}

	/* The active cell of a range keeps its own fill, as in Excel. */
	.xlsx-cell.selected.in-range {
		background: transparent;
		box-shadow: none;
	}

	.xlsx-grid:focus {
		outline: none;
	}

	.xlsx-grid:focus-visible {
		box-shadow: inset 0 0 0 2px var(--xlsx-selected-border);
	}
</style>
