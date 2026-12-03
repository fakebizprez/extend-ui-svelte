<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemPopover: a trigger plus an anchored popup, the port's small
	stand-in for the shadcn Select, DropdownMenu, and Popover parts upstream
	uses in the file-system toolbar. A press outside or Escape closes it and
	Escape returns focus to the trigger. The trigger snippet receives the
	attributes to spread on its button (aria-expanded, aria-haspopup,
	aria-controls, the click toggle, and a ref attachment).
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { createAttachmentKey } from 'svelte/attachments';
	import { dismissOnOutsidePress } from './dom.js';

	interface Props {
		open?: boolean;
		/** ARIA popup kind announced by the trigger. */
		haspopup?: 'menu' | 'listbox' | 'dialog';
		/** Popup edge aligned with the trigger. */
		align?: 'start' | 'end';
		/** Popup class, e.g. a width. */
		class?: string;
		/** Called after the popup opens with its element, to move focus in. */
		onOpen?: (popup: HTMLElement) => void;
		trigger: Snippet<[Record<string | symbol, unknown>]>;
		children: Snippet<[{ close: (restoreFocus?: boolean) => void }]>;
	}

	let {
		open = $bindable(false),
		haspopup = 'menu',
		align = 'start',
		class: className = '',
		onOpen,
		trigger,
		children
	}: Props = $props();

	const popupId = $props.id();
	let triggerElement = $state<HTMLElement | null>(null);

	function close(restoreFocus = true): void {
		open = false;
		if (restoreFocus) triggerElement?.focus();
	}

	const triggerProps = $derived({
		'aria-haspopup': haspopup,
		'aria-expanded': open,
		'aria-controls': open ? popupId : undefined,
		onclick: () => {
			open = !open;
		},
		onkeydown: (event: KeyboardEvent) => {
			if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
				event.preventDefault();
				open = true;
			}
		},
		[createAttachmentKey()]: (node: HTMLElement) => {
			triggerElement = node;
			return () => {
				if (triggerElement === node) triggerElement = null;
			};
		}
	});

	function focusOnOpen(node: HTMLElement) {
		onOpen?.(node);
	}
</script>

<div class="fs-popover-anchor">
	{@render trigger(triggerProps)}
	{#if open}
		<!-- Escape handling for the popup; its items carry the roles. -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			id={popupId}
			class={['fs-popover', align === 'end' ? 'fs-popover-end' : 'fs-popover-start', className]}
			{@attach dismissOnOutsidePress(() => close(false), () => [triggerElement])}
			{@attach focusOnOpen}
			onkeydown={(event) => {
				if (event.key === 'Escape') {
					event.preventDefault();
					event.stopPropagation();
					close();
				} else if (event.key === 'Tab') {
					close(false);
				}
			}}
		>
			{@render children({ close })}
		</div>
	{/if}
</div>

<style>
	.fs-popover-anchor {
		position: relative;
		display: inline-flex;
		flex: none;
	}

	.fs-popover {
		position: absolute;
		top: calc(100% + 6px);
		z-index: 30;
		box-sizing: border-box;
		min-width: 9rem;
		padding: 0.25rem;
		border: 1px solid var(--fs-border);
		border-radius: 0.5rem;
		background: var(--fs-popover);
		color: var(--fs-fg);
		box-shadow:
			0 10px 15px -3px rgb(0 0 0 / 0.1),
			0 4px 6px -4px rgb(0 0 0 / 0.1);
	}

	.fs-popover-start {
		left: 0;
	}

	.fs-popover-end {
		right: 0;
	}
</style>
