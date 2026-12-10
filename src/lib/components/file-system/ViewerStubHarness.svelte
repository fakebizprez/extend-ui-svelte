<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Test-only stand-in for the lazily imported document viewers, so unit tests
	can check what FileSystemViewer passes without loading PDF.js or friends.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		src?: string;
		data?: string;
		fileName?: string;
		showToolbar?: boolean;
		isDark?: boolean;
		toolbarActions?: Snippet;
	}

	let { src, data, fileName, showToolbar, isDark, toolbarActions }: Props = $props();
</script>

<div
	data-testid="viewer-stub"
	data-src={src}
	data-toolbar={showToolbar ? 'shown' : 'hidden'}
	data-dark={isDark ? 'dark' : 'light'}
>
	{fileName ?? ''}
	{#if data !== undefined}<pre>{data}</pre>{/if}
	{#if showToolbar && toolbarActions}{@render toolbarActions()}{/if}
</div>
