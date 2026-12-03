<!--
	MIT License — Svelte 5 port of Extend UI e-signature. Upstream: extend-hq/ui (MIT).
	Inline Lucide glyphs standing in for upstream's IconPlaceholder icons.
-->
<script module lang="ts">
	export type SignatureIconName = 'pen' | 'file-pen' | 'download' | 'square-dashed' | 'calendar' | 'type';
</script>

<script lang="ts">
	let { name, size = 16 }: { name: SignatureIconName; size?: number } = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	focusable="false"
>
	{#if name === 'pen'}
		<path
			d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"
		/>
	{:else if name === 'file-pen'}
		<path d="M12.5 22H18a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v9.5" />
		<path d="M14 2v4a2 2 0 0 0 2 2h4" />
		<path
			d="M13.378 15.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z"
		/>
	{:else if name === 'download'}
		<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
		<polyline points="7 10 12 15 17 10" />
		<line x1="12" x2="12" y1="15" y2="3" />
	{:else if name === 'square-dashed'}
		<path d="M5 3a2 2 0 0 0-2 2" />
		<path d="M19 3a2 2 0 0 1 2 2" />
		<path d="M21 19a2 2 0 0 1-2 2" />
		<path d="M5 21a2 2 0 0 1-2-2" />
		<path d="M9 3h1" />
		<path d="M9 21h1" />
		<path d="M14 3h1" />
		<path d="M14 21h1" />
		<path d="M3 9v1" />
		<path d="M21 9v1" />
		<path d="M3 14v1" />
		<path d="M21 14v1" />
	{:else if name === 'calendar'}
		<path d="M8 2v4" />
		<path d="M16 2v4" />
		<rect width="18" height="18" x="3" y="4" rx="2" />
		<path d="M3 10h18" />
	{:else if name === 'type'}
		<polyline points="4 7 4 4 20 4 20 7" />
		<line x1="9" x2="15" y1="20" y2="20" />
		<line x1="12" x2="12" y1="4" y2="20" />
	{/if}
</svg>
