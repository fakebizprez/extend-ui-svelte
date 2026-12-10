<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Ported from apps/v4/components/ui/color-picker.tsx (CopyColorButton): an
	outline icon-sm button that writes `text` to the clipboard. On success it
	swaps the copy icon for a check and its tooltip from "Copy" to "Copied"
	for 1200ms.
	Port additions: a polite live region also announces "Copied" to screen
	readers, and another click restarts the 1200ms window. Upstream swallows
	clipboard failures (insecure contexts, denied permission); here they show an
	x icon and "Copy failed" for the same 1200ms instead.
-->
<script lang="ts">
	import TooltipButton from './tooltip-button.svelte';

	interface Props {
		text: string;
		label?: string;
		isDark?: boolean;
	}

	let { text, label = 'Copy color', isDark = false }: Props = $props();

	const COPIED_FOR = 1200;

	let result = $state<'idle' | 'copied' | 'failed'>('idle');
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function handleCopy() {
		try {
			await navigator.clipboard.writeText(text);
			result = 'copied';
		} catch {
			// Clipboard access can be unavailable outside secure browser contexts.
			result = 'failed';
		}
		clearTimeout(timer);
		timer = setTimeout(() => (result = 'idle'), COPIED_FOR);
	}

	const message = $derived(
		result === 'copied' ? 'Copied' : result === 'failed' ? 'Copy failed' : ''
	);

	$effect(() => () => clearTimeout(timer));
</script>

<TooltipButton {label} tooltip={message || 'Copy'} {isDark} onclick={handleCopy}>
	<!-- Lucide "check" and "copy", the upstream IconPlaceholder defaults, plus "x" for a failure. -->
	{#if result === 'copied'}
		<svg
			aria-hidden="true"
			class="lucide lucide-check size-4"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
		>
			<path d="M20 6 9 17l-5-5" />
		</svg>
	{:else if result === 'failed'}
		<svg
			aria-hidden="true"
			class="lucide lucide-x size-4"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
		>
			<path d="M18 6 6 18" />
			<path d="m6 6 12 12" />
		</svg>
	{:else}
		<svg
			aria-hidden="true"
			class="lucide lucide-copy size-4"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
		>
			<rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
			<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
		</svg>
	{/if}
</TooltipButton>
<span role="status" class="sr-only">{message}</span>
