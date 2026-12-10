<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Ported from apps/v4/components/extend/layout-blocks.tsx (OcrBlocks): the
	panel showing the first twelve blocks of the sample ATTENTION_OCR_OUTPUT.

	Deliberate change: upstream takes no props; the port accepts the repo-wide
	dark mode contract (isDark + onIsDarkChange) and passes isDark on.
-->
<script lang="ts">
	import type { DarkModeProps } from '../../dark-mode.js';
	import LayoutBlocks from './LayoutBlocks.svelte';
	import { getOcrBlocks } from './layout-blocks.js';
	import { ATTENTION_OCR_OUTPUT } from './sample-data.js';

	let { isDark = false }: DarkModeProps = $props();

	const blocks = getOcrBlocks(ATTENTION_OCR_OUTPUT).slice(0, 12);
</script>

<LayoutBlocks {blocks} {isDark} />
