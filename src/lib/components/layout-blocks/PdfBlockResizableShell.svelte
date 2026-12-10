<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Port of apps/v4/components/extend/pdf-block-resizable-shell.tsx: a PDF
	block's two panels (`left`, `right` snippets) with a draggable separator.
	At 900px wide or more the panels sit side by side (right 34%, 24-52%, left
	at least 34%); narrower, they stack (bottom 38%, 24-66%). The right/bottom
	size is saved to localStorage per `autoSaveId` and orientation.

	Deliberate changes from the React version:
	- Pointer and keyboard resizing on a native separator instead of
	  react-resizable-panels (arrows step 2%, Home/End jump to the limits).
	- `heightClassName` is still a class on the root, but the default height is
	  an inline 680px (upstream's `h-[680px]`), dropped when `heightClassName`
	  is given. Port addition: `height` sets any CSS height; "auto" lets the
	  panels size to their content, and then the stacked layout has no
	  separator (there is no height to split).
	- `class` and `className` are both accepted.
-->
<script lang="ts">
	import { onMount, type Snippet } from 'svelte';

	interface Props {
		/** localStorage key prefix for the saved split. */
		autoSaveId: string;
		left: Snippet;
		right: Snippet;
		/** Class with the shell height (upstream default `h-[680px]`). */
		heightClassName?: string;
		/** Port addition: CSS height, default 680px; "auto" sizes to the panels. */
		height?: string;
		/** Orientation before the width is measured. */
		initialOrientation?: 'horizontal' | 'vertical';
		leftDefaultSize?: number;
		leftMinSize?: number;
		rightDefaultSize?: number;
		rightMaxSize?: number;
		rightMinSize?: number;
		class?: string;
		className?: string;
	}

	let {
		autoSaveId,
		left,
		right,
		heightClassName,
		height = '680px',
		initialOrientation = 'horizontal',
		leftDefaultSize,
		leftMinSize = 34,
		rightDefaultSize = 34,
		rightMaxSize = 52,
		rightMinSize = 24,
		class: classProp,
		className
	}: Props = $props();

	const HORIZONTAL_LAYOUT_MIN_WIDTH = 900;
	const KEYBOARD_STEP = 2;

	let shell = $state<HTMLElement>();
	let width = $state<number>();
	let dragging = false;
	// Sizes the user picked, per orientation; unset means the default.
	let picked = $state<{ horizontal?: number; vertical?: number }>({});

	const orientation = $derived(
		width === undefined
			? initialOrientation
			: width >= HORIZONTAL_LAYOUT_MIN_WIDTH
				? 'horizontal'
				: 'vertical'
	);
	const isHorizontal = $derived(orientation === 'horizontal');
	const minSize = $derived(isHorizontal ? rightMinSize : 24);
	// The left panel's minimum caps the right panel too.
	const maxSize = $derived(Math.min(isHorizontal ? rightMaxSize : 66, 100 - leftMinSize));
	const defaultSize = $derived(
		isHorizontal ? (leftDefaultSize !== undefined ? 100 - leftDefaultSize : rightDefaultSize) : 38
	);
	const size = $derived(clamp(picked[orientation] ?? defaultSize));
	const stacksWithoutSplit = $derived(!isHorizontal && height === 'auto' && !heightClassName);

	function clamp(value: number): number {
		return Math.round(Math.min(maxSize, Math.max(minSize, value)) * 100) / 100;
	}

	function storageKey(which: 'horizontal' | 'vertical'): string {
		return `${autoSaveId}-${which}`;
	}

	function setSize(value: number): void {
		const next = clamp(value);
		picked[orientation] = next;
		try {
			localStorage.setItem(storageKey(orientation), String(next));
		} catch {
			// Storage can be blocked; the split still works for this visit.
		}
	}

	onMount(() => {
		for (const which of ['horizontal', 'vertical'] as const) {
			try {
				const saved = Number.parseFloat(localStorage.getItem(storageKey(which)) ?? '');
				if (Number.isFinite(saved)) picked[which] = saved;
			} catch {
				// Storage can be blocked; keep the default split.
			}
		}
		if (!shell || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(() => {
			const next = shell!.getBoundingClientRect().width;
			if (width === undefined || Math.abs(width - next) >= 0.5) width = next;
		});
		observer.observe(shell);
		return () => observer.disconnect();
	});

	function handlePointerMove(event: PointerEvent): void {
		if (!dragging || !shell) return;
		const rect = shell.getBoundingClientRect();
		if (isHorizontal && rect.width) setSize(((rect.right - event.clientX) / rect.width) * 100);
		else if (!isHorizontal && rect.height) setSize(((rect.bottom - event.clientY) / rect.height) * 100);
	}

	function handleKeydown(event: KeyboardEvent): void {
		const grow = isHorizontal ? 'ArrowLeft' : 'ArrowUp';
		const shrink = isHorizontal ? 'ArrowRight' : 'ArrowDown';
		const next: Record<string, number> = {
			[grow]: size + KEYBOARD_STEP,
			[shrink]: size - KEYBOARD_STEP,
			Home: minSize,
			End: maxSize
		};
		if (!(event.key in next)) return;
		event.preventDefault();
		setSize(next[event.key]);
	}
</script>

<div
	bind:this={shell}
	data-testid="pdf-block-resizable-shell"
	data-orientation={orientation}
	class={['pdf-block-shell', orientation, stacksWithoutSplit && 'stacked', heightClassName, classProp, className]}
	style:height={heightClassName ? undefined : height}
	style:--pdf-block-shell-right="{size}%"
>
	<div class="pdf-block-shell-panel" data-panel="left">
		{@render left()}
	</div>
	{#if !stacksWithoutSplit}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions: a focusable separator is the ARIA window-splitter pattern. -->
		<div
			class="pdf-block-shell-handle"
			role="separator"
			tabindex="0"
			aria-label="Resize panels"
			aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
			aria-valuenow={size}
			aria-valuemin={minSize}
			aria-valuemax={maxSize}
			onpointerdown={(event) => {
				if (event.button !== 0) return;
				dragging = true;
				event.currentTarget.setPointerCapture?.(event.pointerId);
			}}
			onpointermove={handlePointerMove}
			onpointerup={() => (dragging = false)}
			onpointercancel={() => (dragging = false)}
			onkeydown={handleKeydown}
		>
			<span class="pdf-block-shell-grip" aria-hidden="true"></span>
		</div>
	{/if}
	<div class="pdf-block-shell-panel" data-panel="right">
		{@render right()}
	</div>
</div>

<style>
	.pdf-block-shell {
		--pdf-block-shell-border: #e5e5e5;
		position: relative;
		display: grid;
		min-height: 420px;
		overflow: hidden;
	}

	:global(.dark) .pdf-block-shell {
		--pdf-block-shell-border: rgb(255 255 255 / 0.1);
	}

	.pdf-block-shell.horizontal {
		grid-template-columns: minmax(0, 1fr) 1px minmax(0, var(--pdf-block-shell-right));
	}

	.pdf-block-shell.vertical {
		grid-template-rows: minmax(0, 1fr) 1px minmax(0, var(--pdf-block-shell-right));
	}

	.pdf-block-shell.stacked {
		grid-template-rows: auto auto;
		gap: 0.75rem;
		min-height: 0;
	}

	.pdf-block-shell-panel {
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}

	.pdf-block-shell.stacked .pdf-block-shell-panel {
		overflow: visible;
	}

	.pdf-block-shell-handle {
		position: relative;
		z-index: 10;
		background: var(--pdf-block-shell-border);
		touch-action: none;
		outline: none;
	}

	.horizontal > .pdf-block-shell-handle {
		cursor: col-resize;
	}

	.vertical > .pdf-block-shell-handle {
		cursor: row-resize;
	}

	/* Wider invisible hit area around the 1px line. */
	.pdf-block-shell-handle::before {
		content: '';
		position: absolute;
		inset: 0 -4px;
	}

	.vertical > .pdf-block-shell-handle::before {
		inset: -4px 0;
	}

	.pdf-block-shell-handle:focus-visible {
		box-shadow: 0 0 0 2px rgb(59 130 246 / 0.5);
	}

	.pdf-block-shell-grip {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 12px;
		height: 16px;
		transform: translate(-50%, -50%);
		border: 1px solid var(--pdf-block-shell-border);
		border-radius: 3px;
		background: var(--pdf-block-shell-border);
	}

	.vertical > .pdf-block-shell-handle .pdf-block-shell-grip {
		width: 16px;
		height: 12px;
	}
</style>
