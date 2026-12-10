<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	The editor's search popover. Upstream searches with the EmbedPDF search
	plugin; this port reuses the PDF viewer's text-search helpers over the
	engine's text items. Results follow the edited page order, skip deleted
	pages, and skip text under applied redactions (`isHidden`).
-->
<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type { PdfEngine, PdfTextItem } from '../../engines/pdf/index.js';
	import { findTextMatches, type PdfTextMatch, type PdfTextRect } from '../pdf-viewer/text-search.js';

	export interface PdfEditorSearchResults {
		/** Visible results in edited page order. */
		matches: PdfTextMatch[];
		/** Index of the current result in `matches`. */
		active: number;
	}

	interface Props {
		engine: PdfEngine | null;
		/** Page count of the source document. */
		pageCount: number;
		/** Source page numbers (1-based) in edited order. */
		pages: readonly number[];
		/** Whether the popover is open. */
		open?: boolean;
		disabled?: boolean;
		/** Hide a result whose box sits under content that is gone (applied redactions). */
		isHidden?: (pageNumber: number, rect: PdfTextRect) => boolean;
		/** Called whenever the visible results or the current result change. */
		onResultsChange?: (results: PdfEditorSearchResults) => void;
		/** Called when a search or Previous/Next lands on a result. */
		onNavigate?: (match: PdfTextMatch) => void;
	}

	let {
		engine,
		pageCount,
		pages,
		open = $bindable(false),
		disabled = false,
		isHidden,
		onResultsChange,
		onNavigate
	}: Props = $props();

	// Upstream debounces typing by 300 ms.
	const SEARCH_DEBOUNCE_MS = 300;

	let draft = $state('');
	let query = $state('');
	let searching = $state(false);
	let found: PdfTextMatch[] = $state.raw([]);
	/** Some page's text could not be read, so "No results" would not be true. */
	let failed = $state(false);
	let active = $state(0);
	let request = 0;

	const matches = $derived.by(() => {
		const order = new Map<number, number>();
		pages.forEach((page, index) => {
			if (!order.has(page)) order.set(page, index);
		});
		return found
			.filter(
				(match) =>
					order.has(match.pageIndex + 1) &&
					!(isHidden && match.rects.some((rect) => isHidden(match.pageIndex + 1, rect)))
			)
			.sort((a, b) => order.get(a.pageIndex + 1)! - order.get(b.pageIndex + 1)!);
	});
	const activeIndex = $derived(matches.length ? Math.min(active, matches.length - 1) : 0);
	const statusLabel = $derived(
		searching
			? 'Searching…'
			: !query
				? 'Type to search'
				: matches.length
					? `${activeIndex + 1} / ${matches.length}`
					: failed
						? 'Search failed'
						: 'No results'
	);

	$effect(() => {
		onResultsChange?.({ matches, active: activeIndex });
	});

	async function runSearch(raw: string): Promise<void> {
		const text = raw.trim();
		const current = ++request;
		query = text;
		const eng = engine;
		if (!text || !eng || pageCount === 0) {
			found = [];
			failed = false;
			active = 0;
			searching = false;
			return;
		}
		searching = true;
		// A page whose text cannot be read has no matches, but the search is reported as failed.
		let unreadable = false;
		const items = await Promise.all(
			Array.from({ length: pageCount }, (_, index) =>
				Promise.resolve()
					.then(() => eng.getTextItems(index + 1))
					.catch((failure: unknown): PdfTextItem[] => {
						console.warn(`pdf-editor: could not read the text of page ${index + 1}.`, failure);
						unreadable = true;
						return [];
					})
			)
		);
		if (current !== request) return;
		failed = unreadable;
		found = findTextMatches(items, text);
		active = 0;
		searching = false;
		const first = matches[0];
		if (first) onNavigate?.(first);
	}

	// Debounced search while typing.
	$effect(() => {
		const value = draft;
		if (!value.trim()) return;
		const timeout = setTimeout(() => void runSearch(value), SEARCH_DEBOUNCE_MS);
		return () => clearTimeout(timeout);
	});

	function handleInput(value: string): void {
		draft = value;
		if (value.trim()) {
			searching = true;
			return;
		}
		clear();
	}

	function clear(): void {
		request += 1;
		draft = '';
		query = '';
		searching = false;
		failed = false;
		found = [];
		active = 0;
	}

	function navigate(direction: 1 | -1): void {
		const total = matches.length;
		if (!total) return;
		active = (activeIndex + direction + total) % total;
		const match = matches[active];
		if (match) onNavigate?.(match);
	}

	function handleKeyDown(event: KeyboardEvent): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			open = false;
			return;
		}
		if (event.key !== 'Enter') return;
		event.preventDefault();
		if (matches.length) navigate(event.shiftKey ? -1 : 1);
		else if (draft.trim()) void runSearch(draft);
	}

	const focusOnMount: Attachment<HTMLInputElement> = (element) => {
		element.focus();
		element.select();
	};
</script>

<div class="pdf-editor-search">
	<button
		type="button"
		class="pdf-editor-search-toggle"
		aria-label="Search"
		title="Search (⌘F)"
		aria-expanded={open}
		{disabled}
		onclick={() => (open = !open)}
	>
		<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
			<circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.5" />
			<path d="M10.5 10.5 14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
		</svg>
	</button>
	{#if open}
		<div class="pdf-editor-search-popover" role="search" aria-label="Search document">
			<input
				{@attach focusOnMount}
				class="pdf-editor-search-input"
				type="text"
				placeholder="Search text"
				aria-label="Search text"
				value={draft}
				oninput={(event) => handleInput(event.currentTarget.value)}
				onkeydown={handleKeyDown}
			/>
			<span class="pdf-editor-search-status" data-testid="pdf-editor-search-status" aria-live="polite">
				{statusLabel}
			</span>
			<button
				type="button"
				class="pdf-editor-search-button"
				aria-label="Previous result"
				disabled={!matches.length}
				onclick={() => navigate(-1)}
			>
				&#8593;
			</button>
			<button
				type="button"
				class="pdf-editor-search-button"
				aria-label="Next result"
				disabled={!matches.length}
				onclick={() => navigate(1)}
			>
				&#8595;
			</button>
			<button
				type="button"
				class="pdf-editor-search-button"
				aria-label="Clear"
				disabled={!draft}
				onclick={clear}
			>
				&times;
			</button>
		</div>
	{/if}
</div>

<style>
	.pdf-editor-search {
		position: relative;
		display: inline-flex;
	}

	.pdf-editor-search-toggle,
	.pdf-editor-search-button {
		display: inline-grid;
		place-items: center;
		min-width: 1.75rem;
		height: 1.75rem;
		padding: 0 0.375rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: var(--pdf-editor-fg, #171717);
		font: inherit;
		cursor: pointer;
	}

	.pdf-editor-search-toggle[aria-expanded='true'] {
		border-color: var(--pdf-editor-accent, #2563eb);
		color: var(--pdf-editor-accent, #2563eb);
	}

	.pdf-editor-search-toggle:disabled,
	.pdf-editor-search-button:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.pdf-editor-search-popover {
		position: absolute;
		top: calc(100% + 0.375rem);
		right: 0;
		z-index: 6;
		display: flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.375rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.5rem;
		background: var(--pdf-editor-bg, #ffffff);
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.15);
	}

	.pdf-editor-search-input {
		width: 12rem;
		padding: 0.25rem 0.5rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: var(--pdf-editor-fg, #171717);
		font: inherit;
	}

	.pdf-editor-search-status {
		min-width: 5.5rem;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
		white-space: nowrap;
		text-align: center;
	}
</style>
