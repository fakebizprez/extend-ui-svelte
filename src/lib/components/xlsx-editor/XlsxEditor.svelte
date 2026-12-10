<!--
	MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
	Exported as XlsxEditor and under the upstream name XlsxEditorPreview.
	Built on the XLSX engine: sheets load as A1-anchored grids (blank rows and
	columns kept, so addresses match the file), formulas are kept and shown in
	the formula bar, and export writes the edited cells into the original
	package (workbook-patch.ts), keeping the file's formatting.
	Differences from upstream (keep in sync with the docs page,
	src/routes/xlsx-editor/+page.svelte):
	- Formulas show the file's saved value until they or an input is edited,
	  then recalculate locally (SUM/AVERAGE/MIN/MAX/COUNT/PRODUCT with Excel's
	  argument rules, TRUE/FALSE, arithmetic over same-sheet A1 references)
	  instead of through @extend-ai/react-xlsx. Other formulas (cross-sheet,
	  other functions, comparisons) keep the saved value.
	- Export writes edits into the original file instead of through
	  react-xlsx: only edited cells change (keeping their style index), and
	  number formats, fonts, fills, borders, alignment, column widths, row
	  heights, merges, frozen panes and sheet order/names are kept, because the
	  community SheetJS writer drops styles. Formulas are saved with the value
	  the grid shows, with fullCalcOnLoad set. Sources that are not .xlsx
	  packages (e.g. .xls) are rewritten by SheetJS with values, formulas,
	  merges and column widths.
	- The toolbar follows upstream's EditorToolbar: font family and size, bold,
	  italic, underline, strikethrough, text and fill color, No fill, left,
	  center, right, top, middle and bottom alignment, wrap text, number
	  format, borders (one side, all, outside, none, with a border color) and
	  Merge & Center, Merge Across, Merge Cells and Unmerge Cells. The grid
	  shows the file's own formats (fonts, fills, borders, alignment, number
	  formats, merges) with the edits on top; export writes edits as new cell
	  formats cloned from each cell's own, and merges as the sheet's
	  mergeCells (merging is off on a sheet whose formats could not be read,
	  so the file's merges are never overwritten unseen). Pickers and menus are native selects and color inputs,
	  upstream's ellipsis "More alignment" menu (Do not wrap, Shrink to fit,
	  Do not shrink) included; shrink to fit is written to the file, and the
	  grid does not draw that text smaller. Merging keeps only each merge's
	  top-left value, as Excel does.
	- Added props: data, showToolbar, rowHeight, height, overscan, onCellChange,
	  onExport, plus an Export .xlsx button; and upstream XlsxEditorSurface's
	  onUploadClick, renderTableHeaderMenu and showNightRenderToggle.
	- The dark-mode control is a toolbar switch, not a workbook actions menu
	  item; it only calls onIsDarkChange.
	- Workbook controls follow upstream: Add sheet, Remove active sheet (not
	  the last) and an Active sheet select, each one undo step and written to
	  the file; the file's frozen panes (rows stay above the scrolling rows,
	  columns stay in view); column widths from the file, resized by dragging
	  or with the arrows on a header's handle and written on export; zoom
	  from 50% to 400%; and files over 5 MB open read-only with a notice
	  (zoom and column resize still work, as upstream). Upload is a toolbar button next to Export .xlsx instead of a
	  workbook actions menu; the uploaded file replaces the source until
	  `data` or `src` changes, and does not come back with an earlier source.
	- Keyboard follows upstream react-xlsx: the grid is one Tab stop; arrows,
	  Ctrl/Cmd+arrows, Home/End, PageUp/PageDown, Tab/Shift+Tab, and
	  Enter/Shift+Enter move the active cell; Shift with the arrows, Home/End
	  and PageUp/PageDown extends the selection; typing or F2 edits; Delete or
	  Backspace clears the selection. A merge is one cell to the keys: moves
	  land on its top-left cell and one press leaves it. In the cell editor
	  Enter commits and stays, Escape cancels, and arrows commit and move. The header's column
	  menus and resize handles stay out of the Tab order; Alt+ArrowDown opens
	  the active column's menu and Alt+Shift+ArrowLeft/Right resize it (port
	  additions).
	- Sorting follows upstream: the header cells of the file's Excel tables
	  carry WorkbookTableHeaderMenu (Sort ascending, Sort descending), the
	  xlsx-viewer port's component, which sorts the table's data rows
	  (between its header and totals rows) within its columns. Added: the
	  letter header of each column outside a table has the same menu, which
	  sorts every row under the frozen rows (or under the first row) across
	  the sheet. Rows move with their formulas (relative references follow
	  the row) and formats, as one undo step; not over merged cells, nor
	  (for a column outside a table) over rows that cross a table.
	- Range selection follows upstream react-xlsx (selection.ts): dragging,
	  Shift+click, row and column header clicks or drags, and the corner select
	  one rectangle; the active cell follows the moving corner; formatting
	  applies to the whole range. Ctrl/Cmd+click or drag adds more
	  ranges; formatting and Delete reach them all (merging needs one range).
	  Dragging near an edge scrolls the grid. The fill handle at the
	  selection's corner repeats it down, up or across (values, formulas with
	  relative references moved as in Excel, and formats), as one undo step.
	  Ctrl/Cmd+A selects the sheet (a port addition).
	- Undo and Redo follow upstream react-xlsx (history.ts): toolbar buttons,
	  Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y; each step holds the cells
	  one edit changed (typing, clearing, styling) with the selection before
	  and after, switches back to its sheet, and the last 100 are kept. One
	  color-picker drag is one step. A new source clears the history.
	- Copy and paste follow upstream react-xlsx (clipboard.ts): Ctrl/Cmd+C
	  writes tab-separated text of the shown values, an HTML table, and a
	  payload of the editor's own that keeps formulas; Ctrl/Cmd+V pastes that
	  payload, or tab-separated text from other spreadsheet apps, at the
	  active cell and selects the pasted range. Styles are not copied, as
	  upstream. Formulas differ: upstream pastes them as written; here a
	  pasted copy moves their relative references by the distance it moved,
	  as Excel does. Cut differs too: upstream's context-menu Cut clears the
	  cells at once and Ctrl/Cmd+X does nothing; here Ctrl/Cmd+X follows
	  Excel, marking the cells and moving them on paste with their references
	  unchanged (Escape or another edit cancels).
	- Exports: XlsxEditorSurface is the nearest equivalent of upstream's
	  react-xlsx context surface (see its header): it takes XlsxEditor's props
	  with upstream's surface props. Sheet tabs reuse xlsx-viewer's
	  WorkbookSheetTabs, as upstream does.
-->
<script lang="ts" module>
	import type { CellValue } from './formulas.js';
	import type { BorderEdgeEdit, CellStyleEdit } from './workbook-patch.js';
	import type { XlsxTableHeaderMenuRenderProps } from '../xlsx-viewer/WorkbookTableHeaderMenu.svelte';

	export interface XlsxCellChange {
		sheet: string;
		row: number;
		col: number;
		value: CellValue;
	}

	export type XlsxCellAlign = 'left' | 'center' | 'right';
	export type XlsxCellVerticalAlign = 'top' | 'center' | 'bottom';
	export type XlsxCellBorderEdge = BorderEdgeEdit;
	/** Style edits layered over a cell's own format from the file. */
	export type XlsxCellStyle = CellStyleEdit;
	/**
	 * What the editor passes to renderTableHeaderMenu: the viewer's
	 * XlsxTableHeaderMenuRenderProps. `table` is set for an Excel table's
	 * header cell, as upstream, and absent for a sheet column's letter header.
	 */
	export type XlsxEditorHeaderMenuProps = Omit<XlsxTableHeaderMenuRenderProps, 'table'> & {
		table?: XlsxTableHeaderMenuRenderProps['table'];
	};
</script>
<script lang="ts">
	import { computeWindow, VirtualList } from '../../virtual-list/index.js';
	import WorkbookSheetTabs from '../xlsx-viewer/WorkbookSheetTabs.svelte';
	import {
		isPrintableKey,
		navigateGrid,
		usedRange,
		type GridPosition
	} from '../xlsx-viewer/grid-navigation.js';
	import { XlsxCellError, type WorkBook } from '../../engines/xlsx/index.js';
	import {
		cellStyleIndex,
		EMPTY_XLSX_FORMATTING,
		type XlsxMergeRange,
		type XlsxTable,
		type XlsxWorkbookFormatting
	} from '../../engines/xlsx/formatting.js';
	import { alignmentCss, cellStyleView, generalJustify } from '../xlsx-viewer/cell-format.js';
	import {
		clampColumnWidth,
		keyboardColumnWidth,
		MAX_COLUMN_WIDTH,
		MIN_COLUMN_WIDTH
	} from '../xlsx-viewer/column-sizing.js';
	import { formatNumber, resolveCellStyle, type NumberFormatter } from './cell-style.js';
	import { tableHeaderCells } from '../xlsx-viewer/table-sort.js';
	import { columnIndexToLetter, createSheetEvaluator, shiftFormula } from './formulas.js';
	import { moveFormulaReferences, type CellMove } from './move-references.js';
	import WorkbookTableHeaderMenu from '../xlsx-viewer/WorkbookTableHeaderMenu.svelte';
	import type { Snippet } from 'svelte';
	import {
		fillSourceCell,
		fillTarget,
		sortedRows,
		type SortDirection
	} from './sort-fill.js';
	import {
		downloadXlsxBytes,
		sheetsToXlsxBytes,
		type EditableSheet
	} from './workbook-export.js';
	import { tick, untrack } from 'svelte';
	import { isMacroEnabledWorkbook, patchWorkbookBytes, type CellPatch, type SheetPatch } from './workbook-patch.js';
	import {
		CLIPBOARD_MIME,
		coercePastedText,
		parseClipboardPayload,
		parseClipboardText,
		toClipboardHtml,
		toClipboardText,
		type ClipboardPayload,
		type ClipboardValue
	} from './clipboard.js';
	import {
		emptyHistory,
		recordEdit,
		redoEdit,
		undoEdit,
		type CellChange,
		type EditHistory,
		type HistoryEntry
	} from './history.js';
	import {
		allSelection,
		cellSelection,
		columnsSelection,
		extendSelection,
		isSingleCell,
		rangeCells,
		rangeContains,
		rangeToA1,
		rowsSelection,
		selectionRange,
		type CellRange,
		type GridSelection
	} from './selection.js';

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
		/** Show the toolbar (file name, formula bar, style controls, export). */
		showToolbar?: boolean;
		/** Fixed row height in px; required for virtualization math. */
		rowHeight?: number;
		/** Viewport height in px. */
		height?: number;
		/** Extra rows rendered above/below the visible window. */
		overscan?: number;
		class?: string;
		/** Alias of `class`, matching the React prop name. Both are applied. */
		className?: string;
		/** Called after a cell edit commits, with zero-based coordinates. */
		onCellChange?: (change: XlsxCellChange) => void;
		/** Called after export with the .xlsx bytes and file name. */
		onExport?: (bytes: Uint8Array, fileName: string) => void;
		/** Called by the Upload button instead of opening the file picker (upstream XlsxEditorSurface). */
		onUploadClick?: () => void;
		/**
		 * Renders each header menu instead of WorkbookTableHeaderMenu (upstream XlsxEditorSurface):
		 * on Excel table header cells, with `table` set, and on the letters of columns outside tables.
		 */
		renderTableHeaderMenu?: Snippet<[XlsxEditorHeaderMenuProps]>;
		/** Show the dark-mode switch (upstream XlsxEditorSurface). */
		showNightRenderToggle?: boolean;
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
		className = '',
		onCellChange,
		onExport,
		onUploadClick,
		renderTableHeaderMenu,
		showNightRenderToggle = true
	}: Props = $props();

	type Status = 'empty' | 'loading' | 'ready' | 'error';

	let status = $state<Status>('empty');
	let errorMessage = $state('');
	let sheetNames = $state<string[]>([]);
	let activeSheetIndex = $state(0);
	// Raw state: parsed grids can be huge and need no deep reactivity. Mutations
	// bump `revision` so the derived grid below recomputes.
	let workbookCache = $state.raw<{ key: unknown; workbook: WorkBook; bytes: Uint8Array } | null>(
		null
	);
	// Grids are replaced, never mutated, so `baseline` (the grids and formulas
	// as loaded) can share rows with them; export diffs against it.
	let grids = $state.raw<Record<string, CellValue[][]>>({});
	let baseline = $state.raw<{
		grids: Record<string, CellValue[][]>;
		formulas: Record<string, Record<string, string>>;
	}>({ grids: {}, formulas: {} });
	let styles = $state.raw<Record<string, Record<string, XlsxCellStyle>>>({});
	// The file's cellXfs index of cells that sort or fill moved a format into, by sheet then `row:col`.
	let baseStyles = $state.raw<Record<string, Record<string, number>>>({});
	// Grids hold cell values; for a formula cell, the result saved in the file.
	// Formulas live here (text without `=`, keyed by sheet then `row:col`), so
	// text that starts with `=` stays text.
	let formulas = $state.raw<Record<string, Record<string, string>>>({});
	// Cells edited since load, by sheet. Formulas keep the file's saved value
	// until they or their inputs are edited.
	let edited = $state.raw<Record<string, ReadonlySet<string>>>({});
	// The file's own formats (fonts, fills, borders, alignment, merges, widths,
	// frozen panes) and number format codes, indexed like its cellXfs.
	let formatting = $state.raw<XlsxWorkbookFormatting>(EMPTY_XLSX_FORMATTING);
	let ssf = $state.raw<NumberFormatter | null>(null);
	// Workbook-level state that undo and redo snapshot as a whole.
	interface WorkbookState {
		/** Merged ranges per sheet, as they are now. */
		merges: Record<string, XlsxMergeRange[]>;
		/** The workbook's sheets in tab order; removed sheets keep their grids in memory. */
		sheetNames: string[];
	}
	let merges = $state.raw<WorkbookState['merges']>({});
	let revision = $state(0);
	let loadingSheet = $state(false);
	// Bumped when a source's sheet list is read, so the grids are (re)built.
	let loadId = $state(0);
	let exporting = $state(false);
	let exportError = $state('');
	// A workbook opened with Upload replaces the source until `data` or `src`
	// changes; then it is dropped, so it does not come back with an old source.
	let uploaded = $state.raw<{ bytes: Uint8Array; name: string; from: unknown } | null>(null);
	let uploadInput: HTMLInputElement | null = $state(null);
	// Column widths resized in the editor: px at 100% zoom, by sheet then column.
	let columnWidths = $state.raw<Record<string, Record<number, number>>>({});
	let zoom = $state(100);
	const scale = $derived(zoom / 100);
	const rowPx = $derived(rowHeight * scale);

	// Upstream's limits and choices.
	const XLSX_EDITOR_READ_ONLY_THRESHOLD_BYTES = 5 * 1024 * 1024;
	const ZOOM_OPTIONS = [50, 75, 100, 125, 150, 200, 400];
	const UPLOAD_ACCEPT =
		'.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';
	// A new sheet's blank grid.
	const NEW_SHEET_ROWS = 100;
	const NEW_SHEET_COLUMNS = 26;
	const readOnly = $derived(
		(workbookCache?.bytes.byteLength ?? 0) > XLSX_EDITOR_READ_ONLY_THRESHOLD_BYTES
	);

	// Anchor, moving focus, and active cell; see selection.ts.
	let selection = $state.raw<GridSelection | null>(null);
	const selected = $derived(selection?.active ?? null);
	const selectedRange = $derived(selection ? selectionRange(selection) : null);
	const multiCell = $derived(selectedRange !== null && !isSingleCell(selectedRange));
	// Pointer drag in progress: which kind of selection it extends, and the
	// row or column a header drag started from. Plain variables: not rendered.
	let dragAxis: 'cell' | 'row' | 'column' | 'fill' | null = null;
	// Ranges kept with Ctrl/Cmd+click besides the active one; styling and Delete reach them all.
	let extraRanges = $state.raw<CellRange[]>([]);
	const allRanges = $derived(selectedRange ? [...extraRanges, selectedRange] : []);
	// A fill-handle drag: the selection it repeats and the range it covers so far.
	let fillDrag = $state.raw<{ source: CellRange; target: CellRange } | null>(null);
	// The last column sort, checked in that column's menu.
	// The last sort: its sheet, column, direction and, for an Excel table, the table's name.
	let sortState = $state.raw<{
		sheet: string;
		col: number;
		direction: SortDirection;
		table?: string;
	} | null>(null);
	let dragFrom = 0;
	// Undo and redo steps (history.ts); cleared when the source changes.
	let history = $state.raw<EditHistory<CellState, GridSelection | null, WorkbookState>>(emptyHistory());
	// Cells cut and not yet pasted, shown with a dashed outline. Like Excel,
	// they clear when the cut is pasted; any other edit or Escape cancels it.
	let cutSource = $state.raw<{ sheet: string; range: CellRange; id: string } | null>(null);
	// The last copy or cut, so pasting its text keeps formulas when the
	// browser drops the editor's own clipboard type. Not rendered.
	let lastCopy: { text: string; payload: ClipboardPayload } | null = null;
	let copyCount = 0;
	let editing = $state(false);
	let draft = $state('');
	let draftInitial = '';
	// The grid is the single Tab stop; the active cell is announced through
	// aria-activedescendant, which survives virtualization better than moving
	// focus between cells that scroll out of the DOM.
	const uid = $props.id();
	let gridEl: HTMLDivElement | null = $state(null);
	let scrollEl: HTMLDivElement | null = $state(null);

	const ROWNUM_WIDTH = 48;
	const COLUMN_WIDTH = 130;

	const activeSheetName = $derived(sheetNames[activeSheetIndex] ?? '');
	const activeGrid = $derived.by((): CellValue[][] => {
		void revision;
		return grids[activeSheetName] ?? [];
	});
	const columnCount = $derived(
		activeGrid.reduce((max, row) => Math.max(max, row.length), 0)
	);
	const columnLetters = $derived(
		Array.from({ length: columnCount }, (_, index) => columnIndexToLetter(index))
	);
	/** A column's width in px at 100% zoom: resized here, else the file's, else the default. */
	function baseColumnWidth(sheet: string, col: number): number {
		return (
			columnWidths[sheet]?.[col] ?? formatting.sheets[sheet]?.columnWidths[col] ?? COLUMN_WIDTH
		);
	}
	const colWidths = $derived(
		Array.from({ length: Math.max(columnCount, 1) }, (_, col) => baseColumnWidth(activeSheetName, col) * scale)
	);
	// Left edge of each column (and the grid's width at the end), row numbers included.
	const colLefts = $derived.by(() => {
		const lefts = [ROWNUM_WIDTH];
		for (const width of colWidths) lefts.push((lefts.at(-1) as number) + width);
		return lefts;
	});
	const gridTemplate = $derived(`${ROWNUM_WIDTH}px ${colWidths.map((width) => `${width}px`).join(' ')}`);
	const gridMinWidth = $derived(colLefts.at(-1) as number);
	// The file's frozen panes: rows above the split stay put, columns left of it stay in view.
	const frozenRows = $derived(
		Math.min(formatting.sheets[activeSheetName]?.frozenRows ?? 0, activeGrid.length)
	);
	const frozenCols = $derived(
		Math.min(formatting.sheets[activeSheetName]?.frozenColumns ?? 0, columnCount)
	);
	const bodyRows = $derived(activeGrid.slice(frozenRows));
	// Horizontal scroll of the grid; frozen columns and row numbers shift back by it.
	let scrollLeft = $state(0);
	let frozenEl: HTMLDivElement | null = $state(null);
	const activeUpload = $derived(uploaded && uploaded.from === (data ?? src ?? null) ? uploaded : null);
	const displayName = $derived.by(() => {
		if (activeUpload) return activeUpload.name;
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
	/** The download name: .xlsm when the exported package is macro-enabled, else .xlsx. */
	function exportFileName(macroEnabled: boolean): string {
		return `${displayName.replace(/\.xls[xm]$/i, '')}${macroEnabled ? '.xlsm' : '.xlsx'}`;
	}
	const rowCountLabel = $derived(`${activeGrid.length} ${activeGrid.length === 1 ? 'row' : 'rows'}`);

	function rawAt(row: number, col: number): CellValue {
		return activeGrid[row]?.[col] ?? null;
	}

	function evaluatorFor(sheet: string) {
		const grid = grids[sheet] ?? [];
		const sheetFormulas = formulas[sheet] ?? {};
		return createSheetEvaluator({
			value: (row, col) => grid[row]?.[col],
			formula: (row, col) => sheetFormulas[`${row}:${col}`],
			formulaKeys: () => Object.keys(sheetFormulas),
			edited: edited[sheet]
		});
	}

	// ponytail: cross-sheet and unsupported formulas keep the file's saved value
	// and do not recalculate; a full formula engine would be needed for that.
	const activeEvaluator = $derived.by(() => {
		void revision;
		return evaluatorFor(activeSheetName);
	});

	/** A value as spreadsheets print it: TRUE/FALSE, error codes, blanks empty. */
	function valueText(value: CellValue): string {
		if (value === null) return '';
		if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
		return String(value);
	}

	const date1904 = $derived(Boolean(workbookCache?.workbook.Workbook?.WBProps?.date1904));

	function displayAt(row: number, col: number): string {
		const value = activeEvaluator(row, col);
		return typeof value === 'number'
			? formatNumber(value, numberFormatAt(row, col), ssf, date1904)
			: valueText(value ?? null);
	}

	/** The cellXfs index a cell has in the file (its own, its row's, or its column's). */
	function loadedStyleIndex(sheet: string, row: number, col: number): number {
		const sheetFormat = formatting.sheets[sheet];
		return sheetFormat ? cellStyleIndex(sheetFormat, row, col) : 0;
	}

	/** The cellXfs index a cell shows: the one sort or fill moved there, else the file's. */
	function fileStyleIndex(sheet: string, row: number, col: number): number {
		return baseStyles[sheet]?.[styleKey(row, col)] ?? loadedStyleIndex(sheet, row, col);
	}

	/** The number format code a cell prints with: the edited one, else the file's. */
	function numberFormatAt(row: number, col: number): string | undefined {
		return (
			styleAt(row, col)?.numberFormat ??
			formatting.styles[fileStyleIndex(activeSheetName, row, col)]?.numberFormat
		);
	}

	/** The cell's format as shown: the file's with the editor's edits on top. */
	function resolvedStyleAt(row: number, col: number) {
		return resolveCellStyle(
			formatting.styles[fileStyleIndex(activeSheetName, row, col)],
			styleAt(row, col)
		);
	}

	/** Merged ranges of the active sheet, clamped to the grid, by anchor and covered cell. */
	const activeMerges = $derived.by(() => {
		const anchors = new Map<string, XlsxMergeRange>();
		const covered = new Map<string, XlsxMergeRange>();
		const rowCount = activeGrid.length;
		for (const merge of merges[activeSheetName] ?? []) {
			if (merge.startRow >= rowCount || merge.startCol >= columnCount) continue;
			const range = {
				...merge,
				endRow: Math.min(merge.endRow, rowCount - 1),
				endCol: Math.min(merge.endCol, columnCount - 1)
			};
			anchors.set(styleKey(range.startRow, range.startCol), range);
			for (let row = range.startRow; row <= range.endRow; row += 1) {
				for (let col = range.startCol; col <= range.endCol; col += 1) {
					if (row !== range.startRow || col !== range.startCol) covered.set(styleKey(row, col), range);
				}
			}
		}
		return { anchors, covered };
	});

	/** Inline CSS for a cell: its format, alignment (General by value), and merge span. */
	function cellCss(row: number, col: number): string {
		const view = cellStyleView(resolvedStyleAt(row, col), scale);
		const parts = [view.css, alignmentCss(view.justify ?? generalJustify(activeEvaluator(row, col)), view.align)];
		if (view.wrap) parts.push('white-space: normal');
		const merge = activeMerges.anchors.get(styleKey(row, col));
		if (merge) {
			parts.push(`grid-column: span ${merge.endCol - merge.startCol + 1}`);
			const rowSpan = merge.endRow - merge.startRow + 1;
			if (rowSpan > 1) parts.push(`height: ${rowSpan * rowPx}px`, 'align-self: start');
		}
		return parts.filter(Boolean).join('; ');
	}

	/** What the formula bar and cell editor show: `=formula`, or the value. */
	function cellText(row: number, col: number): string {
		void revision;
		const formula = formulas[activeSheetName]?.[styleKey(row, col)];
		return formula !== undefined ? `=${formula}` : valueText(rawAt(row, col));
	}

	function styleKey(row: number, col: number): string {
		return `${row}:${col}`;
	}

	function styleAt(row: number, col: number): XlsxCellStyle | undefined {
		void revision;
		return styles[activeSheetName]?.[styleKey(row, col)];
	}

	const selectedAddress = $derived(
		selected ? `${columnIndexToLetter(selected.col)}${selected.row + 1}` : '—'
	);
	const selectedRawText = $derived(selected ? cellText(selected.row, selected.col) : '');
	// The active cell's format as shown, for the toolbar's state.
	const selectedStyle = $derived(
		(selected ? resolvedStyleAt(selected.row, selected.col) : undefined) ?? {}
	);
	const selectedNumberFormat = $derived.by(() => {
		const code = selected ? numberFormatAt(selected.row, selected.col) : undefined;
		if (!code || code === 'General') return 'General';
		return NUMBER_FORMATS.find((option) => option.code === code)?.value ?? code;
	});

	// Toolbar choices, as upstream's EditorToolbar offers them.
	const FONT_FAMILIES = ['Arial', 'Times New Roman', 'Georgia', 'Helvetica', 'Courier New'];
	const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48];
	const NUMBER_FORMATS = [
		{ value: 'General', label: 'General', code: 'General' },
		{ value: 'Number', label: 'Number', code: '0.00' },
		{ value: 'Currency', label: 'Currency', code: '$#,##0.00' },
		{ value: 'Percent', label: 'Percent', code: '0.00%' },
		{ value: 'Date', label: 'Date', code: 'm/d/yyyy' }
	];
	const BORDER_ACTIONS = [
		{ value: 'bottom', label: 'Bottom border' },
		{ value: 'left', label: 'Left border' },
		{ value: 'top', label: 'Top border' },
		{ value: 'right', label: 'Right border' },
		{ value: 'all', label: 'All borders' },
		{ value: 'outside', label: 'Outside border' },
		{ value: 'none', label: 'No border' }
	] as const;
	type BorderAction = (typeof BORDER_ACTIONS)[number]['value'];
	let borderColor = $state('#111827');
	/** Upstream's AlignmentMoreMenu items. */
	const MORE_ALIGNMENT: { value: string; label: string; edit: XlsxCellStyle }[] = [
		{ value: 'no-wrap', label: 'Do not wrap', edit: { wrap: false } },
		{ value: 'shrink', label: 'Shrink to fit', edit: { shrink: true } },
		{ value: 'no-shrink', label: 'Do not shrink', edit: { shrink: false } }
	];

	function touch(): void {
		revision += 1;
	}

	function normalizeCell(value: unknown): CellValue {
		if (value === null || value === undefined) return null;
		// SheetJS reads date cells as local-time Dates; spreadsheets store the
		// serial number (days since 1899-12-30) and print it with the date format.
		if (value instanceof Date) {
			return (value.getTime() - value.getTimezoneOffset() * 60_000) / 86_400_000 + 25569;
		}
		if (
			typeof value === 'string' ||
			typeof value === 'number' ||
			typeof value === 'boolean' ||
			value instanceof XlsxCellError
		) {
			return value;
		}
		return String(value);
	}

	const NUMERIC_PATTERN = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

	/** Coerces editor input the way spreadsheets do: blanks to null, numbers to numbers. */
	function coerceDraft(text: string): CellValue {
		const trimmed = text.trim();
		if (trimmed === '') return null;
		if (NUMERIC_PATTERN.test(trimmed)) {
			const numeric = Number(trimmed);
			if (Number.isFinite(numeric)) return numeric;
		}
		return text;
	}

	/** Everything the editor keeps for one cell. */
	interface CellState {
		/** The value; for a formula cell, the result saved in the file (null once retyped). */
		value: CellValue;
		formula?: string;
		/** Edited since load: formulas keep the file's saved value until they or an input are. */
		edited: boolean;
		style?: XlsxCellStyle;
		/** The file's cellXfs index the cell carries (moved with it by sort and fill). */
		base?: number;
	}

	interface CellWrite {
		/** The sheet of the cell, when it is not the edit's own (a cut from another sheet). */
		sheet?: string;
		row: number;
		col: number;
		state: CellState;
	}

	function readCell(sheet: string, row: number, col: number): CellState {
		const key = styleKey(row, col);
		return {
			value: grids[sheet]?.[row]?.[col] ?? null,
			formula: formulas[sheet]?.[key],
			edited: edited[sheet]?.has(key) ?? false,
			style: styles[sheet]?.[key],
			base: fileStyleIndex(sheet, row, col)
		};
	}

	function hasStyle(style: XlsxCellStyle | undefined): style is XlsxCellStyle {
		return style !== undefined && Object.values(style).some((value) => value !== undefined);
	}

	function sameStyle(a: XlsxCellStyle | undefined, b: XlsxCellStyle | undefined): boolean {
		return stableJson(hasStyle(a) ? a : {}) === stableJson(hasStyle(b) ? b : {});
	}

	/** JSON with object keys sorted, so equal edits compare equal whatever order they were made in. */
	function stableJson(value: unknown): string {
		return JSON.stringify(value, (_key, inner: unknown) =>
			inner && typeof inner === 'object' && !Array.isArray(inner)
				? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
				: inner
		);
	}

	function sameContent(a: CellState, b: CellState): boolean {
		return a.formula === b.formula && sameValue(a.value, b.value);
	}

	function sameState(a: CellState, b: CellState): boolean {
		return sameContent(a, b) && a.edited === b.edited && sameStyle(a.style, b.style) && a.base === b.base;
	}

	/**
	 * Writes cell states in one pass. Rows and per-sheet maps are copied, never
	 * mutated, so `baseline` keeps the values as loaded.
	 */
	function writeCells(sheet: string, writes: readonly CellWrite[]): void {
		if (writes.length === 0) return;
		const grid = [...(grids[sheet] ?? [])];
		const copiedRows = new Set<number>();
		const sheetFormulas = { ...(formulas[sheet] ?? {}) };
		const sheetStyles = { ...(styles[sheet] ?? {}) };
		const sheetEdited = new Set(edited[sheet]);
		const sheetBases = { ...(baseStyles[sheet] ?? {}) };
		for (const { row, col, state } of writes) {
			while (grid.length <= row) grid.push([]);
			if (!copiedRows.has(row)) {
				grid[row] = [...(grid[row] ?? [])];
				copiedRows.add(row);
			}
			const cells = grid[row] as CellValue[];
			while (cells.length <= col) cells.push(null);
			cells[col] = state.value;
			const key = styleKey(row, col);
			if (state.formula !== undefined) sheetFormulas[key] = state.formula;
			else delete sheetFormulas[key];
			if (hasStyle(state.style)) sheetStyles[key] = state.style;
			else delete sheetStyles[key];
			if (state.edited) sheetEdited.add(key);
			else sheetEdited.delete(key);
			if (state.base === undefined || state.base === loadedStyleIndex(sheet, row, col)) delete sheetBases[key];
			else sheetBases[key] = state.base;
		}
		grids = { ...grids, [sheet]: grid };
		formulas = { ...formulas, [sheet]: sheetFormulas };
		styles = { ...styles, [sheet]: sheetStyles };
		edited = { ...edited, [sheet]: sheetEdited };
		baseStyles = { ...baseStyles, [sheet]: sheetBases };
		touch();
	}

	/** Reports a content change the way commits always have: formulas as `=text`. */
	function notifyCell(sheet: string, row: number, col: number, state: CellState): void {
		onCellChange?.({
			sheet,
			row,
			col,
			value: state.formula !== undefined ? `=${state.formula}` : state.value
		});
	}

	interface EditOptions {
		/** The selection once the edit is done; the current one by default. */
		selectionAfter?: GridSelection | null;
		/** Consecutive edits of one group undo as one step. */
		group?: string;
		/** Workbook-level state once the edit is done (merges); the current one by default. */
		workbook?: WorkbookState;
	}

	function workbookState(): WorkbookState {
		return { merges, sheetNames };
	}

	function restoreWorkbook(state: WorkbookState): void {
		merges = state.merges;
		sheetNames = state.sheetNames;
		activeSheetIndex = Math.min(activeSheetIndex, sheetNames.length - 1);
	}

	/**
	 * Writes the cells that change, records them as one undo step, and reports
	 * those whose content changed. Every edit goes through here.
	 */
	function applyWrites(sheet: string, writes: readonly CellWrite[], options: EditOptions = {}): void {
		if (readOnly) return;
		const changes: CellChange<CellState>[] = [];
		for (const write of writes) {
			const cellSheet = write.sheet ?? sheet;
			const before = readCell(cellSheet, write.row, write.col);
			if (!sameState(before, write.state)) {
				changes.push({ sheet: cellSheet, row: write.row, col: write.col, before, after: write.state });
			}
		}
		const selectionBefore = selection;
		const selectionAfter = options.selectionAfter === undefined ? selection : options.selectionAfter;
		const workbookBefore = workbookState();
		writeChanges(changes, 'after');
		if (options.workbook) restoreWorkbook(options.workbook);
		if (options.selectionAfter !== undefined) extraRanges = [];
		selection = selectionAfter;
		// Any edit cancels a pending cut, as in Excel; a paste of it has used it.
		cutSource = null;
		history = recordEdit(history, {
			sheet,
			changes,
			selectionBefore,
			selectionAfter,
			group: options.group,
			workbook: options.workbook ? { before: workbookBefore, after: options.workbook } : undefined
		});
	}

	/** Writes one side of some changes, sheet by sheet, and reports content changes. */
	function writeChanges(changes: readonly CellChange<CellState>[], side: 'before' | 'after'): void {
		for (const sheet of new Set(changes.map((change) => change.sheet))) {
			writeCells(
				sheet,
				changes
					.filter((change) => change.sheet === sheet)
					.map((change) => ({ row: change.row, col: change.col, state: change[side] }))
			);
		}
		for (const change of changes) {
			if (!sameContent(change.before, change.after)) {
				notifyCell(change.sheet, change.row, change.col, change[side]);
			}
		}
	}

	/** Puts back the cells of an undo or redo step, its sheet, and its selection. */
	function replayEntry(
		entry: HistoryEntry<CellState, GridSelection | null, WorkbookState>,
		direction: 'undo' | 'redo'
	): void {
		if (editing) cancelEdit();
		if (entry.workbook) restoreWorkbook(entry.workbook[direction === 'undo' ? 'before' : 'after']);
		const sheetIndex = sheetNames.indexOf(entry.sheet);
		if (sheetIndex >= 0) activeSheetIndex = sheetIndex;
		writeChanges(entry.changes, direction === 'undo' ? 'before' : 'after');
		selection = direction === 'undo' ? entry.selectionBefore : entry.selectionAfter;
		extraRanges = [];
		cutSource = null;
		// The grid re-renders when the sheet changes; scroll once it has.
		void tick().then(() => {
			if (selected) scrollToCell(selected);
		});
	}

	function toClipboardValue(value: CellValue | undefined): ClipboardValue {
		if (value instanceof XlsxCellError) return { error: value.code };
		return value ?? null;
	}

	function fromClipboardValue(value: ClipboardValue): CellValue {
		return value !== null && typeof value === 'object' ? new XlsxCellError(value.error) : value;
	}

	/**
	 * Copy and cut, as upstream's onCopy: tab-separated text of the values the
	 * grid shows, an HTML table, and a payload of its own that keeps formulas.
	 * Cut only marks the cells; they clear when the cut is pasted.
	 */
	function handleCopy(event: ClipboardEvent, cut: boolean): void {
		if (editing || status !== 'ready' || !selectedRange || !event.clipboardData) return;
		event.preventDefault();
		const range = selectedRange;
		const sheet = activeSheetName;
		const rows: string[][] = [];
		const cells: ClipboardPayload['cells'] = [];
		for (let row = range.start.row; row <= range.end.row; row += 1) {
			const texts: string[] = [];
			for (let col = range.start.col; col <= range.end.col; col += 1) {
				const value = activeEvaluator(row, col);
				const formula = formulas[sheet]?.[styleKey(row, col)];
				texts.push(valueText(value ?? null));
				cells.push({
					rowOffset: row - range.start.row,
					colOffset: col - range.start.col,
					value: toClipboardValue(value),
					...(formula !== undefined ? { formula } : {})
				});
			}
			rows.push(texts);
		}
		copyCount += 1;
		const payload: ClipboardPayload = {
			id: `${uid}-${copyCount}`,
			rows: rows.length,
			cols: range.end.col - range.start.col + 1,
			cells,
			origin: { row: range.start.row, col: range.start.col }
		};
		const text = toClipboardText(rows);
		event.clipboardData.setData('text/plain', text);
		event.clipboardData.setData('text/html', toClipboardHtml(rows));
		event.clipboardData.setData(CLIPBOARD_MIME, JSON.stringify(payload));
		lastCopy = { text, payload };
		cutSource = cut && !readOnly ? { sheet, range, id: payload.id } : null;
	}

	/**
	 * Paste at the active cell, as upstream's pasteFromClipboard: the editor's
	 * own payload keeps formulas; other text (from Excel, Sheets, or a text
	 * editor) is read as tab-separated rows. As in Excel, a pasted copy moves
	 * its formulas' relative references by the distance from where it was
	 * copied. A pasted cut keeps them (except references to cells cut with
	 * it, which move too, and, on another sheet, references left on the cut
	 * sheet, which get its name), clears its cells outside the destination,
	 * and points formulas that depended on the cut cells at their new place. The pasted range is selected. One undo step.
	 */
	function handlePaste(event: ClipboardEvent): void {
		if (editing || status !== 'ready' || !event.clipboardData) return;
		const text = event.clipboardData.getData('text/plain');
		let payload = parseClipboardPayload(event.clipboardData.getData(CLIPBOARD_MIME));
		if (!payload && lastCopy && text === lastCopy.text) payload = lastCopy.payload;
		const contents: { rowOffset: number; colOffset: number; value: CellValue; formula?: string }[] = [];
		let rows: number;
		let cols: number;
		if (payload) {
			for (const cell of payload.cells) {
				contents.push({ ...cell, value: fromClipboardValue(cell.value) });
			}
			rows = payload.rows;
			cols = payload.cols;
		} else {
			const fields = parseClipboardText(text);
			fields.forEach((line, rowOffset) =>
				line.forEach((field, colOffset) => contents.push({ rowOffset, colOffset, ...coercePastedText(field) }))
			);
			rows = fields.length;
			cols = Math.max(0, ...fields.map((line) => line.length));
		}
		if (contents.length === 0 || rows === 0 || cols === 0) return;
		event.preventDefault();
		const sheet = activeSheetName;
		const target = selected ?? { row: 0, col: 0 };
		const cut = cutSource;
		const moving = cut !== null && payload !== null && cut.id === payload.id;
		// A copy's references follow it, as Excel's; a cut keeps them, except
		// those to cells cut with it, and points the rest at the cut sheet.
		const shift = !moving && payload?.origin ? payload.origin : null;
		const move: CellMove | null =
			moving && cut
				? {
						fromSheet: cut.sheet,
						toSheet: sheet,
						range: cut.range,
						rowOffset: target.row - cut.range.start.row,
						colOffset: target.col - cut.range.start.col
					}
				: null;
		const writes: CellWrite[] = [];
		const covered = new Set<string>();
		for (const { rowOffset, colOffset, value, formula } of contents) {
			const row = target.row + rowOffset;
			const col = target.col + colOffset;
			covered.add(styleKey(row, col));
			const moved =
				formula === undefined
					? formula
					: move
						? moveFormulaReferences(formula, move.fromSheet, move, { moving: true })
						: shift
							? shiftFormula(formula, target.row - shift.row, target.col - shift.col)
							: formula;
			writes.push({ row, col, state: { ...readCell(sheet, row, col), value, formula: moved, edited: true } });
		}
		if (move && cut) {
			for (const { row, col } of rangeCells(cut.range)) {
				if (cut.sheet === sheet && covered.has(styleKey(row, col))) continue;
				const before = readCell(cut.sheet, row, col);
				if (before.value === null && before.formula === undefined) continue;
				const cleared = { ...before, value: null, formula: undefined, edited: true };
				writes.push({ sheet: cut.sheet, row, col, state: cleared });
			}
			writes.push(...dependentWrites(move, covered));
		}
		const end = { row: target.row + rows - 1, col: target.col + cols - 1 };
		applyWrites(sheet, writes, { selectionAfter: { anchor: target, focus: end, active: target } });
		scrollToCell(target);
	}

	/**
	 * As Excel on a pasted cut: every formula on every sheet that pointed at a
	 * cut cell points at its new place (see moveFormulaReferences; a range is
	 * moved only when it lies entirely inside the cut). The cut cells and the
	 * paste destination are left out: they are cleared or overwritten, and
	 * handlePaste rewrites the moved formulas themselves.
	 */
	function dependentWrites(move: CellMove, covered: ReadonlySet<string>): CellWrite[] {
		const writes: CellWrite[] = [];
		for (const formulaSheet of sheetNames) {
			for (const [key, formula] of Object.entries(formulas[formulaSheet] ?? {})) {
				if (formulaSheet === move.toSheet && covered.has(key)) continue;
				const [row, col] = key.split(':').map(Number) as [number, number];
				if (formulaSheet === move.fromSheet && rangeContains(move.range, row, col)) continue;
				const rewritten = moveFormulaReferences(formula, formulaSheet, move);
				if (rewritten === formula) continue;
				const state = { ...readCell(formulaSheet, row, col), formula: rewritten, edited: true };
				writes.push({ sheet: formulaSheet, row, col, state });
			}
		}
		return writes;
	}

	type Pane = 'frozen' | 'rows';

	/**
	 * A range's outline, split at the frozen rows: a part positioned over the
	 * frozen rows and a part over the scrolling rows. Where the range crosses
	 * the split, the edge between the two parts stays open.
	 */
	function rangeParts(range: CellRange): { pane: Pane; style: string }[] {
		const left = colLefts[range.start.col] ?? 0;
		const width = (colLefts[range.end.col + 1] ?? left) - left;
		const box = (top: number, rows: number, open: string) =>
			`top: ${top * rowPx}px; left: ${left}px; width: ${width}px; height: ${rows * rowPx}px;${open}`;
		const parts: { pane: Pane; style: string }[] = [];
		if (range.start.row < frozenRows) {
			const end = Math.min(range.end.row, frozenRows - 1);
			const open = range.end.row >= frozenRows ? ' border-bottom-width: 0;' : '';
			parts.push({ pane: 'frozen', style: box(range.start.row, end - range.start.row + 1, open) });
		}
		if (range.end.row >= frozenRows) {
			const start = Math.max(range.start.row, frozenRows);
			const open = range.start.row < frozenRows ? ' border-top-width: 0;' : '';
			parts.push({ pane: 'rows', style: box(start - frozenRows, range.end.row - start + 1, open) });
		}
		return parts;
	}

	function undo(): void {
		const step = undoEdit(history);
		if (!step) return;
		history = step.history;
		replayEntry(step.entry, 'undo');
	}

	function redo(): void {
		const step = redoEdit(history);
		if (!step) return;
		history = step.history;
		replayEntry(step.entry, 'redo');
	}

	/**
	 * Commits typed text to a cell. Unchanged text is a no-op, so opening and
	 * closing the editor never turns `=text` into a formula. Like upstream,
	 * text starting with `=` becomes a formula; anything else is a value.
	 */
	function commitText(row: number, col: number, text: string, initial: string): void {
		if (text === initial) return;
		const sheet = activeSheetName;
		const trimmed = text.trim();
		const content = trimmed.startsWith('=')
			? { value: null, formula: trimmed.slice(1) }
			: { value: coerceDraft(text), formula: undefined };
		applyWrites(sheet, [{ row, col, state: { ...readCell(sheet, row, col), ...content, edited: true } }]);
	}

	/** Every cell of some ranges once, in order. */
	function cellsOf(ranges: readonly CellRange[]): { row: number; col: number; range: CellRange }[] {
		const seen = new Set<string>();
		return ranges.flatMap((range) =>
			rangeCells(range)
				.filter(({ row, col }) => !seen.has(styleKey(row, col)) && Boolean(seen.add(styleKey(row, col))))
				.map((cell) => ({ ...cell, range }))
		);
	}

	/** Clears the values and formulas of the ranges, keeping styles, as upstream's clearSelectedCells does. */
	function clearRanges(ranges: readonly CellRange[]): void {
		const sheet = activeSheetName;
		const writes: CellWrite[] = [];
		for (const { row, col } of cellsOf(ranges)) {
			const before = readCell(sheet, row, col);
			if (before.value === null && before.formula === undefined) continue;
			writes.push({ row, col, state: { ...before, value: null, formula: undefined, edited: true } });
		}
		applyWrites(sheet, writes);
	}

	function selectCell(row: number, col: number): void {
		if (editing) commitEdit();
		selection = cellSelection({ row, col });
		extraRanges = [];
	}

	/** Shift+click, or a drag from the cell where the pointer went down. */
	function extendToCell(row: number, col: number): void {
		if (editing) commitEdit();
		selection = extendSelection(selection ?? cellSelection({ row, col }), { row, col });
	}

	function lastRowIndex(): number {
		return Math.max(0, activeGrid.length - 1);
	}

	function lastColIndex(): number {
		return Math.max(0, columnCount - 1);
	}

	function selectAll(): void {
		if (editing) commitEdit();
		selection = allSelection(lastRowIndex(), lastColIndex());
		extraRanges = [];
	}

	/** Ctrl/Cmd adds a range: the current one is kept beside the new one, as upstream. */
	function isAdditive(event: MouseEvent): boolean {
		return (event.ctrlKey || event.metaKey) && selectedRange !== null;
	}

	function handleCellPointerDown(event: PointerEvent, row: number, col: number): void {
		if (event.button > 0 || event.target !== event.currentTarget) return;
		if (isAdditive(event)) {
			if (editing) commitEdit();
			extraRanges = [...extraRanges, selectedRange as CellRange];
			selection = cellSelection({ row, col });
		} else if (event.shiftKey && selection) extendToCell(row, col);
		else selectCell(row, col);
		dragAxis = 'cell';
		focusGrid();
	}

	function handleCellPointerEnter(event: PointerEvent, row: number, col: number): void {
		if (!dragAxis || !selection) return;
		// The button was released outside the window: the drag is over.
		if ((event.buttons & 1) === 0) {
			endDrag();
			return;
		}
		dragTo(row, col);
	}

	/** Moves the dragged end of a selection, header or fill drag to a cell. */
	function dragTo(row: number, col: number): void {
		if (!selection) return;
		if (dragAxis === 'fill') {
			if (fillDrag) fillDrag = { ...fillDrag, target: fillTarget(fillDrag.source, { row, col }) };
		} else if (dragAxis === 'row') selection = rowsSelection(dragFrom, row, lastColIndex());
		else if (dragAxis === 'column') selection = columnsSelection(dragFrom, col, lastRowIndex());
		else selection = extendSelection(selection, { row, col });
	}

	/** Row and column headers select whole rows and columns, like upstream's header selection. */
	function handleHeaderPointerDown(event: PointerEvent, axis: 'row' | 'column', index: number): void {
		if (event.button > 0 || status !== 'ready') return;
		event.preventDefault();
		if (editing) commitEdit();
		if (isAdditive(event)) extraRanges = [...extraRanges, selectedRange as CellRange];
		else extraRanges = [];
		if (axis === 'row') {
			const from = event.shiftKey && selection ? selection.anchor.row : index;
			selection = rowsSelection(from, index, lastColIndex());
			dragFrom = from;
		} else {
			const from = event.shiftKey && selection ? selection.anchor.col : index;
			selection = columnsSelection(from, index, lastRowIndex());
			dragFrom = from;
		}
		dragAxis = axis;
		focusGrid();
	}

	function handleHeaderPointerEnter(event: PointerEvent, axis: 'row' | 'column', index: number): void {
		if (dragAxis !== axis) return;
		handleCellPointerEnter(event, axis === 'row' ? index : 0, axis === 'column' ? index : 0);
	}

	function endDrag(): void {
		if (dragAxis === 'fill' && fillDrag) applyFill(fillDrag.source, fillDrag.target);
		fillDrag = null;
		dragAxis = null;
		cancelAnimationFrame(autoScrollFrameId);
		autoScrollFrameId = 0;
	}

	// Auto-scroll while dragging near an edge of the grid, as upstream's drag selection.
	const AUTO_SCROLL_EDGE = 32;
	let autoScrollFrameId = 0;
	let dragPointer = { x: 0, y: 0 };

	function handleDragMove(event: PointerEvent): void {
		if (!dragAxis) return;
		dragPointer = { x: event.clientX, y: event.clientY };
		if (!autoScrollFrameId) autoScrollFrameId = requestAnimationFrame(autoScrollStep);
	}

	/** How far past an edge band the pointer is: negative before `start`, positive after `end`. */
	function edgeOverrun(position: number, start: number, end: number): number {
		if (position < start + AUTO_SCROLL_EDGE) return position - (start + AUTO_SCROLL_EDGE);
		if (position > end - AUTO_SCROLL_EDGE) return position - (end - AUTO_SCROLL_EDGE);
		return 0;
	}

	function autoScrollStep(): void {
		autoScrollFrameId = 0;
		if (!dragAxis || !scrollEl) return;
		const viewport = scrollEl.querySelector<HTMLElement>('[data-testid="virtual-viewport"]');
		if (!viewport) return;
		const rows = viewport.getBoundingClientRect();
		const columns = scrollEl.getBoundingClientRect();
		const pinned = columns.left + (colLefts[frozenCols] ?? ROWNUM_WIDTH);
		// The speed grows with how far past the edge band the pointer is.
		const dy = dragAxis === 'column' ? 0 : edgeOverrun(dragPointer.y, rows.top, rows.bottom);
		const dx = dragAxis === 'row' ? 0 : edgeOverrun(dragPointer.x, pinned, columns.right);
		const top = viewport.scrollTop;
		const left = scrollEl.scrollLeft;
		if (dy) viewport.scrollTop += Math.sign(dy) * Math.min(Math.abs(dy), 40) * 0.5;
		if (dx) scrollEl.scrollLeft += Math.sign(dx) * Math.min(Math.abs(dx), 40) * 0.5;
		if (viewport.scrollTop === top && scrollEl.scrollLeft === left) return;
		viewport.dispatchEvent(new Event('scroll'));
		// Extend to the cell under the pointer, held inside the scrolling area.
		const x = Math.min(Math.max(dragPointer.x, pinned + 1), columns.right - 1);
		const y = Math.min(Math.max(dragPointer.y, rows.top + 1), rows.bottom - 1);
		const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-testid="editor-cell"]');
		if (cell) dragTo(Number(cell.dataset.row), Number(cell.dataset.col));
		autoScrollFrameId = requestAnimationFrame(autoScrollStep);
	}

	function startFill(event: PointerEvent): void {
		if (event.button > 0 || !selectedRange || readOnly) return;
		event.preventDefault();
		event.stopPropagation();
		if (editing) commitEdit();
		dragAxis = 'fill';
		fillDrag = { source: selectedRange, target: selectedRange };
	}

	/** Repeats the source over the target, values, formulas (references moved, as Excel) and formats. One undo step. */
	function applyFill(source: CellRange, target: CellRange): void {
		if (rangeToA1(source) === rangeToA1(target)) return;
		const sheet = activeSheetName;
		const writes: CellWrite[] = [];
		for (const { row, col } of rangeCells(target)) {
			if (rangeContains(source, row, col)) continue;
			const from = fillSourceCell(source, row, col);
			const state = readCell(sheet, from.row, from.col);
			const formula = state.formula && shiftFormula(state.formula, row - from.row, col - from.col);
			writes.push({ row, col, state: { ...state, formula, edited: true } });
		}
		applyWrites(sheet, writes, {
			selectionAfter: { anchor: target.start, focus: target.end, active: selected ?? target.start }
		});
	}

	/** Excel tables on the active sheet, as the file defines them. */
	const activeTables = $derived(formatting.sheets[activeSheetName]?.tables ?? []);
	/** Header cells of the active sheet's tables, by `row:col`. */
	const tableHeaders = $derived(tableHeaderCells(activeTables));
	/** Whether a column belongs to a table, whose header cells then carry its menu. */
	const inTable = (col: number) =>
		activeTables.some((table) => col >= table.range.startCol && col <= table.range.endCol);

	/**
	 * Sorts rows by one column, moving them with their formulas and formats:
	 * an Excel table's data rows within its columns, as upstream, or (a port
	 * addition, for columns outside tables) every row under the header (the
	 * frozen rows, or the first row) across the sheet. One undo step; not
	 * done over merged cells, as Excel refuses, nor (for a sheet sort) over
	 * an Excel table's cells, whose header and totals rows would move.
	 */
	function sortColumn(col: number, direction: SortDirection, table?: XlsxTable): void {
		if (readOnly || status !== 'ready') return;
		if (editing) commitEdit();
		const sheet = activeSheetName;
		const first = table ? table.range.startRow + table.headerRowCount : Math.max(frozenRows, 1);
		const last = table
			? Math.min(table.range.endRow - table.totalsRowCount, activeGrid.length - 1)
			: activeGrid.length - 1;
		const [startCol, endCol] = table ? [table.range.startCol, table.range.endCol] : [0, columnCount - 1];
		if (last <= first) return;
		const crosses = (merge: XlsxMergeRange) =>
			merge.endRow >= first && merge.startRow <= last && merge.endCol >= startCol && merge.startCol <= endCol;
		if ((merges[sheet] ?? []).some(crosses)) return;
		if (!table && activeTables.some((other) => crosses(other.range))) return;
		const rows = Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
		const evaluate = activeEvaluator;
		const order = sortedRows(rows, (row) => evaluate(row, col) ?? null, direction);
		const writes: CellWrite[] = [];
		order.forEach((source, offset) => {
			const target = first + offset;
			if (source === target) return;
			for (let c = startCol; c <= endCol; c += 1) {
				const state = readCell(sheet, source, c);
				const formula = state.formula && shiftFormula(state.formula, target - source, 0);
				writes.push({ row: target, col: c, state: { ...state, formula, edited: true } });
			}
		});
		applyWrites(sheet, writes);
		sortState = { sheet, col, direction, table: table?.name };
	}

	/** Edits the active cell; `initial` replaces its text (typing to edit). */
	function startEdit(initial?: string): void {
		if (!selected || status !== 'ready' || readOnly) return;
		// A cell under a merge is not shown: edit the merge's top-left cell.
		const shown = snapToMerge(selected);
		if (shown !== selected) selection = cellSelection(shown);
		if (!selected) return;
		draftInitial = cellText(selected.row, selected.col);
		draft = initial ?? draftInitial;
		editing = true;
	}

	function cellId(row: number, col: number): string {
		return `${uid}-r${row}c${col}`;
	}

	function focusGrid(): void {
		gridEl?.focus({ preventScroll: true });
	}

	/**
	 * Scrolls a cell into view, as xlsx-viewer's scrollCellIntoView but with
	 * each column's own width and the frozen panes, which never scroll.
	 */
	function scrollToCell(cell: GridPosition): void {
		if (!scrollEl) return;
		const viewport = scrollEl.querySelector<HTMLElement>('[data-testid="virtual-viewport"]');
		if (viewport && cell.row >= frozenRows) {
			const top = (cell.row - frozenRows) * rowPx;
			const visible = viewport.clientHeight || bodyHeight;
			let next = viewport.scrollTop;
			if (top < next) next = top;
			else if (top + rowPx > next + visible) next = top + rowPx - visible;
			if (next !== viewport.scrollTop) {
				viewport.scrollTop = next;
				// VirtualList windows rows from its scroll event (jsdom fires none for programmatic scrolls).
				viewport.dispatchEvent(new Event('scroll'));
			}
		}
		const width = scrollEl.clientWidth;
		if (width > 0 && cell.col >= frozenCols) {
			const pinned = colLefts[frozenCols] ?? ROWNUM_WIDTH;
			const left = colLefts[cell.col] ?? 0;
			const right = colLefts[cell.col + 1] ?? left;
			if (left < scrollEl.scrollLeft + pinned) scrollEl.scrollLeft = Math.max(0, left - pinned);
			else if (right > scrollEl.scrollLeft + width) scrollEl.scrollLeft = right - width;
		}
	}

	// The scrolling rows' viewport: the frozen rows take their share of `height`.
	const bodyHeight = $derived(Math.max(rowPx, height - frozenRows * rowPx));
	// The scrolling rows' scroll, mirrored from VirtualList's viewport (a new
	// sheet starts at the top), so the first rendered row is known: a merge
	// whose first row is above it is drawn from that row instead.
	let bodyScroll = $state({ sheet: '', top: 0 });
	const firstBodyRow = $derived(
		frozenRows +
			computeWindow({
				itemCount: bodyRows.length,
				itemHeight: rowPx,
				viewportHeight: bodyHeight,
				scrollTop: bodyScroll.sheet === activeSheetName ? bodyScroll.top : 0,
				overscan
			}).start
	);

	/** A cell under a merge becomes the merge's top-left cell, the one shown; others stay. */
	function snapToMerge(cell: GridPosition): GridPosition {
		const merge = activeMerges.covered.get(styleKey(cell.row, cell.col));
		return merge ? { row: merge.startRow, col: merge.startCol } : cell;
	}

	/**
	 * Where a key's move starts: from a merge, its far edge in the direction
	 * of travel, so one press leaves the merge, as in Excel.
	 */
	function moveStart(cell: GridPosition, event: Pick<KeyboardEvent, 'key' | 'shiftKey'>): GridPosition {
		const key = styleKey(cell.row, cell.col);
		const merge = activeMerges.anchors.get(key) ?? activeMerges.covered.get(key);
		if (!merge) return cell;
		const back = event.shiftKey;
		if (event.key === 'ArrowDown' || (event.key === 'Enter' && !back)) return { ...cell, row: merge.endRow };
		if (event.key === 'ArrowUp' || (event.key === 'Enter' && back)) return { ...cell, row: merge.startRow };
		if (event.key === 'ArrowRight' || (event.key === 'Tab' && !back)) return { ...cell, col: merge.endCol };
		if (event.key === 'ArrowLeft' || (event.key === 'Tab' && back)) return { ...cell, col: merge.startCol };
		return cell;
	}

	function moveTo(next: GridPosition, extend = false): void {
		if (!extend) extraRanges = [];
		// The active cell is always one that is shown, never one under a merge.
		const target = extend ? next : snapToMerge(next);
		selection = extend && selection ? extendSelection(selection, target) : cellSelection(target);
		scrollToCell(target);
	}

	function gridBounds() {
		return {
			rowCount: activeGrid.length,
			colCount: columnCount,
			pageRows: Math.max(1, Math.floor(bodyHeight / rowPx)),
			pageCols: Math.max(1, Math.floor((scrollEl?.clientWidth ?? 0) / (COLUMN_WIDTH * scale))),
			used: usedRange(activeGrid, Object.keys(formulas[activeSheetName] ?? {}))
		};
	}

	// Keys that extend the selection with Shift, as upstream's moveSelection(..., event.shiftKey).
	const EXTENDING_KEYS = new Set([
		'ArrowDown',
		'ArrowUp',
		'ArrowLeft',
		'ArrowRight',
		'Home',
		'End',
		'PageDown',
		'PageUp'
	]);

	/** Upstream react-xlsx grid keys: navigate, Shift to extend, type to edit, F2, Delete/Backspace. */
	function handleGridKeydown(event: KeyboardEvent): void {
		if (event.target !== gridEl || editing || status !== 'ready') return;
		if (activeGrid.length === 0 || columnCount === 0) return;
		const command = (event.ctrlKey || event.metaKey) && !event.altKey;
		const commandKey = command ? event.key.toLowerCase() : '';
		if (commandKey === 'a') {
			event.preventDefault();
			selectAll();
			return;
		}
		// Upstream's shortcuts: Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo.
		if (commandKey === 'z' || commandKey === 'y') {
			event.preventDefault();
			if (commandKey === 'z' && !event.shiftKey) undo();
			else redo();
			return;
		}
		if (event.key === 'Escape' && cutSource) {
			event.preventDefault();
			cutSource = null;
			return;
		}
		// The header controls stay out of the single Tab stop; these keys reach
		// them from the active cell (port additions): Alt+ArrowDown opens the
		// column menu, as spreadsheet filter menus do; Alt+Shift+ArrowLeft/Right
		// resize the column.
		const col = selected?.col ?? 0;
		if (event.altKey && !event.shiftKey && event.key === 'ArrowDown') {
			event.preventDefault();
			// A table column's menu is on its table's header cell (the active cell's table first).
			const row = selected?.row ?? 0;
			const tables = activeTables.filter(
				(table) => col >= table.range.startCol && col <= table.range.endCol && table.headerRowCount > 0
			);
			const table =
				tables.find((candidate) => row >= candidate.range.startRow && row <= candidate.range.endRow) ??
				tables[0];
			const owner = table
				? document.getElementById(cellId(table.range.startRow, col))
				: scrollEl?.querySelector(
						`.xlsx-header-row [role="columnheader"][aria-label="${columnIndexToLetter(col)}"]`
					);
			owner?.querySelector<HTMLButtonElement>('[aria-label="Column menu"]')?.click();
			return;
		}
		if (event.altKey && event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
			event.preventDefault();
			const width = keyboardColumnWidth(event.key, false, baseColumnWidth(activeSheetName, col));
			if (width !== null) setColumnWidth(col, width);
			return;
		}
		// With no active cell, keys act from A1, as upstream does.
		const current = selected ?? { row: 0, col: 0 };
		if (isPrintableKey(event)) {
			event.preventDefault();
			selection = cellSelection(current);
			startEdit(event.key);
			return;
		}
		if (event.key === 'F2') {
			event.preventDefault();
			selection = cellSelection(current);
			startEdit();
			return;
		}
		if (event.key === 'Delete' || event.key === 'Backspace') {
			event.preventDefault();
			selection ??= cellSelection(current);
			clearRanges(allRanges);
			return;
		}
		const extend = event.shiftKey && EXTENDING_KEYS.has(event.key) && selection !== null;
		const next = navigateGrid(
			event,
			extend && selection ? selection.focus : moveStart(current, event),
			gridBounds()
		);
		if (!next) return;
		event.preventDefault();
		moveTo(next, extend);
	}

	/** Keys inside the cell editor, as upstream: Enter commits, Escape cancels, arrows commit and move. */
	function handleEditKeydown(event: KeyboardEvent): void {
		if (event.key === 'Enter') {
			event.preventDefault();
			commitEdit();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			cancelEdit();
		} else if (event.key.startsWith('Arrow')) {
			event.preventDefault();
			const from = selected;
			commitEdit();
			const plain = { key: event.key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };
			const next = from && navigateGrid(plain, moveStart(from, plain), gridBounds());
			if (next) moveTo(next);
		} else {
			return;
		}
		focusGrid();
	}

	function commitEdit(): void {
		if (!editing || !selected) {
			editing = false;
			return;
		}
		const { row, col } = selected;
		editing = false;
		commitText(row, col, draft, draftInitial);
	}

	function cancelEdit(): void {
		editing = false;
	}

	/**
	 * Mounts the cell editor as an overlay in the virtual list's scrolling
	 * content, like upstream's editor overlay, so it stays mounted (and keeps
	 * focus) when its row scrolls out of the rendered window. Then focuses it
	 * with the caret at the end, as upstream does. Moving happens before focus,
	 * since moving a focused element blurs it.
	 */
	function mountEditor(input: HTMLInputElement): void {
		// A cell in the frozen rows is edited over them instead.
		const frozen = selected !== null && selected.row < frozenRows;
		(frozen ? frozenEl : scrollEl?.querySelector('[data-testid="virtual-spacer"]'))?.appendChild(input);
		input.focus();
		input.setSelectionRange(input.value.length, input.value.length);
	}

	/** Moves an overlay into the frozen rows, or into the scrolling rows so it scrolls with them. */
	function mountIn(pane: Pane) {
		return (overlay: HTMLElement) => {
			const target =
				pane === 'frozen' ? frozenEl : scrollEl?.querySelector('[data-testid="virtual-spacer"]');
			target?.appendChild(overlay);
			// Svelte cannot find a moved node inside a nested block to remove it, so remove it here.
			return () => overlay.remove();
		};
	}

	function commitFormulaBar(value: string): void {
		if (!selected) return;
		commitText(selected.row, selected.col, value, cellText(selected.row, selected.col));
	}

	/**
	 * Restyles every cell of every selected range, as upstream's
	 * setRangeStyle does; the mutator gets each cell's position and range for
	 * edge-dependent edits (borders).
	 */
	function updateSelectedStyle(
		mutator: (style: XlsxCellStyle, row: number, col: number, range: CellRange) => XlsxCellStyle,
		group?: string
	): void {
		if (allRanges.length === 0) return;
		const sheet = activeSheetName;
		applyWrites(
			sheet,
			cellsOf(allRanges).map(({ row, col, range }) => {
				const before = readCell(sheet, row, col);
				return { row, col, state: { ...before, style: mutator({ ...(before.style ?? {}) }, row, col, range) } };
			}),
			{ group }
		);
	}

	function setStyle(edit: XlsxCellStyle, group?: string): void {
		updateSelectedStyle((style) => ({ ...style, ...edit }), group);
	}

	// A color picker fires input while it is dragged and change when it
	// closes; the inputs in between undo as one step.
	let colorGesture = 0;

	function setColor(key: 'fill' | 'color', value: string): void {
		const ranges = allRanges.map(rangeToA1).join(',');
		setStyle({ [key]: value }, `${key}:${colorGesture}:${activeSheetName}!${ranges}`);
	}

	type FontToggle = 'bold' | 'italic' | 'underline' | 'strike';

	/** A toggle follows the active cell: turns it on for the range unless that cell has it. */
	function toggleFont(key: FontToggle): void {
		setStyle({ [key]: !selectedStyle[key] });
	}

	/** Borders as upstream's BorderMenu: one side, all, the outline of the range, or none. */
	function applyBorder(action: BorderAction): void {
		const edge = { style: 'thin', color: borderColor };
		updateSelectedStyle((style, row, col, range) => {
			const onEdge = {
				top: row === range.start.row,
				bottom: row === range.end.row,
				left: col === range.start.col,
				right: col === range.end.col
			};
			const border = { ...style.border };
			for (const side of ['top', 'right', 'bottom', 'left'] as const) {
				if (action === 'none') border[side] = null;
				else if (action === 'all' || (action === 'outside' ? onEdge[side] : action === side && onEdge[side])) {
					border[side] = edge;
				}
			}
			return { ...style, border };
		});
	}

	const selectionMerges = $derived(
		selectedRange
			? (merges[activeSheetName] ?? []).filter(
					(merge) =>
						merge.startRow <= selectedRange.end.row &&
						merge.endRow >= selectedRange.start.row &&
						merge.startCol <= selectedRange.end.col &&
						merge.endCol >= selectedRange.start.col
				)
			: []
	);
	// A sheet of an .xlsx package whose formats could not be read has unknown
	// merges: writing a merge would replace them all, so merging is off there.
	const mergesUnknown = $derived(
		workbookCache?.workbook.bookType === 'xlsx' &&
			activeSheetName in baseline.grids &&
			!formatting.sheets[activeSheetName]
	);
	const canMerge = $derived(
		!mergesUnknown && multiCell && extraRanges.length === 0 && selectionMerges.length === 0
	);
	const canMergeAcross = $derived(
		canMerge && selectedRange !== null && selectedRange.start.col !== selectedRange.end.col
	);

	/**
	 * Merges the selection, as upstream's MergeCellsMenu: Merge & Center also
	 * centers it, Merge Across makes one merge per row. Like Excel, only each
	 * merge's top-left value stays. One undo step.
	 */
	function mergeSelection(kind: 'center' | 'merge' | 'across'): void {
		const range = selectedRange;
		if (!range || !(kind === 'across' ? canMergeAcross : canMerge)) return;
		const sheet = activeSheetName;
		const added: XlsxMergeRange[] =
			kind === 'across'
				? Array.from({ length: range.end.row - range.start.row + 1 }, (_, offset) => ({
						startRow: range.start.row + offset,
						startCol: range.start.col,
						endRow: range.start.row + offset,
						endCol: range.end.col
					}))
				: [{ startRow: range.start.row, startCol: range.start.col, endRow: range.end.row, endCol: range.end.col }];
		const writes: CellWrite[] = [];
		for (const { row, col } of rangeCells(range)) {
			const before = readCell(sheet, row, col);
			const anchor = added.some((merge) => merge.startRow === row && merge.startCol === col);
			const cleared = anchor ? before : { ...before, value: null, formula: undefined, edited: true };
			const style = kind === 'center' ? { ...before.style, align: 'center' as const } : before.style;
			writes.push({ row, col, state: { ...cleared, style } });
		}
		applyWrites(sheet, writes, {
			workbook: { ...workbookState(), merges: { ...merges, [sheet]: [...(merges[sheet] ?? []), ...added] } }
		});
	}

	function unmergeSelection(): void {
		if (mergesUnknown || selectionMerges.length === 0) return;
		const sheet = activeSheetName;
		const kept = (merges[sheet] ?? []).filter((merge) => !selectionMerges.includes(merge));
		applyWrites(sheet, [], { workbook: { ...workbookState(), merges: { ...merges, [sheet]: kept } } });
	}

	function runMergeOption(value: string): void {
		if (value === 'unmerge') unmergeSelection();
		else if (value === 'center' || value === 'merge' || value === 'across') mergeSelection(value);
	}

	function selectSheet(index: number): void {
		if (editing) commitEdit();
		activeSheetIndex = index;
		selection = null;
		extraRanges = [];
	}

	/** Adds a blank sheet after the others and opens it, as upstream's addSheet. One undo step. */
	function addSheet(): void {
		if (readOnly || status !== 'ready') return;
		if (editing) commitEdit();
		// Sheet names are case-insensitive; removed sheets keep their grids, so skip theirs too.
		const taken = new Set([...sheetNames, ...Object.keys(grids)].map((name) => name.toLowerCase()));
		let n = sheetNames.length + 1;
		while (taken.has(`sheet${n}`)) n += 1;
		const name = `Sheet${n}`;
		grids = {
			...grids,
			[name]: Array.from({ length: NEW_SHEET_ROWS }, () => Array<CellValue>(NEW_SHEET_COLUMNS).fill(null))
		};
		applyWrites(name, [], {
			selectionAfter: null,
			workbook: { merges: { ...merges, [name]: [] }, sheetNames: [...sheetNames, name] }
		});
		activeSheetIndex = sheetNames.length - 1;
	}

	/** Removes the active sheet, as upstream's removeActiveSheet; the last sheet stays. One undo step. */
	function removeActiveSheet(): void {
		if (readOnly || sheetNames.length <= 1) return;
		if (editing) commitEdit();
		const name = activeSheetName;
		applyWrites(name, [], {
			selectionAfter: null,
			workbook: { ...workbookState(), sheetNames: sheetNames.filter((sheet) => sheet !== name) }
		});
	}

	function setColumnWidth(col: number, width: number): void {
		const sheet = activeSheetName;
		columnWidths = { ...columnWidths, [sheet]: { ...columnWidths[sheet], [col]: clampColumnWidth(width) } };
	}

	// Column resize drag: the column, its width and the pointer x when it started.
	let resizing: { col: number; width: number; x: number } | null = null;

	function startResize(event: PointerEvent, col: number): void {
		if (event.button > 0) return;
		event.preventDefault();
		event.stopPropagation();
		(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
		resizing = { col, width: baseColumnWidth(activeSheetName, col), x: event.clientX };
	}

	function moveResize(event: PointerEvent): void {
		if (!resizing) return;
		setColumnWidth(resizing.col, resizing.width + (event.clientX - resizing.x) / scale);
	}

	/** Arrow keys resize the focused column handle, as the viewer's. */
	function resizeKey(event: KeyboardEvent, col: number): void {
		const width = keyboardColumnWidth(event.key, event.shiftKey, baseColumnWidth(activeSheetName, col));
		if (width === null) return;
		event.preventDefault();
		setColumnWidth(col, width);
	}

	/**
	 * Header menu props, as upstream's XlsxTableHeaderMenuRenderProps: for an
	 * Excel table's header cell when `header` is given, else for a column's
	 * letter header.
	 */
	function headerMenuProps(
		col: number,
		header?: { table: XlsxTable; index: number }
	): XlsxEditorHeaderMenuProps {
		const table = header?.table;
		const sorted =
			sortState?.sheet === activeSheetName && sortState.col === col && sortState.table === table?.name;
		return {
			cell: { row: table?.range.startRow ?? 0, col },
			column: header
				? { name: table?.columns[header.index] ?? columnIndexToLetter(col), index: header.index }
				: { name: columnIndexToLetter(col), index: col },
			...(table ? { table } : {}),
			direction: sorted ? (sortState?.direction ?? null) : null,
			sortAscending: () => sortColumn(col, 'ascending', table),
			sortDescending: () => sortColumn(col, 'descending', table),
			triggerProps: {
				...(table ? { style: 'margin-left: auto' } : {}),
				disabled: readOnly,
				// Out of the Tab order: the grid is the one Tab stop (Alt+ArrowDown opens it).
				tabindex: -1,
				// The menu is not a header click: keep the selection.
				onpointerdown: (event) => event.stopPropagation(),
				// When the menu closes, focus goes back to the grid.
				onfocus: focusGrid
			}
		};
	}

	function stepZoom(direction: 1 | -1): void {
		const next =
			direction > 0
				? ZOOM_OPTIONS.find((option) => option > zoom)
				: ZOOM_OPTIONS.findLast((option) => option < zoom);
		if (next !== undefined) zoom = next;
	}

	/** Opens a workbook picked with Upload in place of the source, as upstream's upload menu. */
	async function handleUpload(input: HTMLInputElement): Promise<void> {
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		uploaded = { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name, from: data ?? src ?? null };
	}

	function sameValue(a: CellValue, b: CellValue): boolean {
		if (a instanceof XlsxCellError || b instanceof XlsxCellError) {
			return a instanceof XlsxCellError && b instanceof XlsxCellError && a.code === b.code;
		}
		return Object.is(a, b);
	}

	/**
	 * The cells of a sheet that differ from the file: edited values and
	 * formulas, formulas whose result changed, and toolbar styles.
	 */
	function sheetPatch(name: string): SheetPatch {
		const evaluate = evaluatorFor(name);
		const grid = grids[name] ?? [];
		const sheetFormulas = formulas[name] ?? {};
		const loadedGrid = baseline.grids[name] ?? [];
		const loadedFormulas = baseline.formulas[name] ?? {};
		const sheetStyles = styles[name] ?? {};
		const sheetBases = baseStyles[name] ?? {};
		const keys = new Set([
			...Object.keys(sheetBases),
			...(edited[name] ?? []),
			...Object.keys(sheetFormulas),
			...Object.keys(loadedFormulas),
			...Object.keys(sheetStyles)
		]);
		const cells: CellPatch[] = [];
		for (const key of keys) {
			const [row, col] = key.split(':').map(Number) as [number, number];
			const formula = sheetFormulas[key];
			// Formula cells are saved with the value the grid shows.
			const value = formula !== undefined ? evaluate(row, col) : (grid[row]?.[col] ?? null);
			const changed =
				formula !== loadedFormulas[key] || !sameValue(value, loadedGrid[row]?.[col] ?? null);
			const style = sheetStyles[key];
			const styled = style !== undefined && Object.keys(style).length > 0;
			const base = sheetBases[key];
			if (!changed && !styled && base === undefined) continue;
			cells.push({
				row,
				col,
				content: changed ? { value, formula } : undefined,
				style: styled ? style : undefined,
				base
			});
		}
		const sheetMerges = merges[name] ?? [];
		const mergesChanged =
			stableJson(sheetMerges) !== stableJson(formatting.sheets[name]?.merges ?? []);
		const resized = columnWidths[name];
		return {
			name,
			cells,
			formulas: sheetFormulas,
			merges: mergesChanged ? sheetMerges : undefined,
			columnWidths: resized && Object.keys(resized).length > 0 ? resized : undefined
		};
	}

	/** Every sheet in full, for the SheetJS writer (sources that are not .xlsx packages). */
	function editableSheets(): EditableSheet[] {
		return sheetNames.map((name) => {
			const evaluate = evaluatorFor(name);
			const sheetFormulas = formulas[name] ?? {};
			const grid = (grids[name] ?? []).map((row) => [...row]);
			for (const key of Object.keys(sheetFormulas)) {
				const [row, col] = key.split(':').map(Number) as [number, number];
				(grid[row] ??= [])[col] = evaluate(row, col);
			}
			// The widths the grid shows: the file's, then the user's.
			const widths = { ...formatting.sheets[name]?.columnWidths, ...columnWidths[name] };
			return {
				name,
				grid,
				formulas: sheetFormulas,
				merges: merges[name],
				columnWidths: Object.keys(widths).length > 0 ? widths : undefined
			};
		});
	}

	/**
	 * Writes the edits into the original package so the file keeps its
	 * formatting; SheetJS rewrites the workbook (values and formulas only)
	 * when the source is not an .xlsx package, e.g. .xls or .ods. A failed
	 * patch of an .xlsx source throws rather than dropping its styles.
	 */
	async function exportBytes(): Promise<Uint8Array> {
		const cache = workbookCache;
		// SheetJS sets bookType 'xlsx' for .xlsx and .xlsm packages only.
		if (cache && cache.workbook.bookType === 'xlsx') {
			return patchWorkbookBytes(cache.bytes, sheetNames.map(sheetPatch), { sheetNames });
		}
		return sheetsToXlsxBytes(editableSheets());
	}

	async function handleExport(): Promise<void> {
		if (exporting || status !== 'ready') return;
		exporting = true;
		exportError = '';
		try {
			const bytes = await exportBytes();
			const name = exportFileName(await isMacroEnabledWorkbook(bytes));
			const downloaded = downloadXlsxBytes(bytes, name);
			onExport?.(bytes, name);
			// Without onExport the download is the only result: say when it could not start.
			if (!downloaded && !onExport) exportError = 'Could not download the workbook in this browser.';
		} catch (failure) {
			exportError = failure instanceof Error ? failure.message : 'Could not export workbook.';
		} finally {
			exporting = false;
		}
	}

	// Client-only loading: $effect never runs on the server, and the engine
	// (with SheetJS inside it) is loaded through a dynamic import.
	$effect(() => {
		const sourceKey: unknown = activeUpload?.bytes ?? data ?? src ?? null;
		// Once its source changes the upload is gone for good, as XlsxViewer's.
		untrack(() => {
			if (uploaded !== null && activeUpload === null) uploaded = null;
		});
		// A new source is a new workbook: drop every per-workbook edit, style,
		// and selection, as upstream does by remounting with key={src}.
		sheetNames = [];
		activeSheetIndex = 0;
		grids = {};
		baseline = { grids: {}, formulas: {} };
		formulas = {};
		edited = {};
		styles = {};
		baseStyles = {};
		formatting = EMPTY_XLSX_FORMATTING;
		merges = {};
		columnWidths = {};
		sortState = null;
		extraRanges = [];
		history = emptyHistory();
		cutSource = null;
		selection = null;
		editing = false;
		bodyScroll = { sheet: '', top: 0 };
		errorMessage = '';
		if (sourceKey === null || sourceKey === undefined) {
			workbookCache = null;
			status = 'empty';
			return;
		}
		let cancelled = false;
		status = 'loading';
		errorMessage = '';
		(async () => {
			try {
				const engine: EngineModule = await import('../../engines/xlsx/index.js');
				if (cancelled) return;
				let cached = workbookCache?.key === sourceKey ? workbookCache : null;
				if (!cached) {
					// Keep the bytes: export writes the edits into this package.
					const bytes =
						typeof sourceKey === 'string'
							? await engine.fetchWorkbookBytes(sourceKey)
							: new Uint8Array(sourceKey as ArrayBuffer | Uint8Array);
					if (cancelled) return;
					const workbook = await engine.loadWorkbookFromBytes(bytes);
					if (cancelled) return;
					cached = { key: sourceKey, workbook, bytes };
					workbookCache = cached;
				}
				const names = engine.listSheetNames(cached.workbook);
				if (cancelled) return;
				sheetNames = names;
				activeSheetIndex = 0;
				selection = null;
				editing = false;
				status = 'ready';
				loadId += 1;
			} catch (failure) {
				if (cancelled) return;
				sheetNames = [];
				grids = {};
				errorMessage =
					failure instanceof Error ? failure.message : 'Could not load workbook.';
				status = 'error';
			}
		})();
		return () => {
			cancelled = true;
		};
	});

	// Convert every sheet to an editable grid once the workbook loads. All
	// sheets load up front so export always writes the whole workbook.
	$effect(() => {
		const cached = workbookCache;
		void loadId;
		// The file's sheets; sheets added or removed later keep their grids.
		const names = untrack(() => sheetNames);
		if (!cached || names.length === 0) return;
		let cancelled = false;
		loadingSheet = true;
		(async () => {
			try {
				const engine: EngineModule = await import('../../engines/xlsx/index.js');
				// The file's formats, number formats included; empty for non-.xlsx sources.
				const [fileFormatting, XLSX] = await Promise.all([
					engine.readWorkbookFormatting(cached.bytes),
					import('xlsx')
				]);
				const next: Record<string, CellValue[][]> = {};
				const nextFormulas: typeof formulas = {};
				for (const name of names) {
					// A1-anchored with blank rows kept, so addresses match the file.
					// Only real formula cells (cell.f) become formulas.
					const sheet = await engine.sheetToGrid(cached.workbook, name);
					next[name] = sheet.values.map((row) => row.map(normalizeCell));
					nextFormulas[name] = sheet.formulas;
				}
				if (cancelled) return;
				formatting = fileFormatting;
				ssf = XLSX.SSF as NumberFormatter;
				merges = Object.fromEntries(
					names.map((name) => [name, fileFormatting.sheets[name]?.merges ?? []])
				);
				formulas = nextFormulas;
				grids = next;
				baseline = { grids: next, formulas: nextFormulas };
				touch();
			} catch (failure) {
				if (cancelled) return;
				grids = {};
				errorMessage =
					failure instanceof Error ? failure.message : 'Could not load sheets.';
				status = 'error';
			} finally {
				if (!cancelled) loadingSheet = false;
			}
		})();
		return () => {
			cancelled = true;
		};
	});
</script>

<!-- A drag ends wherever the button is released. -->
<svelte:window onpointerup={endDrag} onpointercancel={endDrag} onpointermove={handleDragMove} />

<div
	class={['xlsx-editor', isDark ? 'dark' : '', classProp, className].filter(Boolean).join(' ')}
	data-dark={String(isDark)}
	data-testid="xlsx-editor"
>
	{#if showToolbar}
		<div class="xlsx-toolbar">
			<span class="xlsx-name" data-testid="workbook-name">{displayName}</span>
			{#if status === 'ready' && !loadingSheet}
				<span class="xlsx-count" data-testid="row-count">{rowCountLabel}</span>
			{/if}
			<button
				type="button"
				class="xlsx-export"
				data-testid="export-button"
				disabled={exporting || status !== 'ready' || loadingSheet}
				onclick={() => void handleExport()}
			>
				{exporting ? 'Exporting…' : 'Export .xlsx'}
			</button>
			<!-- Upstream's workbook actions menu offers Download (Export) and Upload. -->
			<button
				type="button"
				class="xlsx-export"
				aria-label="Upload workbook"
				onclick={() => (onUploadClick ? onUploadClick() : uploadInput?.click())}
			>
				Upload
			</button>
			<input
				type="file"
				hidden
				accept={UPLOAD_ACCEPT}
				aria-label="Upload workbook file"
				bind:this={uploadInput}
				onchange={(event) => void handleUpload(event.currentTarget)}
			/>
			{#if showNightRenderToggle}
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
			{/if}
		</div>
		{#if exportError}
			<div class="xlsx-export-error" role="alert">{exportError}</div>
		{/if}
		{#if status === 'ready' && readOnly}
			<div class="xlsx-readonly" role="status" aria-label="Read-only">
				<strong>File too large for editing</strong>
				This workbook is over the editor's 5 MB limit, so it opens read-only. Export it, or upload a
				smaller file to make changes.
			</div>
		{/if}
		{#if status === 'ready'}
			<div class="xlsx-editbar">
				<!-- Disabled as a whole in read-only mode; zoom stays available. -->
				<fieldset class="xlsx-fieldset" disabled={readOnly}>
				<!-- Upstream puts Undo and Redo first in the formatting toolbar. -->
				<div class="xlsx-styles" role="group" aria-label="Edit history">
					<button
						type="button"
						aria-label="Undo"
						title="Undo (Ctrl/Cmd+Z)"
						disabled={history.undo.length === 0}
						onclick={undo}
					>
						↶
					</button>
					<button
						type="button"
						aria-label="Redo"
						title="Redo (Ctrl/Cmd+Shift+Z)"
						disabled={history.redo.length === 0}
						onclick={redo}
					>
						↷
					</button>
				</div>
				<div class="xlsx-styles" role="group" aria-label="Font">
					<select
						aria-label="Font family"
						disabled={!selected}
						value={selectedStyle.fontName ?? 'Arial'}
						onchange={(event) => setStyle({ fontName: event.currentTarget.value })}
					>
						{#each FONT_FAMILIES.includes(selectedStyle.fontName ?? 'Arial') ? FONT_FAMILIES : [selectedStyle.fontName ?? 'Arial', ...FONT_FAMILIES] as family (family)}
							<option value={family} style={`font-family: ${family}`}>{family}</option>
						{/each}
					</select>
					<select
						aria-label="Font size"
						disabled={!selected}
						value={String(selectedStyle.fontSize ?? 11)}
						onchange={(event) => setStyle({ fontSize: Number(event.currentTarget.value) })}
					>
						{#each FONT_SIZES.includes(selectedStyle.fontSize ?? 11) ? FONT_SIZES : [selectedStyle.fontSize ?? 11, ...FONT_SIZES] as size (size)}
							<option value={String(size)}>{size} pt</option>
						{/each}
					</select>
				</div>
				<div class="xlsx-styles" role="group" aria-label="Font style">
					{#each [['bold', 'Bold', 'B'], ['italic', 'Italic', 'I'], ['underline', 'Underline', 'U'], ['strike', 'Strikethrough', 'S']] as const as [key, label, glyph] (key)}
						<button
							type="button"
							class={`xlsx-glyph-${key}`}
							aria-pressed={Boolean(selectedStyle[key])}
							aria-label={label}
							title={label}
							disabled={!selected}
							onclick={() => toggleFont(key)}
						>
							{glyph}
						</button>
					{/each}
				</div>
				<div class="xlsx-styles" role="group" aria-label="Colors">
					<input
						type="color"
						data-testid="text-color"
						aria-label="Text color"
						title="Text color"
						value={selectedStyle.color ?? '#111827'}
						disabled={!selected}
						oninput={(event) => setColor('color', event.currentTarget.value)}
						onchange={() => (colorGesture += 1)}
					/>
					<input
						type="color"
						data-testid="fill-color"
						aria-label="Fill color"
						title="Fill color"
						value={selectedStyle.fill ?? '#ffffff'}
						disabled={!selected}
						oninput={(event) => setColor('fill', event.currentTarget.value)}
						onchange={() => (colorGesture += 1)}
					/>
					<button
						type="button"
						aria-label="No fill"
						title="No fill"
						disabled={!selected || !selectedStyle.fill}
						onclick={() => setStyle({ fill: null })}
					>
						∅
					</button>
				</div>
				<div class="xlsx-styles" role="group" aria-label="Alignment">
					{#each [['left', 'Align left', '⟨'], ['center', 'Align center', '≣'], ['right', 'Align right', '⟩']] as const as [align, label, glyph] (align)}
						<button
							type="button"
							aria-pressed={selectedStyle.horizontal === align}
							aria-label={label}
							title={label}
							disabled={!selected}
							onclick={() => setStyle({ align })}
						>
							{glyph}
						</button>
					{/each}
					{#each [['top', 'Align top', '⤒'], ['center', 'Align middle', '↕'], ['bottom', 'Align bottom', '⤓']] as const as [vertical, label, glyph] (vertical)}
						<button
							type="button"
							aria-pressed={selected !== null && (selectedStyle.vertical ?? 'bottom') === vertical}
							aria-label={label}
							title={label}
							disabled={!selected}
							onclick={() => setStyle({ vertical })}
						>
							{glyph}
						</button>
					{/each}
					<button
						type="button"
						aria-pressed={Boolean(selectedStyle.wrap)}
						aria-label="Wrap text"
						title="Wrap text"
						disabled={!selected}
						onclick={() => setStyle({ wrap: !selectedStyle.wrap })}
					>
						↵
					</button>
					<!-- Upstream's ellipsis "More alignment" menu, as an action select: the choice applies, then it resets. -->
					<select
						aria-label="More alignment"
						title="More alignment"
						disabled={!selected}
						value=""
						onchange={(event) => {
							const action = MORE_ALIGNMENT.find((option) => option.value === event.currentTarget.value);
							event.currentTarget.value = '';
							if (action) setStyle(action.edit);
						}}
					>
						<option value="" disabled>…</option>
						{#each MORE_ALIGNMENT as option (option.value)}
							<option value={option.value}>{option.label}</option>
						{/each}
					</select>
				</div>
				<div class="xlsx-styles" role="group" aria-label="Number format and borders">
					<select
						aria-label="Number format"
						disabled={!selected}
						value={selectedNumberFormat}
						onchange={(event) => {
							const value = event.currentTarget.value;
							setStyle({ numberFormat: NUMBER_FORMATS.find((option) => option.value === value)?.code ?? value });
						}}
					>
						{#each NUMBER_FORMATS as option (option.value)}
							<option value={option.value}>{option.label}</option>
						{/each}
						{#if !NUMBER_FORMATS.some((option) => option.value === selectedNumberFormat)}
							<option value={selectedNumberFormat}>{selectedNumberFormat}</option>
						{/if}
					</select>
					<!-- An action menu: the choice applies, then the menu resets. -->
					<select
						aria-label="Cell borders"
						disabled={!selected}
						value=""
						onchange={(event) => {
							const action = event.currentTarget.value as BorderAction;
							event.currentTarget.value = '';
							if (action) applyBorder(action);
						}}
					>
						<option value="" disabled>Borders</option>
						{#each BORDER_ACTIONS as option (option.value)}
							<option value={option.value}>{option.label}</option>
						{/each}
					</select>
					<input
						type="color"
						aria-label="Border color"
						title="Border color"
						bind:value={borderColor}
						disabled={!selected}
					/>
				</div>
				<div class="xlsx-styles" role="group" aria-label="Merge cells">
					<button
						type="button"
						aria-pressed={selectionMerges.length > 0}
						disabled={!canMerge}
						title={mergesUnknown ? "This sheet's merges could not be read from the file" : undefined}
						onclick={() => mergeSelection('center')}
					>
						Merge & Center
					</button>
					<select
						aria-label="Merge cells options"
						disabled={!selected}
						value=""
						onchange={(event) => {
							const value = event.currentTarget.value;
							event.currentTarget.value = '';
							runMergeOption(value);
						}}
					>
						<option value="" disabled>Merge</option>
						<option value="center" disabled={!canMerge}>Merge & Center</option>
						<option value="across" disabled={!canMergeAcross}>Merge Across</option>
						<option value="merge" disabled={!canMerge}>Merge Cells</option>
						<option value="unmerge" disabled={mergesUnknown || selectionMerges.length === 0}>
							Unmerge Cells
						</option>
					</select>
				</div>
				<div class="xlsx-styles" role="group" aria-label="Sheets">
					<button type="button" aria-label="Add sheet" title="Add sheet" onclick={addSheet}>+</button>
					<button
						type="button"
						aria-label="Remove active sheet"
						title="Remove active sheet"
						disabled={sheetNames.length <= 1}
						onclick={removeActiveSheet}
					>
						−
					</button>
					<select
						aria-label="Active sheet"
						value={String(activeSheetIndex)}
						onchange={(event) => selectSheet(Number(event.currentTarget.value))}
					>
						{#each sheetNames as name, index (name)}
							<option value={String(index)}>{name}</option>
						{/each}
					</select>
				</div>
				</fieldset>
				<div class="xlsx-styles" role="group" aria-label="Zoom">
					<button
						type="button"
						aria-label="Zoom out"
						title="Zoom out"
						disabled={zoom <= (ZOOM_OPTIONS[0] as number)}
						onclick={() => stepZoom(-1)}
					>
						−
					</button>
					<select
						aria-label="Zoom level"
						value={String(zoom)}
						onchange={(event) => (zoom = Number(event.currentTarget.value))}
					>
						{#each ZOOM_OPTIONS as option (option)}
							<option value={String(option)}>{option}%</option>
						{/each}
					</select>
					<button
						type="button"
						aria-label="Zoom in"
						title="Zoom in"
						disabled={zoom >= (ZOOM_OPTIONS.at(-1) as number)}
						onclick={() => stepZoom(1)}
					>
						+
					</button>
				</div>
			</div>
			<div class="xlsx-formula-row">
				<span class="xlsx-address" data-testid="active-cell-address">{selectedAddress}</span>
				<span class="xlsx-fx" aria-hidden="true">fx</span>
				<input
					class="xlsx-formula"
					data-testid="formula-bar"
					aria-label="Formula bar"
					placeholder="Select a cell, then enter a value or formula"
					value={selectedRawText}
					disabled={!selected}
					onchange={(event) => commitFormulaBar(event.currentTarget.value)}
					onkeydown={(event) => {
						if (event.key === 'Enter') event.currentTarget.blur();
					}}
				/>
			</div>
		{/if}
	{/if}

	{#if status === 'loading'}
		<div class="xlsx-state" role="status">Loading workbook…</div>
	{:else if status === 'error'}
		<div class="xlsx-state xlsx-error" role="alert">{errorMessage}</div>
	{:else if status === 'empty'}
		<div class="xlsx-state">
			<p class="xlsx-state-title">No workbook to edit</p>
			<p class="xlsx-state-hint">Pass a workbook URL with src or bytes with data.</p>
		</div>
	{:else if loadingSheet}
		<div class="xlsx-state" role="status">Loading sheets…</div>
	{:else if activeGrid.length === 0}
		<div class="xlsx-state">
			<p class="xlsx-state-title">This sheet is empty.</p>
		</div>
	{:else}
		<!-- One cell; `lift` rows above its slot when a merge is drawn from a lower row. -->
		{#snippet gridCell(row: number, col: number, lift: number)}
			{@const isSelected = selected !== null && selected.row === row && selected.col === col}
			{@const inRange = allRanges.some((range) => rangeContains(range, row, col))}
			{@const isEditing = isSelected && editing}
			{@const header = tableHeaders.get(styleKey(row, col))}
			<!-- Keyboard use goes through the grid, the single Tab stop, which
				points at the active cell with aria-activedescendant. -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
			<div
				role="gridcell"
				id={cellId(row, col)}
				class="xlsx-cell"
				class:frozen-col={col < frozenCols}
				class:selected={isSelected}
				class:in-range={inRange && (multiCell || extraRanges.length > 0) && !isSelected}
				class:merged={activeMerges.anchors.has(styleKey(row, col))}
				data-testid="editor-cell"
				data-row={row}
				data-col={col}
				aria-selected={inRange}
				style={cellCss(row, col) + (lift ? `; margin-top: ${-lift * rowPx}px` : '')}
				onpointerdown={(event) => handleCellPointerDown(event, row, col)}
				onpointerenter={(event) => handleCellPointerEnter(event, row, col)}
				onclick={(event) => {
					// Ignore events bubbling up from the edit input, and Ctrl/Cmd+clicks,
					// whose pointerdown already added the range.
					if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey) return;
					if (event.shiftKey && selection) extendToCell(row, col);
					else selectCell(row, col);
					focusGrid();
				}}
				ondblclick={(event) => {
					if (event.target !== event.currentTarget) return;
					selectCell(row, col);
					startEdit();
				}}
			>
				{#if !isEditing}
					{displayAt(row, col)}
					{#if header && renderTableHeaderMenu}
						{@render renderTableHeaderMenu(headerMenuProps(col, header))}
					{:else if header}
						<WorkbookTableHeaderMenu {...headerMenuProps(col, header)} />
					{/if}
				{/if}
			</div>
		{/snippet}
		<!-- One grid row; the frozen rows and the scrolling rows both render it. -->
		{#snippet gridRow(index: number)}
			<div
				role="row"
				class="xlsx-row"
				data-row-index={index}
				style={`grid-template-columns: ${gridTemplate}; height: ${index < frozenRows ? `${rowPx}px` : '100%'};`}
			>
				<!-- svelte-ignore a11y_interactive_supports_focus -->
				<div
					role="rowheader"
					class="xlsx-rownum frozen-col"
					class:in-range={selectedRange !== null &&
						index >= selectedRange.start.row &&
						index <= selectedRange.end.row}
					onpointerdown={(event) => handleHeaderPointerDown(event, 'row', index)}
					onpointerenter={(event) => handleHeaderPointerEnter(event, 'row', index)}
				>
					{index + 1}
				</div>
				{#each columnLetters as _letter, col (col)}
					{@const cover = activeMerges.covered.get(styleKey(index, col))}
					{#if cover}
						<!-- Under a merge from a row above: a blank slot the merge draws over. -->
						{#if cover.startRow < index && col === cover.startCol}
							{#if index === firstBodyRow && cover.startRow >= frozenRows}
								<!-- The merge's first row is out of the window: draw it from here, lifted up to its row. -->
								{@render gridCell(cover.startRow, cover.startCol, index - cover.startRow)}
							{:else}
								<div
									class="xlsx-covered"
									aria-hidden="true"
									style={`grid-column: span ${cover.endCol - cover.startCol + 1}`}
								></div>
							{/if}
						{/if}
					{:else}
						{@render gridCell(index, col, 0)}
					{/if}
				{/each}
			</div>
		{/snippet}
		<div
			class="xlsx-scroll"
			bind:this={scrollEl}
			onscroll={(event) => (scrollLeft = event.currentTarget.scrollLeft)}
		>
			<div
				class="xlsx-grid"
				role="grid"
				tabindex="0"
				aria-label={activeSheetName}
				aria-multiselectable="true"
				aria-readonly={readOnly}
				aria-activedescendant={selected ? cellId(selected.row, selected.col) : undefined}
				style={`min-width: ${gridMinWidth}px; font-size: ${13 * scale}px; --xlsx-frozen-shift: ${scrollLeft}px;`}
				bind:this={gridEl}
				onkeydown={handleGridKeydown}
				oncopy={(event) => handleCopy(event, false)}
				oncut={(event) => handleCopy(event, true)}
				onpaste={handlePaste}
				onscrollcapture={(event) => {
					const target = event.target;
					if (target instanceof HTMLElement && target.dataset.testid === 'virtual-viewport') {
						bodyScroll = { sheet: activeSheetName, top: target.scrollTop };
					}
				}}
			>
				<!-- Header pointer selection mirrors the keyboard: Ctrl/Cmd+A and Shift+arrows. -->
				<div role="row" class="xlsx-header-row" style={`grid-template-columns: ${gridTemplate};`}>
					<!-- svelte-ignore a11y_interactive_supports_focus -->
					<div
						role="columnheader"
						class="xlsx-rownum xlsx-corner frozen-col"
						aria-label="Row numbers"
						title="Select all"
						onpointerdown={(event) => {
							if (event.button > 0) return;
							event.preventDefault();
							selectAll();
							focusGrid();
						}}
					></div>
					{#each columnLetters as letter, col (letter)}
						<!-- svelte-ignore a11y_interactive_supports_focus -->
						<div
							role="columnheader"
							aria-label={letter}
							class="xlsx-header-cell"
							class:frozen-col={col < frozenCols}
							class:in-range={selectedRange !== null &&
								col >= selectedRange.start.col &&
								col <= selectedRange.end.col}
							onpointerdown={(event) => handleHeaderPointerDown(event, 'column', col)}
							onpointerenter={(event) => handleHeaderPointerEnter(event, 'column', col)}
						>
							<span class="xlsx-header-label">{letter}</span>
							{#if inTable(col)}
								<!-- The column's table carries the menu on its header cell. -->
							{:else if renderTableHeaderMenu}
								{@render renderTableHeaderMenu(headerMenuProps(col))}
							{:else}
								<WorkbookTableHeaderMenu {...headerMenuProps(col)} />
							{/if}
							<!-- Drag to resize, or Alt+Shift+arrows from the grid; allowed read-only too, as upstream. -->
							<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (A focusable separator is the ARIA splitter widget: arrow keys resize the column.) -->
							<div
								role="separator"
								class="xlsx-col-resize"
								tabindex="-1"
								aria-orientation="vertical"
								aria-label={`Resize column ${letter}`}
								aria-valuenow={Math.round(baseColumnWidth(activeSheetName, col))}
								aria-valuemin={MIN_COLUMN_WIDTH}
								aria-valuemax={MAX_COLUMN_WIDTH}
								onpointerdown={(event) => startResize(event, col)}
								onpointermove={moveResize}
								onpointerup={() => (resizing = null)}
								onlostpointercapture={() => (resizing = null)}
								onkeydown={(event) => resizeKey(event, col)}
							></div>
						</div>
					{/each}
				</div>
				{#key activeSheetName}
					{#if frozenRows > 0}
						<div class="xlsx-frozen-rows" data-testid="frozen-rows" bind:this={frozenEl}>
							{#each { length: frozenRows }, index (index)}
								{@render gridRow(index)}
							{/each}
						</div>
					{/if}
					<VirtualList tabindex={null} items={bodyRows} itemHeight={rowPx} height={bodyHeight} {overscan}>
						{#snippet children(_row, offset)}
							{@render gridRow(offset + frozenRows)}
						{/snippet}
					</VirtualList>
					{#each extraRanges as range (range)}
						{#each rangeParts(range) as part (part.pane)}
							<div
								class="xlsx-selection-outline"
								aria-hidden="true"
								style={part.style}
								{@attach mountIn(part.pane)}
							></div>
						{/each}
					{/each}
					{#if selectedRange && (multiCell || extraRanges.length > 0)}
						{#each rangeParts(selectedRange) as part (part.pane)}
							<div
								class="xlsx-selection-outline"
								data-testid="selection-outline"
								data-range={rangeToA1(selectedRange)}
								aria-hidden="true"
								style={part.style}
								{@attach mountIn(part.pane)}
							></div>
						{/each}
					{/if}
					{#if fillDrag && rangeToA1(fillDrag.target) !== rangeToA1(fillDrag.source)}
						{@const target = fillDrag.target}
						{#each rangeParts(target) as part (part.pane)}
							<div
								class="xlsx-cut-outline"
								data-testid="fill-outline"
								data-range={rangeToA1(target)}
								aria-hidden="true"
								style={part.style}
								{@attach mountIn(part.pane)}
							></div>
						{/each}
					{/if}
					{#if selectedRange && extraRanges.length === 0 && !editing && !readOnly}
						{@const pane = selectedRange.end.row < frozenRows ? 'frozen' : 'rows'}
						{@const bottom = selectedRange.end.row + 1 - (pane === 'rows' ? frozenRows : 0)}
						<!-- The fill handle: drag it to repeat the selection, as upstream. -->
						<div
							class="xlsx-fill-handle"
							data-testid="fill-handle"
							aria-hidden="true"
							style={`top: ${bottom * rowPx - 4}px; left: ${(colLefts[selectedRange.end.col + 1] ?? 0) - 4}px;`}
							onpointerdown={startFill}
							{@attach mountIn(pane)}
						></div>
					{/if}
					{#if cutSource && cutSource.sheet === activeSheetName}
						{@const cut = cutSource.range}
						{#each rangeParts(cut) as part (part.pane)}
							<div
								class="xlsx-cut-outline"
								data-testid="cut-outline"
								data-range={rangeToA1(cut)}
								aria-hidden="true"
								style={part.style}
								{@attach mountIn(part.pane)}
							></div>
						{/each}
					{/if}
				{/key}
				{#if editing && selected}
					<input
						class="xlsx-cell-input"
						data-testid="cell-input"
						aria-label={`Edit ${columnIndexToLetter(selected.col)}${selected.row + 1}`}
						style={`top: ${(selected.row < frozenRows ? selected.row : selected.row - frozenRows) * rowPx}px; left: ${colLefts[selected.col] ?? 0}px; width: ${colWidths[selected.col] ?? 0}px; height: ${rowPx}px;`}
						value={draft}
						{@attach mountEditor}
						oninput={(event) => {
							draft = event.currentTarget.value;
						}}
						onkeydown={handleEditKeydown}
						onblur={() => commitEdit()}
					/>
				{/if}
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
	.xlsx-editor {
		--xlsx-bg: #ffffff;
		--xlsx-fg: #171717;
		--xlsx-muted: #525252;
		--xlsx-border: #e5e5e5;
		--xlsx-header-bg: #fafafa;
		--xlsx-row-alt: #fafafa;
		--xlsx-tab-active: #171717;
		--xlsx-selected: #dbeafe;
		--xlsx-selected-border: #2563eb;
		--xlsx-range: #eff6ff;
		display: flex;
		flex-direction: column;
		width: 100%;
		overflow: hidden;
		background: var(--xlsx-bg);
		color: var(--xlsx-fg);
		border: 1px solid var(--xlsx-border);
		border-radius: 0.75rem;
		font-family:
			system-ui,
			-apple-system,
			'Segoe UI',
			sans-serif;
		font-size: 13px;
	}

	.xlsx-editor.dark {
		--xlsx-bg: #0a0a0a;
		--xlsx-fg: #e5e5e5;
		--xlsx-muted: #a3a3a3;
		--xlsx-border: #262626;
		--xlsx-header-bg: #171717;
		--xlsx-row-alt: #111111;
		--xlsx-tab-active: #ffffff;
		--xlsx-selected: #1e3a8a;
		--xlsx-selected-border: #60a5fa;
		--xlsx-range: #172554;
	}

	.xlsx-toolbar {
		display: flex;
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

	.xlsx-export,
	.xlsx-theme-toggle {
		flex: none;
		padding: 0.375rem 0.625rem;
		border: 1px solid var(--xlsx-border);
		border-radius: 0.375rem;
		background: transparent;
		color: var(--xlsx-fg);
		font: inherit;
		cursor: pointer;
	}

	.xlsx-export {
		margin-left: auto;
		font-weight: 600;
	}

	.xlsx-count + .xlsx-export {
		margin-left: 0;
	}

	.xlsx-export:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.xlsx-export-error {
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--xlsx-border);
		color: #b91c1c;
	}

	.dark .xlsx-export-error {
		color: #f87171;
	}

	.xlsx-editbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--xlsx-border);
	}

	.xlsx-address {
		flex: none;
		min-width: 3rem;
		text-align: center;
		font-variant-numeric: tabular-nums;
		font-weight: 600;
		color: var(--xlsx-muted);
	}

	.xlsx-formula {
		flex: 1;
		min-width: 0;
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--xlsx-border);
		border-radius: 0.375rem;
		background: transparent;
		color: var(--xlsx-fg);
		font: inherit;
	}

	.xlsx-styles {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.25rem;
	}

	.xlsx-styles button {
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--xlsx-border);
		border-radius: 0.375rem;
		background: transparent;
		color: var(--xlsx-fg);
		font: inherit;
		cursor: pointer;
	}

	.xlsx-styles button[aria-pressed='true'] {
		background: var(--xlsx-header-bg);
		border-color: var(--xlsx-selected-border);
		font-weight: 700;
	}

	.xlsx-styles button:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.xlsx-styles input[type='color'] {
		width: 2rem;
		height: 1.75rem;
		padding: 0;
		border: 1px solid var(--xlsx-border);
		border-radius: 0.375rem;
		background: transparent;
		cursor: pointer;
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

	.xlsx-scroll {
		overflow-x: auto;
	}

	.xlsx-header-row,
	.xlsx-row {
		display: grid;
	}

	.xlsx-header-row {
		/* Above the frozen rows and columns, so column menus drop over them. */
		position: relative;
		z-index: 4;
		background: var(--xlsx-header-bg);
		border-bottom: 1px solid var(--xlsx-border);
		font-weight: 600;
	}

	.xlsx-header-row > div {
		padding: 0.375rem 0.5rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.xlsx-row {
		border-bottom: 1px solid var(--xlsx-border);
		align-items: stretch;
	}

	.xlsx-rownum {
		padding: 0 0.5rem;
		display: flex;
		align-items: center;
		color: var(--xlsx-muted);
		font-weight: 400;
	}

	.xlsx-cell {
		padding: 0 0.5rem;
		display: flex;
		align-items: center;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		cursor: cell;
		outline-offset: -2px;
	}

	/* A merge taller than its row draws over the rows below it. */
	.xlsx-cell.merged {
		position: relative;
		z-index: 1;
		background: var(--xlsx-bg);
	}

	.xlsx-glyph-bold {
		font-weight: 700;
	}

	.xlsx-glyph-italic {
		font-style: italic;
	}

	.xlsx-glyph-underline {
		text-decoration: underline;
	}

	.xlsx-glyph-strike {
		text-decoration: line-through;
	}

	.xlsx-styles select {
		max-width: 9rem;
		padding: 0.3125rem 0.375rem;
		border: 1px solid var(--xlsx-border);
		border-radius: 0.375rem;
		background: var(--xlsx-bg);
		color: var(--xlsx-fg);
		font: inherit;
	}

	.xlsx-formula-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.375rem 0.75rem;
		border-bottom: 1px solid var(--xlsx-border);
	}

	.xlsx-fx {
		flex: none;
		color: var(--xlsx-muted);
		font-style: italic;
		font-weight: 600;
		font-size: 11px;
	}

	/* Frozen columns and row numbers shift back by the horizontal scroll, so they stay in view. */
	.frozen-col {
		position: relative;
		z-index: 2;
		transform: translateX(var(--xlsx-frozen-shift, 0));
		background: var(--xlsx-bg);
	}

	.xlsx-header-row > .frozen-col {
		background: var(--xlsx-header-bg);
	}

	.xlsx-frozen-rows {
		position: relative;
		z-index: 3;
		border-bottom: 2px solid var(--xlsx-border);
	}

	.xlsx-header-row > .xlsx-header-cell {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem;
		/* The column menu drops out of the header. */
		overflow: visible;
	}

	.xlsx-header-label {
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.xlsx-fill-handle {
		position: absolute;
		z-index: 2;
		width: 8px;
		height: 8px;
		box-sizing: border-box;
		border: 1px solid var(--xlsx-bg);
		background: var(--xlsx-selected-border);
		cursor: crosshair;
		touch-action: none;
	}

	.xlsx-col-resize {
		position: absolute;
		top: 0;
		right: -3px;
		bottom: 0;
		z-index: 1;
		width: 6px;
		cursor: col-resize;
		touch-action: none;
	}

	.xlsx-col-resize:hover,
	.xlsx-col-resize:focus-visible {
		outline: none;
		background: var(--xlsx-selected-border);
	}

	.xlsx-fieldset {
		display: contents;
	}

	.xlsx-readonly {
		padding: 0.5rem 0.75rem;
		border-bottom: 1px solid var(--xlsx-border);
		background: var(--xlsx-header-bg);
		color: var(--xlsx-muted);
		font-size: 12px;
	}

	.xlsx-readonly strong {
		margin-right: 0.375rem;
		color: var(--xlsx-fg);
	}

	.xlsx-cell.selected {
		background: var(--xlsx-selected);
		outline: 2px solid var(--xlsx-selected-border);
	}

	.xlsx-cell.in-range {
		background: var(--xlsx-range);
	}

	.xlsx-header-cell,
	.xlsx-row > .xlsx-rownum,
	.xlsx-corner {
		cursor: default;
	}

	.xlsx-header-cell.in-range,
	.xlsx-rownum.in-range {
		background: var(--xlsx-range);
		color: var(--xlsx-fg);
	}

	.xlsx-selection-outline {
		position: absolute;
		z-index: 1;
		box-sizing: border-box;
		border: 2px solid var(--xlsx-selected-border);
		pointer-events: none;
	}

	.xlsx-cut-outline {
		position: absolute;
		z-index: 1;
		box-sizing: border-box;
		border: 2px dashed var(--xlsx-selected-border);
		pointer-events: none;
	}

	.xlsx-grid {
		/* Dragging selects cells, not text. */
		user-select: none;
	}

	.xlsx-grid:focus {
		outline: none;
	}

	.xlsx-grid:focus-visible {
		box-shadow: inset 0 0 0 2px var(--xlsx-selected-border);
	}

	.xlsx-cell-input {
		position: absolute;
		z-index: 2;
		box-sizing: border-box;
		margin: 0;
		padding: 0.125rem 0.5rem;
		border: 1px solid var(--xlsx-selected-border);
		border-radius: 0.25rem;
		background: var(--xlsx-bg);
		color: var(--xlsx-fg);
		font: inherit;
		user-select: text;
	}
</style>
