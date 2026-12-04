<!--
	MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
	Upstream's Security dialog: require a password to open the document,
	restrict what readers can do behind an owner password, or remove the
	protection. Settings are written into the PDF on the next download. On a
	file that is itself encrypted, the owner password unlocks the settings
	and Remove protection, like upstream's Unlock owner permissions.
-->
<script lang="ts">
	import PdfEditorDialog from './PdfEditorDialog.svelte';
	import { PDF_EDITOR_ALL_PERMISSIONS, PDF_EDITOR_PERMISSIONS, type PdfEditorProtection } from './security.js';

	interface Props {
		/** Protection waiting for the next download, if any. */
		protection: PdfEditorProtection | null;
		/** The loaded file is itself encrypted. */
		sourceEncrypted?: boolean;
		/** The owner password was given (upstream's isOwnerUnlocked). */
		ownerUnlocked?: boolean;
		/** PDF_EDITOR_PERMISSIONS flags in effect. */
		permissions?: number;
		/** Check an owner password; true when it unlocked the owner permissions. */
		onUnlock?: (password: string) => Promise<boolean>;
		onApply: (protection: PdfEditorProtection) => void;
		onRemove: () => void;
		onClose: () => void;
	}

	let {
		protection,
		sourceEncrypted = false,
		ownerUnlocked = false,
		permissions = PDF_EDITOR_ALL_PERMISSIONS,
		onUnlock,
		onApply,
		onRemove,
		onClose
	}: Props = $props();

	const needsOwnerUnlock = $derived(sourceEncrypted && !ownerUnlocked);
	let unlockPassword = $state('');
	let unlocking = $state(false);
	let unlockError = $state('');

	async function unlock(): Promise<void> {
		if (!unlockPassword.trim() || unlocking) return;
		unlocking = true;
		unlockError = '';
		try {
			if (await onUnlock?.(unlockPassword)) unlockPassword = '';
			else unlockError = 'The owner password is incorrect.';
		} finally {
			unlocking = false;
		}
	}

	/** Upstream's PERMISSION_OPTIONS. */
	const OPTIONS: { flag: number; label: string; description: string }[] = [
		{ flag: PDF_EDITOR_PERMISSIONS.print, label: 'Print', description: 'Allow printing, possibly at reduced quality.' },
		{ flag: PDF_EDITOR_PERMISSIONS.printHighQuality, label: 'Print in high quality', description: 'Allow full-resolution printing.' },
		{ flag: PDF_EDITOR_PERMISSIONS.modifyContents, label: 'Modify contents', description: 'Allow editing the page content.' },
		{ flag: PDF_EDITOR_PERMISSIONS.copyContents, label: 'Copy text and images', description: 'Allow copying and extracting content.' },
		{ flag: PDF_EDITOR_PERMISSIONS.modifyAnnotations, label: 'Annotate', description: 'Allow adding and changing annotations.' },
		{ flag: PDF_EDITOR_PERMISSIONS.fillForms, label: 'Fill forms', description: 'Allow filling in existing form fields.' },
		{
			flag: PDF_EDITOR_PERMISSIONS.extractForAccessibility,
			label: 'Extract for accessibility',
			description: 'Allow assistive technologies to read the content.'
		},
		{ flag: PDF_EDITOR_PERMISSIONS.assembleDocument, label: 'Assemble pages', description: 'Allow inserting, rotating, and deleting pages.' }
	];

	let requireOpenPassword = $state(false);
	let openPassword = $state('');
	let confirmOpenPassword = $state('');
	let restrictPermissions = $state(false);
	let ownerPassword = $state('');
	let confirmOwnerPassword = $state('');
	let allowed = $state(PDF_EDITOR_ALL_PERMISSIONS);

	const openPasswordValid = $derived(!requireOpenPassword || (openPassword.length > 0 && openPassword === confirmOpenPassword));
	const ownerPasswordValid = $derived(
		!restrictPermissions || (ownerPassword.length > 0 && ownerPassword === confirmOwnerPassword)
	);
	const canApply = $derived(
		!needsOwnerUnlock && (requireOpenPassword || restrictPermissions) && openPasswordValid && ownerPasswordValid
	);

	function apply(): void {
		if (!canApply) return;
		onApply({
			userPassword: requireOpenPassword ? openPassword : '',
			ownerPassword: restrictPermissions ? ownerPassword : requireOpenPassword ? openPassword : '',
			permissions: restrictPermissions ? allowed : PDF_EDITOR_ALL_PERMISSIONS
		});
	}
</script>

<PdfEditorDialog
	title="Security"
	description="Passwords and permissions are written into the PDF when you download it."
	width="32rem"
	{onClose}
>
	<section class="pdf-editor-security-section" aria-label="Current status">
		<h3>Current status</h3>
		<p class="pdf-editor-security-status" data-testid="pdf-editor-security-status">
			{sourceEncrypted ? 'Encrypted' : protection ? 'Protected when downloaded' : 'Not encrypted'}
		</p>
		{#if sourceEncrypted}
			<p class="pdf-editor-security-status" data-testid="pdf-editor-security-owner">
				{ownerUnlocked ? 'Owner unlocked' : 'Owner locked'}
			</p>
		{/if}
		<ul class="pdf-editor-security-permissions" aria-label="Permissions in effect">
			{#each OPTIONS as option (option.flag)}
				<li data-allowed={(permissions & option.flag) !== 0}>{option.label}</li>
			{/each}
		</ul>
	</section>
	{#if needsOwnerUnlock}
		<section class="pdf-editor-security-section" aria-label="Unlock owner permissions">
			<h3>Unlock owner permissions</h3>
			<p class="pdf-editor-security-hint">Enter the owner password to change protection settings.</p>
			<div class="pdf-editor-security-unlock">
				<input
					type="password"
					autocomplete="off"
					placeholder="Owner password"
					aria-label="Owner password"
					bind:value={unlockPassword}
					onkeydown={(event) => event.key === 'Enter' && void unlock()}
				/>
				<button
					type="button"
					class="pdf-editor-modal-button"
					disabled={!unlockPassword.trim() || unlocking}
					onclick={() => void unlock()}
				>
					Unlock
				</button>
			</div>
			{#if unlockError}
				<p class="pdf-editor-security-error" role="alert">{unlockError}</p>
			{/if}
		</section>
	{/if}
	<section class="pdf-editor-security-section" aria-label="Open password">
		<h3>Open password</h3>
		<label>
			<input type="checkbox" disabled={needsOwnerUnlock} bind:checked={requireOpenPassword} />
			Require a password to open the document
		</label>
		{#if requireOpenPassword}
			<input type="password" autocomplete="off" placeholder="Password" aria-label="Password" bind:value={openPassword} />
			<input
				type="password"
				autocomplete="off"
				placeholder="Confirm password"
				aria-label="Confirm password"
				bind:value={confirmOpenPassword}
			/>
			{#if !openPasswordValid && confirmOpenPassword}
				<p class="pdf-editor-security-error">The passwords do not match.</p>
			{/if}
		{/if}
	</section>
	<section class="pdf-editor-security-section" aria-label="Permissions">
		<h3>Permissions</h3>
		<label>
			<input type="checkbox" disabled={needsOwnerUnlock} bind:checked={restrictPermissions} />
			Restrict what readers can do
		</label>
		<p class="pdf-editor-security-hint">Requires an owner password to lift the restrictions later.</p>
		{#if restrictPermissions}
			<input
				type="password"
				autocomplete="off"
				placeholder="Owner password"
				aria-label="Owner password"
				bind:value={ownerPassword}
			/>
			<input
				type="password"
				autocomplete="off"
				placeholder="Confirm owner password"
				aria-label="Confirm owner password"
				bind:value={confirmOwnerPassword}
			/>
			{#if !ownerPasswordValid && confirmOwnerPassword}
				<p class="pdf-editor-security-error">The passwords do not match.</p>
			{/if}
			{#each OPTIONS as option (option.flag)}
				<label class="pdf-editor-security-flag" title={option.description}>
					<input
						type="checkbox"
						checked={(allowed & option.flag) !== 0}
						onchange={(event) => (allowed = event.currentTarget.checked ? allowed | option.flag : allowed & ~option.flag)}
					/>
					{option.label}
				</label>
			{/each}
		{/if}
	</section>
	{#snippet footer()}
		{#if protection || (sourceEncrypted && !needsOwnerUnlock)}
			<button type="button" class="pdf-editor-modal-button" onclick={onRemove}>Remove protection</button>
		{/if}
		<button type="button" class="pdf-editor-modal-button" onclick={onClose}>Cancel</button>
		<button type="button" class="pdf-editor-modal-button pdf-editor-modal-primary" disabled={!canApply} onclick={apply}>
			Apply protection
		</button>
	{/snippet}
</PdfEditorDialog>

<style>
	.pdf-editor-security-section {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
	}

	.pdf-editor-security-section h3 {
		margin: 0;
		font-size: 13px;
		font-weight: 600;
	}

	.pdf-editor-security-section label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.pdf-editor-security-section input[type='password'] {
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--pdf-editor-border, #e5e5e5);
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
	}

	.pdf-editor-security-status,
	.pdf-editor-security-hint {
		margin: 0;
	}

	.pdf-editor-security-hint {
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
	}

	.pdf-editor-security-permissions {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.125rem 1rem;
		margin: 0;
		padding: 0;
		color: var(--pdf-editor-muted, #525252);
		font-size: 12px;
		list-style: none;
	}

	.pdf-editor-security-permissions li::before {
		display: inline-block;
		width: 0.375rem;
		height: 0.375rem;
		margin-right: 0.375rem;
		border-radius: 50%;
		background: #10b981;
		content: '';
	}

	.pdf-editor-security-permissions li[data-allowed='false'] {
		text-decoration: line-through;
	}

	.pdf-editor-security-permissions li[data-allowed='false']::before {
		background: #b91c1c;
	}

	.pdf-editor-security-unlock {
		display: flex;
		gap: 0.5rem;
	}

	.pdf-editor-security-unlock input {
		flex: 1;
	}

	.pdf-editor-security-flag {
		padding-left: 1.25rem;
	}

	.pdf-editor-security-error {
		margin: 0;
		color: #b91c1c;
		font-size: 12px;
	}
</style>
