<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	Upstream's PdfEditorPasswordPrompt: shown in place of the document while an
	encrypted PDF waits for its password.
-->
<script lang="ts">
	import type { Attachment } from 'svelte/attachments';

	interface Props {
		/** The last password tried was wrong. */
		incorrect: boolean;
		onSubmit: (password: string) => void;
	}

	let { incorrect, onSubmit }: Props = $props();

	let password = $state('');

	const focus: Attachment<HTMLInputElement> = (element) => element.focus();

	function submit(): void {
		if (!password.trim()) return;
		onSubmit(password);
		password = '';
	}
</script>

<div class="pdf-editor-password">
	<div class="pdf-editor-password-card">
		<div class="pdf-editor-password-head">
			<span class="pdf-editor-password-icon" aria-hidden="true">
				<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<rect x="5" y="11" width="14" height="10" rx="2" />
					<path d="M8 11V7a4 4 0 0 1 8 0v4" />
				</svg>
			</span>
			<div>
				<p class="pdf-editor-password-title">Password required</p>
				<p class="pdf-editor-password-text" role={incorrect ? 'alert' : undefined}>
					{incorrect
						? 'The password was incorrect. Try again.'
						: 'This document is protected. Enter the password to open it.'}
				</p>
			</div>
		</div>
		<input
			type="password"
			class="pdf-editor-password-input"
			aria-label="Document password"
			placeholder="Document password"
			autocomplete="off"
			bind:value={password}
			onkeydown={(event) => {
				if (event.key === 'Enter') submit();
			}}
			{@attach focus}
		/>
		<div class="pdf-editor-password-actions">
			<button type="button" class="pdf-editor-password-submit" disabled={!password.trim()} onclick={submit}>
				Open document
			</button>
		</div>
	</div>
</div>

<style>
	.pdf-editor-password {
		display: grid;
		place-items: center;
		min-height: 16rem;
		padding: 1.5rem;
	}

	.pdf-editor-password-card {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		box-sizing: border-box;
		width: min(24rem, 100%);
		padding: 1.25rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.75rem;
		background: var(--pdf-editor-bg, #ffffff);
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.06);
	}

	.pdf-editor-password-head {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
	}

	.pdf-editor-password-icon {
		display: grid;
		flex-shrink: 0;
		place-items: center;
		width: 2.25rem;
		height: 2.25rem;
		border-radius: 999px;
		background: var(--pdf-editor-hover, #f5f5f5);
		color: var(--pdf-editor-muted, #525252);
	}

	.pdf-editor-password-title {
		margin: 0 0 0.25rem;
		font-weight: 600;
	}

	.pdf-editor-password-text {
		margin: 0;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
	}

	.pdf-editor-password-input {
		padding: 0.5rem 0.625rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
	}

	.pdf-editor-password-actions {
		display: flex;
		justify-content: flex-end;
	}

	.pdf-editor-password-submit {
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--pdf-editor-accent, #2563eb);
		border-radius: 0.375rem;
		background: var(--pdf-editor-accent, #2563eb);
		color: #ffffff;
		font: inherit;
		cursor: pointer;
	}

	.pdf-editor-password-submit:disabled {
		cursor: default;
		opacity: 0.45;
	}
</style>
