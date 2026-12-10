// MIT License — Svelte 5 port of Extend UI csv-viewer. Upstream: extend-hq/ui (MIT).
import type { ComponentProps } from 'svelte';
import type CsvTsvViewer from './CsvTsvViewer.svelte';

export { default as CsvTsvViewer } from './CsvTsvViewer.svelte';
/** Upstream React name. */
export { default as CsvViewer } from './CsvTsvViewer.svelte';
export { default } from './CsvTsvViewer.svelte';
export { parseDelimitedText, unparseDelimitedText, type ParsedTable } from './parse.js';
export { CSV_ZOOM_OPTIONS, type CsvZoom } from './table-layout.js';
export type CsvTsvViewerProps = ComponentProps<typeof CsvTsvViewer>;
