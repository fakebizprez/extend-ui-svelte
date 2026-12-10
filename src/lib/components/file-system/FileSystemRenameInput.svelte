<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	FileSystemRenameInput: the inline rename editor (port addition, F2).
	Enter commits, Escape cancels, blur commits.
-->
<script lang="ts">
	interface Props {
		name: string;
		onCommit: (name: string) => void;
		onCancel: () => void;
	}

	let { name, onCommit, onCancel }: Props = $props();

	// `name` seeds the draft once; the editor owns it after.
	// svelte-ignore state_referenced_locally
	let draft = $state(name);
	let done = false;

	function finish(commit: boolean): void {
		if (done) return;
		done = true;
		if (commit) onCommit(draft);
		else onCancel();
	}

	function selectAll(node: HTMLInputElement): void {
		node.focus();
		node.select();
	}
</script>

<input
	type="text"
	class="fs-rename"
	aria-label={`Rename ${name}`}
	bind:value={draft}
	onkeydown={(event) => {
		event.stopPropagation();
		if (event.key === 'Enter') {
			event.preventDefault();
			finish(true);
		} else if (event.key === 'Escape') {
			event.preventDefault();
			finish(false);
		}
	}}
	onblur={() => finish(true)}
	onclick={(event) => event.stopPropagation()}
	ondblclick={(event) => event.stopPropagation()}
	onpointerdown={(event) => event.stopPropagation()}
	{@attach selectAll}
/>

<style>
	.fs-rename {
		min-width: 0;
		max-width: 100%;
		padding: 0 0.25rem;
		border: 1px solid var(--fs-ring);
		border-radius: 0.25rem;
		background: var(--fs-bg);
		color: var(--fs-fg);
		font: inherit;
		outline: none;
	}
</style>
