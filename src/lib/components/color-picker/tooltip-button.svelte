<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	An upstream outline icon-sm <Button> inside a Base UI Tooltip, as
	apps/v4/components/ui/color-picker.tsx renders its copy and eyedropper
	buttons. The tooltip follows Base UI's defaults: it opens 600ms after a
	mouse or pen hover (never on touch) and at once on keyboard focus, and it
	closes on leave, blur, click, or Escape. Like upstream's TooltipContent its
	popup is portaled to document.body, on the top side, 4px away, centered.
	Tooltips under one `setTooltipGroup()` share a delay like Base UI's
	Tooltip.Provider: hovering a neighbor within 400ms of one closing opens it
	at once. The popup is not hoverable; it ignores the pointer.
-->
<script lang="ts" module>
	import { getContext, setContext } from 'svelte';

	interface TooltipGroup {
		/** Hover open delay (Base UI Provider `delay`, default 600ms). */
		delay: number;
		/** Window after a close in which a neighbor opens at once (Base UI `timeout`). */
		timeout: number;
		closedAt: number;
	}

	const TOOLTIP_GROUP = Symbol('tooltip-group');

	/** Groups the tooltips rendered below the caller, like Base UI's Tooltip.Provider. */
	export function setTooltipGroup() {
		setContext<TooltipGroup>(TOOLTIP_GROUP, { delay: 600, timeout: 400, closedAt: -Infinity });
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '../../utils.js';
	import { BUTTON_BASE, BUTTON_OUTLINE, BUTTON_SIZE_ICON_SM } from './button-variants.js';
	import { autoUpdate, portal, positionFloating } from './floating.js';

	interface Props {
		/** Accessible name of the button. */
		label: string;
		/** Tooltip text. */
		tooltip: string;
		/** Extra classes for the tooltip popup (upstream TooltipContent `className`). */
		tooltipClass?: string;
		isDark?: boolean;
		class?: string;
		onclick?: (event: MouseEvent) => void;
		children: Snippet;
	}

	let {
		label,
		tooltip,
		tooltipClass = '',
		isDark = false,
		class: className = '',
		onclick,
		children
	}: Props = $props();

	// Without a group each tooltip stands alone, like Base UI without a Provider.
	const group = getContext<TooltipGroup | undefined>(TOOLTIP_GROUP) ?? {
		delay: 600,
		timeout: 400,
		closedAt: -Infinity
	};
	// Upstream TooltipPopup classes, verbatim, plus the `border-border` of
	// upstream's base layer (the docs site has no preflight).
	const TOOLTIP_POPUP =
		'relative flex h-(--popup-height,auto) w-(--popup-width,auto) origin-(--transform-origin) rounded-md border border-border bg-popover text-xs text-balance text-popover-foreground shadow-md/5 transition-[width,height,scale,opacity] not-dark:bg-clip-padding before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-md)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] data-ending-style:scale-98 data-ending-style:opacity-0 data-instant:duration-0 data-starting-style:scale-98 data-starting-style:opacity-0 dark:before:shadow-[0_-1px_--theme(--color-white/6%)]';

	let button = $state<HTMLButtonElement>();
	let open = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	function cancel() {
		clearTimeout(timer);
		timer = undefined;
	}

	function close() {
		cancel();
		if (open) group.closedAt = Date.now();
		open = false;
	}

	$effect(() => cancel);

	function focusVisible(element: Element): boolean {
		try {
			return element.matches(':focus-visible');
		} catch {
			return true;
		}
	}

	function placeTooltip(node: HTMLElement) {
		const anchor = button;
		if (!anchor) return;
		return autoUpdate(anchor, node, () =>
			positionFloating(anchor, node, { side: 'top', align: 'center', sideOffset: 4 })
		);
	}
</script>

<button
	bind:this={button}
	type="button"
	aria-label={label}
	data-slot="tooltip-trigger"
	data-popup-open={open || undefined}
	class={cn(BUTTON_BASE, BUTTON_SIZE_ICON_SM, BUTTON_OUTLINE, 'size-8! shrink-0', className)}
	onpointerenter={(event) => {
		if (event.pointerType === 'touch' || open) return;
		cancel();
		if (Date.now() - group.closedAt < group.timeout) open = true;
		else timer = setTimeout(() => (open = true), group.delay);
	}}
	onpointerleave={close}
	onfocus={(event) => {
		if (!focusVisible(event.currentTarget)) return;
		cancel();
		open = true;
	}}
	onblur={close}
	onclick={(event) => {
		close();
		onclick?.(event);
	}}
	onkeydown={(event) => {
		if (event.key === 'Escape') close();
	}}
>
	{@render children()}
</button>
{#if open}
	<div
		{@attach portal}
		{@attach placeTooltip}
		data-slot="tooltip-positioner"
		class={cn('pointer-events-none fixed top-0 left-0 z-50 max-w-(--available-width)', isDark && 'dark')}
	>
		<div role="tooltip" data-slot="tooltip-popup" class={cn(TOOLTIP_POPUP, tooltipClass)}>
			<div
				data-slot="tooltip-viewport"
				class="relative size-full overflow-clip px-(--viewport-inline-padding) py-1 [--viewport-inline-padding:--spacing(2)]"
			>
				{tooltip}
			</div>
		</div>
	</div>
{/if}
