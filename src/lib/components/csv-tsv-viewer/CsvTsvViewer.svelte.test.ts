// MIT License — Svelte 5 port of Extend UI csv-viewer. Upstream: extend-hq/ui (MIT).
// Component tests: run in the Vitest client (jsdom) project.
import { describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import CsvTsvViewer from "./CsvTsvViewer.svelte";
import { CsvViewer } from "./index.js";

const SAMPLE_CSV = `Invoice,Customer,Status
INV-1001,Northstar Supply,Approved
INV-1002,Bluebird Medical,Needs review
INV-1003,Aster Logistics,Approved`;

/** Captures anchor-click downloads as { name, type, text }; call restore() after. */
function captureDownloads() {
  const saved: { name: string; type: string; text: string }[] = [];
  const blobs = new Map<string, Blob>();
  let next = 0;
  const create = vi.fn((blob: Blob) => {
    const url = `blob:csv-${(next += 1)}`;
    blobs.set(url, blob);
    return url;
  });
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = create;
  URL.revokeObjectURL = vi.fn();
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(function (this: HTMLAnchorElement) {
      const blob = blobs.get(this.href);
      if (!blob) return;
      const entry = { name: this.download, type: blob.type, text: "" };
      saved.push(entry);
      void blob.text().then((text) => (entry.text = text));
    });
  return Object.assign(saved, {
    restore() {
      click.mockRestore();
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    },
  });
}

function dataRows(container: HTMLElement): NodeListOf<HTMLElement> {
  return container.querySelectorAll("tbody tr[data-row-index]");
}

/** Opens the search popover and types a query; resolves once results settle. */
async function search(
  query: string,
  expectedLabel: string,
): Promise<HTMLElement> {
  const trigger = await screen.findByRole("button", { name: "Search CSV" });
  // Disabled until the data has parsed.
  await waitFor(() => expect(trigger).toBeEnabled());
  await fireEvent.click(trigger);
  const panel = screen.getByRole("dialog", { name: "Search CSV" });
  const input = within(panel).getByRole("searchbox", { name: "Search CSV" });
  await fireEvent.input(input, { target: { value: query } });
  await waitFor(() =>
    expect(screen.getByTestId("search-result-label")).toHaveTextContent(
      expectedLabel,
    ),
  );
  return panel;
}

describe("CsvTsvViewer", () => {
  it("lets keyboard users focus the scrollable table", async () => {
    render(CsvTsvViewer, { data: SAMPLE_CSV });
    await screen.findByRole("cell", { name: "INV-1001" });

    const viewport = screen.getByRole("group", { name: "CSV table" });
    expect(viewport).toHaveAttribute("tabindex", "0");
    viewport.focus();
    expect(viewport).toHaveFocus();
  });

  it("renders CSV headers and rows", async () => {
    const { container } = render(CsvTsvViewer, { data: SAMPLE_CSV });

    expect(
      await screen.findByRole("columnheader", { name: "Invoice" }),
    ).toBeVisible();
    expect(
      screen.getByRole("columnheader", { name: "Customer" }),
    ).toBeVisible();
    expect(screen.getByRole("cell", { name: "INV-1001" })).toBeVisible();
    expect(
      screen.getByRole("cell", { name: "Bluebird Medical" }),
    ).toBeVisible();
    expect(dataRows(container)).toHaveLength(3);
  });

  it("parses TSV input", async () => {
    render(CsvTsvViewer, { data: "name\tage\nAda\t36\nGrace\t85" });

    expect(
      await screen.findByRole("columnheader", { name: "name" }),
    ).toBeVisible();
    expect(screen.getByRole("cell", { name: "Grace" })).toBeVisible();
    expect(screen.getByRole("cell", { name: "85" })).toBeVisible();
  });

  it("opens a find popover only when search is enabled", async () => {
    const { unmount } = render(CsvTsvViewer, { data: SAMPLE_CSV });
    await screen.findByRole("cell", { name: "INV-1001" });
    expect(
      screen.queryByRole("button", { name: "Search CSV" }),
    ).not.toBeInTheDocument();
    unmount();

    render(CsvTsvViewer, { data: SAMPLE_CSV, search: true });
    const trigger = await screen.findByRole("button", { name: "Search CSV" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("dialog", { name: "Search CSV" }),
    ).not.toBeInTheDocument();
    await fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("searchbox", { name: "Search CSV" })).toHaveFocus();
    expect(screen.getByTestId("search-result-label")).toHaveTextContent(
      "No search",
    );
  });

  it("selects only the active match and keeps every row, like upstream", async () => {
    const { container } = render(CsvTsvViewer, {
      data: SAMPLE_CSV,
      search: true,
    });
    await search("approved", "1 / 2");

    // Rows are not filtered: upstream searches cells in place.
    expect(dataRows(container)).toHaveLength(3);
    // Upstream selects the active result's cell; other matches are not marked.
    const active = container.querySelectorAll("td[data-search-active]");
    expect([...active].map((cell) => cell.textContent?.trim())).toEqual([
      "Approved",
    ]);
    expect(active[0]?.closest("tr")?.dataset.rowIndex).toBe("0");
    expect(
      container.querySelectorAll("td.match, td[data-search-match]"),
    ).toHaveLength(0);
    expect(screen.getByTestId("search-result-address")).toHaveTextContent(
      "Status!C1",
    );
  });

  it("closes the find popover on Escape and returns focus to the trigger, like upstream", async () => {
    render(CsvTsvViewer, { data: SAMPLE_CSV, search: true });
    const panel = await search("approved", "1 / 2");
    const input = within(panel).getByRole("searchbox", { name: "Search CSV" });
    expect(input).toHaveFocus();

    await fireEvent.keyDown(input, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "Search CSV" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search CSV" })).toHaveFocus();
  });

  it("closes the find popover on an outside click, like upstream", async () => {
    render(CsvTsvViewer, { data: SAMPLE_CSV, search: true });
    const panel = await search("approved", "1 / 2");

    // A click inside keeps it open.
    await fireEvent.pointerDown(
      within(panel).getByRole("button", { name: "Next result" }),
    );
    expect(screen.getByRole("dialog", { name: "Search CSV" })).toBeVisible();

    await fireEvent.pointerDown(screen.getByRole("cell", { name: "INV-1002" }));
    expect(
      screen.queryByRole("dialog", { name: "Search CSV" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search CSV" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("closes the find popover and resets the search when data changes", async () => {
    const { container, rerender } = render(CsvTsvViewer, {
      data: SAMPLE_CSV,
      search: true,
    });
    await search("approved", "1 / 2");

    await rerender({ data: "Load,Status\nL-1,Approved" });
    expect(await screen.findByRole("cell", { name: "L-1" })).toBeVisible();
    expect(
      screen.queryByRole("dialog", { name: "Search CSV" }),
    ).not.toBeInTheDocument();
    expect(container.querySelector("td[data-search-active]")).toBeNull();

    await fireEvent.click(screen.getByRole("button", { name: "Search CSV" }));
    expect(screen.getByRole("searchbox", { name: "Search CSV" })).toHaveValue(
      "",
    );
    expect(screen.getByTestId("search-result-label")).toHaveTextContent(
      "No search",
    );
  });

  it("steps through results with next and previous, wrapping around", async () => {
    const { container } = render(CsvTsvViewer, {
      data: SAMPLE_CSV,
      search: true,
    });
    const panel = await search("approved", "1 / 2");
    const activeText = () =>
      container.querySelector("td[data-search-active]")?.closest("tr")?.dataset
        .rowIndex;

    await fireEvent.click(
      within(panel).getByRole("button", { name: "Next result" }),
    );
    expect(screen.getByTestId("search-result-label")).toHaveTextContent(
      "2 / 2",
    );
    expect(screen.getByTestId("search-result-address")).toHaveTextContent(
      "Status!C3",
    );
    expect(activeText()).toBe("2");

    await fireEvent.click(
      within(panel).getByRole("button", { name: "Next result" }),
    );
    expect(screen.getByTestId("search-result-label")).toHaveTextContent(
      "1 / 2",
    );

    await fireEvent.click(
      within(panel).getByRole("button", { name: "Previous result" }),
    );
    expect(screen.getByTestId("search-result-label")).toHaveTextContent(
      "2 / 2",
    );

    // Enter goes forward, Shift+Enter back, like upstream.
    const input = within(panel).getByRole("searchbox", { name: "Search CSV" });
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("search-result-label")).toHaveTextContent(
      "1 / 2",
    );
    await fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(screen.getByTestId("search-result-label")).toHaveTextContent(
      "2 / 2",
    );
  });

  it("reports no results and clears the search", async () => {
    const { container } = render(CsvTsvViewer, {
      data: SAMPLE_CSV,
      search: true,
    });
    const panel = await search("zzz-no-such-customer", "No results");
    expect(
      within(panel).getByRole("button", { name: "Next result" }),
    ).toBeDisabled();

    await fireEvent.click(within(panel).getByRole("button", { name: "Clear" }));
    expect(
      within(panel).getByRole("searchbox", { name: "Search CSV" }),
    ).toHaveValue("");
    expect(screen.getByTestId("search-result-label")).toHaveTextContent(
      "No search",
    );
    expect(container.querySelector("td[data-search-active]")).toBeNull();
  });

  it("scrolls the active match into view in a long table", async () => {
    const lines = ["id,value"];
    for (let i = 0; i < 1000; i += 1) lines.push(`row-${i},value-${i}`);
    render(CsvTsvViewer, { data: lines.join("\n"), search: true, height: 340 });
    await screen.findByRole("cell", { name: "row-0" });
    expect(
      screen.queryByRole("cell", { name: "value-900" }),
    ).not.toBeInTheDocument();

    await search("value-900", "1 / 1");

    const viewport = screen.getByTestId("csv-viewport");
    // Row 900 is centred: 900 * 34 minus half the viewport less one row.
    expect(viewport.scrollTop).toBe(900 * 34 - (340 - 34) / 2);
    const cell = await screen.findByRole("cell", { name: "value-900" });
    expect(cell).toHaveAttribute("data-search-active");
  });

  it("accepts className as an alias of class and exports the upstream name", async () => {
    render(CsvViewer, {
      data: SAMPLE_CSV,
      class: "from-class",
      className: "from-alias",
    });

    const viewer = await screen.findByTestId("csv-tsv-viewer");
    expect(viewer).toHaveClass("from-class", "from-alias");
  });

  it("virtualizes many rows instead of rendering them all", async () => {
    const lines = ["id,value"];
    for (let i = 0; i < 1000; i += 1) lines.push(`row-${i},value-${i}`);
    const { container } = render(CsvTsvViewer, { data: lines.join("\n") });

    expect(
      await screen.findByRole("columnheader", { name: "id" }),
    ).toBeVisible();
    expect(screen.getByTestId("row-count")).toHaveTextContent("1000 rows");

    const rendered = dataRows(container).length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(100);
    expect(
      screen.queryByRole("cell", { name: "row-999" }),
    ).not.toBeInTheDocument();

    const viewport = screen.getByTestId("csv-viewport");
    viewport.scrollTop = 1000 * 34;
    await fireEvent.scroll(viewport);

    expect(await screen.findByRole("cell", { name: "row-999" })).toBeVisible();
  });

  it("shows the upstream empty state with an Upload CSV button", async () => {
    render(CsvTsvViewer, { data: "" });

    expect(await screen.findByText("Upload a CSV to preview")).toBeVisible();
    expect(
      screen.getByText("upload a CSV file.", { exact: false }),
    ).toHaveTextContent(
      "Pass delimited text with the data prop or upload a CSV file.",
    );
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    const input = screen.getByTestId("csv-file-input") as HTMLInputElement;
    const click = vi.spyOn(input, "click").mockImplementation(() => {});
    await fireEvent.click(screen.getByRole("button", { name: "Upload CSV" }));
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("reflects the parent-controlled dark mode", async () => {
    const { unmount } = render(CsvTsvViewer, {
      data: SAMPLE_CSV,
      isDark: false,
    });

    const viewer = await screen.findByTestId("csv-tsv-viewer");
    expect(viewer).toHaveAttribute("data-dark", "false");
    expect(viewer.classList.contains("dark")).toBe(false);
    unmount();

    render(CsvTsvViewer, { data: SAMPLE_CSV, isDark: true });
    const darkViewer = await screen.findByTestId("csv-tsv-viewer");
    expect(darkViewer).toHaveAttribute("data-dark", "true");
    expect(darkViewer.classList.contains("dark")).toBe(true);
  });

  it("renders no dark toggle of its own, like upstream; the parent owns the theme", async () => {
    const onIsDarkChange = vi.fn();
    render(CsvTsvViewer, {
      data: SAMPLE_CSV,
      search: true,
      isDark: false,
      onIsDarkChange,
    });

    await screen.findByRole("cell", { name: "INV-1001" });
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(onIsDarkChange).not.toHaveBeenCalled();
  });

  describe("zoom", () => {
    it("steps through the upstream zoom levels, scaling rows, header, columns and text", async () => {
      const { container } = render(CsvTsvViewer, { data: SAMPLE_CSV });
      await screen.findByRole("cell", { name: "INV-1001" });
      const select = screen.getByRole("combobox", {
        name: "Zoom level",
      }) as HTMLSelectElement;
      expect(
        Array.from(select.options, (option) => option.textContent),
      ).toEqual(["75%", "100%", "125%", "150%", "200%"]);
      expect(select).toHaveValue("1");
      const viewport = screen.getByTestId("csv-viewport");
      const row = () =>
        container.querySelector<HTMLElement>('tbody tr[data-row-index="0"]');
      const columns = () =>
        Array.from(
          container.querySelectorAll<HTMLElement>("colgroup col"),
          (col) => col.style.width,
        );
      expect(row()).toHaveStyle({ height: "34px" });
      expect(columns()).toEqual(["32px", "180px", "160px", "160px"]);

      await fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
      expect(select).toHaveValue("1.25");
      expect(viewport).toHaveAttribute("data-zoom", "1.25");
      expect(row()).toHaveStyle({ height: "43px" });
      expect(columns()).toEqual(["40px", "225px", "200px", "200px"]);
      expect(viewport.style.getPropertyValue("--csv-font-size")).toBe("16px");
      expect(viewport.style.getPropertyValue("--csv-header-height")).toBe(
        "45px",
      );

      await fireEvent.change(select, { target: { value: "2" } });
      expect(row()).toHaveStyle({ height: "68px" });
      expect(screen.getByRole("button", { name: "Zoom in" })).toBeDisabled();

      await fireEvent.change(select, { target: { value: "0.75" } });
      expect(columns()).toEqual(["24px", "135px", "120px", "120px"]);
      expect(screen.getByRole("button", { name: "Zoom out" })).toBeDisabled();
    });

    it("windows rows at the zoomed row height", async () => {
      const lines = ["id,value"];
      for (let i = 0; i < 1000; i += 1) lines.push(`row-${i},value-${i}`);
      render(CsvTsvViewer, {
        data: lines.join("\n"),
        search: true,
        height: 340,
      });
      await screen.findByRole("cell", { name: "row-0" });
      await fireEvent.change(
        screen.getByRole("combobox", { name: "Zoom level" }),
        {
          target: { value: "2" },
        },
      );

      await search("value-900", "1 / 1");
      const viewport = screen.getByTestId("csv-viewport");
      expect(viewport.scrollTop).toBe(900 * 68 - (340 - 68) / 2);
      expect(
        await screen.findByRole("cell", { name: "value-900" }),
      ).toHaveAttribute("data-search-active");
    });
  });

  describe("actions menu", () => {
    async function openMenu(): Promise<HTMLElement> {
      const trigger = screen.getByRole("button", { name: "Open CSV actions" });
      expect(trigger).toHaveAttribute("aria-haspopup", "menu");
      await fireEvent.click(trigger);
      expect(trigger).toHaveAttribute("aria-expanded", "true");
      return screen.getByRole("menu", { name: "CSV actions" });
    }

    it("offers Download and Upload, with keyboard navigation and Escape", async () => {
      render(CsvTsvViewer, { data: SAMPLE_CSV });
      await screen.findByRole("cell", { name: "INV-1001" });

      const menu = await openMenu();
      const items = within(menu).getAllByRole("menuitem");
      expect(items.map((item) => item.textContent?.trim())).toEqual([
        "Download",
        "Upload",
      ]);
      expect(items[0]).toHaveFocus();

      await fireEvent.keyDown(menu, { key: "ArrowDown" });
      expect(items[1]).toHaveFocus();
      await fireEvent.keyDown(menu, { key: "ArrowDown" });
      expect(items[0]).toHaveFocus();
      await fireEvent.keyDown(menu, { key: "End" });
      expect(items[1]).toHaveFocus();

      await fireEvent.keyDown(menu, { key: "Escape" });
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Open CSV actions" }),
      ).toHaveFocus();
    });

    it("opens from the keyboard and closes on an outside press", async () => {
      render(CsvTsvViewer, { data: SAMPLE_CSV });
      await screen.findByRole("cell", { name: "INV-1001" });
      const trigger = screen.getByRole("button", { name: "Open CSV actions" });

      await fireEvent.keyDown(trigger, { key: "ArrowUp" });
      const menu = screen.getByRole("menu", { name: "CSV actions" });
      expect(
        within(menu).getByRole("menuitem", { name: "Upload" }),
      ).toHaveFocus();

      await fireEvent.pointerDown(
        screen.getByRole("cell", { name: "INV-1002" }),
      );
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      expect(trigger).toHaveAttribute("aria-expanded", "false");
    });

    it("disables Download with nothing to download", async () => {
      render(CsvTsvViewer, { data: "" });
      await screen.findByText("Upload a CSV to preview");

      const menu = await openMenu();
      expect(
        within(menu).getByRole("menuitem", { name: "Download" }),
      ).toBeDisabled();
      expect(
        within(menu).getByRole("menuitem", { name: "Upload" }),
      ).toBeEnabled();
      expect(
        within(menu).getByRole("menuitem", { name: "Upload" }),
      ).toHaveFocus();
    });

    it("downloads the table as data.csv, like upstream", async () => {
      const saved = captureDownloads();
      try {
        render(CsvTsvViewer, {
          data: 'name,note\nAda,"likes, commas"\nGrace,ok',
        });
        await screen.findByRole("cell", { name: "Ada" });

        const menu = await openMenu();
        await fireEvent.click(
          within(menu).getByRole("menuitem", { name: "Download" }),
        );

        await waitFor(() => expect(saved[0]?.text).toBeTruthy());
        expect(saved).toHaveLength(1);
        expect(saved[0]).toMatchObject({
          name: "data.csv",
          type: "text/csv;charset=utf-8",
        });
        expect(saved[0]?.text.split(/\r?\n/)).toEqual([
          "name,note",
          'Ada,"likes, commas"',
          "Grace,ok",
        ]);
        expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      } finally {
        saved.restore();
      }
    });

    it("shows an error when the download cannot be prepared", async () => {
      const saved = captureDownloads();
      const create = vi
        .spyOn(URL, "createObjectURL")
        .mockImplementationOnce(() => {
          throw new Error("out of memory");
        });
      try {
        render(CsvTsvViewer, { data: SAMPLE_CSV });
        await screen.findByRole("cell", { name: "INV-1001" });

        await fireEvent.click(
          within(await openMenu()).getByRole("menuitem", { name: "Download" }),
        );
        expect(
          await screen.findByTestId("csv-download-error"),
        ).toHaveTextContent("out of memory");
        expect(saved).toHaveLength(0);
        // The table stays usable, and a later download clears the error.
        expect(screen.getByRole("cell", { name: "INV-1001" })).toBeVisible();
        await fireEvent.click(
          within(await openMenu()).getByRole("menuitem", { name: "Download" }),
        );
        await waitFor(() => expect(saved).toHaveLength(1));
        expect(
          screen.queryByTestId("csv-download-error"),
        ).not.toBeInTheDocument();
      } finally {
        create.mockRestore();
        saved.restore();
      }
    });

    it("hides a failed download error once new data is loaded", async () => {
      const saved = captureDownloads();
      const create = vi
        .spyOn(URL, "createObjectURL")
        .mockImplementationOnce(() => {
          throw new Error("out of memory");
        });
      try {
        const { rerender } = render(CsvTsvViewer, { data: SAMPLE_CSV });
        await screen.findByRole("cell", { name: "INV-1001" });
        await fireEvent.click(
          within(await openMenu()).getByRole("menuitem", { name: "Download" }),
        );
        await screen.findByTestId("csv-download-error");

        await rerender({ data: "id,total\nINV-2002,5" });
        await screen.findByRole("cell", { name: "INV-2002" });
        expect(
          screen.queryByTestId("csv-download-error"),
        ).not.toBeInTheDocument();
      } finally {
        create.mockRestore();
        saved.restore();
      }
    });

    it("uploads a file in place of data, and new data replaces it again", async () => {
      const { rerender } = render(CsvTsvViewer, {
        data: SAMPLE_CSV,
        search: true,
      });
      await screen.findByRole("cell", { name: "INV-1001" });

      const menu = await openMenu();
      const input = screen.getByTestId("csv-file-input") as HTMLInputElement;
      expect(input).toHaveAttribute(
        "accept",
        ".csv,.tsv,text/csv,text/tab-separated-values",
      );
      const click = vi.spyOn(input, "click").mockImplementation(() => {});
      await fireEvent.click(
        within(menu).getByRole("menuitem", { name: "Upload" }),
      );
      expect(click).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();

      const file = new File(["Load\tLane\nL-7\tWest"], "loads.tsv", {
        type: "text/tab-separated-values",
      });
      await fireEvent.change(input, { target: { files: [file] } });

      expect(await screen.findByRole("cell", { name: "L-7" })).toBeVisible();
      expect(screen.getByRole("columnheader", { name: "Lane" })).toBeVisible();
      expect(screen.getByTestId("row-count")).toHaveTextContent("1 row");
      expect(input.value).toBe("");

      // Empty data keeps the upload, as upstream; new data replaces it.
      await rerender({ data: "" });
      expect(screen.getByRole("cell", { name: "L-7" })).toBeVisible();
      await rerender({ data: "Code\nZ-1" });
      expect(await screen.findByRole("cell", { name: "Z-1" })).toBeVisible();
      expect(
        screen.queryByRole("cell", { name: "L-7" }),
      ).not.toBeInTheDocument();
    });

    it("downloads an uploaded .tsv under its own name, tab-separated", async () => {
      const saved = captureDownloads();
      try {
        render(CsvTsvViewer, { data: "" });
        await screen.findByText("Upload a CSV to preview");
        const input = screen.getByTestId("csv-file-input") as HTMLInputElement;
        await fireEvent.change(input, {
          target: { files: [new File(["a\tb\n1\t2"], "pairs.tsv")] },
        });
        await screen.findByRole("cell", { name: "2" });

        const menu = await openMenu();
        await fireEvent.click(
          within(menu).getByRole("menuitem", { name: "Download" }),
        );

        await waitFor(() => expect(saved[0]?.text).toBeTruthy());
        expect(saved).toHaveLength(1);
        expect(saved[0]).toMatchObject({
          name: "pairs.tsv",
          type: "text/tab-separated-values;charset=utf-8",
        });
        expect(saved[0]?.text.split(/\r?\n/)).toEqual(["a\tb", "1\t2"]);
      } finally {
        saved.restore();
      }
    });

    it("shows the read error when an upload cannot be read", async () => {
      render(CsvTsvViewer, { data: SAMPLE_CSV });
      await screen.findByRole("cell", { name: "INV-1001" });
      const file = new File(["x"], "broken.csv");
      Object.defineProperty(file, "text", {
        value: () => Promise.reject(new Error("disk on fire")),
      });

      await fireEvent.change(screen.getByTestId("csv-file-input"), {
        target: { files: [file] },
      });

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "disk on fire",
      );
    });
  });

  describe("column resize", () => {
    function columnWidth(container: HTMLElement, index: number): string {
      return (
        container.querySelectorAll<HTMLElement>("colgroup col")[index + 1]
          ?.style.width ?? ""
      );
    }

    it("resizes a column with the arrow keys and resets it on double-click", async () => {
      const { container } = render(CsvTsvViewer, { data: SAMPLE_CSV });
      await screen.findByRole("cell", { name: "INV-1001" });
      const handle = screen.getByRole("separator", {
        name: "Resize column Customer",
      });
      expect(handle).toHaveAttribute("aria-orientation", "vertical");
      expect(handle).toHaveAttribute("aria-valuenow", "160");
      // The handle's label stays out of the column header's name.
      expect(
        screen.getByRole("columnheader", { name: "Customer" }),
      ).toBeVisible();

      await fireEvent.keyDown(handle, { key: "ArrowRight" });
      expect(handle).toHaveAttribute("aria-valuenow", "176");
      expect(columnWidth(container, 1)).toBe("176px");
      await fireEvent.keyDown(handle, { key: "ArrowLeft", shiftKey: true });
      expect(handle).toHaveAttribute("aria-valuenow", "112");
      await fireEvent.keyDown(handle, { key: "Home" });
      expect(handle).toHaveAttribute("aria-valuenow", "48");
      await fireEvent.keyDown(handle, { key: "ArrowLeft" });
      expect(handle).toHaveAttribute("aria-valuenow", "48");

      await fireEvent.dblClick(handle);
      expect(handle).toHaveAttribute("aria-valuenow", "160");
      expect(columnWidth(container, 0)).toBe("180px");
    });

    it("resizes a column by dragging its header edge, and keeps the width across zoom", async () => {
      const { container } = render(CsvTsvViewer, { data: SAMPLE_CSV });
      await screen.findByRole("cell", { name: "INV-1001" });
      const handle = screen.getByRole("separator", {
        name: "Resize column Invoice",
      });

      await fireEvent.pointerDown(handle, {
        button: 0,
        pointerId: 1,
        clientX: 200,
      });
      await fireEvent.pointerMove(handle, { pointerId: 1, clientX: 260 });
      expect(columnWidth(container, 0)).toBe("240px");
      expect(container.querySelector('th[data-column-index="0"]')).toHaveClass(
        "resizing",
      );
      await fireEvent.pointerUp(handle, { pointerId: 1, clientX: 260 });
      expect(
        container.querySelector('th[data-column-index="0"]'),
      ).not.toHaveClass("resizing");
      // Moves after the drag ends change nothing.
      await fireEvent.pointerMove(handle, { pointerId: 1, clientX: 400 });
      expect(columnWidth(container, 0)).toBe("240px");

      await fireEvent.change(
        screen.getByRole("combobox", { name: "Zoom level" }),
        {
          target: { value: "1.5" },
        },
      );
      expect(columnWidth(container, 0)).toBe("360px");
      expect(columnWidth(container, 1)).toBe("240px");
    });

    it("forgets resized widths when the data changes", async () => {
      const { container, rerender } = render(CsvTsvViewer, {
        data: SAMPLE_CSV,
      });
      await screen.findByRole("cell", { name: "INV-1001" });
      await fireEvent.keyDown(
        screen.getByRole("separator", { name: "Resize column Invoice" }),
        {
          key: "End",
        },
      );
      expect(columnWidth(container, 0)).toBe("1200px");

      await rerender({ data: "Load,Status\nL-1,Approved" });
      await screen.findByRole("cell", { name: "L-1" });
      expect(columnWidth(container, 0)).toBe("180px");
    });
  });
});

describe("CsvTsvViewer cell selection", () => {
  const cellAt = (container: HTMLElement, row: number, col: number) =>
    container.querySelector<HTMLElement>(
      `td[data-row="${row}"][data-col="${col}"]`,
    )!;
  const selectedTexts = (container: HTMLElement) =>
    [...container.querySelectorAll("td[data-selected]")].map((cell) =>
      cell.textContent?.trim(),
    );
  const viewport = () => screen.getByRole("group", { name: "CSV table" });

  async function renderSample() {
    const result = render(CsvTsvViewer, { data: SAMPLE_CSV, search: true });
    await screen.findByRole("cell", { name: "INV-1001" });
    return result;
  }

  it("selects a cell on press and a range with Shift or a drag", async () => {
    const { container } = await renderSample();
    await fireEvent.pointerDown(cellAt(container, 0, 0), { button: 0 });
    expect(selectedTexts(container)).toEqual(["INV-1001"]);
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "A1 selected",
    );
    expect(viewport()).toHaveFocus();

    await fireEvent.pointerDown(cellAt(container, 1, 1), {
      button: 0,
      shiftKey: true,
    });
    expect(selectedTexts(container)).toEqual([
      "INV-1001",
      "Northstar Supply",
      "INV-1002",
      "Bluebird Medical",
    ]);
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "A1:B2 selected",
    );

    await fireEvent.pointerDown(cellAt(container, 2, 2), { button: 0 });
    await fireEvent.pointerOver(cellAt(container, 1, 1), { buttons: 1 });
    await fireEvent.pointerUp(window);
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "B2:C3 selected",
    );
    // Moving after the button is up does not extend.
    await fireEvent.pointerOver(cellAt(container, 0, 0), { buttons: 0 });
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "B2:C3 selected",
    );
  });

  it("keeps the user's selection when zooming with a search result active", async () => {
    const { container } = await renderSample();
    await search("approved", "1 / 2");
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "C1 selected",
    );
    await fireEvent.pointerDown(cellAt(container, 1, 0), { button: 0 });
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "A2 selected",
    );

    await fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "A2 selected",
    );
  });

  it("selects whole rows from row numbers and whole columns from headers", async () => {
    const { container } = await renderSample();
    await fireEvent.pointerDown(screen.getByRole("rowheader", { name: "2" }), {
      button: 0,
    });
    expect(selectedTexts(container)).toEqual([
      "INV-1002",
      "Bluebird Medical",
      "Needs review",
    ]);
    await fireEvent.pointerDown(screen.getByRole("rowheader", { name: "3" }), {
      button: 0,
      shiftKey: true,
    });
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "A2:C3 selected",
    );

    await fireEvent.pointerDown(
      screen.getByRole("columnheader", { name: "Status" }),
      { button: 0 },
    );
    expect(selectedTexts(container)).toEqual([
      "Approved",
      "Needs review",
      "Approved",
    ]);
    // The resize handle resizes instead of selecting.
    await fireEvent.pointerDown(
      screen.getByRole("separator", { name: "Resize column Invoice" }),
      {
        button: 0,
      },
    );
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "C1:C3 selected",
    );
  });

  it("adds and removes rows with Ctrl/Cmd+click on row numbers, and copies them in order", async () => {
    const { container } = await renderSample();
    await fireEvent.pointerDown(screen.getByRole("rowheader", { name: "3" }), {
      button: 0,
    });
    await fireEvent.pointerDown(screen.getByRole("rowheader", { name: "1" }), {
      button: 0,
      metaKey: true,
    });
    expect(selectedTexts(container)).toEqual([
      "INV-1001",
      "Northstar Supply",
      "Approved",
      "INV-1003",
      expect.any(String),
      "Approved",
    ]);
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "2 rows selected",
    );
    const setData = vi.fn();
    await fireEvent.copy(viewport(), { clipboardData: { setData } });
    expect(setData.mock.calls[0]?.[1]).toMatch(/^INV-1001\t.*\nINV-1003\t/);
    // Ctrl+clicking a picked row takes it out; a plain press starts over.
    await fireEvent.pointerDown(screen.getByRole("rowheader", { name: "3" }), {
      button: 0,
      ctrlKey: true,
    });
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "1 row selected",
    );
    await fireEvent.pointerDown(cellAt(container, 1, 1), { button: 0 });
    expect(selectedTexts(container)).toEqual(["Bluebird Medical"]);
  });

  it("moves and extends the selection from the keyboard; Ctrl+A selects all and Escape clears", async () => {
    const { container } = await renderSample();
    viewport().focus();
    // Without a selection the arrows are left to scroll the viewport.
    await fireEvent.keyDown(viewport(), { key: "ArrowDown" });
    expect(selectedTexts(container)).toEqual([]);

    await fireEvent.pointerDown(cellAt(container, 0, 0), { button: 0 });
    await fireEvent.keyDown(viewport(), { key: "ArrowRight" });
    expect(selectedTexts(container)).toEqual(["Northstar Supply"]);
    await fireEvent.keyDown(viewport(), { key: "ArrowDown", shiftKey: true });
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "B1:B2 selected",
    );
    await fireEvent.keyDown(viewport(), { key: "End", shiftKey: true });
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "B1:C2 selected",
    );

    await fireEvent.keyDown(viewport(), { key: "a", ctrlKey: true });
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "A1:C3 selected",
    );
    await fireEvent.keyDown(viewport(), { key: "Escape" });
    expect(selectedTexts(container)).toEqual([]);
    expect(screen.getByTestId("csv-selection")).toHaveTextContent("");
  });

  it("copies the selection as tab-separated text and an HTML table", async () => {
    const { container } = await renderSample();
    await fireEvent.pointerDown(cellAt(container, 0, 1), { button: 0 });
    await fireEvent.pointerDown(cellAt(container, 1, 2), {
      button: 0,
      shiftKey: true,
    });
    const setData = vi.fn();
    await fireEvent.copy(viewport(), { clipboardData: { setData } });
    expect(setData).toHaveBeenCalledWith(
      "text/plain",
      "Northstar Supply\tApproved\nBluebird Medical\tNeeds review",
    );
    expect(setData).toHaveBeenCalledWith(
      "text/html",
      expect.stringContaining("<td>Bluebird Medical</td><td>Needs review</td>"),
    );
  });

  it("selects the active search match, and clears the selection when data changes", async () => {
    const { container, rerender } = render(CsvTsvViewer, {
      data: SAMPLE_CSV,
      search: true,
    });
    await search("needs", "1 / 1");
    expect(selectedTexts(container)).toEqual(["Needs review"]);
    expect(screen.getByTestId("csv-selection")).toHaveTextContent(
      "C2 selected",
    );

    await rerender({ data: "A,B\n1,2" });
    await screen.findByRole("cell", { name: "1" });
    expect(selectedTexts(container)).toEqual([]);
  });
});
