// Shared component catalogue for the docs site skeleton.
// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).

export interface PreviewComponent {
  slug: string;
  title: string;
  description: string;
}

export const SITE_TAGLINE =
  "Svelte 5 component library for document-heavy apps: PDF, DOCX, XLSX, PPTX and CSV viewers and editors, file handling, and data-display primitives.";

export const PREVIEW_COMPONENTS: PreviewComponent[] = [
  {
    slug: "file-upload",
    title: "File Upload",
    description:
      "Drag-and-drop file picker with validation and per-file progress.",
  },
  {
    slug: "csv-tsv-viewer",
    title: "CSV/TSV Viewer",
    description: "Virtualized CSV and TSV table with search, range selection and copy, zoom, upload and download.",
  },
  {
    slug: "document-viewer-sidebar",
    title: "Document Viewer Sidebar",
    description:
      "Sidebar shell for page thumbnails and outline next to a viewer.",
  },
  {
    slug: "file-thumbnail",
    title: "File Thumbnail",
    description: "Small preview tile that renders a file by type.",
  },
  {
    slug: "pdf-viewer",
    title: "PDF Viewer",
    description: "Virtualized PDF pages with zoom, search, and text selection.",
  },
  {
    slug: "docx-viewer",
    title: "DOCX Viewer",
    description: "Word document viewer with comments, tracked changes and an outline.",
  },
  {
    slug: "xlsx-viewer",
    title: "XLSX Viewer",
    description: "Spreadsheet viewer with formatting, conditional formats, range copy, table sort and search.",
  },
  {
    slug: "pptx-viewer",
    title: "PPTX Viewer",
    description: "PowerPoint slide viewer with zoom, slide thumbnails and slide navigation.",
  },
  {
    slug: "pdf-editor",
    title: "PDF Editor",
    description: "PDF editor with annotations, signatures, forms, redaction, search and undo.",
  },
  {
    slug: "docx-editor",
    title: "DOCX Editor",
    description: "Word document editor with tables, images, fonts, tracked changes and undo.",
  },
  {
    slug: "xlsx-editor",
    title: "XLSX Editor",
    description: "Spreadsheet editor with range selection, copy and paste, undo and formatting-safe export.",
  },
  {
    slug: "file-system",
    title: "File System",
    description: "File browser with icon, list, column and gallery views, search, filters and a viewer.",
  },
  {
    slug: "document-splits",
    title: "Document Splits",
    description: "Split a document into labeled page ranges.",
  },
  {
    slug: "schema-builder",
    title: "Schema Builder",
    description: "Visual editor for extraction schemas, with drag and drop between nesting levels.",
  },
  {
    slug: "layout-blocks",
    title: "Layout Blocks",
    description:
      "Parsed layout blocks such as text, tables and figures, highlighted on the PDF page.",
  },
  {
    slug: "bounding-box-citations",
    title: "Bounding Box Citations",
    description: "Cited regions on a page as bounding boxes, with multi-cell selection and word diffs.",
  },
  {
    slug: "e-signature",
    title: "E-Signature",
    description:
      "Signature, initials and date fields on a PDF for several signers, with status and signed export.",
  },
  {
    slug: "group",
    title: "Group",
    description: "Container that joins related controls into one visual unit.",
  },
  {
    slug: "color-picker",
    title: "Color Picker",
    description: "Color picker in a floating popover with swatches, formats and copy buttons.",
  },
  {
    slug: "toggle",
    title: "Toggle",
    description: "Two-state button with a controlled pressed value.",
  },
];
