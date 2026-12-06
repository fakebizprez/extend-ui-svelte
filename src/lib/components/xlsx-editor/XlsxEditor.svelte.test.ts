// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Component tests: run in the Vitest client (jsdom) project.
import { readFileSync } from "node:fs";
import { tick } from "svelte";
import { describe, expect, it, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import JSZip from "jszip";
import { read, SSF, utils, write } from "xlsx";
import { readWorkbookFormatting } from "../../engines/xlsx/formatting.js";
import XlsxEditor from "./XlsxEditor.svelte";
import { patchWorkbookBytes } from "./workbook-patch.js";
import { XlsxEditorPreview, type XlsxEditorProps } from "./index.js";

// Pass-through, so one test can make the formatting reader come back empty.
vi.mock("../../engines/xlsx/formatting.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../engines/xlsx/formatting.js")>();
  return { ...actual, readWorkbookFormatting: vi.fn(actual.readWorkbookFormatting) };
});

// Pass-through, so one test can make the .xlsx patch writer fail.
vi.mock("./workbook-patch.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./workbook-patch.js")>();
  return { ...actual, patchWorkbookBytes: vi.fn(actual.patchWorkbookBytes) };
});

/** Required upstream props: dark mode is parent-controlled. */
const DARK = { isDark: false, onIsDarkChange: () => {} };

function inventoryBytes(): Uint8Array {
  const workbook = utils.book_new();
  const inventory = utils.aoa_to_sheet([
    ["SKU", "Item", "Qty", "Warehouse"],
    ["A-9001", "Resistor kit", 120, "Reno"],
    ["A-9002", "Capacitor set", 85, "Austin"],
    ["A-9005", "Multimeter", 42, "Reno"],
  ]);
  utils.book_append_sheet(workbook, inventory, "Inventory");
  const summary = utils.aoa_to_sheet([
    ["Metric", "Value"],
    ["Total SKUs", 3],
    ["Total units", 247],
  ]);
  utils.book_append_sheet(workbook, summary, "Summary");
  return new Uint8Array(
    write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
  );
}

/**
 * Lanes: data starts at B2 (used range B2:D6) with a blank row 4 and SUM
 * formulas in row 6. Totals: a cross-sheet formula the local evaluator cannot
 * compute, so its cached value (787) must be kept.
 */
function lanesBytes(): Uint8Array {
  const workbook = utils.book_new();
  const lanes = {};
  utils.sheet_add_aoa(
    lanes,
    [
      ["Lane", "Loads", "Miles"],
      ["Reno-Austin", 4, 1650],
      [],
      ["Austin-Reno", 3, 1650],
      [
        "Total",
        { t: "n", v: 7, f: "SUM(C3:C5)" },
        { t: "n", v: 3300, f: "SUM(D3:D5)" },
      ],
    ],
    { origin: "B2" },
  );
  (lanes as Record<string, unknown>)["!ref"] = "B2:D6";
  utils.book_append_sheet(workbook, lanes, "Lanes");
  const totals = utils.aoa_to_sheet([
    ["Metric", "Value"],
    ["Total units", { t: "n", v: 787, f: "SUM(Inventory!C2:C6)" }],
  ]);
  utils.book_append_sheet(workbook, totals, "Totals");
  return new Uint8Array(
    write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
  );
}

/**
 * One row of tricky cells, as Excel saves them:
 * A1 text "=abc" · B1 10 · C1 TRUE · D1 text "5" ·
 * E1 =SUM(B1:D1) saved 10 · F1 =B1*2 saved 999 (stale, manual calc) ·
 * G1 =1=1 saved TRUE · H1 =1/0 saved #DIV/0! · I1 literal #N/A
 */
function mixedBytes(): Uint8Array {
  const workbook = utils.book_new();
  utils.book_append_sheet(
    workbook,
    {
      "!ref": "A1:I1",
      A1: { t: "s", v: "=abc" },
      B1: { t: "n", v: 10 },
      C1: { t: "b", v: true },
      D1: { t: "s", v: "5" },
      E1: { t: "n", v: 10, f: "SUM(B1:D1)" },
      F1: { t: "n", v: 999, f: "B1*2" },
      G1: { t: "b", v: true, f: "1=1" },
      H1: { t: "e", v: 7, f: "1/0" },
      I1: { t: "e", v: 0x2a },
    },
    "Mixed",
  );
  return new Uint8Array(
    write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
  );
}

function rowTexts(container: HTMLElement, row = 0): string[] {
  return [
    ...container.querySelectorAll(
      `[data-row-index="${row}"] [role="gridcell"]`,
    ),
  ].map((cell) => cell.textContent?.trim() ?? "");
}

/** Edits the cell with that text, or the cell at [row, col]. */
async function editCell(
  target: string | [number, number],
  value: string,
): Promise<void> {
  const cell =
    typeof target === "string"
      ? screen.getByRole("gridcell", { name: target })
      : (document.querySelector(
          `[data-testid="editor-cell"][data-row="${target[0]}"][data-col="${target[1]}"]`,
        ) as HTMLElement);
  await fireEvent.dblClick(cell);
  const input = await screen.findByTestId("cell-input");
  await fireEvent.input(input, { target: { value } });
  await fireEvent.keyDown(input, { key: "Enter" });
}

async function exportedBytes(
  onExport: ReturnType<typeof vi.fn>,
): Promise<Uint8Array> {
  await fireEvent.click(screen.getByTestId("export-button"));
  await waitFor(() => expect(onExport).toHaveBeenCalledTimes(1));
  return (onExport.mock.calls[0] as [Uint8Array, string])[0];
}

async function exportedWorkbook(onExport: ReturnType<typeof vi.fn>) {
  return read(await exportedBytes(onExport), { type: "array" });
}

/** tests/fixtures/formatted.xlsx: Revenue (formats, frozen panes, widths, a merge) and Notes. */
const formattedBytes = () =>
  new Uint8Array(readFileSync("tests/fixtures/formatted.xlsx"));

async function gridLoaded(): Promise<HTMLElement> {
  const editor = await screen.findByTestId("xlsx-editor");
  expect(
    await screen.findByRole("gridcell", { name: "Resistor kit" }),
  ).toBeVisible();
  return editor;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("XlsxEditor export keeps the file", () => {
  it("keeps the file's formatting, layout and sheet order around the edits", async () => {
    const onExport = vi.fn();
    const original = formattedBytes();
    render(XlsxEditor, { ...DARK, data: original, onExport });
    await screen.findByRole("gridcell", { name: "North" });

    await editCell([1, 1], "12345.25");
    const bytes = await exportedBytes(onExport);

    // Fonts, fills, borders, number formats, widths, merges and frozen panes all read back the same.
    expect(await readWorkbookFormatting(bytes)).toEqual(
      await readWorkbookFormatting(original),
    );
    const workbook = read(bytes, { type: "array" });
    expect(workbook.SheetNames).toEqual(["Revenue", "Notes"]);
    const revenue = workbook.Sheets["Revenue"] as Record<
      string,
      { v?: unknown; w?: string; f?: string }
    >;
    expect(revenue["B2"]).toMatchObject({ v: 12345.25, w: "$12,345.25" });
    // The total that depends on B2 is saved recalculated, keeping its formula and format.
    expect(revenue["J2"]).toMatchObject({
      v: 94108.75,
      f: "SUM(B2:I2)",
      w: "$94,108.75",
    });
    expect(revenue["C2"]).toMatchObject({ v: 10420.5, w: "$10,420.50" });
  });

  it("writes bold, alignment and fill made in the editor into the file", async () => {
    const onExport = vi.fn();
    const original = formattedBytes();
    render(XlsxEditor, { ...DARK, data: original, onExport });
    const north = await screen.findByRole("gridcell", { name: "North" });

    await fireEvent.click(north);
    await fireEvent.click(screen.getByRole("button", { name: "Align center" }));
    await fireEvent.input(screen.getByTestId("fill-color"), {
      target: { value: "#ff0000" },
    });
    const bytes = await exportedBytes(onExport);

    const before = await readWorkbookFormatting(original);
    const after = await readWorkbookFormatting(bytes);
    const index = after.sheets["Revenue"]?.cellStyles["1:0"] ?? 0;
    // A2 keeps its bold font from the file and gains the edits.
    expect(after.styles[index]).toEqual({
      ...before.styles[7],
      horizontal: "center",
      fill: "#FF0000",
    });
    expect(after.styles.slice(0, before.styles.length)).toEqual(before.styles);
  });
});

describe("XlsxEditor formatting", () => {
  it("shows the file's number formats, fonts and fills, and formats edited numbers", async () => {
    render(XlsxEditor, { ...DARK, data: formattedBytes() });
    await screen.findByRole("gridcell", { name: "North" });
    await waitFor(() => expect(cellAt(1, 1)).toHaveTextContent("$10,000.50"));
    expect(cellAt(1, 11)).toHaveTextContent(SSF.format("mmm d, yyyy", 46037));
    expect(cellAt(0, 0).getAttribute("style")).toContain("font-weight: 700");
    expect(cellAt(0, 0).style.backgroundColor).toBe("rgb(31, 78, 121)");
    // The toolbar reflects the active cell's own format.
    await fireEvent.click(cellAt(0, 0));
    expect(screen.getByRole("button", { name: "Bold" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      screen.getByRole("button", { name: "Align center" }),
    ).toHaveAttribute("aria-pressed", "true");

    await editCell([1, 1], "5");
    expect(cellAt(1, 1)).toHaveTextContent("$5.00");
  });

  it("applies font, color, alignment, wrap, number format and borders, and writes them to the file", async () => {
    const onExport = vi.fn();
    const original = formattedBytes();
    render(XlsxEditor, { ...DARK, data: original, onExport });
    await screen.findByRole("gridcell", { name: "North" });

    await fireEvent.click(cellAt(1, 1));
    for (const name of [
      "Italic",
      "Underline",
      "Strikethrough",
      "Align top",
      "Wrap text",
    ]) {
      await fireEvent.click(screen.getByRole("button", { name }));
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    }
    await fireEvent.change(
      screen.getByRole("combobox", { name: "Font family" }),
      {
        target: { value: "Georgia" },
      },
    );
    await fireEvent.change(
      screen.getByRole("combobox", { name: "Font size" }),
      {
        target: { value: "14" },
      },
    );
    await fireEvent.input(screen.getByLabelText("Text color"), {
      target: { value: "#ff0000" },
    });
    await fireEvent.change(
      screen.getByRole("combobox", { name: "Number format" }),
      {
        target: { value: "Percent" },
      },
    );
    await fireEvent.change(
      screen.getByRole("combobox", { name: "Cell borders" }),
      {
        target: { value: "all" },
      },
    );
    expect(cellAt(1, 1)).toHaveTextContent("1000050.00%");
    expect(cellAt(1, 1).style.fontStyle).toBe("italic");
    expect(screen.getByRole("combobox", { name: "Font family" })).toHaveValue(
      "Georgia",
    );
    expect(screen.getByRole("combobox", { name: "Number format" })).toHaveValue(
      "Percent",
    );

    // No fill removes the fill A1 has in the file.
    await fireEvent.click(cellAt(0, 0));
    await fireEvent.click(screen.getByRole("button", { name: "No fill" }));
    expect(cellAt(0, 0).style.backgroundColor).toBe("");

    const bytes = await exportedBytes(onExport);
    const after = await readWorkbookFormatting(bytes);
    const before = await readWorkbookFormatting(original);
    const revenue = after.sheets["Revenue"];
    const edge = { style: "thin", color: "#111827" };
    expect(after.styles[revenue?.cellStyles["1:1"] ?? 0]).toEqual({
      ...before.styles[2],
      italic: true,
      underline: "single",
      strike: true,
      fontName: "Georgia",
      fontSize: 14,
      color: "#FF0000",
      vertical: "top",
      wrap: true,
      numberFormat: "0.00%",
      border: { top: edge, right: edge, bottom: edge, left: edge },
    });
    expect(after.styles[revenue?.cellStyles["0:0"] ?? 0]?.fill).toBeUndefined();
    const sheet = read(bytes, { type: "array", cellNF: true }).Sheets[
      "Revenue"
    ];
    expect(sheet?.["B2"]?.z).toBe("0.00%");
  });

  it("applies upstream's More alignment items: do not wrap, shrink to fit, do not shrink", async () => {
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: formattedBytes(), onExport });
    await screen.findByRole("gridcell", { name: "North" });
    const more = () => screen.getByRole("combobox", { name: "More alignment" });
    expect(
      [...more().querySelectorAll("option")]
        .filter((option) => option.value)
        .map((option) => option.textContent),
    ).toEqual(["Do not wrap", "Shrink to fit", "Do not shrink"]);

    await fireEvent.click(cellAt(1, 1));
    await fireEvent.click(screen.getByRole("button", { name: "Wrap text" }));
    await fireEvent.change(more(), { target: { value: "no-wrap" } });
    expect(screen.getByRole("button", { name: "Wrap text" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    // An action menu: it resets after each choice.
    expect(more()).toHaveValue("");
    await fireEvent.change(more(), { target: { value: "shrink" } });
    await fireEvent.click(cellAt(1, 2));
    await fireEvent.change(more(), { target: { value: "shrink" } });
    await fireEvent.change(more(), { target: { value: "no-shrink" } });

    const after = await readWorkbookFormatting(await exportedBytes(onExport));
    const revenue = after.sheets["Revenue"];
    const b2 = after.styles[revenue?.cellStyles["1:1"] ?? 0];
    expect(b2?.shrink).toBe(true);
    expect(b2?.wrap).toBeUndefined();
    expect(after.styles[revenue?.cellStyles["1:2"] ?? 0]?.shrink).toBeUndefined();
  });

  it("prints dates in the 1904 date system when the workbook uses it", async () => {
    const sheet = utils.aoa_to_sheet([["Due"], [45000]]);
    sheet["A2"].z = "yyyy-mm-dd";
    const workbook = utils.book_new();
    utils.book_append_sheet(workbook, sheet, "Dates");
    workbook.Workbook = { ...workbook.Workbook, WBProps: { date1904: true } };
    const data = new Uint8Array(
      write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
    );
    render(XlsxEditor, { ...DARK, data });
    expect(await screen.findByRole("gridcell", { name: "2027-03-16" })).toBeVisible();
  });

  it("reports a failed .xlsx export instead of writing it without styles", async () => {
    vi.mocked(patchWorkbookBytes).mockRejectedValueOnce(new Error("Cannot export: broken part."));
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: inventoryBytes(), onExport });
    await gridLoaded();
    await editCell([1, 3], "Tulsa");
    await fireEvent.click(screen.getByTestId("export-button"));
    expect(await screen.findByText("Cannot export: broken part.")).toBeVisible();
    expect(onExport).not.toHaveBeenCalled();
  });

  it("writes resized column widths when an .xls source is exported as .xlsx", async () => {
    const workbook = utils.book_new();
    utils.book_append_sheet(
      workbook,
      utils.aoa_to_sheet([
        ["SKU", "Item"],
        ["A-9001", "Resistor kit"],
      ]),
      "Inventory",
    );
    const xls = new Uint8Array(
      write(workbook, { type: "array", bookType: "biff8" }) as ArrayBuffer,
    );
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: xls, onExport });
    await screen.findByRole("gridcell", { name: "Resistor kit" });
    const handle = screen.getByRole("separator", { name: "Resize column B" });
    await fireEvent.keyDown(handle, { key: "ArrowRight", shiftKey: true });
    const width = Number(handle.getAttribute("aria-valuenow"));

    const after = await readWorkbookFormatting(await exportedBytes(onExport));
    expect(after.sheets["Inventory"]?.columnWidths[1]).toBe(width);
  });

  it("draws outside borders around the selection only", async () => {
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: inventoryBytes(), onExport });
    await gridLoaded();
    await fireEvent.click(cellAt(1, 0));
    await fireEvent.click(cellAt(2, 1), { shiftKey: true });
    await fireEvent.change(
      screen.getByRole("combobox", { name: "Cell borders" }),
      {
        target: { value: "outside" },
      },
    );
    // The menu resets so the same action can be chosen again.
    expect(screen.getByRole("combobox", { name: "Cell borders" })).toHaveValue(
      "",
    );
    const formatting = await readWorkbookFormatting(
      await exportedBytes(onExport),
    );
    const sides = (row: number, col: number) =>
      Object.keys(
        formatting.styles[
          formatting.sheets["Inventory"]?.cellStyles[`${row}:${col}`] ?? 0
        ]?.border ?? {},
      ).sort();
    expect(sides(1, 0)).toEqual(["left", "top"]);
    expect(sides(1, 1)).toEqual(["right", "top"]);
    expect(sides(2, 0)).toEqual(["bottom", "left"]);
    expect(sides(2, 1)).toEqual(["bottom", "right"]);
  });

  it("merges and centers the selection, unmerges it, and undoes both", async () => {
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: inventoryBytes(), onExport });
    await gridLoaded();
    await fireEvent.click(cellAt(0, 0));
    await fireEvent.click(cellAt(0, 2), { shiftKey: true });
    await fireEvent.click(
      screen.getByRole("button", { name: "Merge & Center" }),
    );

    // One cell spans three columns; the others are gone and only the top-left value stays.
    expect(cellAt(0, 0).style.gridColumn).toContain("span 3");
    expect(cellAt(0, 1)).toBeNull();
    expect(cellAt(0, 0).style.textAlign).toBe("center");
    const merged = await exportedBytes(onExport);
    const sheet = read(merged, { type: "array" }).Sheets["Inventory"];
    expect(sheet?.["!merges"]).toEqual([
      { s: { r: 0, c: 0 }, e: { r: 0, c: 2 } },
    ]);
    expect(sheet?.["B1"]).toBeUndefined();

    await fireEvent.click(cellAt(0, 0));
    await fireEvent.change(
      screen.getByRole("combobox", { name: "Merge cells options" }),
      {
        target: { value: "unmerge" },
      },
    );
    expect(cellAt(0, 1)).not.toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(cellAt(0, 1)).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(rowTexts(document.body)).toEqual([
      "SKU",
      "Item",
      "Qty",
      "Warehouse",
    ]);
  });

  it("merges across: one merge per selected row", async () => {
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: inventoryBytes(), onExport });
    await gridLoaded();
    await fireEvent.click(cellAt(1, 1));
    await fireEvent.click(cellAt(2, 2), { shiftKey: true });
    await fireEvent.change(
      screen.getByRole("combobox", { name: "Merge cells options" }),
      {
        target: { value: "across" },
      },
    );
    const sheet = read(await exportedBytes(onExport), { type: "array" }).Sheets[
      "Inventory"
    ];
    expect(sheet?.["!merges"]).toEqual([
      { s: { r: 1, c: 1 }, e: { r: 1, c: 2 } },
      { s: { r: 2, c: 1 }, e: { r: 2, c: 2 } },
    ]);
  });
});

/** Over the 5 MB editing limit: long unique strings, stored without compression. */
function largeBytes(): Uint8Array {
  const rows = Array.from({ length: 200 }, (_, index) => [
    `Row ${index + 1}`,
    `${index}`.padEnd(30_000, "x"),
  ]);
  const workbook = utils.book_new();
  utils.book_append_sheet(
    workbook,
    utils.aoa_to_sheet([["Name", "Payload"], ...rows]),
    "Big",
  );
  return new Uint8Array(
    write(workbook, {
      type: "array",
      bookType: "xlsx",
      compression: false,
    }) as ArrayBuffer,
  );
}

function headerTemplate(): string {
  return (document.querySelector(".xlsx-header-row") as HTMLElement).style
    .gridTemplateColumns;
}

describe("XlsxEditor workbook", () => {
  it("adds and removes sheets, undoably, and writes them to the file", async () => {
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: inventoryBytes(), onExport });
    await gridLoaded();
    await fireEvent.click(screen.getByRole("button", { name: "Add sheet" }));
    expect(await screen.findByRole("tab", { name: "Sheet3" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await editCell([0, 0], "Plan");
    await fireEvent.click(screen.getByRole("tab", { name: "Summary" }));
    await fireEvent.click(
      screen.getByRole("button", { name: "Remove active sheet" }),
    );
    expect(screen.queryByRole("tab", { name: "Summary" })).toBeNull();
    const workbook = await exportedWorkbook(onExport);
    expect(workbook.SheetNames).toEqual(["Inventory", "Sheet3"]);
    expect(workbook.Sheets.Sheet3?.A1?.v).toBe("Plan");
    await fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("tab", { name: "Summary" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(rowTexts(document.body, 1)).toEqual(["Total SKUs", "3"]);
    // The last sheet cannot be removed.
    await fireEvent.click(screen.getByRole("tab", { name: "Inventory" }));
    await fireEvent.click(
      screen.getByRole("button", { name: "Remove active sheet" }),
    );
    await fireEvent.click(
      screen.getByRole("button", { name: "Remove active sheet" }),
    );
    // One sheet left: the tabs hide, as the viewer's do.
    expect(
      screen
        .getByRole("combobox", { name: "Active sheet" })
        .querySelectorAll("option"),
    ).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Remove active sheet" }),
    ).toBeDisabled();
  });

  it("keeps the file's frozen panes: frozen rows sit above the scrolling rows", async () => {
    render(XlsxEditor, { ...DARK, data: formattedBytes() });
    await screen.findByRole("gridcell", { name: "North" });
    const frozen = screen.getByTestId("frozen-rows");
    expect(frozen.contains(cellAt(0, 1))).toBe(true);
    expect(screen.getByTestId("virtual-viewport").contains(cellAt(1, 1))).toBe(
      true,
    );
    // Column A stays in view when the grid scrolls sideways; B scrolls.
    expect(cellAt(1, 0)).toHaveClass("frozen-col");
    expect(cellAt(1, 1)).not.toHaveClass("frozen-col");
  });

  it("outlines ranges and draws the fill handle over the frozen rows too", async () => {
    render(XlsxEditor, { ...DARK, data: formattedBytes() });
    await screen.findByRole("gridcell", { name: "North" });
    const frozen = screen.getByTestId("frozen-rows");
    const spacer = screen.getByTestId("virtual-spacer");
    const outlines = () => screen.getAllByTestId("selection-outline");

    // B1:C1 lies in the frozen row: its outline and fill handle sit over it.
    await fireEvent.pointerDown(cellAt(0, 1));
    await fireEvent.pointerDown(cellAt(0, 2), { shiftKey: true });
    await fireEvent.pointerUp(window);
    expect(outlines()).toHaveLength(1);
    expect(frozen.contains(outlines()[0] as HTMLElement)).toBe(true);
    expect(outlines()[0]).toHaveAttribute("data-range", "B1:C1");
    expect(outlines()[0]?.style.top).toBe("0px");
    const handle = screen.getByTestId("fill-handle");
    expect(frozen.contains(handle)).toBe(true);
    const rowHeight = parseFloat(outlines()[0]?.style.height ?? "0");
    expect(rowHeight).toBeGreaterThan(0);
    expect(handle.style.top).toBe(`${rowHeight - 4}px`);

    // B1:C3 crosses the split: one part over the frozen row, one over the scrolling rows.
    await fireEvent.pointerDown(cellAt(2, 2), { shiftKey: true });
    await fireEvent.pointerUp(window);
    const [top, bottom] = outlines();
    expect(frozen.contains(top as HTMLElement)).toBe(true);
    expect(spacer.contains(bottom as HTMLElement)).toBe(true);
    expect(top?.style.borderBottomWidth).toBe("0px");
    expect(bottom?.style.borderTopWidth).toBe("0px");
    expect(bottom?.style.top).toBe("0px");
    expect(spacer.contains(screen.getByTestId("fill-handle"))).toBe(true);
  });

  it("shows the file's column widths, resizes columns and writes the widths", async () => {
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: formattedBytes(), onExport });
    await screen.findByRole("gridcell", { name: "North" });
    expect(headerTemplate()).toMatch(/^48px 131px 96px /);
    const handle = screen.getByRole("separator", { name: "Resize column B" });
    expect(handle).toHaveAttribute("aria-valuenow", "96");
    await fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(handle).toHaveAttribute("aria-valuenow", "112");
    expect(headerTemplate()).toMatch(/^48px 131px 112px /);
    const formatting = await readWorkbookFormatting(
      await exportedBytes(onExport),
    );
    expect(formatting.sheets.Revenue?.columnWidths[1]).toBe(112);
  });

  it("zooms the grid with the toolbar, from 50% to 400%", async () => {
    render(XlsxEditor, { ...DARK, data: formattedBytes() });
    await screen.findByRole("gridcell", { name: "North" });
    const level = screen.getByRole("combobox", { name: "Zoom level" });
    expect(level).toHaveValue("100");
    await fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(level).toHaveValue("125");
    expect(headerTemplate()).toMatch(/^48px 163\.75px 120px /);
    expect(
      (cellAt(1, 1).closest('[role="row"]')?.parentElement as HTMLElement).style
        .height,
    ).toBe("42.5px");
    await fireEvent.change(level, { target: { value: "50" } });
    expect(screen.getByRole("button", { name: "Zoom out" })).toBeDisabled();
    await fireEvent.change(level, { target: { value: "400" } });
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeDisabled();
  });

  it("opens an uploaded workbook in place of the source", async () => {
    render(XlsxEditor, { ...DARK, data: formattedBytes() });
    await screen.findByRole("gridcell", { name: "North" });
    const input = screen.getByLabelText("Upload workbook file");
    expect(input).toHaveAttribute("accept", expect.stringContaining(".xlsx"));
    const file = new File(
      [inventoryBytes() as Uint8Array<ArrayBuffer>],
      "inventory.xlsx",
    );
    await fireEvent.change(input, { target: { files: [file] } });
    await gridLoaded();
    expect(screen.getByTestId("workbook-name")).toHaveTextContent(
      "inventory.xlsx",
    );
  });

  it("opens files over 5 MB read-only", async () => {
    render(XlsxEditor, { ...DARK, data: largeBytes() });
    const cell = await screen.findByRole("gridcell", { name: "Row 1" });
    expect(screen.getByRole("status", { name: "Read-only" })).toHaveTextContent(
      "File too large for editing",
    );
    await fireEvent.click(cell);
    expect(screen.getByRole("button", { name: "Bold" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add sheet" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeEnabled();
    await fireEvent.dblClick(cell);
    expect(screen.queryByTestId("cell-input")).toBeNull();
    await fireEvent.keyDown(screen.getByRole("grid"), { key: "Delete" });
    expect(cell).toHaveTextContent("Row 1");
  });
});

/** A1 "N" over 1 and 2, with rows down to 6 for fills. */
function seriesBytes(): Uint8Array {
  const workbook = utils.book_new();
  utils.book_append_sheet(
    workbook,
    {
      "!ref": "A1:B6",
      A1: { t: "s", v: "N" },
      A2: { t: "n", v: 1 },
      A3: { t: "n", v: 2 },
    },
    "Series",
  );
  return new Uint8Array(
    write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
  );
}

function columnTexts(col: number, rows: number): string[] {
  return Array.from(
    { length: rows },
    (_, row) => cellAt(row, col).textContent?.trim() ?? "",
  );
}

/** Scores: table A1:B5 (Name, Score) with a totals row; column D (Note) lies outside it. */
async function scoresTableBytes(): Promise<Uint8Array> {
  // Table A1:B5 with a totals row; column D lies outside it.
  const workbook = utils.book_new();
  utils.book_append_sheet(
    workbook,
    utils.aoa_to_sheet([
      ["Name", "Score", null, "Note"],
      ["Cobalt", 30, null, "n1"],
      ["Acme", 10, null, "n2"],
      ["Birch", 20, null, "n3"],
      ["Total", 60, null, "n4"],
    ]),
    "Scores",
  );
  const zip = await JSZip.loadAsync(
    write(workbook, { type: "array", bookType: "xlsx" }),
  );
  zip.file(
    "xl/worksheets/_rels/sheet1.xml.rels",
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table1.xml"/></Relationships>`,
  );
  zip.file(
    "xl/tables/table1.xml",
    `<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="Scores" displayName="Scores" ref="A1:B5" totalsRowCount="1"><tableColumns count="2"><tableColumn id="1" name="Name"/><tableColumn id="2" name="Score"/></tableColumns></table>`,
  );
  return zip.generateAsync({ type: "uint8array" });
}

describe("XlsxEditor interaction", () => {
  it("sorts the rows under the header from the column menu, as one undo step", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    const menus = screen.getAllByRole("button", { name: "Column menu" });
    expect(menus).toHaveLength(4);
    await fireEvent.click(menus[2] as HTMLElement);
    const ascending = screen.getByRole("menuitemradio", {
      name: "Sort ascending",
    });
    expect(ascending).toHaveAttribute("aria-checked", "false");
    await fireEvent.click(ascending);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(columnTexts(1, 4)).toEqual([
      "Item",
      "Multimeter",
      "Capacitor set",
      "Resistor kit",
    ]);
    await fireEvent.click(menus[2] as HTMLElement);
    expect(
      screen.getByRole("menuitemradio", { name: "Sort ascending" }),
    ).toHaveAttribute("aria-checked", "true");
    await fireEvent.click(
      screen.getByRole("menuitemradio", { name: "Sort descending" }),
    );
    expect(columnTexts(2, 4)).toEqual(["Qty", "120", "85", "42"]);
    await fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(columnTexts(1, 4)).toEqual([
      "Item",
      "Resistor kit",
      "Capacitor set",
      "Multimeter",
    ]);
  });

  it("sorts an Excel table's data rows from its header cell menus, as upstream", async () => {
    const data = await scoresTableBytes();
    render(XlsxEditor, { ...DARK, data });
    await screen.findByRole("gridcell", { name: "Cobalt" });

    // Column letters A and B belong to the table: their menus move to its header cells.
    expect(within(screen.getByRole("columnheader", { name: "A" })).queryByRole("button", { name: "Column menu" })).toBeNull();
    expect(within(screen.getByRole("columnheader", { name: "D" })).getByRole("button", { name: "Column menu" })).toBeInTheDocument();
    const scoreMenu = within(cellAt(0, 1)).getByRole("button", { name: "Column menu" });
    await fireEvent.click(scoreMenu);
    await fireEvent.click(screen.getByRole("menuitemradio", { name: "Sort ascending" }));
    // Only the data rows and the table's columns move: the totals row and column D stay.
    expect(columnTexts(0, 5)).toEqual(["Name", "Acme", "Birch", "Cobalt", "Total"]);
    expect(columnTexts(1, 5)).toEqual(["Score", "10", "20", "30", "60"]);
    expect(columnTexts(3, 5)).toEqual(["Note", "n1", "n2", "n3", "n4"]);
    await fireEvent.click(scoreMenu);
    expect(screen.getByRole("menuitemradio", { name: "Sort ascending" })).toHaveAttribute("aria-checked", "true");
    await fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    // Alt+ArrowDown in a table column opens that table's header menu.
    await fireEvent.click(cellAt(2, 0));
    await fireEvent.keyDown(screen.getByRole("grid"), { key: "ArrowDown", altKey: true });
    await fireEvent.click(screen.getByRole("menuitemradio", { name: "Sort descending" }));
    expect(columnTexts(0, 5)).toEqual(["Name", "Cobalt", "Birch", "Acme", "Total"]);
  });

  it("does not sort a column outside a table when the rows cross the table, as with merges", async () => {
    render(XlsxEditor, { ...DARK, data: await scoresTableBytes() });
    await screen.findByRole("gridcell", { name: "Cobalt" });
    const noteMenu = within(
      screen.getByRole("columnheader", { name: "D" }),
    ).getByRole("button", { name: "Column menu" });
    await fireEvent.click(noteMenu);
    await fireEvent.click(
      screen.getByRole("menuitemradio", { name: "Sort descending" }),
    );
    // Sorting rows 2-5 across the sheet would move the table's totals row.
    expect(columnTexts(0, 5)).toEqual(["Name", "Cobalt", "Acme", "Birch", "Total"]);
    expect(columnTexts(3, 5)).toEqual(["Note", "n1", "n2", "n3", "n4"]);
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });

  it("closes the column menu with Escape and keeps header clicks off the selection", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    const trigger = screen.getAllByRole("button", {
      name: "Column menu",
    })[0] as HTMLElement;
    await fireEvent.pointerDown(trigger);
    await fireEvent.click(trigger);
    expect(selectedRefs()).toEqual([]);
    await fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("reaches the column menu and column width from the grid, the one Tab stop", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    const grid = screen.getByRole("grid");
    expect(
      grid.querySelectorAll(
        '[tabindex]:not([tabindex="-1"]), button:not([tabindex="-1"])',
      ),
    ).toHaveLength(0);
    await fireEvent.click(cellAt(1, 2));
    await fireEvent.keyDown(grid, { key: "ArrowDown", altKey: true });
    expect(screen.getByRole("menu")).toBeInTheDocument();
    await fireEvent.click(
      screen.getByRole("menuitemradio", { name: "Sort ascending" }),
    );
    expect(columnTexts(2, 4)).toEqual(["Qty", "42", "85", "120"]);
    expect(grid).toHaveFocus();
    await fireEvent.keyDown(grid, {
      key: "ArrowRight",
      altKey: true,
      shiftKey: true,
    });
    expect(
      screen.getByRole("separator", { name: "Resize column C" }),
    ).toHaveAttribute("aria-valuenow", "146");
  });

  it("adds ranges with Ctrl/Cmd+click and styles them all", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    await fireEvent.pointerDown(cellAt(1, 0));
    await fireEvent.pointerDown(cellAt(2, 2), { ctrlKey: true });
    await fireEvent.pointerDown(cellAt(3, 3), { metaKey: true });
    expect(selectedRefs()).toEqual(["A2", "C3", "D4"]);
    await fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    for (const [row, col] of [
      [1, 0],
      [2, 2],
      [3, 3],
    ] as const) {
      expect(cellAt(row, col).style.fontWeight).toBe("700");
    }
    expect(cellAt(1, 1).style.fontWeight).toBe("");
    // Delete clears every range; a plain click starts over.
    await fireEvent.keyDown(screen.getByRole("grid"), { key: "Delete" });
    expect(cellAt(2, 2)).toHaveTextContent("");
    expect(cellAt(1, 0)).toHaveTextContent("");
    await fireEvent.pointerDown(cellAt(0, 0));
    expect(selectedRefs()).toEqual(["A1"]);
  });

  it("repeats the selection with the fill handle, with formats, as one undo step", async () => {
    render(XlsxEditor, { ...DARK, data: seriesBytes() });
    await screen.findByRole("gridcell", { name: "N" });
    await fireEvent.pointerDown(cellAt(1, 0));
    await fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    await fireEvent.pointerDown(cellAt(2, 0), { shiftKey: true });
    await fireEvent.pointerUp(window);
    await fireEvent.pointerDown(screen.getByTestId("fill-handle"));
    await fireEvent.pointerEnter(cellAt(4, 1), { buttons: 1 });
    await fireEvent.pointerEnter(cellAt(5, 0), { buttons: 1 });
    expect(screen.getByTestId("fill-outline")).toHaveAttribute(
      "data-range",
      "A2:A6",
    );
    await fireEvent.pointerUp(window);
    expect(columnTexts(0, 6)).toEqual(["N", "1", "2", "1", "2", "1"]);
    expect(cellAt(3, 0).style.fontWeight).toBe("700");
    expect(selectedRefs()).toEqual(["A2", "A3", "A4", "A5", "A6"]);
    await fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(columnTexts(0, 6)).toEqual(["N", "1", "2", "", "", ""]);
  });

  it("fills with the file's own number format, on screen and in the export", async () => {
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: formattedBytes(), onExport });
    await screen.findByRole("gridcell", { name: "North" });
    // Fill B2 ($10,000.50, a currency format) left over A2 (General text).
    await fireEvent.pointerDown(cellAt(1, 1));
    await fireEvent.pointerUp(window);
    await fireEvent.pointerDown(screen.getByTestId("fill-handle"));
    await fireEvent.pointerEnter(cellAt(1, 0), { buttons: 1 });
    await fireEvent.pointerUp(window);
    expect(cellAt(1, 0).textContent?.trim()).toBe("$10,000.50");
    const workbook = await exportedWorkbook(onExport);
    expect(workbook.Sheets.Revenue?.A2?.w).toBe("$10,000.50");
  });

  it("names the export .xlsm only when the package is macro-enabled", async () => {
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: formattedBytes(), fileName: "Budget.xlsm", onExport });
    await screen.findByRole("gridcell", { name: "North" });
    await exportedBytes(onExport);
    expect(onExport.mock.calls[0]?.[1]).toBe("Budget.xlsx");
    cleanup();

    const zip = await JSZip.loadAsync(formattedBytes());
    const types = (await zip.file("[Content_Types].xml")?.async("string")) ?? "";
    zip.file("[Content_Types].xml", types.replace("sheet.main+xml", "sheet.macroEnabled.main+xml"));
    const macro = await zip.generateAsync({ type: "uint8array" });
    const onMacroExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: macro, onExport: onMacroExport });
    await screen.findByRole("gridcell", { name: "North" });
    await exportedBytes(onMacroExport);
    expect(onMacroExport.mock.calls[0]?.[1]).toBe("workbook.xlsm");
  });

  it("moves relative references when filling and sorting formulas, as Excel does", async () => {
    render(XlsxEditor, { ...DARK, data: formulaSeriesBytes() });
    await screen.findByRole("gridcell", { name: "N" });
    // Fill B2 (=A2*10) down to B4: B3 becomes =A3*10 and B4 =A4*10.
    await fireEvent.pointerDown(cellAt(1, 1));
    await fireEvent.pointerUp(window);
    await fireEvent.pointerDown(screen.getByTestId("fill-handle"));
    await fireEvent.pointerEnter(cellAt(3, 1), { buttons: 1 });
    await fireEvent.pointerUp(window);
    expect(columnTexts(1, 4)).toEqual(["x10", "10", "20", "0"]);
    // Sorting A descending moves each row's formula with it, still pointing at its own row.
    await fireEvent.click(
      screen.getAllByRole("button", { name: "Column menu" })[0] as HTMLElement,
    );
    await fireEvent.click(
      screen.getByRole("menuitemradio", { name: "Sort descending" }),
    );
    expect(columnTexts(0, 3)).toEqual(["N", "2", "1"]);
    expect(columnTexts(1, 3)).toEqual(["x10", "20", "10"]);
  });
});

/** A2:A3 hold 1 and 2; B2 is =A2*10 and B3 =A3*10. */
function formulaSeriesBytes(): Uint8Array {
  const workbook = utils.book_new();
  utils.book_append_sheet(
    workbook,
    {
      "!ref": "A1:B4",
      A1: { t: "s", v: "N" },
      B1: { t: "s", v: "x10" },
      A2: { t: "n", v: 1 },
      A3: { t: "n", v: 2 },
      B2: { t: "n", v: 10, f: "A2*10" },
    },
    "Formulas",
  );
  return new Uint8Array(
    write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
  );
}

describe("XlsxEditor", () => {
  it("requires isDark and onIsDarkChange, like upstream XlsxEditorPreview", () => {
    // @ts-expect-error isDark and onIsDarkChange are required
    const missingBoth: XlsxEditorProps = { src: "/fixtures/sample.xlsx" };
    // @ts-expect-error onIsDarkChange is required
    const missingCallback: XlsxEditorProps = {
      src: "/fixtures/sample.xlsx",
      isDark: false,
    };
    const complete: XlsxEditorProps = { src: "/fixtures/sample.xlsx", ...DARK };
    expect([missingBoth, missingCallback, complete]).toHaveLength(3);
  });

  it("renders every grid row with letter column headers", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();

    // Unlike the viewer, the header row is editable grid data.
    expect(screen.getByRole("gridcell", { name: "SKU" })).toBeVisible();
    expect(screen.getByRole("gridcell", { name: "120" })).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "A" })).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "D" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "Inventory" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("selects a cell on click and shows its address in the formula bar", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();

    await fireEvent.click(
      screen.getByRole("gridcell", { name: "Resistor kit" }),
    );

    const cell = screen.getByRole("gridcell", { name: "Resistor kit" });
    expect(cell).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("B2");
    expect(screen.getByTestId("formula-bar")).toHaveValue("Resistor kit");
  });

  it("commits a double-click edit on Enter and notifies onCellChange", async () => {
    const onCellChange = vi.fn();
    render(XlsxEditor, { ...DARK, data: inventoryBytes(), onCellChange });
    await gridLoaded();

    await fireEvent.dblClick(
      screen.getByRole("gridcell", { name: "Resistor kit" }),
    );
    const input = await screen.findByTestId("cell-input");
    expect(input).toHaveValue("Resistor kit");
    await fireEvent.input(input, { target: { value: "Resistor kit pro" } });
    await fireEvent.keyDown(input, { key: "Enter" });

    expect(
      await screen.findByRole("gridcell", { name: "Resistor kit pro" }),
    ).toBeVisible();
    expect(screen.queryByTestId("cell-input")).not.toBeInTheDocument();
    expect(onCellChange).toHaveBeenCalledTimes(1);
    expect(onCellChange).toHaveBeenCalledWith({
      sheet: "Inventory",
      row: 1,
      col: 1,
      value: "Resistor kit pro",
    });
  });

  it("cancels an edit on Escape without changing the grid", async () => {
    const onCellChange = vi.fn();
    render(XlsxEditor, { ...DARK, data: inventoryBytes(), onCellChange });
    await gridLoaded();

    await fireEvent.dblClick(screen.getByRole("gridcell", { name: "120" }));
    const input = await screen.findByTestId("cell-input");
    await fireEvent.input(input, { target: { value: "999" } });
    await fireEvent.keyDown(input, { key: "Escape" });

    expect(screen.queryByTestId("cell-input")).not.toBeInTheDocument();
    expect(screen.getByRole("gridcell", { name: "120" })).toBeVisible();
    expect(
      screen.queryByRole("gridcell", { name: "999" }),
    ).not.toBeInTheDocument();
    expect(onCellChange).not.toHaveBeenCalled();
  });

  it("focuses the edit input with the caret at the end when editing starts", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();

    await fireEvent.dblClick(
      screen.getByRole("gridcell", { name: "Resistor kit" }),
    );
    const input = (await screen.findByTestId("cell-input")) as HTMLInputElement;
    expect(input).toHaveFocus();
    expect(input.selectionStart).toBe("Resistor kit".length);
    expect(input.selectionEnd).toBe("Resistor kit".length);

    // Enter commits and, like upstream, keeps the cell active with focus on the grid.
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.queryByTestId("cell-input")).not.toBeInTheDocument();
    expect(screen.getByRole("grid")).toHaveFocus();
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("B2");

    // F2 edits the active cell again, caret at the end.
    await fireEvent.keyDown(screen.getByRole("grid"), { key: "F2" });
    const again = (await screen.findByTestId("cell-input")) as HTMLInputElement;
    expect(again).toHaveFocus();
    expect(again.selectionStart).toBe("Resistor kit".length);
  });

  it("returns focus to the grid after Escape cancels an edit", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();

    await fireEvent.dblClick(screen.getByRole("gridcell", { name: "120" }));
    const input = await screen.findByTestId("cell-input");
    await fireEvent.input(input, { target: { value: "999" } });
    await fireEvent.keyDown(input, { key: "Escape" });

    expect(screen.queryByTestId("cell-input")).not.toBeInTheDocument();
    expect(screen.getByRole("grid")).toHaveFocus();
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("C2");
    expect(screen.getByRole("gridcell", { name: "120" })).toBeVisible();
  });

  it("is a single Tab stop: the grid is focusable, cells are not", async () => {
    const { container } = render(XlsxEditor, {
      ...DARK,
      data: inventoryBytes(),
    });
    await gridLoaded();

    expect(screen.getByRole("grid")).toHaveAttribute("tabindex", "0");
    const focusableCells = container.querySelectorAll(
      '[role="gridcell"][tabindex]:not([tabindex="-1"])',
    );
    expect(focusableCells).toHaveLength(0);
  });

  it("moves the active cell with the arrows, Tab, and Enter, like upstream", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    const grid = screen.getByRole("grid");
    const address = () => screen.getByTestId("active-cell-address").textContent;

    // With no active cell, keys start from A1.
    grid.focus();
    await fireEvent.keyDown(grid, { key: "ArrowDown" });
    expect(address()).toBe("A2");
    await fireEvent.keyDown(grid, { key: "ArrowRight" });
    expect(address()).toBe("B2");
    expect(screen.getByTestId("formula-bar")).toHaveValue("Resistor kit");
    // The grid points assistive tech at the active cell.
    const active = screen.getByRole("gridcell", { name: "Resistor kit" });
    expect(grid).toHaveAttribute("aria-activedescendant", active.id);
    expect(active).toHaveAttribute("aria-selected", "true");

    await fireEvent.keyDown(grid, { key: "Tab" });
    expect(address()).toBe("C2");
    await fireEvent.keyDown(grid, { key: "Tab", shiftKey: true });
    expect(address()).toBe("B2");
    await fireEvent.keyDown(grid, { key: "Enter" });
    expect(address()).toBe("B3");
    await fireEvent.keyDown(grid, { key: "Enter", shiftKey: true });
    expect(address()).toBe("B2");
    await fireEvent.keyDown(grid, { key: "End" });
    expect(address()).toBe("D2");
    await fireEvent.keyDown(grid, { key: "Home", ctrlKey: true });
    expect(address()).toBe("A1");
    await fireEvent.keyDown(grid, { key: "ArrowDown", ctrlKey: true });
    expect(address()).toBe("A4");
    expect(screen.queryByTestId("cell-input")).not.toBeInTheDocument();
  });

  it("starts editing when a printable key is typed, replacing the value", async () => {
    const onCellChange = vi.fn();
    render(XlsxEditor, { ...DARK, data: inventoryBytes(), onCellChange });
    await gridLoaded();
    await fireEvent.click(screen.getByRole("gridcell", { name: "120" }));
    const grid = screen.getByRole("grid");
    expect(grid).toHaveFocus();

    await fireEvent.keyDown(grid, { key: "7" });
    const input = (await screen.findByTestId("cell-input")) as HTMLInputElement;
    expect(input).toHaveFocus();
    expect(input).toHaveValue("7");
    await fireEvent.input(input, { target: { value: "75" } });
    await fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByRole("gridcell", { name: "75" })).toBeVisible();
    expect(onCellChange).toHaveBeenCalledWith({
      sheet: "Inventory",
      row: 1,
      col: 2,
      value: 75,
    });
    // Ctrl/Cmd shortcuts do not start an edit.
    await fireEvent.keyDown(grid, { key: "c", ctrlKey: true });
    expect(screen.queryByTestId("cell-input")).not.toBeInTheDocument();
  });

  it("clears the active cell with Delete or Backspace", async () => {
    const onCellChange = vi.fn();
    render(XlsxEditor, { ...DARK, data: inventoryBytes(), onCellChange });
    await gridLoaded();
    await fireEvent.click(
      screen.getByRole("gridcell", { name: "Resistor kit" }),
    );
    const grid = screen.getByRole("grid");

    await fireEvent.keyDown(grid, { key: "Delete" });
    expect(
      screen.queryByRole("gridcell", { name: "Resistor kit" }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("formula-bar")).toHaveValue("");
    expect(onCellChange).toHaveBeenLastCalledWith({
      sheet: "Inventory",
      row: 1,
      col: 1,
      value: null,
    });

    await fireEvent.keyDown(grid, { key: "ArrowRight" });
    await fireEvent.keyDown(grid, { key: "Backspace" });
    expect(
      screen.queryByRole("gridcell", { name: "120" }),
    ).not.toBeInTheDocument();
  });

  it("commits and moves when an arrow key is pressed while editing, like upstream", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    await fireEvent.dblClick(screen.getByRole("gridcell", { name: "120" }));
    const input = await screen.findByTestId("cell-input");
    await fireEvent.input(input, { target: { value: "121" } });

    await fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.queryByTestId("cell-input")).not.toBeInTheDocument();
    expect(screen.getByRole("gridcell", { name: "121" })).toBeVisible();
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("C3");
    expect(screen.getByRole("grid")).toHaveFocus();
  });

  it("jumps to the used range with Ctrl+Home and Ctrl+End, like upstream", async () => {
    // lanesBytes holds data in B2:D6.
    render(XlsxEditor, { ...DARK, data: lanesBytes() });
    await screen.findByRole("gridcell", { name: "Lane" });
    const grid = screen.getByRole("grid");
    grid.focus();

    await fireEvent.keyDown(grid, { key: "Home", ctrlKey: true });
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("B2");
    await fireEvent.keyDown(grid, { key: "End", ctrlKey: true });
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("D6");
    await fireEvent.keyDown(grid, { key: "Home" });
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("B6");
  });

  it("keeps the cell editor mounted and focused when its row scrolls out of view", async () => {
    const workbook = utils.book_new();
    const data: (string | number)[][] = [["id"]];
    for (let i = 1; i < 500; i += 1) data.push([`row-${i}`]);
    utils.book_append_sheet(workbook, utils.aoa_to_sheet(data), "Big");
    const bytes = new Uint8Array(
      write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
    );
    const onCellChange = vi.fn();
    render(XlsxEditor, { ...DARK, data: bytes, height: 340, onCellChange });

    await fireEvent.dblClick(
      await screen.findByRole("gridcell", { name: "row-1" }),
    );
    const input = await screen.findByTestId("cell-input");
    await fireEvent.input(input, { target: { value: "row-1 edited" } });

    // Scroll the edited row far out of the virtual window, as a mouse wheel would.
    const viewport = screen.getByTestId("virtual-viewport");
    viewport.scrollTop = 400 * 34;
    await fireEvent.scroll(viewport);
    expect(
      await screen.findByRole("gridcell", { name: "row-405" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("gridcell", { name: "row-2" }),
    ).not.toBeInTheDocument();

    // Upstream's editor overlay stays put: same input, still focused, nothing committed.
    expect(screen.getByTestId("cell-input")).toBe(input);
    expect(input).toHaveFocus();
    expect(onCellChange).not.toHaveBeenCalled();

    await fireEvent.keyDown(input, { key: "Enter" });
    expect(onCellChange).toHaveBeenCalledExactlyOnceWith({
      sheet: "Big",
      row: 1,
      col: 0,
      value: "row-1 edited",
    });
    expect(screen.getByRole("grid")).toHaveFocus();
  });

  it("scrolls the virtualized grid to keep the active cell rendered", async () => {
    const workbook = utils.book_new();
    const data: (string | number)[][] = [["id"]];
    for (let i = 1; i < 500; i += 1) data.push([`row-${i}`]);
    utils.book_append_sheet(workbook, utils.aoa_to_sheet(data), "Big");
    const bytes = new Uint8Array(
      write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
    );
    render(XlsxEditor, { ...DARK, data: bytes, height: 340 });
    await screen.findByRole("gridcell", { name: "row-1" });
    expect(
      screen.queryByRole("gridcell", { name: "row-499" }),
    ).not.toBeInTheDocument();

    const grid = screen.getByRole("grid");
    grid.focus();
    await fireEvent.keyDown(grid, { key: "ArrowDown", ctrlKey: true });

    const last = await screen.findByRole("gridcell", { name: "row-499" });
    expect(last).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("A500");
    expect(grid).toHaveAttribute("aria-activedescendant", last.id);
    // Row 499 (0-based) ends at 500 * 34; the 340px viewport shows its last 10 rows.
    expect(screen.getByTestId("virtual-viewport").scrollTop).toBe(
      500 * 34 - 340,
    );
  });

  it("evaluates a formula entered into a cell", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();

    // Select D2 (first Reno cell), then replace it with a formula over the
    // Qty column, whose rows 2..4 hold 120, 85, 42.
    await fireEvent.click(screen.getAllByRole("gridcell", { name: "Reno" })[0]);
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("D2");
    await fireEvent.dblClick(
      screen.getAllByRole("gridcell", { name: "Reno" })[0],
    );
    const formulaInput = await screen.findByTestId("cell-input");
    expect(formulaInput).toHaveValue("Reno");
    await fireEvent.input(formulaInput, { target: { value: "=SUM(C2:C4)" } });
    await fireEvent.keyDown(formulaInput, { key: "Enter" });

    expect(await screen.findByRole("gridcell", { name: "247" })).toBeVisible();
    await fireEvent.click(screen.getByRole("gridcell", { name: "247" }));
    expect(screen.getByTestId("formula-bar")).toHaveValue("=SUM(C2:C4)");
  });

  it("keeps formulas on load: the bar shows the formula, the grid the value", async () => {
    render(XlsxEditor, { ...DARK, data: lanesBytes() });
    expect(await screen.findByRole("gridcell", { name: "Lane" })).toBeVisible();

    const total = screen.getByRole("gridcell", { name: "7" });
    await fireEvent.click(total);
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("C6");
    expect(screen.getByTestId("formula-bar")).toHaveValue("=SUM(C3:C5)");
    expect(screen.getByRole("gridcell", { name: "3300" })).toBeVisible();

    // Formulas recalculate when a referenced cell changes.
    await fireEvent.dblClick(screen.getByRole("gridcell", { name: "4" }));
    const input = await screen.findByTestId("cell-input");
    await fireEvent.input(input, { target: { value: "10" } });
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByRole("gridcell", { name: "13" })).toBeVisible();
  });

  it("shows the saved value for a formula the local evaluator cannot compute", async () => {
    render(XlsxEditor, { ...DARK, data: lanesBytes() });
    await fireEvent.click(await screen.findByRole("tab", { name: "Totals" }));

    const total = await screen.findByRole("gridcell", { name: "787" });
    await fireEvent.click(total);
    expect(screen.getByTestId("formula-bar")).toHaveValue(
      "=SUM(Inventory!C2:C6)",
    );
  });

  it("keeps true positions on load: A1 origin and blank rows", async () => {
    render(XlsxEditor, { ...DARK, data: lanesBytes() });
    const lane = await screen.findByRole("gridcell", { name: "Lane" });

    expect(screen.getByTestId("row-count")).toHaveTextContent("6 rows");
    await fireEvent.click(lane);
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("B2");
    await fireEvent.click(
      screen.getByRole("gridcell", { name: "Austin-Reno" }),
    );
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("B5");
  });

  it("round-trips a workbook with a blank row and data at B2 without moving cells", async () => {
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: lanesBytes(), onExport });
    await screen.findByRole("gridcell", { name: "Lane" });

    const workbook = await exportedWorkbook(onExport);
    const lanes = workbook.Sheets["Lanes"] as Record<
      string,
      { v?: unknown; f?: string }
    >;
    expect(lanes["A1"]).toBeUndefined();
    expect(lanes["B2"]?.v).toBe("Lane");
    expect(lanes["D2"]?.v).toBe("Miles");
    expect(lanes["B3"]?.v).toBe("Reno-Austin");
    expect(lanes["B4"]).toBeUndefined();
    expect(lanes["C4"]).toBeUndefined();
    expect(lanes["B5"]?.v).toBe("Austin-Reno");
    expect(lanes["C5"]?.v).toBe(3);
    expect(lanes["B6"]?.v).toBe("Total");
  });

  it("writes formulas back on export with their values", async () => {
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: lanesBytes(), onExport });
    await screen.findByRole("gridcell", { name: "Lane" });

    const workbook = await exportedWorkbook(onExport);
    const lanes = workbook.Sheets["Lanes"] as Record<
      string,
      { v?: unknown; f?: string }
    >;
    expect(lanes["C6"]).toMatchObject({ f: "SUM(C3:C5)", v: 7 });
    expect(lanes["D6"]).toMatchObject({ f: "SUM(D3:D5)", v: 3300 });
    const totals = workbook.Sheets["Totals"] as Record<
      string,
      { v?: unknown; f?: string }
    >;
    expect(totals["B2"]).toMatchObject({ f: "SUM(Inventory!C2:C6)", v: 787 });
  });

  it("keeps a text cell that starts with = as text on load and export", async () => {
    const onExport = vi.fn();
    const onCellChange = vi.fn();
    render(XlsxEditor, { ...DARK, data: mixedBytes(), onExport, onCellChange });
    const text = await screen.findByRole("gridcell", { name: "=abc" });

    await fireEvent.click(text);
    expect(screen.getByTestId("formula-bar")).toHaveValue("=abc");
    // Opening and committing the editor unchanged leaves it as text.
    await fireEvent.dblClick(text);
    await fireEvent.keyDown(await screen.findByTestId("cell-input"), {
      key: "Enter",
    });
    expect(onCellChange).not.toHaveBeenCalled();
    expect(screen.getByRole("gridcell", { name: "=abc" })).toBeVisible();

    const sheet = (await exportedWorkbook(onExport)).Sheets["Mixed"] as Record<
      string,
      { t?: string; v?: unknown; f?: string }
    >;
    expect(sheet["A1"]).toMatchObject({ t: "s", v: "=abc" });
    expect(sheet["A1"]?.f).toBeUndefined();
  });

  it("turns typed text starting with = into a formula, like upstream", async () => {
    render(XlsxEditor, { ...DARK, data: mixedBytes() });
    await screen.findByRole("gridcell", { name: "=abc" });

    await editCell("=abc", "=B1*3");
    expect(await screen.findByRole("gridcell", { name: "30" })).toBeVisible();
    await fireEvent.click(screen.getByRole("gridcell", { name: "30" }));
    expect(screen.getByTestId("formula-bar")).toHaveValue("=B1*3");
  });

  it("shows the file's saved formula values until an input is edited", async () => {
    const { container } = render(XlsxEditor, { ...DARK, data: mixedBytes() });
    await screen.findByRole("gridcell", { name: "=abc" });

    // SUM ignores TRUE and the text "5" (Excel gives 10), and the stale
    // saved 999 is shown as saved.
    expect(rowTexts(container).slice(4, 6)).toEqual(["10", "999"]);

    await editCell([0, 1], "20");
    expect(rowTexts(container).slice(4, 6)).toEqual(["20", "40"]);
  });

  it("shows boolean and error results as Excel does", async () => {
    const { container } = render(XlsxEditor, { ...DARK, data: mixedBytes() });
    await screen.findByRole("gridcell", { name: "=abc" });

    expect(rowTexts(container).slice(2)).toEqual([
      "TRUE",
      "5",
      "10",
      "999",
      "TRUE",
      "#DIV/0!",
      "#N/A",
    ]);
  });

  it("exports formula results and literals with their types", async () => {
    const onExport = vi.fn();
    render(XlsxEditor, { ...DARK, data: mixedBytes(), onExport });
    await screen.findByRole("gridcell", { name: "=abc" });

    const sheet = (await exportedWorkbook(onExport)).Sheets["Mixed"] as Record<
      string,
      { t?: string; v?: unknown; f?: string; w?: string }
    >;
    expect(sheet["C1"]).toMatchObject({ t: "b", v: true });
    expect(sheet["D1"]).toMatchObject({ t: "s", v: "5" });
    expect(sheet["E1"]).toMatchObject({ t: "n", v: 10, f: "SUM(B1:D1)" });
    expect(sheet["F1"]).toMatchObject({ t: "n", v: 999, f: "B1*2" });
    expect(sheet["G1"]).toMatchObject({ t: "b", v: true, f: "1=1" });
    expect(sheet["H1"]).toMatchObject({ t: "e", w: "#DIV/0!", f: "1/0" });
    expect(sheet["I1"]).toMatchObject({ t: "e", w: "#N/A" });
  });

  it("resets styles and edits when the source changes to another workbook", async () => {
    const { rerender } = render(XlsxEditor, {
      ...DARK,
      data: inventoryBytes(),
    });
    await gridLoaded();
    await fireEvent.click(
      screen.getByRole("gridcell", { name: "Resistor kit" }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(screen.getByRole("gridcell", { name: "Resistor kit" })).toHaveStyle({
      fontWeight: "700",
    });

    // Same sheet names, different file: nothing carries over (upstream
    // remounts with key={src}).
    const other = utils.book_new();
    utils.book_append_sheet(
      other,
      utils.aoa_to_sheet([
        ["SKU", "Item"],
        ["B-1", "Fuse box"],
      ]),
      "Inventory",
    );
    utils.book_append_sheet(other, utils.aoa_to_sheet([["x"]]), "Summary");
    await rerender({
      data: new Uint8Array(
        write(other, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
      ),
    });

    const cell = await screen.findByRole("gridcell", { name: "Fuse box" });
    expect(cell.getAttribute("style") ?? "").not.toContain("font-weight");
    expect(cell).toHaveAttribute("aria-selected", "false");
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("—");
  });

  it("keeps focus on the sheet tab when switching sheets from the keyboard", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    const inventory = screen.getByRole("tab", { name: "Inventory" });
    inventory.focus();

    await fireEvent.keyDown(inventory, { key: "ArrowRight" });
    const summary = screen.getByRole("tab", { name: "Summary" });
    await fireEvent.click(summary);
    expect(
      await screen.findByRole("gridcell", { name: "Total SKUs" }),
    ).toBeVisible();
    expect(summary).toHaveFocus();
  });

  it("keeps the selected cell when the active sheet tab is clicked again", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    await fireEvent.click(
      screen.getByRole("gridcell", { name: "Resistor kit" }),
    );
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("B2");

    await fireEvent.click(screen.getByRole("tab", { name: "Inventory" }));
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("B2");
    expect(
      screen.getByRole("gridcell", { name: "Resistor kit" }),
    ).toHaveAttribute("aria-selected", "true");
  });

  it("accepts className as an alias of class and exports the upstream name", async () => {
    render(XlsxEditorPreview, {
      ...DARK,
      data: inventoryBytes(),
      class: "from-class",
      className: "from-alias",
    });

    const editor = await screen.findByTestId("xlsx-editor");
    expect(editor).toHaveClass("from-class", "from-alias");
  });

  it("toggles bold on the selected cell", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();

    const bold = screen.getByRole("button", { name: "Bold" });
    expect(bold).toHaveAttribute("aria-pressed", "false");

    await fireEvent.click(
      screen.getByRole("gridcell", { name: "Resistor kit" }),
    );
    await fireEvent.click(bold);

    expect(bold).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("gridcell", { name: "Resistor kit" })).toHaveStyle(
      "font-weight: 700",
    );

    await fireEvent.click(bold);
    expect(bold).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.getByRole("gridcell", { name: "Resistor kit" }).style.fontWeight,
    ).not.toBe("700");
  });

  it("sets text alignment on the selected cell", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();

    await fireEvent.click(
      screen.getByRole("gridcell", { name: "Resistor kit" }),
    );
    await fireEvent.click(screen.getByRole("button", { name: "Align center" }));

    const cell = screen.getByRole("gridcell", { name: "Resistor kit" });
    expect(cell.style.textAlign).toBe("center");
    expect(
      screen.getByRole("button", { name: "Align center" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("sets a fill color on the selected cell", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();

    await fireEvent.click(
      screen.getByRole("gridcell", { name: "Resistor kit" }),
    );
    await fireEvent.input(screen.getByTestId("fill-color"), {
      target: { value: "#ff0000" },
    });

    expect(
      screen.getByRole("gridcell", { name: "Resistor kit" }).style
        .backgroundColor,
    ).toBe("rgb(255, 0, 0)");
  });

  it("exports the edited workbook through onExport", async () => {
    const onExport = vi.fn();
    render(XlsxEditor, {
      ...DARK,
      data: inventoryBytes(),
      fileName: "edited.xlsx",
      onExport,
    });
    await gridLoaded();

    await fireEvent.dblClick(
      screen.getByRole("gridcell", { name: "Resistor kit" }),
    );
    const input = await screen.findByTestId("cell-input");
    await fireEvent.input(input, { target: { value: "Resistor kit pro" } });
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(
      await screen.findByRole("gridcell", { name: "Resistor kit pro" }),
    ).toBeVisible();

    await fireEvent.click(screen.getByTestId("export-button"));
    await waitFor(() => expect(onExport).toHaveBeenCalledTimes(1));
    const [bytes, fileName] = onExport.mock.calls[0] as [Uint8Array, string];
    expect(fileName).toBe("edited.xlsx");

    const workbook = read(bytes, { type: "array" });
    expect(workbook.SheetNames).toEqual(["Inventory", "Summary"]);
    const rows = utils.sheet_to_json<unknown[]>(workbook.Sheets["Inventory"], {
      header: 1,
    });
    expect(rows[1]).toEqual(["A-9001", "Resistor kit pro", 120, "Reno"]);
  });

  it("switches sheets when a tab is clicked and keeps per-sheet edits", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();

    await fireEvent.dblClick(
      screen.getByRole("gridcell", { name: "Resistor kit" }),
    );
    const input = await screen.findByTestId("cell-input");
    await fireEvent.input(input, { target: { value: "Resistor kit pro" } });
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(
      await screen.findByRole("gridcell", { name: "Resistor kit pro" }),
    ).toBeVisible();

    await fireEvent.click(screen.getByRole("tab", { name: "Summary" }));
    expect(
      await screen.findByRole("gridcell", { name: "Total SKUs" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("gridcell", { name: "Resistor kit pro" }),
    ).not.toBeInTheDocument();

    await fireEvent.click(screen.getByRole("tab", { name: "Inventory" }));
    expect(
      await screen.findByRole("gridcell", { name: "Resistor kit pro" }),
    ).toBeVisible();
  });

  it("shows an empty state when neither src nor data is given", async () => {
    render(XlsxEditor, DARK);

    expect(await screen.findByText("No workbook to edit")).toBeVisible();
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  });

  it("shows an error for empty workbook bytes", async () => {
    render(XlsxEditor, { ...DARK, data: new Uint8Array(0) });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Cannot load workbook from empty data",
    );
  });

  it("reflects the parent-controlled dark mode and notifies on toggle", async () => {
    const onIsDarkChange = vi.fn();
    const { unmount } = render(XlsxEditor, {
      ...DARK,
      data: inventoryBytes(),
      isDark: false,
      onIsDarkChange,
    });

    const editor = await screen.findByTestId("xlsx-editor");
    expect(editor).toHaveAttribute("data-dark", "false");

    const toggle = await screen.findByRole("switch", {
      name: "Toggle dark mode",
    });
    await fireEvent.click(toggle);
    expect(onIsDarkChange).toHaveBeenCalledWith(true);
    unmount();

    render(XlsxEditor, { ...DARK, data: inventoryBytes(), isDark: true });
    expect(await screen.findByTestId("xlsx-editor")).toHaveAttribute(
      "data-dark",
      "true",
    );
  });
});

/** The cell at [row, col] (zero-based). */
function cellAt(row: number, col: number): HTMLElement {
  return document.querySelector(
    `[data-testid="editor-cell"][data-row="${row}"][data-col="${col}"]`,
  ) as HTMLElement;
}

/** A1 references of the cells marked aria-selected, row by row. */
function selectedRefs(): string[] {
  return [
    ...document.querySelectorAll<HTMLElement>(
      '[data-testid="editor-cell"][aria-selected="true"]',
    ),
  ].map(
    (cell) =>
      `${String.fromCharCode(65 + Number(cell.dataset.col))}${Number(cell.dataset.row) + 1}`,
  );
}

describe("XlsxEditor range selection", () => {
  it("extends the selection with Shift+arrows and collapses it with a plain arrow", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    const grid = screen.getByRole("grid");
    await fireEvent.click(cellAt(1, 1));

    await fireEvent.keyDown(grid, { key: "ArrowRight", shiftKey: true });
    await fireEvent.keyDown(grid, { key: "ArrowDown", shiftKey: true });

    expect(selectedRefs()).toEqual(["B2", "C2", "B3", "C3"]);
    const outline = screen.getByTestId("selection-outline");
    expect(outline).toHaveAttribute("data-range", "B2:C3");
    // The active cell follows the moving corner, as upstream's selectCell({ extend }) does.
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("C3");
    expect(grid).toHaveAttribute("aria-activedescendant", cellAt(2, 2).id);
    expect(grid).toHaveAttribute("aria-multiselectable", "true");

    await fireEvent.keyDown(grid, { key: "End", shiftKey: true });
    expect(outline).toHaveAttribute("data-range", "B2:D3");

    await fireEvent.keyDown(grid, { key: "ArrowLeft" });
    expect(selectedRefs()).toEqual(["C3"]);
    expect(screen.queryByTestId("selection-outline")).not.toBeInTheDocument();
  });

  it("selects a rectangle with Shift+click and with a pointer drag", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();

    await fireEvent.click(cellAt(3, 2));
    await fireEvent.pointerDown(cellAt(1, 0), { shiftKey: true });
    await fireEvent.click(cellAt(1, 0), { shiftKey: true });
    expect(screen.getByTestId("selection-outline")).toHaveAttribute(
      "data-range",
      "A2:C4",
    );

    await fireEvent.pointerDown(cellAt(0, 1));
    await fireEvent.pointerEnter(cellAt(1, 2), { buttons: 1 });
    await fireEvent.pointerEnter(cellAt(2, 3), { buttons: 1 });
    await fireEvent.pointerUp(cellAt(2, 3));
    expect(selectedRefs()).toEqual([
      "B1",
      "C1",
      "D1",
      "B2",
      "C2",
      "D2",
      "B3",
      "C3",
      "D3",
    ]);
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("D3");

    // Moving over cells after the button is released does not extend.
    await fireEvent.pointerEnter(cellAt(3, 3), { buttons: 0 });
    expect(screen.getByTestId("selection-outline")).toHaveAttribute(
      "data-range",
      "B1:D3",
    );
  });

  it("selects whole columns, rows, and the sheet from the headers and Ctrl/Cmd+A", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    const grid = screen.getByRole("grid");
    const outline = () => screen.getByTestId("selection-outline");

    await fireEvent.pointerDown(
      screen.getByRole("columnheader", { name: "B" }),
    );
    expect(outline()).toHaveAttribute("data-range", "B1:B4");
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("B1");
    await fireEvent.pointerDown(
      screen.getByRole("columnheader", { name: "C" }),
      { shiftKey: true },
    );
    expect(outline()).toHaveAttribute("data-range", "B1:C4");

    await fireEvent.pointerDown(screen.getByRole("rowheader", { name: "3" }));
    expect(outline()).toHaveAttribute("data-range", "A3:D3");
    await fireEvent.pointerEnter(screen.getByRole("rowheader", { name: "2" }), {
      buttons: 1,
    });
    expect(outline()).toHaveAttribute("data-range", "A2:D3");
    await fireEvent.pointerUp(screen.getByRole("rowheader", { name: "2" }));

    await fireEvent.pointerDown(
      screen.getByRole("columnheader", { name: "Row numbers" }),
    );
    expect(outline()).toHaveAttribute("data-range", "A1:D4");

    await fireEvent.click(cellAt(1, 1));
    expect(screen.queryByTestId("selection-outline")).not.toBeInTheDocument();
    await fireEvent.keyDown(grid, { key: "a", ctrlKey: true });
    expect(outline()).toHaveAttribute("data-range", "A1:D4");
    expect(screen.queryByTestId("cell-input")).not.toBeInTheDocument();
  });

  it("clears every cell of the range with Delete", async () => {
    const onCellChange = vi.fn();
    render(XlsxEditor, { ...DARK, data: inventoryBytes(), onCellChange });
    await gridLoaded();
    const grid = screen.getByRole("grid");
    await fireEvent.click(cellAt(1, 1));
    await fireEvent.keyDown(grid, { key: "ArrowDown", shiftKey: true });
    await fireEvent.keyDown(grid, { key: "ArrowRight", shiftKey: true });

    await fireEvent.keyDown(grid, { key: "Delete" });

    expect(rowTexts(document.body, 1)).toEqual(["A-9001", "", "", "Reno"]);
    expect(rowTexts(document.body, 2)).toEqual(["A-9002", "", "", "Austin"]);
    expect(rowTexts(document.body, 3)).toEqual([
      "A-9005",
      "Multimeter",
      "42",
      "Reno",
    ]);
    expect(onCellChange).toHaveBeenCalledTimes(4);
    expect(onCellChange).toHaveBeenCalledWith({
      sheet: "Inventory",
      row: 2,
      col: 2,
      value: null,
    });
  });

  it("applies bold, alignment and fill to the whole range", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    const grid = screen.getByRole("grid");
    await fireEvent.click(cellAt(1, 1));
    await fireEvent.keyDown(grid, { key: "ArrowRight", shiftKey: true });

    await fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    await fireEvent.click(screen.getByRole("button", { name: "Align right" }));
    await fireEvent.input(screen.getByTestId("fill-color"), {
      target: { value: "#00ff00" },
    });

    for (const cell of [cellAt(1, 1), cellAt(1, 2)]) {
      expect(cell).toHaveStyle("font-weight: 700");
      expect(cell.style.textAlign).toBe("right");
      expect(cell.style.backgroundColor).toBe("rgb(0, 255, 0)");
    }
    expect(cellAt(1, 3).style.fontWeight).not.toBe("700");
  });
});

describe("XlsxEditor undo and redo", () => {
  it("undoes and redoes a typed edit from the toolbar, restoring the selection", async () => {
    const onCellChange = vi.fn();
    render(XlsxEditor, { ...DARK, data: inventoryBytes(), onCellChange });
    await gridLoaded();
    const undo = screen.getByRole("button", { name: "Undo" });
    const redo = screen.getByRole("button", { name: "Redo" });
    expect(undo).toBeDisabled();
    expect(redo).toBeDisabled();

    await editCell("Resistor kit", "Fuse kit");
    await fireEvent.click(cellAt(3, 3));
    expect(undo).toBeEnabled();

    await fireEvent.click(undo);
    expect(rowTexts(document.body, 1)[1]).toBe("Resistor kit");
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("B2");
    expect(onCellChange).toHaveBeenLastCalledWith({
      sheet: "Inventory",
      row: 1,
      col: 1,
      value: "Resistor kit",
    });
    expect(undo).toBeDisabled();
    expect(redo).toBeEnabled();

    await fireEvent.click(redo);
    expect(rowTexts(document.body, 1)[1]).toBe("Fuse kit");
    expect(redo).toBeDisabled();
  });

  it("undoes with Ctrl/Cmd+Z and redoes with Ctrl/Cmd+Shift+Z and Ctrl+Y", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    const grid = screen.getByRole("grid");
    await editCell("120", "7");
    await editCell("85", "8");

    await fireEvent.keyDown(grid, { key: "z", ctrlKey: true });
    expect(rowTexts(document.body, 2)[2]).toBe("85");
    await fireEvent.keyDown(grid, { key: "z", metaKey: true });
    expect(rowTexts(document.body, 1)[2]).toBe("120");

    await fireEvent.keyDown(grid, { key: "Z", ctrlKey: true, shiftKey: true });
    expect(rowTexts(document.body, 1)[2]).toBe("7");
    await fireEvent.keyDown(grid, { key: "y", ctrlKey: true });
    expect(rowTexts(document.body, 2)[2]).toBe("8");
    expect(screen.queryByTestId("cell-input")).not.toBeInTheDocument();
  });

  it("undoes a range clear and a range style as single steps", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    const grid = screen.getByRole("grid");
    await fireEvent.click(cellAt(1, 1));
    await fireEvent.keyDown(grid, { key: "ArrowRight", shiftKey: true });
    await fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    await fireEvent.keyDown(grid, { key: "Delete" });
    expect(rowTexts(document.body, 1)).toEqual(["A-9001", "", "", "Reno"]);

    await fireEvent.keyDown(grid, { key: "z", ctrlKey: true });
    expect(rowTexts(document.body, 1)).toEqual([
      "A-9001",
      "Resistor kit",
      "120",
      "Reno",
    ]);
    expect(cellAt(1, 2)).toHaveStyle("font-weight: 700");
    expect(screen.getByTestId("selection-outline")).toHaveAttribute(
      "data-range",
      "B2:C2",
    );

    await fireEvent.keyDown(grid, { key: "z", ctrlKey: true });
    expect(cellAt(1, 1).style.fontWeight).not.toBe("700");
    expect(cellAt(1, 2).style.fontWeight).not.toBe("700");
  });

  it("merges one color-picker drag into one step", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    await fireEvent.click(cellAt(1, 1));
    const fill = screen.getByTestId("fill-color");
    await fireEvent.input(fill, { target: { value: "#ff0000" } });
    await fireEvent.input(fill, { target: { value: "#00ff00" } });
    await fireEvent.change(fill, { target: { value: "#00ff00" } });
    await fireEvent.input(fill, { target: { value: "#0000ff" } });

    await fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(cellAt(1, 1).style.backgroundColor).toBe("rgb(0, 255, 0)");
    await fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(cellAt(1, 1).style.backgroundColor).toBe("");
  });

  it("restores formula results and switches back to the sheet of the edit", async () => {
    render(XlsxEditor, { ...DARK, data: lanesBytes() });
    const lanes = await screen.findByRole("gridcell", { name: "Reno-Austin" });
    expect(lanes).toBeVisible();
    await editCell("4", "10");
    expect(rowTexts(document.body, 5)).toEqual(["", "Total", "13", "3300"]);

    await fireEvent.click(screen.getByRole("tab", { name: "Totals" }));
    expect(await screen.findByRole("gridcell", { name: "787" })).toBeVisible();
    await fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    expect(
      await screen.findByRole("gridcell", { name: "Reno-Austin" }),
    ).toBeVisible();
    expect(screen.getByRole("tab", { name: "Lanes" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(rowTexts(document.body, 5)).toEqual(["", "Total", "7", "3300"]);
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("C3");
  });

  it("forgets the history when the source changes", async () => {
    const { rerender } = render(XlsxEditor, {
      ...DARK,
      data: inventoryBytes(),
    });
    await gridLoaded();
    await editCell("Resistor kit", "Fuse kit");
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();

    await rerender({ ...DARK, data: inventoryBytes() });
    await gridLoaded();
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });
});

/** jsdom has no DataTransfer or ClipboardEvent: a map-backed stand-in. */
function clipboardData(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getData: (type: string) => data.get(type) ?? "",
    setData: (type: string, value: string) => void data.set(type, value),
    get types() {
      return [...data.keys()];
    },
  };
}

async function dispatchClipboard(
  target: Element,
  type: "copy" | "cut" | "paste",
  data: ReturnType<typeof clipboardData>,
): Promise<Event> {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: data });
  target.dispatchEvent(event);
  await tick();
  return event;
}

describe("XlsxEditor copy and paste", () => {
  it("copies the range as tab-separated text, an HTML table, and its own payload", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    const grid = screen.getByRole("grid");
    await fireEvent.click(cellAt(1, 1));
    await fireEvent.keyDown(grid, { key: "ArrowDown", shiftKey: true });
    await fireEvent.keyDown(grid, { key: "ArrowRight", shiftKey: true });

    const data = clipboardData();
    const event = await dispatchClipboard(grid, "copy", data);

    expect(event.defaultPrevented).toBe(true);
    expect(data.data.get("text/plain")).toBe(
      "Resistor kit\t120\nCapacitor set\t85",
    );
    expect(data.data.get("text/html")).toContain(
      "<td>Capacitor set</td><td>85</td>",
    );
    const payload = JSON.parse(
      data.data.get("application/x-extend-xlsx-range+json") ?? "{}",
    );
    expect(payload).toMatchObject({ rows: 2, cols: 2 });
    expect(payload.cells[1]).toEqual({
      rowOffset: 0,
      colOffset: 1,
      value: 120,
    });
  });

  it("pastes rows copied from another spreadsheet at the active cell, as one undo step", async () => {
    const onCellChange = vi.fn();
    render(XlsxEditor, { ...DARK, data: inventoryBytes(), onCellChange });
    await gridLoaded();
    const grid = screen.getByRole("grid");
    await fireEvent.click(cellAt(2, 2));

    const event = await dispatchClipboard(
      grid,
      "paste",
      clipboardData({
        "text/plain": '7\tTRUE\tnew bin\r\n=C3*2\t"two\nlines"\t\r\n',
      }),
    );

    expect(event.defaultPrevented).toBe(true);
    expect(rowTexts(document.body, 2)).toEqual([
      "A-9002",
      "Capacitor set",
      "7",
      "TRUE",
      "new bin",
    ]);
    expect(rowTexts(document.body, 3)).toEqual([
      "A-9005",
      "Multimeter",
      "14",
      "two\nlines",
      "",
    ]);
    expect(screen.getByTestId("selection-outline")).toHaveAttribute(
      "data-range",
      "C3:E4",
    );
    expect(screen.getByTestId("active-cell-address")).toHaveTextContent("C3");
    expect(onCellChange).toHaveBeenCalledWith({
      sheet: "Inventory",
      row: 3,
      col: 2,
      value: "=C3*2",
    });

    await fireEvent.keyDown(grid, { key: "z", ctrlKey: true });
    expect(rowTexts(document.body, 2).slice(0, 4)).toEqual([
      "A-9002",
      "Capacitor set",
      "85",
      "Austin",
    ]);
    expect(rowTexts(document.body, 3).slice(0, 4)).toEqual([
      "A-9005",
      "Multimeter",
      "42",
      "Reno",
    ]);
  });

  it("moves a copied formula's relative references by the paste offset, as Excel, with or without the payload", async () => {
    render(XlsxEditor, { ...DARK, data: lanesBytes() });
    expect(
      await screen.findByRole("gridcell", { name: "Reno-Austin" }),
    ).toBeVisible();
    const grid = screen.getByRole("grid");
    // C6 holds =SUM(C3:C5).
    await fireEvent.click(cellAt(5, 2));
    const copied = clipboardData();
    await dispatchClipboard(grid, "copy", copied);
    expect(copied.data.get("text/plain")).toBe("7");

    // One row up and one column right: D5.
    await fireEvent.click(cellAt(4, 3));
    await dispatchClipboard(grid, "paste", copied);
    expect(screen.getByTestId("formula-bar")).toHaveValue("=SUM(D2:D4)");
    expect(cellAt(4, 3)).toHaveTextContent("1650");

    // Some browsers drop custom types: the text alone still matches the copy.
    await fireEvent.click(cellAt(4, 2));
    await dispatchClipboard(
      grid,
      "paste",
      clipboardData({ "text/plain": "7" }),
    );
    expect(screen.getByTestId("formula-bar")).toHaveValue("=SUM(C2:C4)");
    expect(cellAt(4, 2)).toHaveTextContent("4");
  });

  it("keeps a cut formula's references when it is moved, as Excel", async () => {
    render(XlsxEditor, { ...DARK, data: lanesBytes() });
    await screen.findByRole("gridcell", { name: "Reno-Austin" });
    const grid = screen.getByRole("grid");
    await fireEvent.click(cellAt(5, 2));
    const cut = clipboardData();
    await dispatchClipboard(grid, "cut", cut);
    await fireEvent.click(cellAt(4, 3));
    await dispatchClipboard(grid, "paste", cut);
    expect(screen.getByTestId("formula-bar")).toHaveValue("=SUM(C3:C5)");
    expect(cellAt(4, 3)).toHaveTextContent("7");
    expect(cellAt(5, 2)).toHaveTextContent("");
  });

  /** Sheet1: A1 5, B1 =A1. Sheet2: A1 =Sheet1!A1*2. */
  function dependentsBytes(): Uint8Array {
    const workbook = utils.book_new();
    utils.book_append_sheet(
      workbook,
      {
        "!ref": "A1:D2",
        A1: { t: "n", v: 5 },
        B1: { t: "n", v: 5, f: "A1" },
      },
      "Sheet1",
    );
    utils.book_append_sheet(
      workbook,
      { "!ref": "A1", A1: { t: "n", v: 10, f: "Sheet1!A1*2" } },
      "Sheet2",
    );
    return new Uint8Array(
      write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
    );
  }

  it("points formulas that depend on cut cells at their new place, on every sheet, as one undo step", async () => {
    const onCellChange = vi.fn();
    const onExport = vi.fn();
    render(XlsxEditor, {
      ...DARK,
      data: dependentsBytes(),
      onCellChange,
      onExport,
    });
    await waitFor(() => expect(cellAt(0, 0)).toHaveTextContent("5"));
    const grid = screen.getByRole("grid");
    await fireEvent.click(cellAt(0, 0));
    const cut = clipboardData();
    await dispatchClipboard(grid, "cut", cut);
    await fireEvent.click(cellAt(0, 2));
    await dispatchClipboard(grid, "paste", cut);

    expect(cellAt(0, 0)).toHaveTextContent("");
    expect(cellAt(0, 2)).toHaveTextContent("5");
    await fireEvent.click(cellAt(0, 1));
    expect(screen.getByTestId("formula-bar")).toHaveValue("=C1");
    expect(cellAt(0, 1)).toHaveTextContent("5");
    expect(onCellChange).toHaveBeenCalledWith({
      sheet: "Sheet2",
      row: 0,
      col: 0,
      value: "=Sheet1!C1*2",
    });

    // One undo puts the moved cell and its dependents back.
    onCellChange.mockClear();
    await fireEvent.keyDown(grid, { key: "z", ctrlKey: true });
    expect(cellAt(0, 0)).toHaveTextContent("5");
    expect(cellAt(0, 2)).toHaveTextContent("");
    await fireEvent.click(cellAt(0, 1));
    expect(screen.getByTestId("formula-bar")).toHaveValue("=A1");
    expect(cellAt(0, 1)).toHaveTextContent("5");
    expect(onCellChange).toHaveBeenCalledWith({
      sheet: "Sheet2",
      row: 0,
      col: 0,
      value: "=Sheet1!A1*2",
    });

    // Redo, then export: the dependents are saved pointing at C1, with C1's value.
    await fireEvent.keyDown(grid, { key: "y", ctrlKey: true });
    const workbook = await exportedWorkbook(onExport);
    const sheet1 = workbook.Sheets.Sheet1!;
    expect(sheet1.B1).toMatchObject({ f: "C1", v: 5 });
    expect(sheet1.C1).toMatchObject({ v: 5 });
    expect(workbook.Sheets.Sheet2!.A1).toMatchObject({ f: "Sheet1!C1*2" });
  });

  it("moves a cut formula's references to cells cut with it, as Excel", async () => {
    render(XlsxEditor, { ...DARK, data: dependentsBytes() });
    await waitFor(() => expect(cellAt(0, 0)).toHaveTextContent("5"));
    const grid = screen.getByRole("grid");
    // Cut A1:B1 (B1 is =A1) and paste at A2.
    await fireEvent.click(cellAt(0, 0));
    await fireEvent.keyDown(grid, { key: "ArrowRight", shiftKey: true });
    const cut = clipboardData();
    await dispatchClipboard(grid, "cut", cut);
    await fireEvent.click(cellAt(1, 0));
    await dispatchClipboard(grid, "paste", cut);

    expect(cellAt(0, 0)).toHaveTextContent("");
    expect(cellAt(0, 1)).toHaveTextContent("");
    expect(cellAt(1, 0)).toHaveTextContent("5");
    await fireEvent.click(cellAt(1, 1));
    expect(screen.getByTestId("formula-bar")).toHaveValue("=A2");
    expect(cellAt(1, 1)).toHaveTextContent("5");

    await fireEvent.keyDown(grid, { key: "z", ctrlKey: true });
    await fireEvent.click(cellAt(0, 1));
    expect(screen.getByTestId("formula-bar")).toHaveValue("=A1");
    expect(cellAt(1, 1)).toHaveTextContent("");
  });

  it("points a formula cut to another sheet at the source sheet for cells it left behind", async () => {
    render(XlsxEditor, { ...DARK, data: dependentsBytes() });
    await waitFor(() => expect(cellAt(0, 0)).toHaveTextContent("5"));
    const grid = screen.getByRole("grid");
    // Cut B1 (=A1) alone; A1 stays on Sheet1.
    await fireEvent.click(cellAt(0, 1));
    const cut = clipboardData();
    await dispatchClipboard(grid, "cut", cut);
    await fireEvent.click(screen.getByRole("tab", { name: "Sheet2" }));
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "Sheet2" })).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
    await fireEvent.click(cellAt(0, 0));
    await dispatchClipboard(screen.getByRole("grid"), "paste", cut);

    expect(screen.getByTestId("formula-bar")).toHaveValue("=Sheet1!A1");
    await fireEvent.click(screen.getByRole("tab", { name: "Sheet1" }));
    await waitFor(() => expect(cellAt(0, 0)).toHaveTextContent("5"));
    expect(cellAt(0, 1)).toHaveTextContent("");
  });

  it("moves cut cells when they are pasted, and Escape cancels the cut", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    const grid = screen.getByRole("grid");
    await fireEvent.click(cellAt(1, 1));
    await fireEvent.keyDown(grid, { key: "ArrowRight", shiftKey: true });

    const cut = clipboardData();
    await dispatchClipboard(grid, "cut", cut);
    // Like Excel, nothing moves until the paste.
    expect(rowTexts(document.body, 1)).toEqual([
      "A-9001",
      "Resistor kit",
      "120",
      "Reno",
    ]);
    expect(screen.getByTestId("cut-outline")).toHaveAttribute(
      "data-range",
      "B2:C2",
    );

    await fireEvent.click(cellAt(3, 2));
    await dispatchClipboard(grid, "paste", cut);
    expect(rowTexts(document.body, 1)).toEqual(["A-9001", "", "", "Reno"]);
    expect(rowTexts(document.body, 3)).toEqual([
      "A-9005",
      "Multimeter",
      "Resistor kit",
      "120",
    ]);
    expect(screen.queryByTestId("cut-outline")).not.toBeInTheDocument();

    // One undo puts both the source and the destination back.
    await fireEvent.keyDown(grid, { key: "z", ctrlKey: true });
    expect(rowTexts(document.body, 1)).toEqual([
      "A-9001",
      "Resistor kit",
      "120",
      "Reno",
    ]);
    expect(rowTexts(document.body, 3)).toEqual([
      "A-9005",
      "Multimeter",
      "42",
      "Reno",
    ]);

    // After Escape, pasting the same clipboard copies instead of moving.
    await fireEvent.click(cellAt(1, 1));
    await dispatchClipboard(grid, "cut", cut);
    await fireEvent.keyDown(grid, { key: "Escape" });
    expect(screen.queryByTestId("cut-outline")).not.toBeInTheDocument();
    await fireEvent.click(cellAt(3, 3));
    await dispatchClipboard(grid, "paste", cut);
    expect(rowTexts(document.body, 1)[1]).toBe("Resistor kit");
    expect(rowTexts(document.body, 3)[3]).toBe("Resistor kit");
  });

  it("leaves clipboard events in the cell editor to the input", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    await fireEvent.dblClick(cellAt(1, 1));
    const input = await screen.findByTestId("cell-input");

    const event = await dispatchClipboard(
      input,
      "paste",
      clipboardData({ "text/plain": "x\ty" }),
    );

    expect(event.defaultPrevented).toBe(false);
    expect(rowTexts(document.body, 1)[2]).toBe("120");
  });
});

/** Merged: A1:B2 merged ("M"), C1:C3 and A3:B3 filled; plus a tall merge A5:A44 ("Tall") over 60 rows. */
function mergedBytes(): Uint8Array {
  const rows: (string | null)[][] = [
    ["M", null, "c1"],
    [null, null, "c2"],
    ["a3", "b3", "c3"],
    [null, null, null],
    ["Tall", "r5", null],
  ];
  for (let row = 5; row < 60; row += 1) rows.push([null, `r${row + 1}`, null]);
  const sheet = utils.aoa_to_sheet(rows);
  sheet["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 1, c: 1 } },
    { s: { r: 4, c: 0 }, e: { r: 43, c: 0 } },
  ];
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, sheet, "Merged");
  return new Uint8Array(
    write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
  );
}

describe("XlsxEditor merges", () => {
  it("keeps a tall merge drawn after its first row scrolls out of the window", async () => {
    render(XlsxEditor, { ...DARK, data: mergedBytes() });
    await screen.findByRole("gridcell", { name: "Tall" });
    const viewport = document.querySelector(
      '[data-testid="virtual-viewport"]',
    ) as HTMLElement;
    // Row 31 at the top: rows 5 to 25 are out of the window, the merge reaches row 44.
    viewport.scrollTop = 30 * 34;
    viewport.dispatchEvent(new Event("scroll"));
    await tick();
    // Row 5, the merge's own row, is out of the window; the merge is still drawn, once.
    expect(document.querySelector('[data-row-index="4"]')).toBeNull();
    expect(screen.getAllByRole("gridcell", { name: "Tall" })).toHaveLength(1);
    expect(cellAt(4, 0)).toHaveTextContent("Tall");
    // Scrolled back up, it is drawn from its own row again.
    viewport.scrollTop = 0;
    viewport.dispatchEvent(new Event("scroll"));
    await tick();
    expect(screen.getAllByRole("gridcell", { name: "Tall" })).toHaveLength(1);
    expect(cellAt(4, 0).closest("[data-row-index]")).toHaveAttribute("data-row-index", "4");
  });

  it("moves the active cell onto a merge's top-left cell and off the merge in one press", async () => {
    render(XlsxEditor, { ...DARK, data: mergedBytes() });
    await screen.findByRole("gridcell", { name: "M" });
    const grid = screen.getByRole("grid");
    const active = () => {
      const id = grid.getAttribute("aria-activedescendant");
      const cell = id ? document.getElementById(id) : null;
      return cell ? `${cell.dataset.row}:${cell.dataset.col}` : null;
    };
    await fireEvent.click(cellAt(1, 2));
    // B2 is under the merge: the move lands on A1.
    await fireEvent.keyDown(grid, { key: "ArrowLeft" });
    expect(active()).toBe("0:0");
    // From the merge, one press leaves it: down to A3, right to C1.
    await fireEvent.keyDown(grid, { key: "ArrowDown" });
    expect(active()).toBe("2:0");
    await fireEvent.keyDown(grid, { key: "ArrowUp" });
    expect(active()).toBe("0:0");
    await fireEvent.keyDown(grid, { key: "ArrowRight" });
    expect(active()).toBe("0:2");
    // Typing edits the shown cell, never a hidden one.
    await fireEvent.keyDown(grid, { key: "ArrowLeft" });
    await fireEvent.keyDown(grid, { key: "x" });
    expect(screen.getByTestId("cell-input")).toHaveAccessibleName("Edit A1");
  });
});

describe("XlsxEditor sources and export", () => {
  it("reports an export that could not download when there is no onExport", async () => {
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    await fireEvent.click(screen.getByTestId("export-button"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/download/i);
  });

  it("drops an upload once the source changes, even if the old source comes back", async () => {
    const first = inventoryBytes();
    const view = render(XlsxEditor, { ...DARK, data: first, fileName: "first.xlsx" });
    await gridLoaded();
    const file = new File([lanesBytes() as Uint8Array<ArrayBuffer>], "lanes.xlsx");
    await fireEvent.change(screen.getByLabelText("Upload workbook file"), {
      target: { files: [file] },
    });
    await screen.findByRole("gridcell", { name: "Reno-Austin" });
    await view.rerender({ ...DARK, data: formattedBytes(), fileName: "first.xlsx" });
    await screen.findByRole("gridcell", { name: "North" });
    await view.rerender({ ...DARK, data: first, fileName: "first.xlsx" });
    await gridLoaded();
    expect(screen.getByTestId("workbook-name")).toHaveTextContent("first.xlsx");
  });

  it("does not merge or unmerge when the file's merges could not be read", async () => {
    vi.mocked(readWorkbookFormatting).mockResolvedValueOnce({ styles: [], sheets: {} });
    render(XlsxEditor, { ...DARK, data: inventoryBytes() });
    await gridLoaded();
    await fireEvent.click(cellAt(1, 1));
    await fireEvent.keyDown(screen.getByRole("grid"), { key: "ArrowRight", shiftKey: true });
    expect(screen.getByRole("button", { name: "Merge & Center" })).toBeDisabled();
  });
});
