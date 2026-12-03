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
	  packages (e.g. .xls) are rewritten by SheetJS with values and formulas.
	- Styling is limited to bold, horizontal alignment, and fill; export writes
	  them as new cell formats cloned from each cell's own. The grid does not
	  show the file's own formatting.
	- Added props: data, showToolbar, rowHeight, height, overscan, onCellChange,
	  onExport, plus an Export .xlsx button.
	- The dark-mode control is a toolbar switch, not a workbook actions menu
	  item; it only calls onIsDarkChange.
	- Not ported: italic/underline/strikethrough, font family and size, text
	  color, borders, number formats, merge cells, wrap text, vertical
	  alignment, add/remove sheet, cell formatting from the file,
	  frozen panes, column resize, zoom, upload menu, and the read-only mode for
	  files over 5 MB.
	- Keyboard follows upstream react-xlsx: the grid is one Tab stop; arrows,
	  Ctrl/Cmd+arrows, Home/End, PageUp/PageDown, Tab/Shift+Tab, and
	  Enter/Shift+Enter move the active cell; Shift with the arrows, Home/End
	  and PageUp/PageDown extends the selection; typing or F2 edits; Delete or
	  Backspace clears the selection. In the cell editor Enter commits and
	  stays, Escape cancels, and arrows commit and move. Not ported: the
	  column sort menu (upstream WorkbookTableHeaderMenu).
	- Range selection follows upstream react-xlsx (selection.ts): dragging,
	  Shift+click, row and column header clicks or drags, and the corner select
	  one rectangle; the active cell follows the moving corner; bold,
	  alignment and fill apply to the whole range. Ctrl/Cmd+A selects the
	  sheet (a port addition). Not ported: several ranges at once
	  (Ctrl/Cmd+click), auto-scroll while dragging, and the fill handle.
	- Undo and Redo follow upstream react-xlsx (history.ts): toolbar buttons,
	  Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y; each step holds the cells
	  one edit changed (typing, clearing, styling) with the selection before
	  and after, switches back to its sheet, and the last 100 are kept. One
	  color-picker drag is one step. A new source clears the history.
	- Copy and paste follow upstream react-xlsx (clipboard.ts): Ctrl/Cmd+C
	  writes tab-separated text of the shown values, an HTML table, and a
	  payload of the editor's own that keeps formulas; Ctrl/Cmd+V pastes that
	  payload, or tab-separated text from other spreadsheet apps, at the
	  active cell and selects the pasted range. Formulas paste as written
	  (references do not shift) and styles are not copied, as upstream. Cut
	  differs: upstream's context-menu Cut clears the cells at once and
	  Ctrl/Cmd+X does nothing; here Ctrl/Cmd+X follows Excel, marking the
	  cells and moving them on paste (Escape or another edit cancels).
	- Exports: XlsxEditorSurface (a react-xlsx context surface) is not ported;
	  XlsxEditor is self-contained. Sheet tabs reuse xlsx-viewer's
	  WorkbookSheetTabs, as upstream does.
-->
<script lang="ts" module>
	import type { CellValue } from './formulas.js';

	export interface XlsxCellChange {
		sheet: string;
		row: number;
		col: number;
		value: CellValue;
	}

	export type XlsxCellAlign = 'left' | 'center' | 'right';

	export interface XlsxCellStyle {
		bold?: boolean;
		align?: XlsxCellAlign;
		fill?: string;
	}
</script>
<script lang="ts">
	import { VirtualList } from '../../virtual-list/index.js';
	import WorkbookSheetTabs from '../xlsx-viewer/WorkbookSheetTabs.svelte';
	import {
		isPrintableKey,
		navigateGrid,
		scrollCellIntoView,
		usedRange,
		type GridPosition
	} from '../xlsx-viewer/grid-navigation.js';
	import { XlsxCellError, type WorkBook } from '../../engines/xlsx/index.js';
	import { columnIndexToLetter, createSheetEvaluator } from './formulas.js';
	import {
		downloadXlsxBytes,
		sheetsToXlsxBytes,
		type EditableSheet
	} from './workbook-export.js';
	import { tick } from 'svelte';
	import { patchWorkbookBytes, type CellPatch, type SheetPatch } from './workbook-patch.js';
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
		onExport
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
	// Grids hold cell values; for a formula cell, the result saved in the file.
	// Formulas live here (text without `=`, keyed by sheet then `row:col`), so
	// text that starts with `=` stays text.
	let formulas = $state.raw<Record<string, Record<string, string>>>({});
	// Cells edited since load, by sheet. Formulas keep the file's saved value
	// until they or their inputs are edited.
	let edited = $state.raw<Record<string, ReadonlySet<string>>>({});
	let revision = $state(0);
	let loadingSheet = $state(false);
	let exporting = $state(false);
	let exportError = $state('');

	// Anchor, moving focus, and active cell; see selection.ts.
	let selection = $state.raw<GridSelection | null>(null);
	const selected = $derived(selection?.active ?? null);
	const selectedRange = $derived(selection ? selectionRange(selection) : null);
	const multiCell = $derived(selectedRange !== null && !isSingleCell(selectedRange));
	// Pointer drag in progress: which kind of selection it extends, and the
	// row or column a header drag started from. Plain variables: not rendered.
	let dragAxis: 'cell' | 'row' | 'column' | null = null;
	let dragFrom = 0;
	// Undo and redo steps (history.ts); cleared when the source changes.
	let history = $state.raw<EditHistory<CellState, GridSelection | null>>(emptyHistory());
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
	const gridTemplate = $derived(
		`${ROWNUM_WIDTH}px repeat(${Math.max(columnCount, 1)}, ${COLUMN_WIDTH}px)`
	);
	const gridMinWidth = $derived(ROWNUM_WIDTH + Math.max(columnCount, 1) * COLUMN_WIDTH);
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
	const exportFileName = $derived(
		displayName.toLowerCase().endsWith('.xlsx') ? displayName : `${displayName}.xlsx`
	);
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

	function displayAt(row: number, col: number): string {
		return valueText(activeEvaluator(row, col));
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

	function cellStyleAttr(style: XlsxCellStyle | undefined): string | undefined {
		if (!style) return undefined;
		const parts: string[] = [];
		if (style.bold) parts.push('font-weight: 700');
		if (style.align) parts.push(`text-align: ${style.align}`);
		if (style.fill) parts.push(`background-color: ${style.fill}`);
		return parts.length > 0 ? parts.join('; ') : undefined;
	}

	const selectedAddress = $derived(
		selected ? `${columnIndexToLetter(selected.col)}${selected.row + 1}` : '—'
	);
	const selectedRawText = $derived(selected ? cellText(selected.row, selected.col) : '');
	const selectedStyle = $derived(
		selected ? (styleAt(selected.row, selected.col) ?? {}) : ({} as XlsxCellStyle)
	);

	function touch(): void {
		revision += 1;
	}

	function normalizeCell(value: unknown): CellValue {
		if (value === null || value === undefined) return null;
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
			style: styles[sheet]?.[key]
		};
	}

	function hasStyle(style: XlsxCellStyle | undefined): style is XlsxCellStyle {
		return style !== undefined && Object.values(style).some((value) => value !== undefined);
	}

	function sameStyle(a: XlsxCellStyle | undefined, b: XlsxCellStyle | undefined): boolean {
		return (
			(a?.bold ?? false) === (b?.bold ?? false) && a?.align === b?.align && a?.fill === b?.fill
		);
	}

	function sameContent(a: CellState, b: CellState): boolean {
		return a.formula === b.formula && sameValue(a.value, b.value);
	}

	function sameState(a: CellState, b: CellState): boolean {
		return sameContent(a, b) && a.edited === b.edited && sameStyle(a.style, b.style);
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
		}
		grids = { ...grids, [sheet]: grid };
		formulas = { ...formulas, [sheet]: sheetFormulas };
		styles = { ...styles, [sheet]: sheetStyles };
		edited = { ...edited, [sheet]: sheetEdited };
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
	}

	/**
	 * Writes the cells that change, records them as one undo step, and reports
	 * those whose content changed. Every edit goes through here.
	 */
	function applyWrites(sheet: string, writes: readonly CellWrite[], options: EditOptions = {}): void {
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
		writeChanges(changes, 'after');
		selection = selectionAfter;
		// Any edit cancels a pending cut, as in Excel; a paste of it has used it.
		cutSource = null;
		history = recordEdit(history, {
			sheet,
			changes,
			selectionBefore,
			selectionAfter,
			group: options.group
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
	function replayEntry(entry: HistoryEntry<CellState, GridSelection | null>, direction: 'undo' | 'redo'): void {
		if (editing) cancelEdit();
		const sheetIndex = sheetNames.indexOf(entry.sheet);
		if (sheetIndex >= 0) activeSheetIndex = sheetIndex;
		writeChanges(entry.changes, direction === 'undo' ? 'before' : 'after');
		selection = direction === 'undo' ? entry.selectionBefore : entry.selectionAfter;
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
			cells
		};
		const text = toClipboardText(rows);
		event.clipboardData.setData('text/plain', text);
		event.clipboardData.setData('text/html', toClipboardHtml(rows));
		event.clipboardData.setData(CLIPBOARD_MIME, JSON.stringify(payload));
		lastCopy = { text, payload };
		cutSource = cut ? { sheet, range, id: payload.id } : null;
	}

	/**
	 * Paste at the active cell, as upstream's pasteFromClipboard: the editor's
	 * own payload keeps formulas; other text (from Excel, Sheets, or a text
	 * editor) is read as tab-separated rows. The pasted range is selected, and
	 * a pasted cut clears its cells outside the destination. One undo step.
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
		const writes: CellWrite[] = [];
		const covered = new Set<string>();
		for (const { rowOffset, colOffset, value, formula } of contents) {
			const row = target.row + rowOffset;
			const col = target.col + colOffset;
			covered.add(styleKey(row, col));
			writes.push({ row, col, state: { ...readCell(sheet, row, col), value, formula, edited: true } });
		}
		const cut = cutSource;
		if (cut && payload && cut.id === payload.id) {
			for (const { row, col } of rangeCells(cut.range)) {
				if (cut.sheet === sheet && covered.has(styleKey(row, col))) continue;
				const before = readCell(cut.sheet, row, col);
				if (before.value === null && before.formula === undefined) continue;
				const cleared = { ...before, value: null, formula: undefined, edited: true };
				writes.push({ sheet: cut.sheet, row, col, state: cleared });
			}
		}
		const end = { row: target.row + rows - 1, col: target.col + cols - 1 };
		applyWrites(sheet, writes, { selectionAfter: { anchor: target, focus: end, active: target } });
		scrollToCell(target);
	}

	/** Absolute position of a range over the rows, for its outline. */
	function rangeBoxStyle(range: CellRange): string {
		const top = range.start.row * rowHeight;
		const left = ROWNUM_WIDTH + range.start.col * COLUMN_WIDTH;
		const width = (range.end.col - range.start.col + 1) * COLUMN_WIDTH;
		const boxHeight = (range.end.row - range.start.row + 1) * rowHeight;
		return `top: ${top}px; left: ${left}px; width: ${width}px; height: ${boxHeight}px;`;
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

	/** Clears the values and formulas of a range, keeping styles, as upstream's clearSelectedCells does. */
	function clearRange(range: CellRange): void {
		const sheet = activeSheetName;
		const writes: CellWrite[] = [];
		for (const { row, col } of rangeCells(range)) {
			const before = readCell(sheet, row, col);
			if (before.value === null && before.formula === undefined) continue;
			writes.push({ row, col, state: { ...before, value: null, formula: undefined, edited: true } });
		}
		applyWrites(sheet, writes);
	}

	function selectCell(row: number, col: number): void {
		if (editing) commitEdit();
		selection = cellSelection({ row, col });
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
	}

	function handleCellPointerDown(event: PointerEvent, row: number, col: number): void {
		if (event.button > 0 || event.target !== event.currentTarget) return;
		if (event.shiftKey && selection) extendToCell(row, col);
		else selectCell(row, col);
		dragAxis = 'cell';
		focusGrid();
	}

	function handleCellPointerEnter(event: PointerEvent, row: number, col: number): void {
		if (!dragAxis || !selection) return;
		// The button was released outside the window: the drag is over.
		if ((event.buttons & 1) === 0) {
			dragAxis = null;
			return;
		}
		if (dragAxis === 'row') selection = rowsSelection(dragFrom, row, lastColIndex());
		else if (dragAxis === 'column') selection = columnsSelection(dragFrom, col, lastRowIndex());
		else selection = extendSelection(selection, { row, col });
	}

	/** Row and column headers select whole rows and columns, like upstream's header selection. */
	function handleHeaderPointerDown(event: PointerEvent, axis: 'row' | 'column', index: number): void {
		if (event.button > 0 || status !== 'ready') return;
		event.preventDefault();
		if (editing) commitEdit();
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
		dragAxis = null;
	}

	/** Edits the active cell; `initial` replaces its text (typing to edit). */
	function startEdit(initial?: string): void {
		if (!selected || status !== 'ready') return;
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

	function scrollToCell(cell: GridPosition): void {
		if (!scrollEl) return;
		scrollCellIntoView(scrollEl, cell, {
			rowHeight,
			height,
			rowHeaderWidth: ROWNUM_WIDTH,
			columnWidth: COLUMN_WIDTH
		});
	}

	function moveTo(next: GridPosition, extend = false): void {
		selection = extend && selection ? extendSelection(selection, next) : cellSelection(next);
		scrollToCell(next);
	}

	function gridBounds() {
		return {
			rowCount: activeGrid.length,
			colCount: columnCount,
			pageRows: Math.max(1, Math.floor(height / rowHeight)),
			pageCols: Math.max(1, Math.floor((scrollEl?.clientWidth ?? 0) / COLUMN_WIDTH)),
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
			clearRange(selectionRange(selection));
			return;
		}
		const extend = event.shiftKey && EXTENDING_KEYS.has(event.key) && selection !== null;
		const next = navigateGrid(event, extend && selection ? selection.focus : current, gridBounds());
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
			const next = from && navigateGrid(plain, from, gridBounds());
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
		scrollEl?.querySelector('[data-testid="virtual-spacer"]')?.appendChild(input);
		input.focus();
		input.setSelectionRange(input.value.length, input.value.length);
	}

	/** Moves the range outline into the scrolling rows so it scrolls with them. */
	function mountInRows(outline: HTMLElement): void {
		scrollEl?.querySelector('[data-testid="virtual-spacer"]')?.appendChild(outline);
	}

	function commitFormulaBar(value: string): void {
		if (!selected) return;
		commitText(selected.row, selected.col, value, cellText(selected.row, selected.col));
	}

	/** Restyles every cell of the selection, as upstream's setRangeStyle does. */
	function updateSelectedStyle(
		mutator: (style: XlsxCellStyle) => XlsxCellStyle,
		group?: string
	): void {
		if (!selectedRange) return;
		const sheet = activeSheetName;
		applyWrites(
			sheet,
			rangeCells(selectedRange).map(({ row, col }) => {
				const before = readCell(sheet, row, col);
				return { row, col, state: { ...before, style: mutator({ ...(before.style ?? {}) }) } };
			}),
			{ group }
		);
	}

	// The color picker fires input while it is dragged and change when it
	// closes; the inputs in between undo as one step.
	let fillGesture = 0;

	/** Bold follows the active cell: bolds the range unless that cell is already bold. */
	function toggleBold(): void {
		const bold = !selectedStyle.bold;
		updateSelectedStyle((style) => ({ ...style, bold }));
	}

	function setAlign(align: XlsxCellAlign): void {
		updateSelectedStyle((style) => ({ ...style, align }));
	}

	function setFill(fill: string): void {
		const range = selectedRange ? rangeToA1(selectedRange) : '';
		updateSelectedStyle((style) => ({ ...style, fill }), `fill:${fillGesture}:${activeSheetName}!${range}`);
	}

	function clearFill(): void {
		updateSelectedStyle((style) => {
			const next = { ...style };
			delete next.fill;
			return next;
		});
	}

	function selectSheet(index: number): void {
		if (editing) commitEdit();
		activeSheetIndex = index;
		selection = null;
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
		const keys = new Set([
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
			if (!changed && !styled) continue;
			cells.push({
				row,
				col,
				content: changed ? { value, formula } : undefined,
				style: styled ? style : undefined
			});
		}
		return { name, cells, formulas: sheetFormulas };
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
			return { name, grid, formulas: sheetFormulas };
		});
	}

	/**
	 * Writes the edits into the original package so the file keeps its
	 * formatting; SheetJS rewrites the workbook (values and formulas only)
	 * when the source is not an .xlsx package, e.g. .xls or .ods.
	 */
	async function exportBytes(): Promise<Uint8Array> {
		const source = workbookCache?.bytes;
		if (source) {
			try {
				return await patchWorkbookBytes(source, sheetNames.map(sheetPatch));
			} catch {
				// Fall through to the SheetJS writer.
			}
		}
		return sheetsToXlsxBytes(editableSheets());
	}

	async function handleExport(): Promise<void> {
		if (exporting || status !== 'ready') return;
		exporting = true;
		exportError = '';
		try {
			const bytes = await exportBytes();
			downloadXlsxBytes(bytes, exportFileName);
			onExport?.(bytes, exportFileName);
		} catch (failure) {
			exportError = failure instanceof Error ? failure.message : 'Could not export workbook.';
		} finally {
			exporting = false;
		}
	}

	// Client-only loading: $effect never runs on the server, and the engine
	// (with SheetJS inside it) is loaded through a dynamic import.
	$effect(() => {
		const sourceKey: unknown = data ?? src ?? null;
		// A new source is a new workbook: drop every per-workbook edit, style,
		// and selection, as upstream does by remounting with key={src}.
		sheetNames = [];
		activeSheetIndex = 0;
		grids = {};
		baseline = { grids: {}, formulas: {} };
		formulas = {};
		edited = {};
		styles = {};
		history = emptyHistory();
		cutSource = null;
		selection = null;
		editing = false;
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
						data !== undefined && data !== null
							? new Uint8Array(data)
							: await engine.fetchWorkbookBytes(src as string);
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
		const names = sheetNames;
		if (!cached || names.length === 0) return;
		let cancelled = false;
		loadingSheet = true;
		(async () => {
			try {
				const engine: EngineModule = await import('../../engines/xlsx/index.js');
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
<svelte:window onpointerup={endDrag} onpointercancel={endDrag} />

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
		{#if exportError}
			<div class="xlsx-export-error" role="alert">{exportError}</div>
		{/if}
		{#if status === 'ready'}
			<div class="xlsx-editbar">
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
				<span class="xlsx-address" data-testid="active-cell-address">{selectedAddress}</span>
				<input
					class="xlsx-formula"
					data-testid="formula-bar"
					aria-label="Formula bar"
					placeholder="Select a cell to edit"
					value={selectedRawText}
					disabled={!selected}
					onchange={(event) => commitFormulaBar(event.currentTarget.value)}
					onkeydown={(event) => {
						if (event.key === 'Enter') event.currentTarget.blur();
					}}
				/>
				<div class="xlsx-styles" role="group" aria-label="Cell style">
					<button
						type="button"
						aria-pressed={selectedStyle.bold === true}
						aria-label="Bold"
						disabled={!selected}
						onclick={toggleBold}
					>
						B
					</button>
					<button
						type="button"
						aria-pressed={selectedStyle.align === 'left'}
						aria-label="Align left"
						disabled={!selected}
						onclick={() => setAlign('left')}
					>
						⟨
					</button>
					<button
						type="button"
						aria-pressed={selectedStyle.align === 'center'}
						aria-label="Align center"
						disabled={!selected}
						onclick={() => setAlign('center')}
					>
						≣
					</button>
					<button
						type="button"
						aria-pressed={selectedStyle.align === 'right'}
						aria-label="Align right"
						disabled={!selected}
						onclick={() => setAlign('right')}
					>
						⟩
					</button>
					<input
						type="color"
						data-testid="fill-color"
						aria-label="Fill color"
						title="Fill color"
						value={selectedStyle.fill ?? '#ffffff'}
						disabled={!selected}
						oninput={(event) => setFill(event.currentTarget.value)}
						onchange={() => (fillGesture += 1)}
					/>
					<button
						type="button"
						aria-label="Clear fill"
						disabled={!selected || !selectedStyle.fill}
						onclick={clearFill}
					>
						∅
					</button>
				</div>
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
		<div class="xlsx-scroll" bind:this={scrollEl}>
			<div
				class="xlsx-grid"
				role="grid"
				tabindex="0"
				aria-label={activeSheetName}
				aria-multiselectable="true"
				aria-activedescendant={selected ? cellId(selected.row, selected.col) : undefined}
				style={`min-width: ${gridMinWidth}px;`}
				bind:this={gridEl}
				onkeydown={handleGridKeydown}
				oncopy={(event) => handleCopy(event, false)}
				oncut={(event) => handleCopy(event, true)}
				onpaste={handlePaste}
			>
				<!-- Header pointer selection mirrors the keyboard: Ctrl/Cmd+A and Shift+arrows. -->
				<div role="row" class="xlsx-header-row" style={`grid-template-columns: ${gridTemplate};`}>
					<!-- svelte-ignore a11y_interactive_supports_focus -->
					<div
						role="columnheader"
						class="xlsx-rownum xlsx-corner"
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
							class="xlsx-header-cell"
							class:in-range={selectedRange !== null &&
								col >= selectedRange.start.col &&
								col <= selectedRange.end.col}
							onpointerdown={(event) => handleHeaderPointerDown(event, 'column', col)}
							onpointerenter={(event) => handleHeaderPointerEnter(event, 'column', col)}
						>
							{letter}
						</div>
					{/each}
				</div>
				{#key activeSheetName}
					<VirtualList tabindex={null} items={activeGrid} itemHeight={rowHeight} {height} {overscan}>
						{#snippet children(_row, index)}
							<div
								role="row"
								class="xlsx-row"
								data-row-index={index}
								style={`grid-template-columns: ${gridTemplate}; height: 100%;`}
							>
								<!-- svelte-ignore a11y_interactive_supports_focus -->
								<div
									role="rowheader"
									class="xlsx-rownum"
									class:in-range={selectedRange !== null &&
										index >= selectedRange.start.row &&
										index <= selectedRange.end.row}
									onpointerdown={(event) => handleHeaderPointerDown(event, 'row', index)}
									onpointerenter={(event) => handleHeaderPointerEnter(event, 'row', index)}
								>
									{index + 1}
								</div>
								{#each columnLetters as _letter, col (col)}
									{@const isSelected =
										selected !== null && selected.row === index && selected.col === col}
									{@const inRange =
										selectedRange !== null && rangeContains(selectedRange, index, col)}
									{@const isEditing = isSelected && editing}
									<!-- Keyboard use goes through the grid, the single Tab stop, which
										points at the active cell with aria-activedescendant. -->
									<!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
									<div
										role="gridcell"
										id={cellId(index, col)}
										class="xlsx-cell"
										class:selected={isSelected}
										class:in-range={inRange && multiCell && !isSelected}
										data-testid="editor-cell"
										data-row={index}
										data-col={col}
										aria-selected={inRange}
										style={cellStyleAttr(styleAt(index, col))}
										onpointerdown={(event) => handleCellPointerDown(event, index, col)}
										onpointerenter={(event) => handleCellPointerEnter(event, index, col)}
										onclick={(event) => {
											// Ignore events bubbling up from the edit input.
											if (event.target !== event.currentTarget) return;
											if (event.shiftKey && selection) extendToCell(index, col);
											else selectCell(index, col);
											focusGrid();
										}}
										ondblclick={(event) => {
											if (event.target !== event.currentTarget) return;
											selectCell(index, col);
											startEdit();
										}}
									>
										{#if !isEditing}
											{displayAt(index, col)}
										{/if}
									</div>
								{/each}
							</div>
						{/snippet}
					</VirtualList>
					{#if selectedRange && multiCell}
						<div
							class="xlsx-selection-outline"
							data-testid="selection-outline"
							data-range={rangeToA1(selectedRange)}
							aria-hidden="true"
							style={rangeBoxStyle(selectedRange)}
							{@attach mountInRows}
						></div>
					{/if}
					{#if cutSource && cutSource.sheet === activeSheetName}
						<div
							class="xlsx-cut-outline"
							data-testid="cut-outline"
							data-range={rangeToA1(cutSource.range)}
							aria-hidden="true"
							style={rangeBoxStyle(cutSource.range)}
							{@attach mountInRows}
						></div>
					{/if}
				{/key}
				{#if editing && selected}
					<input
						class="xlsx-cell-input"
						data-testid="cell-input"
						aria-label={`Edit ${columnIndexToLetter(selected.col)}${selected.row + 1}`}
						style={`top: ${selected.row * rowHeight}px; left: ${ROWNUM_WIDTH + selected.col * COLUMN_WIDTH}px; width: ${COLUMN_WIDTH}px; height: ${rowHeight}px;`}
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
		align-items: center;
		gap: 0.5rem;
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
