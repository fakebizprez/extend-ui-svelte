<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemFilterMenu: the toolbar "Filter" menu. File type opens the
	searchable checklist; Date modified and Date created offer presets plus
	"Custom date range…". Ported from apps/v4/components/extend/file-system.tsx
	(FileSystemFilterMenu). Submenus open on hover, click, Enter, or
	ArrowRight and close with ArrowLeft or Escape; they open toward the
	left because the menu sits at the toolbar's right edge.
-->
<script lang="ts">
	import FileSystemFileTypeList from './FileSystemFileTypeList.svelte';
	import FileSystemPopover from './FileSystemPopover.svelte';
	import { moveFocusAmong } from './dom.js';
	import {
		DATE_FILTER_PRESETS,
		FILTER_TYPE_LABELS,
		type FileSystemDateFilterType,
		type FileSystemFilter,
		type FileSystemFilterType,
		type FileTypeFilterOption
	} from './filters.js';

	interface Props {
		fileTypeOptions: FileTypeFilterOption[];
		filters: FileSystemFilter[];
		onOpenCustomRange: (type: FileSystemDateFilterType) => void;
		onSelectDatePreset: (type: FileSystemDateFilterType, preset: string) => void;
		onToggleFileType: (mime: string, checked: boolean) => void;
	}

	let { fileTypeOptions, filters, onOpenCustomRange, onSelectDatePreset, onToggleFileType }: Props =
		$props();

	const SUBMENUS: FileSystemFilterType[] = ['fileType', 'dateModified', 'dateCreated'];
	const TOP_ITEM = '[data-fs-filter-item]';
	const SUB_ITEM = '[role="menuitem"]';

	let open = $state(false);
	let activeSub = $state<FileSystemFilterType | null>(null);
	const checkedMimes = $derived(filters.find((filter) => filter.type === 'fileType')?.value ?? []);

	$effect(() => {
		if (!open) activeSub = null;
	});

	function openSub(type: FileSystemFilterType, focus: boolean, menu: HTMLElement | null): void {
		activeSub = type;
		if (!focus || type === 'fileType') return;
		requestAnimationFrame(() => {
			menu?.querySelector<HTMLElement>(`[data-fs-submenu="${type}"] ${SUB_ITEM}`)?.focus();
		});
	}

	function menuOf(event: Event): HTMLElement | null {
		return (event.currentTarget as HTMLElement).closest<HTMLElement>('.fs-filter-menu');
	}

	function closeSub(menu: HTMLElement | null): void {
		const type = activeSub;
		activeSub = null;
		menu?.querySelector<HTMLElement>(`[data-fs-filter-item="${type}"]`)?.focus();
	}
</script>

<FileSystemPopover
	bind:open
	align="end"
	onOpen={(popup) => popup.querySelector<HTMLElement>(TOP_ITEM)?.focus()}
>
	{#snippet trigger(props)}
		<button {...props} type="button" aria-label="Filter" title="Filter" class="fs-filter-trigger">
			<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
				<path d="M3 6h18M7 12h10M10 18h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
			</svg>
			{#if filters.length > 0}
				<span class="fs-dot" aria-hidden="true"></span>
			{/if}
		</button>
	{/snippet}
	{#snippet children({ close })}
		<div
			role="menu"
			aria-label="Filter"
			tabindex="-1"
			class="fs-filter-menu"
			onkeydown={(event) => {
				if (activeSub) return;
				if (moveFocusAmong(event.currentTarget, TOP_ITEM, event.key)) event.preventDefault();
			}}
		>
			{#each SUBMENUS as type (type)}
				<div class="fs-filter-sub">
					<div
						role="menuitem"
						tabindex="-1"
						aria-haspopup={type === 'fileType' ? 'listbox' : 'menu'}
						aria-expanded={activeSub === type}
						data-fs-filter-item={type}
						class="fs-menu-item"
						class:open={activeSub === type}
						onclick={(event) => openSub(type, false, menuOf(event))}
						onmouseenter={() => (activeSub = type)}
						onkeydown={(event) => {
							if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowRight') {
								event.preventDefault();
								openSub(type, true, menuOf(event));
							}
						}}
					>
						{#if type === 'fileType'}
							<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
								<path d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z M14 2v6h6" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" />
							</svg>
						{:else}
							<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
								<path d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
							</svg>
						{/if}
						<span class="fs-menu-label">{FILTER_TYPE_LABELS[type]}</span>
						<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
							<path d="m9 18 6-6-6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
						</svg>
					</div>
					{#if activeSub === type}
						<!-- Escape and ArrowLeft close the submenu; its items carry the roles. -->
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<div
							class="fs-filter-submenu"
							data-fs-submenu={type}
							onkeydown={(event) => {
								if (event.key === 'Escape' || event.key === 'ArrowLeft') {
									if (event.key === 'ArrowLeft' && event.target instanceof HTMLInputElement) return;
									event.preventDefault();
									event.stopPropagation();
									closeSub(menuOf(event));
								}
							}}
						>
							{#if type === 'fileType'}
								<FileSystemFileTypeList
									{checkedMimes}
									onToggle={onToggleFileType}
									options={fileTypeOptions}
								/>
							{:else}
								{@const dateType = type as FileSystemDateFilterType}
								<div
									role="menu"
									aria-label={FILTER_TYPE_LABELS[type]}
									tabindex="-1"
									class="fs-filter-presets"
									onkeydown={(event) => {
										if (moveFocusAmong(event.currentTarget, SUB_ITEM, event.key)) {
											event.preventDefault();
											event.stopPropagation();
										}
									}}
								>
									{#each DATE_FILTER_PRESETS as preset (preset)}
										<div
											role="menuitem"
											tabindex="-1"
											class="fs-menu-item"
											onclick={() => {
												onSelectDatePreset(dateType, preset);
												close();
											}}
											onkeydown={(event) => {
												if (event.key === 'Enter' || event.key === ' ') {
													event.preventDefault();
													onSelectDatePreset(dateType, preset);
													close();
												}
											}}
										>
											{preset}
										</div>
									{/each}
									<div
										role="menuitem"
										tabindex="-1"
										class="fs-menu-item"
										onclick={() => {
											close(false);
											onOpenCustomRange(dateType);
										}}
										onkeydown={(event) => {
											if (event.key === 'Enter' || event.key === ' ') {
												event.preventDefault();
												close(false);
												onOpenCustomRange(dateType);
											}
										}}
									>
										Custom date range…
									</div>
								</div>
							{/if}
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/snippet}
</FileSystemPopover>

<style>
	.fs-filter-trigger {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.75rem;
		height: 1.75rem;
		padding: 0;
		border: 1px solid var(--fs-input);
		border-radius: 0.5rem;
		background: var(--fs-popover);
		color: var(--fs-fg);
		cursor: pointer;
		outline: none;
	}

	.fs-filter-trigger:focus-visible {
		box-shadow: 0 0 0 2px var(--fs-ring);
	}

	.fs-dot {
		position: absolute;
		top: 0.25rem;
		right: 0.25rem;
		width: 0.375rem;
		height: 0.375rem;
		border-radius: 999px;
		background: var(--fs-primary);
	}

	.fs-filter-menu {
		display: flex;
		flex-direction: column;
		min-width: 11rem;
		outline: none;
	}

	.fs-filter-sub {
		position: relative;
	}

	.fs-menu-item {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.375rem 0.5rem;
		border-radius: 0.375rem;
		font-size: 0.875rem;
		white-space: nowrap;
		cursor: default;
		outline: none;
	}

	.fs-menu-item svg {
		flex: none;
		color: var(--fs-muted);
	}

	.fs-menu-item:hover,
	.fs-menu-item:focus,
	.fs-menu-item.open {
		background: var(--fs-accent);
	}

	.fs-menu-label {
		flex: 1;
	}

	.fs-filter-submenu {
		position: absolute;
		top: -0.25rem;
		right: calc(100% + 0.375rem);
		z-index: 31;
		box-sizing: border-box;
		padding: 0.25rem;
		border: 1px solid var(--fs-border);
		border-radius: 0.5rem;
		background: var(--fs-popover);
		color: var(--fs-fg);
		box-shadow:
			0 10px 15px -3px rgb(0 0 0 / 0.1),
			0 4px 6px -4px rgb(0 0 0 / 0.1);
	}

	.fs-filter-presets {
		display: flex;
		flex-direction: column;
		max-height: 18rem;
		min-width: 9rem;
		overflow-y: auto;
		outline: none;
	}
</style>
