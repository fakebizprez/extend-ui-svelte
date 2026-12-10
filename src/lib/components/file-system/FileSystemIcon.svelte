<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemIcon: the folder glyph or a file-type icon, decorative only.
	Ported from apps/v4/components/extend/file-system.tsx (FileSystemFolderGlyph,
	FileTypeIcon); the file-type set is the port's own (see icons.ts).
-->
<script lang="ts">
	import { FOLDER_GLYPH_DATA_URL, fileIconFor } from './icons.js';

	interface Props {
		/** Draws the folder glyph when `"folder"`. */
		kind?: 'file' | 'folder';
		/** File name whose extension picks the icon. */
		fileName?: string;
		/** CSS size of the icon box, e.g. `"1rem"`. */
		size?: string;
		class?: string;
	}

	let { kind = 'file', fileName = '', size = '1rem', class: className = '' }: Props = $props();

	const icon = $derived(fileIconFor(fileName));
</script>

{#if kind === 'folder'}
	<img
		src={FOLDER_GLYPH_DATA_URL}
		alt=""
		aria-hidden="true"
		draggable="false"
		class={['fs-icon fs-folder-glyph', className]}
		style:height={size}
	/>
{:else}
	<svg
		viewBox="0 0 24 24"
		aria-hidden="true"
		class={['fs-icon', className]}
		style:width={size}
		style:height={size}
		style:color={`var(--fs-file-icon-${icon.token}, var(--fs-muted))`}
		data-icon-token={icon.token}
	>
		<path
			d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z"
			fill="currentColor"
			fill-opacity="0.14"
			stroke="currentColor"
			stroke-width="1.5"
			stroke-linejoin="round"
		/>
		<path d="M14 2v6h6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
		{#if icon.glyph === 'table'}
			<path
				d="M8 12h8v6H8zM8 15h8M12 12v6"
				fill="none"
				stroke="currentColor"
				stroke-width="1.3"
			/>
		{:else if icon.glyph === 'image'}
			<circle cx="10" cy="12" r="1.4" fill="currentColor" />
			<path d="m7.5 18 3-3 2 2 2.5-3 2 4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
		{:else if icon.glyph === 'code'}
			<path d="m10 12-2.5 2.5L10 17M14 12l2.5 2.5L14 17" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
		{:else if icon.glyph === 'slides'}
			<path d="M7.5 12h9v5h-9zM12 17v2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
		{:else if icon.glyph === 'archive'}
			<path d="M11 5h2M11 8h2M11 11h2M10.5 14h3v3h-3z" fill="none" stroke="currentColor" stroke-width="1.3" />
		{:else}
			<path d="M8 13h8M8 16h8M8 19h5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
		{/if}
	</svg>
{/if}

<style>
	.fs-icon {
		flex: none;
		display: inline-block;
	}

	.fs-folder-glyph {
		width: auto;
		user-select: none;
	}
</style>
