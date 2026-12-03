<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	Internal text field ported from the DraftInput helper in
	apps/v4/components/ui/color-picker.tsx: keeps an editing draft, commits on
	blur or Enter, reverts on Escape, steps numerics on ArrowUp/ArrowDown, and,
	given `copyValue`, copies that text when the whole field is selected.
	Like upstream it keeps the whole value selected: the mouseup after a focus
	click keeps the focus selection, and Enter or an arrow step reselects on
	the next frame. Not part of the public API.
-->
<script lang="ts">
	interface DraftInputProps {
		value: string;
		onCommitText: (text: string) => void;
		onStep?: (direction: 1 | -1, big: boolean) => void;
		/** Text to copy instead of the field value when the whole field is selected. */
		copyValue?: () => string;
		disabled?: boolean;
		inputMode?: 'decimal' | 'text';
		class?: string;
		[key: string]: unknown;
	}

	let {
		value,
		onCommitText,
		onStep,
		copyValue,
		disabled = false,
		inputMode = 'text',
		class: className = '',
		...rest
	}: DraftInputProps = $props();

	let draft = $state<string | null>(null);
	let input = $state<HTMLInputElement>();
	// Keep mouseup from clearing the focus selection.
	let keepSelection = false;

	function reselect() {
		requestAnimationFrame(() => input?.select());
	}

	function commit() {
		if (draft !== null && draft.trim() !== value) onCommitText(draft);
		draft = null;
	}
</script>

<input
	type="text"
	autocomplete="off"
	autocorrect="off"
	spellcheck={false}
	{...rest}
	bind:this={input}
	class={className}
	{disabled}
	inputmode={inputMode}
	value={draft ?? value}
	onfocus={(event) => {
		draft = event.currentTarget.value;
		event.currentTarget.select();
		keepSelection = true;
	}}
	onmouseup={(event) => {
		if (keepSelection) {
			event.preventDefault();
			keepSelection = false;
		}
	}}
	oninput={(event) => {
		draft = event.currentTarget.value;
	}}
	onblur={commit}
	oncopy={(event) => {
		if (!copyValue) return;
		const input = event.currentTarget;
		const fullySelected =
			input.value.length > 0 && input.selectionStart === 0 && input.selectionEnd === input.value.length;
		if (!fullySelected) return;
		event.preventDefault();
		event.clipboardData?.setData('text/plain', copyValue());
	}}
	onkeydown={(event) => {
		if (event.key === 'Enter') {
			commit();
			reselect();
		} else if (event.key === 'Escape') {
			if (draft !== null) {
				event.stopPropagation();
				draft = null;
			}
		} else if (onStep && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
			event.preventDefault();
			draft = null;
			onStep(event.key === 'ArrowUp' ? 1 : -1, event.shiftKey);
			reselect();
		}
	}}
/>
