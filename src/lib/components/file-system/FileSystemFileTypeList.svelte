<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemFileTypeList: the searchable file-type checklist in the Filter
	menu and on the File type pill. Ported from
	apps/v4/components/extend/file-system.tsx (FileSystemFileTypeCommand),
	which uses cmdk; the port renders a combobox input that drives a
	multi-select listbox (aria-activedescendant). Typing filters by label or
	MIME type, ArrowUp/ArrowDown move, Enter toggles; toggles keep it open.
-->
<script lang="ts">
	import FileSystemIcon from './FileSystemIcon.svelte';
	import { FILE_TYPE_FILTER_GROUPS, type FileTypeFilterOption } from './filters.js';

	interface Props {
		checkedMimes: string[];
		onToggle: (mime: string, checked: boolean) => void;
		options: FileTypeFilterOption[];
	}

	let { checkedMimes, onToggle, options }: Props = $props();

	const uid = $props.id();
	let query = $state('');
	let activeMime = $state<string | null>(null);

	const groups = $derived.by(() => {
		const needle = query.trim().toLowerCase();
		const matches = needle
			? options.filter(
					(option) =>
						option.label.toLowerCase().includes(needle) || option.mime.toLowerCase().includes(needle)
				)
			: options;
		return FILE_TYPE_FILTER_GROUPS.map((group) => ({
			group,
			options: matches.filter((option) => option.group === group)
		})).filter((entry) => entry.options.length > 0);
	});
	const flat = $derived(groups.flatMap((entry) => entry.options));
	const active = $derived(
		flat.find((option) => option.mime === activeMime) ?? flat[0] ?? null
	);

	function optionId(mime: string): string {
		return `${uid}-option-${mime.replace(/[^a-z0-9]/gi, '-')}`;
	}

	function toggle(option: FileTypeFilterOption): void {
		activeMime = option.mime;
		onToggle(option.mime, !checkedMimes.includes(option.mime));
	}

	function onKeyDown(event: KeyboardEvent): void {
		// The list owns the keyboard; only Escape and Tab continue outward.
		if (event.key !== 'Escape' && event.key !== 'Tab') event.stopPropagation();
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			if (flat.length === 0) return;
			const at = active ? flat.indexOf(active) : -1;
			const step = event.key === 'ArrowDown' ? 1 : -1;
			activeMime = flat[(at + step + flat.length) % flat.length].mime;
			document.getElementById(optionId(activeMime))?.scrollIntoView?.({ block: 'nearest' });
		} else if (event.key === 'Enter') {
			event.preventDefault();
			if (active) toggle(active);
		}
	}

	function focusInput(node: HTMLInputElement) {
		node.focus();
	}
</script>

<div class="fs-type-list">
	<div class="fs-type-search">
		<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
			<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2" />
			<path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
		</svg>
		<input
			type="text"
			role="combobox"
			aria-label="Search file types"
			aria-expanded="true"
			aria-controls={`${uid}-list`}
			aria-autocomplete="list"
			aria-activedescendant={active ? optionId(active.mime) : undefined}
			placeholder="Search file types…"
			bind:value={query}
			onkeydown={onKeyDown}
			{@attach focusInput}
		/>
	</div>
	<div
		id={`${uid}-list`}
		role="listbox"
		aria-label="File types"
		aria-multiselectable="true"
		class="fs-type-options"
	>
		{#if flat.length === 0}
			<div class="fs-type-empty" role="presentation">No file types found.</div>
		{/if}
		{#each groups as entry (entry.group)}
			<div role="group" aria-labelledby={`${uid}-group-${entry.group}`}>
				<div class="fs-type-heading" id={`${uid}-group-${entry.group}`} role="presentation">
					{entry.group}
				</div>
				{#each entry.options as option (option.mime)}
					{@const isChecked = checkedMimes.includes(option.mime)}
					<!-- The combobox input above handles the keyboard (aria-activedescendant). -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<div
						id={optionId(option.mime)}
						role="option"
						aria-selected={isChecked}
						tabindex="-1"
						class="fs-type-option"
						class:active={active?.mime === option.mime}
						onclick={() => toggle(option)}
						onmousedown={(event) => event.preventDefault()}
						onmouseenter={() => (activeMime = option.mime)}
					>
						<svg
							class="fs-type-check"
							class:checked={isChecked}
							viewBox="0 0 24 24"
							width="14"
							height="14"
							aria-hidden="true"
						>
							<path d="M20 6 9 17l-5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
						</svg>
						<FileSystemIcon fileName={option.iconFileName} size="1rem" />
						{option.label}
					</div>
				{/each}
			</div>
		{/each}
	</div>
</div>

<style>
	.fs-type-list {
		display: flex;
		flex-direction: column;
		width: 15rem;
		margin: -0.25rem;
	}

	.fs-type-search {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		height: 2.25rem;
		padding: 0 0.75rem;
		border-bottom: 1px solid var(--fs-border);
		color: var(--fs-muted);
	}

	.fs-type-search input {
		flex: 1;
		min-width: 0;
		border: none;
		background: transparent;
		color: var(--fs-fg);
		font: inherit;
		font-size: 0.875rem;
		outline: none;
	}

	.fs-type-options {
		max-height: 16rem;
		padding: 0.25rem;
		overflow-y: auto;
	}

	.fs-type-empty {
		padding: 1.5rem 0;
		font-size: 0.875rem;
		text-align: center;
		color: var(--fs-muted);
	}

	.fs-type-heading {
		padding: 0.375rem 0.5rem;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--fs-muted);
	}

	.fs-type-option {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.375rem 0.5rem;
		border-radius: 0.375rem;
		font-size: 0.875rem;
		cursor: default;
	}

	.fs-type-option.active {
		background: var(--fs-accent);
	}

	.fs-type-check {
		flex: none;
		opacity: 0;
	}

	.fs-type-check.checked {
		opacity: 1;
	}
</style>
