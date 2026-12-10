<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemInformation: the "Information" block (Created, Modified, Size
	or Items) under the columns preview and in the gallery sidebar. Ported
	from apps/v4/components/extend/file-system.tsx (FileSystemInformation).
-->
<script lang="ts">
	import { formatByteSize, formatTimestamp } from './format.js';
	import type { FileSystemIndex } from './tree.js';
	import type { FileSystemEntry } from './types.js';

	interface Props {
		entry: FileSystemEntry;
		index: FileSystemIndex;
	}

	let { entry, index }: Props = $props();

	const rows = $derived.by(() => {
		const result: [string, string][] = [];
		const created = formatTimestamp(entry.createdAt);
		const updated = formatTimestamp(entry.updatedAt);
		if (created) result.push(['Created', created]);
		if (updated) result.push(['Modified', updated]);
		if (entry.kind === 'file') {
			const size = formatByteSize(entry.size);
			if (size) result.push(['Size', size]);
		} else {
			const childCount = index.children.get(entry.path)?.length;
			if (childCount !== undefined) result.push(['Items', `${childCount}`]);
		}
		return result;
	});
</script>

{#if rows.length}
	<div class="fs-information">
		<div class="fs-information-title">Information</div>
		<dl>
			{#each rows as [label, value] (label)}
				<div class="fs-information-row">
					<dt>{label}</dt>
					<dd>{value}</dd>
				</div>
			{/each}
		</dl>
	</div>
{/if}

<style>
	.fs-information {
		padding-top: 0.75rem;
		border-top: 1px solid var(--fs-border);
	}

	.fs-information-title {
		margin-bottom: 0.375rem;
		font-size: 0.75rem;
		font-weight: 600;
	}

	dl {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		margin: 0;
	}

	.fs-information-row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.75rem;
		font-size: 0.75rem;
	}

	dt {
		flex: none;
		color: var(--fs-muted);
	}

	dd {
		margin: 0;
		text-align: right;
	}
</style>
