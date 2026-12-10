<!--
	MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
	renderXlsxScroller, upstream's react-xlsx renderScroller helper, as a
	snippet exported from this module: it spreads viewportProps (the
	viewport's class, style, scroll handler and an attachment that plays the
	part of React's ref) on the scrolling element and renders children inside.
	XlsxViewer uses it unless given its own renderScroller. Upstream wraps the
	viewport in its ScrollArea; the port has no ScrollArea, so the viewport is
	a plain scrolling div. The default export renders the same, for markup use.
-->
<script module lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';

	/** What XlsxViewer passes to renderScroller, as react-xlsx's XlsxScrollerRenderProps. */
	export interface XlsxScrollerRenderProps {
		/** The grid, to render inside the scrolling element. */
		children: Snippet;
		/** Props for the scrolling element itself, its attachment (ref) included. */
		viewportProps: HTMLAttributes<HTMLDivElement>;
	}

	export { renderXlsxScroller };
</script>

<script lang="ts">
	let { children, viewportProps }: XlsxScrollerRenderProps = $props();
</script>

{#snippet renderXlsxScroller({ children, viewportProps }: XlsxScrollerRenderProps)}
	<div {...viewportProps}>
		{@render children()}
	</div>
{/snippet}

{@render renderXlsxScroller({ children, viewportProps })}
