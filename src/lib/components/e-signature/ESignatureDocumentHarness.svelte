<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Test-only parent for ESignature: holds `file` (and optionally `fields`) in
	its own state and swaps the document from a button, the way an app does.
	Testing Library's rerender replaces the whole props object instead.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import ESignature from './ESignature.svelte';
	import type { DocumentStatus, SignatureField } from './fields.js';

	interface Props {
		file: string;
		nextFile: string;
		/** Fields passed to the block; unset leaves the block's default field. */
		fields?: SignatureField[];
		/** Fields to pass with the next document; unset keeps `fields`. */
		nextFields?: SignatureField[];
		onSignatureChange?: (hasSignature: boolean) => void;
		onStatusChange?: (status: DocumentStatus) => void;
		onFieldsChange?: (fields: SignatureField[]) => void;
	}

	let {
		file: initialFile,
		nextFile,
		fields: initialFields,
		nextFields,
		onSignatureChange,
		onStatusChange,
		onFieldsChange
	}: Props = $props();

	// The harness owns its copies, as an app would; later prop changes are ignored.
	let file = $state(untrack(() => initialFile));
	let fields = $state(untrack(() => initialFields));

	function switchDocument(): void {
		file = nextFile;
		if (nextFields) fields = nextFields;
	}
</script>

<button type="button" onclick={switchDocument}>Switch document</button>
{#if fields}
	<ESignature {file} {fields} {onSignatureChange} {onStatusChange} {onFieldsChange} />
{:else}
	<ESignature {file} {onSignatureChange} {onStatusChange} {onFieldsChange} />
{/if}
