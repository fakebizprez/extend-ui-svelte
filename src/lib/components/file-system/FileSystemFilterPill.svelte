<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemFilterPill: one applied filter as a segmented pill (type ·
	operator · value · remove), each segment interactive. Ported from
	apps/v4/components/extend/file-system.tsx (FileSystemFilterPill).
-->
<script lang="ts">
	import FileSystemFileTypeList from './FileSystemFileTypeList.svelte';
	import FileSystemPopover from './FileSystemPopover.svelte';
	import { moveFocusAmong } from './dom.js';
	import {
		DATE_FILTER_PRESETS,
		FILTER_OPERATOR_LABELS,
		FILTER_TYPE_LABELS,
		filterOperatorChoices,
		isCustomDateRangeValue,
		type FileSystemFilter,
		type FileSystemFilterOperator,
		type FileTypeFilterOption
	} from './filters.js';

	interface Props {
		fileTypeOptions: FileTypeFilterOption[];
		filter: FileSystemFilter;
		onOpenCustomRange?: () => void;
		onOperatorChange: (operator: FileSystemFilterOperator) => void;
		onRemove: () => void;
		onSelectDatePreset: (preset: string) => void;
		onToggleFileType: (mime: string, checked: boolean) => void;
	}

	let {
		fileTypeOptions,
		filter,
		onOpenCustomRange,
		onOperatorChange,
		onRemove,
		onSelectDatePreset,
		onToggleFileType
	}: Props = $props();

	const MENU_ITEM = '[role="menuitem"]';

	const isCustomRange = $derived(filter.type !== 'fileType' && isCustomDateRangeValue(filter.value));
	const selectedTypeLabels = $derived(
		filter.type === 'fileType'
			? filter.value.map(
					(mime) => fileTypeOptions.find((option) => option.mime === mime)?.label ?? mime
				)
			: []
	);

	function focusFirstItem(popup: HTMLElement): void {
		popup.querySelector<HTMLElement>(MENU_ITEM)?.focus();
	}

	function onMenuKeyDown(event: KeyboardEvent & { currentTarget: HTMLElement }): void {
		if (moveFocusAmong(event.currentTarget, MENU_ITEM, event.key)) event.preventDefault();
	}

	function activate(event: KeyboardEvent, action: () => void): void {
		if (event.key !== 'Enter' && event.key !== ' ') return;
		event.preventDefault();
		action();
	}
</script>

<div class="fs-pill" data-filter-type={filter.type}>
	<span class="fs-pill-segment fs-pill-type">
		{#if filter.type === 'fileType'}
			<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
				<path d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z M14 2v6h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
			</svg>
		{:else}
			<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
				<path d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
			</svg>
		{/if}
		{FILTER_TYPE_LABELS[filter.type]}
	</span>
	<FileSystemPopover onOpen={focusFirstItem} class="fs-pill-popup">
		{#snippet trigger(props)}
			<button {...props} type="button" class="fs-pill-segment fs-pill-button fs-pill-operator">
				{FILTER_OPERATOR_LABELS[filter.operator]}
			</button>
		{/snippet}
		{#snippet children({ close })}
			<div role="menu" aria-label="Operator" tabindex="-1" class="fs-pill-menu" onkeydown={onMenuKeyDown}>
				{#each filterOperatorChoices(filter) as operator (operator)}
					<div
						role="menuitem"
						tabindex="-1"
						class="fs-pill-item"
						onclick={() => {
							onOperatorChange(operator);
							close();
						}}
						onkeydown={(event) =>
							activate(event, () => {
								onOperatorChange(operator);
								close();
							})}
					>
						{FILTER_OPERATOR_LABELS[operator]}
					</div>
				{/each}
			</div>
		{/snippet}
	</FileSystemPopover>
	{#if filter.type === 'fileType'}
		<FileSystemPopover haspopup="listbox" class="fs-pill-popup">
			{#snippet trigger(props)}
				<button
					{...props}
					type="button"
					title={selectedTypeLabels.join(', ')}
					class="fs-pill-segment fs-pill-button"
				>
					{filter.value.length === 1 ? selectedTypeLabels[0] : `${filter.value.length} selected`}
				</button>
			{/snippet}
			{#snippet children()}
				<FileSystemFileTypeList
					checkedMimes={filter.value}
					onToggle={onToggleFileType}
					options={fileTypeOptions}
				/>
			{/snippet}
		</FileSystemPopover>
	{:else if isCustomRange}
		<button type="button" class="fs-pill-segment fs-pill-button" onclick={onOpenCustomRange}>
			{filter.value.map((value) => new Date(value).toLocaleDateString('en-US')).join(' – ')}
		</button>
	{:else}
		<FileSystemPopover onOpen={focusFirstItem} class="fs-pill-popup">
			{#snippet trigger(props)}
				<button {...props} type="button" class="fs-pill-segment fs-pill-button">
					{filter.value[0]}
				</button>
			{/snippet}
			{#snippet children({ close })}
				<div role="menu" aria-label={FILTER_TYPE_LABELS[filter.type]} tabindex="-1" class="fs-pill-menu" onkeydown={onMenuKeyDown}>
					{#each DATE_FILTER_PRESETS as preset (preset)}
						<div
							role="menuitem"
							tabindex="-1"
							class="fs-pill-item"
							onclick={() => {
								onSelectDatePreset(preset);
								close();
							}}
							onkeydown={(event) =>
								activate(event, () => {
									onSelectDatePreset(preset);
									close();
								})}
						>
							{preset}
						</div>
					{/each}
					<div
						role="menuitem"
						tabindex="-1"
						class="fs-pill-item"
						onclick={() => {
							close(false);
							onOpenCustomRange?.();
						}}
						onkeydown={(event) =>
							activate(event, () => {
								close(false);
								onOpenCustomRange?.();
							})}
					>
						Custom date range…
					</div>
				</div>
			{/snippet}
		</FileSystemPopover>
	{/if}
	<button
		type="button"
		aria-label={`Remove ${FILTER_TYPE_LABELS[filter.type]} filter`}
		class="fs-pill-segment fs-pill-button fs-pill-remove"
		onclick={onRemove}
	>
		<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
			<path d="M18 6 6 18M6 6l12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
		</svg>
	</button>
</div>

<style>
	.fs-pill {
		display: flex;
		align-items: center;
		font-size: 0.75rem;
	}

	.fs-pill-segment {
		box-sizing: border-box;
		display: flex;
		align-items: center;
		gap: 0.25rem;
		height: 1.25rem;
		padding: 0 0.375rem;
		border: 1px solid var(--fs-border);
		border-left: none;
		background: var(--fs-bg);
		color: var(--fs-fg);
		font: inherit;
		white-space: nowrap;
	}

	.fs-pill-type {
		border-left: 1px solid var(--fs-border);
		border-radius: 0.375rem 0 0 0.375rem;
		color: var(--fs-primary);
	}

	.fs-pill-button {
		cursor: pointer;
		outline: none;
		transition: background-color 0.1s;
	}

	.fs-pill-button:hover {
		background: var(--fs-accent);
	}

	.fs-pill-button:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-pill-operator {
		color: var(--fs-primary);
	}

	.fs-pill-remove {
		padding: 0 0.25rem;
		border-radius: 0 0.375rem 0.375rem 0;
		color: var(--fs-muted);
	}

	.fs-pill-remove:hover {
		color: var(--fs-fg);
	}

	.fs-pill-menu {
		display: flex;
		flex-direction: column;
		max-height: 18rem;
		min-width: 7rem;
		overflow-y: auto;
		outline: none;
	}

	.fs-pill-item {
		padding: 0.375rem 0.5rem;
		border-radius: 0.375rem;
		font-size: 0.875rem;
		white-space: nowrap;
		cursor: default;
		outline: none;
	}

	.fs-pill-item:hover,
	.fs-pill-item:focus {
		background: var(--fs-accent);
	}
</style>
