<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemSearchField: Finder-style toolbar search. Inline at the full
	header layout; below 560px it collapses into a "Search" button that
	opens the input in a popover (a dot marks the button while a query is
	active). Escape clears the query, then closes. Ported from
	apps/v4/components/extend/file-system.tsx (FileSystemSearchField).
-->
<script lang="ts">
	import { tick } from 'svelte';
	import FileSystemPopover from './FileSystemPopover.svelte';

	interface Props {
		value: string;
		onValueChange: (value: string) => void;
		layout: 'full' | 'compact' | 'minimal';
		expanded?: boolean;
	}

	let { value, onValueChange, layout, expanded = $bindable(false) }: Props = $props();

	let input = $state<HTMLInputElement | null>(null);
	const isInline = $derived(layout === 'full');

	/** Focuses the input, opening the compact popover first (⌘F). */
	export async function focus(): Promise<void> {
		if (!isInline) {
			expanded = true;
			await tick();
		}
		input?.focus();
	}
</script>

{#snippet field()}
	<div class="fs-search" class:inline={isInline}>
		<svg class="fs-search-icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
			<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2" />
			<path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
		</svg>
		<input
			bind:this={input}
			type="text"
			role="searchbox"
			aria-label="Search files"
			placeholder="Search"
			{value}
			oninput={(event) => onValueChange(event.currentTarget.value)}
			onkeydown={(event) => {
				if (event.key !== 'Escape') return;
				event.preventDefault();
				event.stopPropagation();
				if (value) {
					onValueChange('');
				} else {
					expanded = false;
					event.currentTarget.blur();
				}
			}}
		/>
		{#if value}
			<button
				type="button"
				aria-label="Clear search"
				class="fs-search-clear"
				onclick={() => {
					onValueChange('');
					input?.focus();
				}}
			>
				<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
					<path d="M18 6 6 18M6 6l12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
				</svg>
			</button>
		{/if}
	</div>
{/snippet}

{#if isInline}
	<div class="fs-search-slot">{@render field()}</div>
{:else}
	<FileSystemPopover
		bind:open={expanded}
		haspopup="dialog"
		align="end"
		class="fs-search-popover"
		onOpen={(popup) => popup.querySelector<HTMLInputElement>('input')?.focus()}
	>
		{#snippet trigger(props)}
			<button {...props} type="button" aria-label="Search" title="Search" class="fs-search-trigger">
				<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
					<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2" />
					<path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
				</svg>
				{#if value}
					<span class="fs-search-dot" aria-hidden="true"></span>
				{/if}
			</button>
		{/snippet}
		{#snippet children()}
			{@render field()}
		{/snippet}
	</FileSystemPopover>
{/if}

<style>
	.fs-search-slot {
		display: flex;
		align-items: center;
		width: 14rem;
		min-width: 8rem;
	}

	.fs-search {
		position: relative;
		display: flex;
		flex: 1;
		align-items: center;
		min-width: 0;
		height: 1.75rem;
		border: 1px solid var(--fs-input);
		border-radius: 0.5rem;
		background: var(--fs-popover);
		color: var(--fs-fg);
		font-size: 0.875rem;
	}

	.fs-search.inline {
		max-width: 14rem;
	}

	.fs-search:focus-within {
		box-shadow:
			0 0 0 1px var(--fs-bg),
			0 0 0 3px var(--fs-ring);
	}

	.fs-search-icon {
		position: absolute;
		left: 0.5rem;
		color: var(--fs-muted);
		pointer-events: none;
	}

	.fs-search input {
		width: 100%;
		min-width: 0;
		height: 100%;
		padding: 0 1.5rem 0 1.75rem;
		border: none;
		border-radius: inherit;
		background: transparent;
		color: inherit;
		font: inherit;
		outline: none;
	}

	.fs-search input::placeholder {
		color: var(--fs-muted);
	}

	.fs-search-clear {
		position: absolute;
		right: 0.25rem;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 1.25rem;
		height: 1.25rem;
		padding: 0;
		border: none;
		border-radius: 0.25rem;
		background: none;
		color: var(--fs-muted);
		cursor: pointer;
		outline: none;
	}

	.fs-search-clear:hover {
		color: var(--fs-fg);
	}

	.fs-search-clear:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-search-trigger {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 1.75rem;
		height: 1.75rem;
		padding: 0;
		border: none;
		border-radius: 0.375rem;
		background: none;
		color: var(--fs-muted);
		cursor: pointer;
		outline: none;
	}

	.fs-search-trigger:hover {
		background: var(--fs-accent);
		color: var(--fs-fg);
	}

	.fs-search-trigger:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-search-dot {
		position: absolute;
		top: 0.25rem;
		right: 0.25rem;
		width: 0.375rem;
		height: 0.375rem;
		border-radius: 999px;
		background: var(--fs-primary);
	}

	:global(.fs-search-popover) {
		width: 16rem;
	}
</style>
