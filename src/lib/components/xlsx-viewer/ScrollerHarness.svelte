<!--
	MIT License — Svelte 5 port of Extend UI xlsx-viewer. Upstream: extend-hq/ui (MIT).
	Test harness: XlsxViewer with its own renderScroller, as a page would pass one.
-->
<script lang="ts">
	import XlsxViewer from './XlsxViewer.svelte';
	import type { XlsxScrollerRenderProps } from './XlsxScroller.svelte';

	let { data }: { data: Uint8Array } = $props();
</script>

{#snippet scroller({ children, viewportProps }: XlsxScrollerRenderProps)}
	<section data-testid="custom-scroller">
		<div {...viewportProps}>
			{@render children()}
		</div>
	</section>
{/snippet}

<XlsxViewer {data} isDark={false} onIsDarkChange={() => {}} renderScroller={scroller} />
