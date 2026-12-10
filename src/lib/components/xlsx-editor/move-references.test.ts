// MIT License — Svelte 5 port of Extend UI xlsx-editor. Upstream: extend-hq/ui (MIT).
// Unit tests for rewriting references to cut-and-pasted cells: run in the Vitest node project.
import { describe, expect, it } from "vitest";
import { moveFormulaReferences, type CellMove } from "./move-references.js";

/** Cut A1:B2 on Sheet1, pasted with its top-left at C3 of the same sheet. */
const sameSheet: CellMove = {
  fromSheet: "Sheet1",
  toSheet: "Sheet1",
  range: { start: { row: 0, col: 0 }, end: { row: 1, col: 1 } },
  rowOffset: 2,
  colOffset: 2,
};

describe("moveFormulaReferences", () => {
  it("moves a single-cell reference inside the cut range by the paste offset", () => {
    expect(moveFormulaReferences("A1", "Sheet1", sameSheet)).toBe("C3");
    expect(moveFormulaReferences("B2*2+A1", "Sheet1", sameSheet)).toBe("D4*2+C3");
  });

  it("leaves references outside the cut range alone", () => {
    expect(moveFormulaReferences("C1+A3+Z99", "Sheet1", sameSheet)).toBe("C1+A3+Z99");
  });

  it("keeps $ anchors, and moves anchored references too, as Excel does on a cut", () => {
    expect(moveFormulaReferences("$A$1+A$2+$B1", "Sheet1", sameSheet)).toBe("$C$3+C$4+$D3");
  });

  it("moves a range entirely inside the cut range", () => {
    expect(moveFormulaReferences("SUM(A1:B2)", "Sheet1", sameSheet)).toBe("SUM(C3:D4)");
    expect(moveFormulaReferences("SUM($A$1:A2)", "Sheet1", sameSheet)).toBe("SUM($C$3:C4)");
  });

  it("leaves a range that only partly overlaps the cut range unchanged", () => {
    expect(moveFormulaReferences("SUM(A1:A5)", "Sheet1", sameSheet)).toBe("SUM(A1:A5)");
    expect(moveFormulaReferences("SUM(B2:C3)", "Sheet1", sameSheet)).toBe("SUM(B2:C3)");
  });

  it("only moves unqualified references of a formula on the cut sheet", () => {
    expect(moveFormulaReferences("A1", "Sheet2", sameSheet)).toBe("A1");
  });

  it("moves references qualified with the cut sheet from other sheets", () => {
    expect(moveFormulaReferences("Sheet1!A1+A1", "Sheet2", sameSheet)).toBe("Sheet1!C3+A1");
    expect(moveFormulaReferences("sheet1!$B$2", "Sheet2", sameSheet)).toBe("sheet1!$D$4");
    expect(moveFormulaReferences("SUM(Sheet1!A1:B2)", "Sheet2", sameSheet)).toBe("SUM(Sheet1!C3:D4)");
    expect(moveFormulaReferences("Other!A1", "Sheet2", sameSheet)).toBe("Other!A1");
  });

  it("moves references to a quoted sheet name", () => {
    const move: CellMove = { ...sameSheet, fromSheet: "My Data", toSheet: "My Data" };
    expect(moveFormulaReferences("'My Data'!A1*2", "Sheet2", move)).toBe("'My Data'!C3*2");
    expect(moveFormulaReferences("A1", "My Data", move)).toBe("C3");
  });

  it("qualifies a moved reference with the destination sheet when the paste is on another sheet", () => {
    const move: CellMove = { ...sameSheet, toSheet: "Q4 Totals" };
    expect(moveFormulaReferences("A1+C1", "Sheet1", move)).toBe("'Q4 Totals'!C3+C1");
    expect(moveFormulaReferences("Sheet1!A1", "Sheet2", { ...sameSheet, toSheet: "Sheet3" })).toBe("Sheet3!C3");
    expect(moveFormulaReferences("SUM(A1:B2)", "Sheet1", { ...sameSheet, toSheet: "Sheet3" })).toBe(
      "SUM(Sheet3!C3:D4)",
    );
  });

  it("leaves text in quotes, function names and other names untouched", () => {
    expect(moveFormulaReferences('"A1"&A1', "Sheet1", sameSheet)).toBe('"A1"&C3');
    expect(moveFormulaReferences('"say ""A1"""&B2', "Sheet1", sameSheet)).toBe('"say ""A1"""&D4');
    expect(moveFormulaReferences("LOG10(A1)", "Sheet1", sameSheet)).toBe("LOG10(C3)");
    expect(moveFormulaReferences("YTD1+A1", "Sheet1", sameSheet)).toBe("YTD1+C3");
    expect(moveFormulaReferences("1E2+A1", "Sheet1", sameSheet)).toBe("1E2+C3");
  });

  it("leaves external, 3D, structured and error references untouched", () => {
    expect(moveFormulaReferences("[1]Sheet1!A1", "Sheet1", sameSheet)).toBe("[1]Sheet1!A1");
    expect(moveFormulaReferences("'[1]Sheet1'!A1", "Sheet1", sameSheet)).toBe("'[1]Sheet1'!A1");
    expect(moveFormulaReferences("SUM(Sheet1:Sheet3!A1)", "Sheet2", sameSheet)).toBe("SUM(Sheet1:Sheet3!A1)");
    expect(moveFormulaReferences("Table1[A1]+A1", "Sheet1", sameSheet)).toBe("Table1[A1]+C3");
    expect(moveFormulaReferences("IFERROR(#REF!,A1)", "Sheet1", sameSheet)).toBe("IFERROR(#REF!,C3)");
  });

  it("leaves whole columns and rows alone in a formula that stays put", () => {
    expect(moveFormulaReferences("SUM(A:A)+SUM(1:2)", "Sheet1", sameSheet)).toBe("SUM(A:A)+SUM(1:2)");
    expect(moveFormulaReferences("SUM(Sheet1!A:A)", "Sheet2", sameSheet)).toBe("SUM(Sheet1!A:A)");
  });

  it("returns the formula unchanged when the move has no effect", () => {
    const still: CellMove = { ...sameSheet, rowOffset: 0, colOffset: 0 };
    expect(moveFormulaReferences("A1", "Sheet1", still)).toBe("A1");
  });
});

describe("moveFormulaReferences on a moved formula", () => {
  const moving = { moving: true } as const;

  it("moves references to cells cut with it, and keeps the rest, on the same sheet", () => {
    expect(moveFormulaReferences("A1+B2+Z9", "Sheet1", sameSheet, moving)).toBe("C3+D4+Z9");
    expect(moveFormulaReferences("SUM(A1:B2)+SUM(A1:A5)", "Sheet1", sameSheet, moving)).toBe(
      "SUM(C3:D4)+SUM(A1:A5)",
    );
  });

  it("on another sheet, moves cut references unqualified and points the rest at the source sheet", () => {
    const move: CellMove = { ...sameSheet, toSheet: "Sheet2" };
    expect(moveFormulaReferences("A1+C1", "Sheet1", move, moving)).toBe("C3+Sheet1!C1");
    expect(moveFormulaReferences("$A$1*$C$1", "Sheet1", move, moving)).toBe("$C$3*Sheet1!$C$1");
    expect(moveFormulaReferences("SUM(A1:B2)+SUM(A1:A5)", "Sheet1", move, moving)).toBe(
      "SUM(C3:D4)+SUM(Sheet1!A1:A5)",
    );
    expect(moveFormulaReferences("SUM(A:A)+SUM($1:$2)", "Sheet1", move, moving)).toBe(
      "SUM(Sheet1!A:A)+SUM(Sheet1!$1:$2)",
    );
  });

  it("keeps qualified, quoted and non-cell parts of a formula moved to another sheet", () => {
    const move: CellMove = { ...sameSheet, toSheet: "Sheet2" };
    expect(moveFormulaReferences("Other!C1+Sheet1!C1", "Sheet1", move, moving)).toBe("Other!C1+Sheet1!C1");
    expect(moveFormulaReferences("Sheet1!A1+Other!A:A", "Sheet1", move, moving)).toBe("Sheet2!C3+Other!A:A");
    expect(moveFormulaReferences('LOG10(C1)&"C1"&YTD1', "Sheet1", move, moving)).toBe(
      'LOG10(Sheet1!C1)&"C1"&YTD1',
    );
  });

  it("quotes the source sheet when it needs it", () => {
    const move: CellMove = { ...sameSheet, fromSheet: "My Data", toSheet: "Sheet2" };
    expect(moveFormulaReferences("C1*A1", "My Data", move, moving)).toBe("'My Data'!C1*C3");
    const tricky: CellMove = { ...sameSheet, fromSheet: "Bob's", toSheet: "Sheet2" };
    expect(moveFormulaReferences("C1", "Bob's", tricky, moving)).toBe("'Bob''s'!C1");
  });
});
