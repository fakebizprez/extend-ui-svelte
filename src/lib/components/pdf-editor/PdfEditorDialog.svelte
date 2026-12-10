<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	A modal dialog over the editor, like upstream's Base UI Dialog: a press
	outside, Escape, or the Close button dismisses it; Tab stays inside; the
	first control takes focus when it opens.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';

	interface Props {
		title: string;
		description: string;
		/** CSS width of the dialog. */
		width?: string;
		/** Escape dismisses the dialog unless this is false (e.g. while it works). */
		dismissible?: boolean;
		onClose: () => void;
		/** Dialog body; a confirm dialog has none. */
		children?: Snippet;
		footer: Snippet;
	}

	let { title, description, width = '28rem', dismissible = true, onClose, children, footer }: Props = $props();

	const uid = $props.id();

	const FOCUSABLE =
		'button:not([disabled]), input:not([disabled]):not([type="hidden"]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

	function focusables(root: HTMLElement): HTMLElement[] {
		return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => !element.closest('[hidden]'));
	}

	// Move focus into the dialog when it opens.
	const focusFirst: Attachment<HTMLElement> = (element) => {
		const first = focusables(element)[0];
		(first ?? element).focus();
	};

	// Escape closes the dialog at document level, wherever focus is.
	$effect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || !dismissible) return;
			event.preventDefault();
			onClose();
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	});

	function handleKeyDown(event: KeyboardEvent): void {
		// Keep editor shortcuts (and the document-level Escape) from acting twice.
		event.stopPropagation();
		if (event.key === 'Escape') {
			event.preventDefault();
			if (dismissible) onClose();
			return;
		}
		if (event.key !== 'Tab') return;
		const items = focusables(event.currentTarget as HTMLElement);
		const first = items[0];
		const last = items[items.length - 1];
		if (!first || !last) return;
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions: Escape is handled at document level. -->
<div
	class="pdf-editor-modal-backdrop"
	onclick={(event) => {
		if (event.target === event.currentTarget && dismissible) onClose();
	}}
>
	<div
		class="pdf-editor-modal"
		role="dialog"
		aria-modal="true"
		aria-labelledby={`${uid}-title`}
		aria-describedby={`${uid}-description`}
		tabindex="-1"
		style:width={`min(${width}, calc(100% - 2rem))`}
		onkeydown={handleKeyDown}
		{@attach focusFirst}
	>
		<h2 id={`${uid}-title`} class="pdf-editor-modal-title">{title}</h2>
		<p id={`${uid}-description`} class="pdf-editor-modal-description">{description}</p>
		{#if children}
			<div class="pdf-editor-modal-body">
				{@render children()}
			</div>
		{/if}
		<div class="pdf-editor-modal-actions">
			{@render footer()}
		</div>
		<button type="button" class="pdf-editor-modal-close" disabled={!dismissible} onclick={onClose}>
			<span aria-hidden="true">&times;</span>
			<span class="pdf-editor-modal-sr-only">Close</span>
		</button>
	</div>
</div>

<style>
	.pdf-editor-modal-backdrop {
		position: absolute;
		inset: 0;
		z-index: 10;
		display: grid;
		place-items: center;
		background: rgb(0 0 0 / 0.4);
	}

	.pdf-editor-modal {
		position: relative;
		box-sizing: border-box;
		max-height: calc(100% - 2rem);
		overflow: auto;
		padding: 1.25rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.75rem;
		background: var(--pdf-editor-bg, #ffffff);
		color: var(--pdf-editor-fg, #171717);
		box-shadow: 0 10px 30px rgb(0 0 0 / 0.25);
	}

	.pdf-editor-modal:focus {
		outline: none;
	}

	.pdf-editor-modal-title {
		margin: 0 0 0.5rem;
		font-size: 15px;
	}

	.pdf-editor-modal-description {
		margin: 0 0 1rem;
		color: var(--pdf-editor-muted, #525252);
	}

	.pdf-editor-modal-description + .pdf-editor-modal-actions {
		margin-top: 0;
	}

	.pdf-editor-modal-body {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.pdf-editor-modal-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		margin-top: 1rem;
	}

	.pdf-editor-modal-close {
		position: absolute;
		top: 0.5rem;
		right: 0.5rem;
		width: 1.75rem;
		height: 1.75rem;
		border: none;
		border-radius: 0.375rem;
		background: transparent;
		color: var(--pdf-editor-muted, #525252);
		font-size: 18px;
		line-height: 1;
		cursor: pointer;
	}

	.pdf-editor-modal-sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	/* Shared by the dialogs' buttons (rendered in snippets from other components). */
	.pdf-editor-modal :global(.pdf-editor-modal-button) {
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.pdf-editor-modal :global(.pdf-editor-modal-button:disabled) {
		cursor: default;
		opacity: 0.45;
	}

	.pdf-editor-modal :global(.pdf-editor-modal-primary) {
		border-color: var(--pdf-editor-accent, #2563eb);
		background: var(--pdf-editor-accent, #2563eb);
		color: #ffffff;
	}

	.pdf-editor-modal :global(.pdf-editor-modal-danger) {
		border-color: #b91c1c;
		background: #b91c1c;
		color: #ffffff;
	}
</style>
