<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemViewer: the built-in preview for one file, in the viewer dialog
	("dialog": full viewer toolbar) or the gallery stage ("stage": no
	toolbar, bordered). Ported from apps/v4/components/extend/file-system.tsx
	(FileSystemGalleryStage and the React.lazy viewers). The port's own
	PdfViewer, DocxViewer, PptxViewer, XlsxViewer, and CsvTsvViewer load
	lazily with dynamic import(); images render as <img>. Port additions:
	CSV/TSV files open in CsvTsvViewer and text or code files as plain text.
	The viewers follow FileSystem's isDark and report toggles through
	onIsDarkChange (upstream keeps a light-only local state per stage).
	The port's XlsxViewer has no toolbarActions slot, so its toolbar stays
	hidden here and FileSystem's dialog title bar carries the name and close.
-->
<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import { observeSize } from './dom.js';
	import { fileExtension } from './format.js';
	import type { FileEntry } from './types.js';
	import type { FileSystemViewerKind } from './viewer.js';

	interface Props {
		file: FileEntry;
		kind: FileSystemViewerKind;
		url: string;
		variant?: 'dialog' | 'stage';
		isDark?: boolean;
		onIsDarkChange?: (isDark: boolean) => void;
		/** Rendered in the viewer toolbar in the `"dialog"` variant. */
		toolbarActions?: Snippet;
	}

	let {
		file,
		kind,
		url,
		variant = 'stage',
		isDark = false,
		onIsDarkChange,
		toolbarActions
	}: Props = $props();

	type ViewerComponent = Component<Record<string, unknown>>;
	const LOADERS: Partial<Record<FileSystemViewerKind, () => Promise<{ default: unknown }>>> = {
		csv: () => import('../csv-tsv-viewer/CsvTsvViewer.svelte'),
		docx: () => import('../docx-viewer/DocxViewer.svelte'),
		pdf: () => import('../pdf-viewer/PdfViewer.svelte'),
		pptx: () => import('../pptx-viewer/PptxViewer.svelte'),
		xlsx: () => import('../xlsx-viewer/XlsxViewer.svelte')
	};
	/** Approximate viewer toolbar height, subtracted from the measured frame. */
	const TOOLBAR_HEIGHT = 48;
	const noop = () => {};

	const isDialog = $derived(variant === 'dialog');
	let frameHeight = $state(0);
	let loaded = $state.raw<{ kind: FileSystemViewerKind; component: ViewerComponent } | null>(null);
	let text = $state.raw<{ url: string; value: string } | null>(null);
	let failed = $state(false);
	// The URL whose text failed to load, so a new URL gets a fresh try.
	let failedTextUrl = $state<string | null>(null);

	// PdfViewer and PptxViewer draw their toolbar on top of the given height, so it is subtracted here.
	const hasToolbar = $derived(isDialog && (kind === 'pdf' || kind === 'pptx'));
	const viewerHeight = $derived(
		Math.max(200, (frameHeight || 600) - (hasToolbar ? TOOLBAR_HEIGHT : 0))
	);
	const ViewerComponent = $derived(loaded?.kind === kind ? loaded.component : null);
	const needsText = $derived(kind === 'csv' || kind === 'text');
	const textValue = $derived(text?.url === url ? text.value : null);

	$effect(() => {
		const load = LOADERS[kind];
		if (!load) return;
		const requested = kind;
		let isCurrent = true;
		failed = false;
		load()
			.then((module) => {
				if (isCurrent) loaded = { kind: requested, component: module.default as ViewerComponent };
			})
			.catch(() => {
				if (isCurrent) failed = true;
			});
		return () => {
			isCurrent = false;
		};
	});

	$effect(() => {
		if (!needsText) return;
		const requested = url;
		let isCurrent = true;
		fetch(requested)
			.then((response) => {
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				return response.text();
			})
			.then((value) => {
				if (isCurrent) text = { url: requested, value };
			})
			.catch(() => {
				if (isCurrent) failedTextUrl = requested;
			});
		return () => {
			isCurrent = false;
		};
	});
</script>

{#if kind === 'image'}
	<img class="fs-viewer-image" class:dialog={isDialog} src={url} alt={file.name} />
{:else}
	<div
		class="fs-viewer-frame"
		class:dialog={isDialog}
		data-viewer-kind={kind}
		{@attach observeSize((size) => (frameHeight = size.height))}
	>
		{#if failed || (needsText && failedTextUrl === url)}
			<div class="fs-viewer-status" role="alert">Could not load {file.name}</div>
		{:else if kind === 'text'}
			{#if textValue === null}
				<div class="fs-viewer-status">Loading…</div>
			{:else}
				<pre class="fs-viewer-text">{textValue}</pre>
			{/if}
		{:else if !ViewerComponent || (needsText && textValue === null)}
			<div class="fs-viewer-status">Loading…</div>
		{:else if kind === 'pdf'}
			<ViewerComponent
				src={url}
				fileName={file.name}
				showToolbar={isDialog}
				showUpload={false}
				{toolbarActions}
				height={viewerHeight}
				{isDark}
				onIsDarkChange={onIsDarkChange ?? noop}
				class="fs-viewer-fill"
			/>
		{:else if kind === 'docx'}
			<ViewerComponent
				src={url}
				fileName={file.name}
				showToolbar={isDialog}
				showUpload={false}
				{toolbarActions}
				{isDark}
				onIsDarkChange={onIsDarkChange ?? noop}
				class="fs-viewer-fill"
			/>
		{:else if kind === 'pptx'}
			<ViewerComponent
				src={url}
				fileName={file.name}
				showToolbar={isDialog}
				showUpload={false}
				{toolbarActions}
				height={viewerHeight}
				{isDark}
				onIsDarkChange={onIsDarkChange ?? noop}
				class="fs-viewer-fill"
			/>
		{:else if kind === 'xlsx'}
			<ViewerComponent
				src={url}
				fileName={file.name}
				showToolbar={false}
				height={viewerHeight}
				{isDark}
				onIsDarkChange={onIsDarkChange ?? noop}
				class="fs-viewer-fill"
			/>
		{:else if kind === 'csv'}
			<ViewerComponent
				data={textValue}
				search={isDialog}
				delimiter={fileExtension(file.name) === 'tsv' ? '\t' : undefined}
				height={viewerHeight}
				{isDark}
				onIsDarkChange={onIsDarkChange ?? noop}
				class="fs-viewer-fill"
			/>
		{/if}
	</div>
{/if}

<style>
	.fs-viewer-image {
		max-width: 100%;
		max-height: 100%;
		border-radius: 0.5rem;
		object-fit: contain;
	}

	.fs-viewer-image.dialog {
		display: block;
		width: auto;
		max-height: 88vh;
		border-radius: 1rem;
	}

	.fs-viewer-frame {
		box-sizing: border-box;
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		width: 100%;
		height: 100%;
		min-height: 0;
		overflow: hidden;
		border: 1px solid var(--fs-border);
		border-radius: 0.5rem;
		background: var(--fs-bg);
	}

	.fs-viewer-frame.dialog {
		border: none;
		border-radius: 1rem;
	}

	.fs-viewer-frame > :global(.fs-viewer-fill) {
		flex: 1;
		height: 100%;
		min-height: 0;
		border-radius: 0;
	}

	.fs-viewer-status {
		margin: auto;
		font-size: 0.875rem;
		color: var(--fs-muted);
	}

	.fs-viewer-text {
		flex: 1;
		margin: 0;
		padding: 1rem;
		overflow: auto;
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.8125rem;
		line-height: 1.5;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		color: var(--fs-fg);
	}

</style>
