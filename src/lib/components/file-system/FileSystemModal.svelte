<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemModal: a modal dialog for the built-in viewer and the custom
	date range picker, standing in for the shadcn Dialog upstream uses
	(apps/v4/components/extend/file-system.tsx). Escape or a press on the
	backdrop closes it, Tab cycles inside it, and focus returns to the
	element that opened it.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { focusableWithin } from './dom.js';

	interface Props {
		/** Accessible name; use `labelledby` instead when a visible title exists. */
		label?: string;
		labelledby?: string;
		onClose: () => void;
		/** Dialog box class (sizes, padding). */
		class?: string;
		children: Snippet;
	}

	let { label, labelledby, onClose, class: className = '', children }: Props = $props();

	function trapFocus(node: HTMLElement) {
		const previous = document.activeElement as HTMLElement | null;
		const first = focusableWithin(node)[0];
		(first ?? node).focus();
		return () => {
			if (previous?.isConnected) previous.focus();
		};
	}

	function onKeyDown(event: KeyboardEvent & { currentTarget: HTMLElement }): void {
		if (event.key === 'Escape') {
			if (event.defaultPrevented) return;
			event.preventDefault();
			event.stopPropagation();
			onClose();
			return;
		}
		if (event.key !== 'Tab') return;
		const focusable = focusableWithin(event.currentTarget);
		if (focusable.length === 0) {
			event.preventDefault();
			return;
		}
		const first = focusable[0];
		const last = focusable[focusable.length - 1];
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	}
</script>

<!-- Escape closes the dialog from its own key handler. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	class="fs-modal-backdrop"
	onclick={(event) => {
		if (event.target === event.currentTarget) onClose();
	}}
>
	<div
		role="dialog"
		aria-modal="true"
		aria-label={labelledby ? undefined : label}
		aria-labelledby={labelledby}
		tabindex="-1"
		class={['fs-modal', className]}
		onkeydown={onKeyDown}
		{@attach trapFocus}
	>
		{@render children()}
	</div>
</div>

<style>
	.fs-modal-backdrop {
		position: fixed;
		inset: 0;
		z-index: 50;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1rem;
		background: rgb(0 0 0 / 0.32);
	}

	.fs-modal {
		position: relative;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		max-width: calc(100vw - 2rem);
		max-height: calc(100vh - 2rem);
		border: 1px solid var(--fs-border);
		border-radius: 1rem;
		background: var(--fs-popover);
		color: var(--fs-fg);
		box-shadow: 0 25px 50px -12px rgb(0 0 0 / 0.25);
		outline: none;
	}
</style>
