<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	Upstream's Outline panel: the document's bookmarks as a tree. Top-level
	entries start expanded; clicking an entry goes to its destination, or
	opens its web address.
-->
<script lang="ts">
	import type { PdfOutlineItem } from '../../engines/pdf/index.js';

	interface Props {
		/** null while loading. */
		items: readonly PdfOutlineItem[] | null;
		onNavigate?: (item: PdfOutlineItem) => void;
	}

	let { items, onNavigate }: Props = $props();

	// Ids of collapsed entries: upstream expands only the top level at first.
	let toggled = $state<Record<string, boolean>>({});
	const isExpanded = (id: string, level: number) => toggled[id] ?? level === 0;
</script>

{#snippet entry(item: PdfOutlineItem, id: string, level: number)}
	{@const expanded = isExpanded(id, level)}
	<li>
		<div class="pdf-editor-outline-row" style={`padding-left: ${level * 12 + 4}px;`}>
			{#if item.items.length}
				<button
					type="button"
					class="pdf-editor-outline-toggle"
					aria-label={expanded ? 'Collapse' : 'Expand'}
					aria-expanded={expanded}
					onclick={() => (toggled[id] = !expanded)}
				>
					{expanded ? '▾' : '▸'}
				</button>
			{:else}
				<span class="pdf-editor-outline-toggle" aria-hidden="true"></span>
			{/if}
			<button type="button" class="pdf-editor-outline-title" onclick={() => onNavigate?.(item)}>
				{item.title || 'Untitled'}
			</button>
		</div>
		{#if item.items.length && expanded}
			<ul class="pdf-editor-outline-list">
				{#each item.items as child, index (`${id}-${index}`)}
					{@render entry(child, `${id}-${index}`, level + 1)}
				{/each}
			</ul>
		{/if}
	</li>
{/snippet}

<section class="pdf-editor-outline" aria-label="Outline">
	{#if items === null}
		<p class="pdf-editor-outline-empty" role="status">Loading outline…</p>
	{:else if items.length === 0}
		<div class="pdf-editor-outline-empty">
			<p class="pdf-editor-outline-subtitle">No outline</p>
			<p>This document does not include bookmarks.</p>
		</div>
	{:else}
		<ul class="pdf-editor-outline-list">
			{#each items as item, index (`bookmark-${index}`)}
				{@render entry(item, `bookmark-${index}`, 0)}
			{/each}
		</ul>
	{/if}
</section>

<style>
	.pdf-editor-outline {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 0.5rem;
		font-size: 13px;
	}

	.pdf-editor-outline-list {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.pdf-editor-outline-row {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.125rem 0.5rem 0.125rem 0;
		border-radius: 0.375rem;
	}

	.pdf-editor-outline-row:hover {
		background: var(--pdf-editor-hover, rgb(0 0 0 / 0.05));
	}

	.pdf-editor-outline-toggle {
		display: grid;
		flex: none;
		place-items: center;
		width: 1.25rem;
		height: 1.25rem;
		padding: 0;
		border: 0;
		background: none;
		color: var(--pdf-editor-muted, #525252);
		cursor: pointer;
	}

	.pdf-editor-outline-title {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		text-overflow: ellipsis;
		white-space: nowrap;
		cursor: pointer;
	}

	.pdf-editor-outline-empty {
		margin: 0;
		padding: 1rem 0.5rem;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
		text-align: center;
	}

	.pdf-editor-outline-empty p {
		margin: 0;
	}

	.pdf-editor-outline-subtitle {
		color: var(--pdf-editor-fg, inherit);
		font-weight: 500;
	}
</style>
