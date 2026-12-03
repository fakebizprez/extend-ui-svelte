<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemSelect: a combobox button with a listbox popup, standing in for
	the shadcn Select upstream uses for "Sort by" and the compact "View"
	switcher (apps/v4/components/extend/file-system.tsx). Arrow keys move
	between options, Enter or Space picks one, Escape closes.
-->
<script lang="ts" generics="T extends string">
	import type { Snippet } from 'svelte';
	import FileSystemPopover from './FileSystemPopover.svelte';
	import { moveFocusAmong } from './dom.js';

	interface Option {
		value: T;
		label: string;
	}

	interface Props {
		/** Accessible name of the trigger, e.g. `"Sort by"`. */
		label: string;
		value: T;
		options: Option[];
		onValueChange: (value: T) => void;
		align?: 'start' | 'end';
		/** Trigger content (an icon, optionally the active label). */
		triggerContent: Snippet;
		/** Option content; defaults to the label. */
		optionContent?: Snippet<[Option]>;
	}

	let {
		label,
		value,
		options,
		onValueChange,
		align = 'start',
		triggerContent,
		optionContent
	}: Props = $props();

	let open = $state(false);
	const OPTION_SELECTOR = '[role="option"]';

	function focusSelected(popup: HTMLElement): void {
		const selected = popup.querySelector<HTMLElement>('[aria-selected="true"]');
		(selected ?? popup.querySelector<HTMLElement>(OPTION_SELECTOR))?.focus();
	}
</script>

<FileSystemPopover bind:open haspopup="listbox" {align} onOpen={focusSelected}>
	{#snippet trigger(props)}
		<button
			{...props}
			type="button"
			role="combobox"
			aria-label={label}
			title={label}
			class="fs-select-trigger"
		>
			{@render triggerContent()}
			<svg class="fs-select-chevron" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
				<path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
			</svg>
		</button>
	{/snippet}
	{#snippet children({ close })}
		<div
			role="listbox"
			aria-label={label}
			tabindex="-1"
			class="fs-select-list"
			onkeydown={(event) => {
				if (moveFocusAmong(event.currentTarget, OPTION_SELECTOR, event.key)) {
					event.preventDefault();
				}
			}}
		>
			{#each options as option (option.value)}
				<div
					role="option"
					aria-selected={option.value === value}
					tabindex="-1"
					class="fs-select-option"
					onclick={() => {
						onValueChange(option.value);
						close();
					}}
					onkeydown={(event) => {
						if (event.key === 'Enter' || event.key === ' ') {
							event.preventDefault();
							onValueChange(option.value);
							close();
						}
					}}
				>
					<span class="fs-select-content">
						{#if optionContent}{@render optionContent(option)}{:else}{option.label}{/if}
					</span>
					{#if option.value === value}
						<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
							<path d="M20 6 9 17l-5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
						</svg>
					{/if}
				</div>
			{/each}
		</div>
	{/snippet}
</FileSystemPopover>

<style>
	.fs-select-trigger {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		height: 1.75rem;
		padding: 0 0.375rem 0 0.5rem;
		border: 1px solid var(--fs-input);
		border-radius: 0.5rem;
		background: var(--fs-popover);
		color: var(--fs-fg);
		font: inherit;
		font-size: 0.875rem;
		white-space: nowrap;
		cursor: pointer;
		outline: none;
	}

	.fs-select-trigger:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-select-chevron {
		color: var(--fs-muted);
	}

	.fs-select-list {
		display: flex;
		flex-direction: column;
		outline: none;
	}

	.fs-select-option {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.375rem 0.5rem;
		border-radius: 0.375rem;
		font-size: 0.875rem;
		white-space: nowrap;
		cursor: default;
		outline: none;
	}

	.fs-select-option:hover,
	.fs-select-option:focus {
		background: var(--fs-accent);
	}

	.fs-select-content {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
	}
</style>
