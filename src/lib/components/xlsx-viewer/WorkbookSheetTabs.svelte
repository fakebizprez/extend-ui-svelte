<!--
	MIT License — Svelte 5 port of Extend UI WorkbookSheetTabs (xlsx-viewer). Upstream: extend-hq/ui (MIT).
	The sheet tab strip shared by XlsxViewer and XlsxEditor. Like upstream it
	renders nothing for a single-sheet workbook and behaves like Base UI Tabs
	with its defaults (upstream sets no activateOnFocus): the arrow keys, Home,
	and End move focus only, looping at the ends; Enter or Space activates the
	focused tab; clicking the active tab does nothing. Only the focused tab is
	in the tab order, and it returns to the active tab when focus leaves.
	Like upstream, hovering a tab for 500 ms shows a 220px card with a picture
	of the sheet above it; while the card is open, hovering another tab
	switches it at once, and it closes 80 ms after the pointer leaves the tabs.
	Differences from upstream: it takes the sheet names and the active index as
	props (upstream reads them from the react-xlsx context and takes only
	workbookIdentity), and the pictures come from the optional getThumbnail
	prop (upstream paints them with react-xlsx); without it there are no
	previews. The card is position: fixed beside the tabs rather than portaled
	to document.body, so it goes away with them.
	Colors come from the host's --xlsx-* custom properties.
-->
<script lang="ts">
	interface Props {
		/** Sheet names in workbook order. */
		sheets: string[];
		/** Zero-based index of the active sheet. */
		activeSheetIndex: number;
		/** Called with the index of the sheet the user picks. */
		onActiveSheetIndexChange: (index: number) => void;
		/**
		 * Image URL of a sheet's picture for the hover preview, or null for none.
		 * Called when a tab is hovered; may resolve later.
		 */
		getThumbnail?: (index: number) => string | null | Promise<string | null>;
	}

	let { sheets, activeSheetIndex, onActiveSheetIndexChange, getThumbnail }: Props = $props();

	// Preview card size and timing, as upstream.
	const PREVIEW_WIDTH = 220;
	const PREVIEW_HEIGHT = (PREVIEW_WIDTH * 7) / 11;
	const PREVIEW_GAP = 12;
	const PREVIEW_MARGIN = 8;
	const OPEN_DELAY_MS = 500;
	const CLOSE_DELAY_MS = 80;

	let tabs: HTMLButtonElement[] = $state([]);
	let list: HTMLDivElement | null = $state(null);
	// The tab in the tab order: follows keyboard focus, else the active tab.
	let highlighted = $state(0);

	// Keep the highlight on the active tab unless focus is inside the list.
	$effect(() => {
		const active = activeSheetIndex;
		if (!list?.contains(document.activeElement)) highlighted = active;
	});

	function handleKeydown(event: KeyboardEvent): void {
		const last = sheets.length - 1;
		const next =
			event.key === 'ArrowRight'
				? highlighted >= last
					? 0
					: highlighted + 1
				: event.key === 'ArrowLeft'
					? highlighted <= 0
						? last
						: highlighted - 1
					: event.key === 'Home'
						? 0
						: event.key === 'End'
							? last
							: null;
		if (next === null) return;
		event.preventDefault();
		highlighted = next;
		tabs[next]?.focus();
	}

	// Enter and Space reach here as native button clicks.
	function activate(index: number): void {
		highlighted = index;
		if (index !== activeSheetIndex) onActiveSheetIndexChange(index);
	}

	function handleFocusout(event: FocusEvent): void {
		if (!list?.contains(event.relatedTarget as Node | null)) highlighted = activeSheetIndex;
	}

	let previewIndex = $state<number | null>(null);
	let previewPosition = $state({ left: 0, top: 0 });
	let thumbnail = $state<{ index: number; url: string } | null>(null);
	let openTimer: ReturnType<typeof setTimeout> | undefined;
	let closeTimer: ReturnType<typeof setTimeout> | undefined;
	let thumbnailRequest = 0;
	const preview = $derived(
		previewIndex !== null && thumbnail?.index === previewIndex
			? { name: sheets[previewIndex] ?? '', url: thumbnail.url }
			: null
	);

	/** Above the tab, centered on it, and kept inside the window. */
	function placePreview(index: number): void {
		const tab = tabs[index];
		if (!tab) return;
		const rect = tab.getBoundingClientRect();
		const maxLeft = Math.max(PREVIEW_MARGIN, window.innerWidth - PREVIEW_WIDTH - PREVIEW_MARGIN);
		const centered = rect.left + rect.width / 2 - PREVIEW_WIDTH / 2;
		previewPosition = {
			left: Math.max(PREVIEW_MARGIN, Math.min(centered, maxLeft)),
			top: Math.max(PREVIEW_MARGIN, rect.top - PREVIEW_HEIGHT - PREVIEW_GAP)
		};
	}

	function showPreview(index: number): void {
		placePreview(index);
		previewIndex = index;
	}

	function requestThumbnail(index: number): void {
		if (!getThumbnail) return;
		const request = (thumbnailRequest += 1);
		const load = getThumbnail;
		Promise.resolve()
			.then(() => load(index))
			.then(
				(url) => {
					if (request === thumbnailRequest) thumbnail = url ? { index, url } : null;
				},
				() => {
					if (request === thumbnailRequest) thumbnail = null;
				}
			);
	}

	function handleTabEnter(index: number): void {
		clearTimeout(closeTimer);
		clearTimeout(openTimer);
		if (!getThumbnail) return;
		requestThumbnail(index);
		if (previewIndex !== null) showPreview(index);
		else openTimer = setTimeout(() => showPreview(index), OPEN_DELAY_MS);
	}

	function handleTabsLeave(): void {
		clearTimeout(openTimer);
		clearTimeout(closeTimer);
		closeTimer = setTimeout(() => (previewIndex = null), CLOSE_DELAY_MS);
	}

	// Follow the tab while the card is open, as upstream does.
	$effect(() => {
		const index = previewIndex;
		const strip = list;
		if (index === null) return;
		const reposition = () => placePreview(index);
		window.addEventListener('resize', reposition);
		strip?.addEventListener('scroll', reposition, { passive: true });
		return () => {
			window.removeEventListener('resize', reposition);
			strip?.removeEventListener('scroll', reposition);
		};
	});

	$effect(() => {
		return () => {
			clearTimeout(openTimer);
			clearTimeout(closeTimer);
		};
	});
</script>

{#if sheets.length > 1}
	<!-- The tabs carry focus (roving tabindex); mouseleave only closes the pointer-only preview. -->
	<!-- svelte-ignore a11y_interactive_supports_focus -->
	<div
		class="xlsx-tabs"
		role="tablist"
		aria-label="Sheets"
		bind:this={list}
		onfocusout={handleFocusout}
		onmouseleave={handleTabsLeave}
	>
		{#each sheets as name, i (name)}
			<button
				type="button"
				role="tab"
				data-testid="sheet-tab"
				aria-selected={i === activeSheetIndex}
				tabindex={i === highlighted ? 0 : -1}
				class:active={i === activeSheetIndex}
				bind:this={tabs[i]}
				onclick={() => activate(i)}
				onkeydown={handleKeydown}
				onmouseenter={() => handleTabEnter(i)}
			>
				{name}
			</button>
		{/each}
	</div>
	{#if preview}
		<div
			class="xlsx-sheet-preview"
			data-testid="sheet-preview"
			style:left="{previewPosition.left}px"
			style:top="{previewPosition.top}px"
			style:width="{PREVIEW_WIDTH}px"
		>
			<img src={preview.url} alt="{preview.name} preview" />
		</div>
	{/if}
{/if}

<style>
	.xlsx-tabs {
		display: flex;
		gap: 0.25rem;
		overflow-x: auto;
		padding: 0.5rem 0.75rem;
		border-top: 1px solid var(--xlsx-border);
	}

	[role='tab'] {
		flex: none;
		max-width: 12rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		padding: 0.375rem 0.75rem;
		border: 1px solid transparent;
		border-radius: 0.375rem;
		background: transparent;
		color: var(--xlsx-muted);
		font: inherit;
		cursor: pointer;
	}

	.xlsx-sheet-preview {
		position: fixed;
		z-index: 40;
		box-sizing: border-box;
		overflow: hidden;
		aspect-ratio: 11 / 7;
		border: 1px solid var(--xlsx-border);
		border-radius: 0.5rem;
		background: var(--xlsx-bg);
		box-shadow:
			0 10px 15px -3px rgb(0 0 0 / 0.1),
			0 4px 6px -4px rgb(0 0 0 / 0.1);
		pointer-events: none;
	}

	.xlsx-sheet-preview img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: left top;
	}

	[role='tab'].active {
		border-color: var(--xlsx-border);
		color: var(--xlsx-tab-active);
		font-weight: 600;
	}
</style>
