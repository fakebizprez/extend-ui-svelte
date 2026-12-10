<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	The menu over a text selection, like upstream's PdfEditorTextSelectionMenu:
	Copy, the markup tools, Comment, Add link, Mark for redaction, then the
	host's selectionActions with their icons.
-->
<script lang="ts">
	import type { PdfEditorSelectionAction } from './types.js';

	type MarkupTool = 'highlight' | 'underline' | 'strikeout';

	interface Props {
		/** Anchor in the positioned parent, in px: the middle of the selection's top edge (or bottom edge when `below`). */
		x: number;
		y: number;
		/** Show the menu under the selection (no room above). */
		below?: boolean;
		canAnnotate?: boolean;
		canComment?: boolean;
		canRedact?: boolean;
		actions?: readonly PdfEditorSelectionAction[];
		onCopy?: () => void;
		onMarkup?: (tool: MarkupTool) => void;
		onComment?: () => void;
		onLink?: () => void;
		onRedact?: () => void;
		onAction?: (action: PdfEditorSelectionAction) => void;
	}

	let {
		x,
		y,
		below = false,
		canAnnotate = true,
		canComment = true,
		canRedact = true,
		actions = [],
		onCopy,
		onMarkup,
		onComment,
		onLink,
		onRedact,
		onAction
	}: Props = $props();

	const MARKUP: { tool: MarkupTool; label: string }[] = [
		{ tool: 'highlight', label: 'Highlight' },
		{ tool: 'underline', label: 'Underline' },
		{ tool: 'strikeout', label: 'Strikethrough' }
	];
</script>

<!-- Pressing a button must not collapse the text selection the menu acts on. -->
<div
	class="pdf-editor-selection-menu"
	class:below
	role="toolbar"
	aria-label="Text selection"
	tabindex="-1"
	style:left={`${x}px`}
	style:top={`${y}px`}
	onpointerdown={(event) => event.preventDefault()}
>
	<button type="button" class="pdf-editor-selection-button" onclick={() => onCopy?.()}>Copy</button>
	{#if canAnnotate}
		<span class="pdf-editor-selection-separator" aria-hidden="true"></span>
		{#each MARKUP as item (item.tool)}
			<button type="button" class="pdf-editor-selection-button" onclick={() => onMarkup?.(item.tool)}>{item.label}</button>
		{/each}
		{#if canComment}
			<button type="button" class="pdf-editor-selection-button" onclick={() => onComment?.()}>Comment</button>
		{/if}
		<button type="button" class="pdf-editor-selection-button" onclick={() => onLink?.()}>Add link</button>
	{/if}
	{#if canRedact}
		<span class="pdf-editor-selection-separator" aria-hidden="true"></span>
		<button type="button" class="pdf-editor-selection-button" onclick={() => onRedact?.()}>Mark for redaction</button>
	{/if}
	{#if actions.length}
		<span class="pdf-editor-selection-separator" aria-hidden="true"></span>
		{#each actions as action (action.id)}
			<button type="button" class="pdf-editor-selection-button" title={action.label} onclick={() => onAction?.(action)}>
				{@render action.icon?.()}{action.label}
			</button>
		{/each}
	{/if}
</div>

<style>
	.pdf-editor-selection-menu {
		position: absolute;
		z-index: 5;
		display: flex;
		align-items: center;
		gap: 0.125rem;
		max-width: calc(100% - 1rem);
		padding: 0.25rem;
		overflow-x: auto;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.5rem;
		background: var(--pdf-editor-bg, #ffffff);
		color: var(--pdf-editor-fg, #171717);
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.16);
		transform: translate(-50%, calc(-100% - 0.5rem));
		white-space: nowrap;
	}

	.pdf-editor-selection-menu.below {
		transform: translate(-50%, 0.5rem);
	}

	.pdf-editor-selection-menu:focus {
		outline: none;
	}

	.pdf-editor-selection-button {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.25rem 0.5rem;
		border: none;
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}

	.pdf-editor-selection-button:hover,
	.pdf-editor-selection-button:focus-visible {
		background: rgb(37 99 235 / 0.1);
	}

	.pdf-editor-selection-separator {
		width: 1px;
		height: 1rem;
		margin: 0 0.125rem;
		background: var(--pdf-editor-border, #e5e5e5);
	}
</style>
