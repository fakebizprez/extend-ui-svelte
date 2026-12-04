<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	The tool ribbon under the toolbar: one set of tools per editor mode, like
	upstream's ribbon, with the side-panel toggles on the right.
-->
<script lang="ts">
	import {
		ANNOTATION_TOOLS,
		FORM_TOOLS,
		toolButtonLabel,
		toolSpec,
		type PdfEditorPanel,
		type PdfEditorTool
	} from './constants.js';
	import type { PdfEditorMode, PdfEditorResolvedFeatures } from './types.js';

	interface Props {
		mode: PdfEditorMode;
		tool: PdfEditorTool;
		features: PdfEditorResolvedFeatures;
		panel: PdfEditorPanel | null;
		selectionCount?: number;
		pendingRedactions?: number;
		onToolChange?: (tool: PdfEditorTool) => void;
		onPanelToggle?: (panel: PdfEditorPanel) => void;
		onDeleteSelected?: () => void;
		onCreateSignature?: () => void;
		onApplyRedactions?: () => void;
		onClearRedactions?: () => void;
		/** Forms mode: designing fields instead of filling them. */
		formDesign?: boolean;
		canDesignForms?: boolean;
		onFormDesignChange?: (design: boolean) => void;
	}

	let {
		mode,
		tool,
		features,
		panel,
		selectionCount = 0,
		pendingRedactions = 0,
		onToolChange,
		onPanelToggle,
		onDeleteSelected,
		onCreateSignature,
		onApplyRedactions,
		onClearRedactions,
		formDesign = false,
		canDesignForms = false,
		onFormDesignChange
	}: Props = $props();

	const GROUPS = [
		{ id: 'markup', label: 'Markup' },
		{ id: 'draw', label: 'Draw' },
		{ id: 'text', label: 'Text' },
		{ id: 'shapes', label: 'Shapes' },
		{ id: 'insert', label: 'Insert' }
	] as const;

	const SIGN_TOOLS: { id: PdfEditorTool; label: string; hint: string }[] = [
		{ id: 'freeText', label: 'Text box', hint: 'Click to add text' },
		{ id: 'date', label: 'Date', hint: "Click to add today's date" },
		{ id: 'ink', label: 'Draw', hint: 'Sign by hand' }
	];

	const REDACT_TOOLS: { id: PdfEditorTool; label: string; hint: string }[] = [
		{ id: 'redact', label: 'Redact', hint: 'Select text or drag an area' },
		{ id: 'redactText', label: 'Mark text', hint: 'Select text to redact' },
		{ id: 'redactArea', label: 'Mark area', hint: 'Drag over an area to redact' }
	];
</script>

{#snippet toolButton(id: PdfEditorTool, label: string)}
	<button
		type="button"
		class="pdf-editor-tool"
		aria-label={label}
		title={label}
		aria-pressed={tool === id}
		onclick={() => onToolChange?.(tool === id ? 'select' : id)}
	>
		{label.split(' · ')[0]}
	</button>
{/snippet}

{#snippet selectButton()}
	<button
		type="button"
		class="pdf-editor-tool"
		aria-label="Select"
		title="Select (V)"
		aria-pressed={tool === 'select'}
		onclick={() => onToolChange?.('select')}
	>
		Select
	</button>
{/snippet}

{#snippet panelButton(id: PdfEditorPanel, label: string)}
	<button
		type="button"
		class="pdf-editor-tool"
		aria-label={label}
		aria-pressed={panel === id}
		onclick={() => onPanelToggle?.(id)}
	>
		{label}
	</button>
{/snippet}

<div class="pdf-editor-ribbon" role="toolbar" aria-label={`${mode[0]?.toUpperCase()}${mode.slice(1)} tools`}>
	{#if mode === 'annotate'}
		{@render selectButton()}
		{#each GROUPS as group (group.id)}
			<span class="pdf-editor-ribbon-separator" aria-hidden="true"></span>
			<div class="pdf-editor-ribbon-group" role="group" aria-label={group.label}>
				{#each ANNOTATION_TOOLS.filter((spec) => spec.group === group.id) as spec (spec.id)}
					{@render toolButton(spec.id, toolButtonLabel(spec))}
				{/each}
			</div>
		{/each}
		{#if features.stamps}
			<span class="pdf-editor-ribbon-separator" aria-hidden="true"></span>
			{@render panelButton('stamps', 'Rubber stamps')}
		{/if}
		<span class="pdf-editor-ribbon-spacer"></span>
		<button
			type="button"
			class="pdf-editor-tool pdf-editor-tool-danger"
			aria-label="Delete selected"
			title="Delete selected (Delete)"
			disabled={selectionCount === 0}
			onclick={onDeleteSelected}
		>
			Delete
		</button>
		{#if features.comments}
			{@render panelButton('comments', 'Comments')}
		{/if}
		{@render panelButton('properties', 'Properties')}
	{:else if mode === 'sign'}
		{@render selectButton()}
		<span class="pdf-editor-ribbon-separator" aria-hidden="true"></span>
		<button type="button" class="pdf-editor-tool pdf-editor-tool-primary" onclick={onCreateSignature}>
			Create signature
		</button>
		{#each SIGN_TOOLS as spec (spec.id)}
			{@render toolButton(spec.id, toolButtonLabel(spec))}
		{/each}
		<span class="pdf-editor-ribbon-spacer"></span>
		<button
			type="button"
			class="pdf-editor-tool pdf-editor-tool-danger"
			aria-label="Delete selected"
			disabled={selectionCount === 0}
			onclick={onDeleteSelected}
		>
			Delete
		</button>
		{@render panelButton('signatures', 'Saved signatures')}
	{:else if mode === 'forms'}
		{@render selectButton()}
		<span class="pdf-editor-ribbon-separator" aria-hidden="true"></span>
		<div class="pdf-editor-ribbon-group" role="group" aria-label="Form mode">
			<button type="button" class="pdf-editor-tool" aria-pressed={!formDesign} onclick={() => onFormDesignChange?.(false)}>
				Fill
			</button>
			<button
				type="button"
				class="pdf-editor-tool"
				aria-pressed={formDesign}
				disabled={!canDesignForms}
				onclick={() => onFormDesignChange?.(true)}
			>
				Design
			</button>
		</div>
		{#if formDesign}
			<span class="pdf-editor-ribbon-separator" aria-hidden="true"></span>
			{#each FORM_TOOLS as spec (spec.id)}
				{@render toolButton(spec.id, toolButtonLabel(spec))}
			{/each}
		{/if}
		<span class="pdf-editor-ribbon-spacer"></span>
		<button
			type="button"
			class="pdf-editor-tool pdf-editor-tool-danger"
			aria-label="Delete selected"
			disabled={selectionCount === 0 || !formDesign}
			onclick={onDeleteSelected}
		>
			Delete
		</button>
		{@render panelButton('forms', 'Form fields')}
	{:else if mode === 'redact'}
		{@render selectButton()}
		<span class="pdf-editor-ribbon-separator" aria-hidden="true"></span>
		{#each REDACT_TOOLS as spec (spec.id)}
			{@render toolButton(spec.id, toolButtonLabel(spec))}
		{/each}
		<span class="pdf-editor-ribbon-separator" aria-hidden="true"></span>
		<span class="pdf-editor-ribbon-badge" data-testid="pdf-editor-pending-redactions">
			{pendingRedactions} pending
		</span>
		<button
			type="button"
			class="pdf-editor-tool pdf-editor-tool-danger-solid"
			disabled={pendingRedactions === 0}
			onclick={onApplyRedactions}
		>
			Apply all
		</button>
		<button type="button" class="pdf-editor-tool" disabled={pendingRedactions === 0} onclick={onClearRedactions}>
			Clear
		</button>
		<span class="pdf-editor-ribbon-spacer"></span>
		{@render panelButton('redactions', 'Redactions')}
	{/if}
	{#if tool !== 'select' && toolSpec(tool)}
		<span class="pdf-editor-sr-status" aria-live="polite">{toolSpec(tool)?.hint}</span>
	{/if}
</div>

<style>
	.pdf-editor-ribbon {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.375rem 0.75rem;
		border-bottom: 1px solid var(--pdf-editor-border, #e5e5e5);
		flex-wrap: wrap;
		background: var(--pdf-editor-bg, #ffffff);
	}

	.pdf-editor-ribbon-group {
		display: inline-flex;
		gap: 0.125rem;
	}

	.pdf-editor-ribbon-separator {
		width: 1px;
		align-self: stretch;
		margin: 0.125rem 0.25rem;
		background: var(--pdf-editor-border, #e5e5e5);
	}

	.pdf-editor-ribbon-spacer {
		flex: 1;
	}

	.pdf-editor-ribbon-badge {
		padding: 0.125rem 0.5rem;
		border-radius: 999px;
		background: rgb(220 38 38 / 0.12);
		color: #b91c1c;
		font-size: 12px;
		white-space: nowrap;
	}

	.pdf-editor-tool {
		padding: 0.25rem 0.5rem;
		border: 1px solid transparent;
		border-radius: 0.375rem;
		background: transparent;
		color: var(--pdf-editor-fg, #171717);
		font: inherit;
		font-size: 12px;
		line-height: 1.25;
		cursor: pointer;
		white-space: nowrap;
	}

	.pdf-editor-tool:hover:not(:disabled) {
		border-color: var(--pdf-editor-border, #e5e5e5);
	}

	.pdf-editor-tool[aria-pressed='true'] {
		border-color: var(--pdf-editor-accent, #2563eb);
		background: rgb(37 99 235 / 0.1);
		color: var(--pdf-editor-accent, #2563eb);
	}

	.pdf-editor-tool:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.pdf-editor-tool-primary {
		border-color: var(--pdf-editor-accent, #2563eb);
		color: var(--pdf-editor-accent, #2563eb);
		font-weight: 600;
	}

	.pdf-editor-tool-danger {
		color: #b91c1c;
	}

	.pdf-editor-tool-danger-solid {
		background: #b91c1c;
		color: #ffffff;
	}

	.pdf-editor-sr-status {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}
</style>
