<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	Upstream's link dialog: a link area (or the selected text) goes to a web
	address or to a page of this document. Pages are numbered in the edited order.
-->
<script lang="ts">
	import PdfEditorDialog from './PdfEditorDialog.svelte';

	interface Props {
		pageCount: number;
		onSave: (target: { uri: string } | { page: number }) => void;
		onClose: () => void;
	}

	let { pageCount, onSave, onClose }: Props = $props();

	const uid = $props.id();

	let kind = $state<'uri' | 'page'>('uri');
	let address = $state('');
	let page = $state('1');
	let error = $state('');

	/** A bare host gets https://, like upstream's link dialog. */
	function normalizeUri(value: string): string {
		const trimmed = value.trim();
		if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
		return `https://${trimmed}`;
	}

	function save(): void {
		if (kind === 'uri') {
			if (!address.trim()) {
				error = 'Enter a web address.';
				return;
			}
			const uri = normalizeUri(address);
			// Only web and mail links: a javascript: or file: target is refused.
			if (!/^(https?|mailto):/i.test(uri)) {
				error = 'Links must start with http, https or mailto.';
				return;
			}
			onSave({ uri });
			return;
		}
		const number = Number(page);
		if (!Number.isInteger(number) || number < 1 || number > pageCount) {
			error = `Enter a page between 1 and ${pageCount}.`;
			return;
		}
		onSave({ page: number });
	}
</script>

<PdfEditorDialog title="Add link" description="Link this area to a web address or to a page in this document." {onClose}>
	<fieldset class="pdf-editor-link-section">
		<legend class="pdf-editor-link-sr-only">Link target</legend>
		<label><input type="radio" name={`${uid}-kind`} value="uri" bind:group={kind} /> Web link</label>
		<input
			type="url"
			class="pdf-editor-link-input"
			aria-label="Web address"
			placeholder="https://example.com"
			disabled={kind !== 'uri'}
			bind:value={address}
			oninput={() => (error = '')}
		/>
		<label><input type="radio" name={`${uid}-kind`} value="page" bind:group={kind} /> Page in this document</label>
		<input
			type="number"
			class="pdf-editor-link-input"
			aria-label="Page number"
			min="1"
			max={pageCount}
			disabled={kind !== 'page'}
			bind:value={page}
			oninput={() => (error = '')}
		/>
	</fieldset>
	{#if error}
		<p class="pdf-editor-link-error" role="alert">{error}</p>
	{/if}
	{#snippet footer()}
		<button type="button" class="pdf-editor-modal-button" onclick={onClose}>Cancel</button>
		<button type="button" class="pdf-editor-modal-button pdf-editor-modal-primary" onclick={save}>Save link</button>
	{/snippet}
</PdfEditorDialog>

<style>
	.pdf-editor-link-section {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		margin: 0;
		padding: 0;
		border: none;
	}

	.pdf-editor-link-section label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.pdf-editor-link-input {
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
	}

	.pdf-editor-link-error {
		margin: 0;
		color: #b91c1c;
		font-size: 12px;
	}

	.pdf-editor-link-sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
