<!--
	MIT License — Svelte 5 port of Extend UI e-signature. Upstream: extend-hq/ui (MIT).
	Port of upstream's SignatureFieldsPanel (apps/v4/registry/new-york-v4/blocks/e-signature.tsx):
	one card per field with its status, size and page, Sign/Edit and Clear,
	and the "Export signed PDF" button.
	Deliberate changes vs the React panel:
	- Lists every field instead of upstream's single field.
	- A plain group (not an <aside> landmark), so several blocks on one page add
	  no duplicate landmarks.
	- Export errors show in an alert under the button.
	- Port addition: with signers, a "Signing as" list picks the signer to act
	  as; cards then show only that signer's and unassigned fields, colored
	  by signer. Optional fields show an "Optional" chip until signed.
	- Port addition: a document status badge with required-field progress,
	  a Signed/Pending chip per signer, and a hint under the disabled Export
	  button.
-->
<script lang="ts">
	import {
		getDocumentStatus,
		getDocumentStatusLabel,
		getFieldStatus,
		getFieldType,
		getSigningProgress,
		isFieldRequired,
		type SignatureField
	} from './fields.js';
	import {
		canSignField,
		getSigner,
		getSignerColor,
		getSignerFields,
		getSignerStatus,
		type Signer
	} from './signers.js';
	import SignatureIcon from './SignatureIcon.svelte';

	interface Props {
		fields: SignatureField[];
		/** Signers to list; none hides the signer list. */
		signers?: Signer[];
		/** The signer acted as; unset shows every field. */
		activeSignerId?: string;
		onActiveSignerChange?: (signerId: string | undefined) => void;
		/** Whether the signed PDF can be exported now. */
		canExport: boolean;
		/** True while the signed PDF is being prepared. */
		isDownloading?: boolean;
		/** Message of the last failed export. */
		exportError?: string;
		onSign: (field: SignatureField) => void;
		onClear: (field: SignatureField) => void;
		onDownload: () => void;
		class?: string;
	}

	let {
		fields,
		signers = [],
		activeSignerId,
		onActiveSignerChange,
		canExport,
		isDownloading = false,
		exportError = '',
		onSign,
		onClear,
		onDownload,
		class: klass = ''
	}: Props = $props();

	const uid = $props.id();
	const visibleFields = $derived(fields.filter((field) => canSignField(field, activeSignerId)));
	const documentStatus = $derived(getDocumentStatus(fields));
	const progress = $derived(getSigningProgress(fields));
	// Explain a disabled Export while required fields are missing.
	const showExportHint = $derived(!canExport && documentStatus !== 'completed');
</script>

<div
	class={['es-fields-panel', klass]}
	role="group"
	aria-labelledby={`${uid}-heading`}
	data-testid="e-signature-fields-panel"
>
	<div class="es-panel-body">
		<div class="es-panel-header">
			<div class="es-title-row">
				<h3 id={`${uid}-heading`} class="es-panel-title">Signature fields</h3>
				<span
					class={['es-chip', 'es-status', `es-status-${documentStatus}`]}
					data-testid="e-signature-document-status"
				>
					{getDocumentStatusLabel(documentStatus)}
				</span>
			</div>
			<p class="es-panel-description">Review fields, collect signatures, and export a signed PDF.</p>
			{#if progress.required > 0}
				<p class="es-progress">
					{progress.signed} of {progress.required} required fields signed
				</p>
			{/if}
		</div>

		{#if signers.length > 0}
			<div class="es-signers">
				<h4 class="es-section-title">Signers</h4>
				<div class="es-signer-list" role="radiogroup" aria-label="Signing as">
					<label class="es-signer">
						<input
							type="radio"
							name={`${uid}-signer`}
							value=""
							aria-label="All signers"
							checked={activeSignerId === undefined}
							onchange={() => onActiveSignerChange?.(undefined)}
						/>
						<span class="es-signer-dot es-signer-dot-all" aria-hidden="true"></span>
						<span class="es-signer-text">
							<span class="es-signer-name">All signers</span>
							<span class="es-signer-detail">Every field</span>
						</span>
					</label>
					{#each signers as signer (signer.id)}
						{@const count = getSignerFields(fields, signer.id).length}
						{@const detail = [signer.email, `${count} ${count === 1 ? 'field' : 'fields'}`]
							.filter(Boolean)
							.join(' · ')}
						{@const signerStatus = getSignerStatus(fields, signer.id)}
						{@const detailId = `${uid}-signer-${signer.id}`}
						<label
							class="es-signer"
							style:--es-field-color={getSignerColor(signers, signer.id)}
							data-testid="e-signature-signer"
							data-signer-id={signer.id}
							data-status={signerStatus}
						>
							<input
								type="radio"
								name={`${uid}-signer`}
								value={signer.id}
								aria-label={signer.name}
								aria-describedby={`${detailId} ${detailId}-status`}
								checked={activeSignerId === signer.id}
								onchange={() => onActiveSignerChange?.(signer.id)}
							/>
							<span class="es-signer-dot" aria-hidden="true"></span>
							<span class="es-signer-text">
								<span class="es-signer-name">{signer.name}</span>
								<span class="es-signer-detail" id={detailId}>{detail}</span>
							</span>
							<span
								id={`${detailId}-status`}
								class={['es-chip', signerStatus === 'signed' ? 'es-chip-signed' : 'es-chip-muted']}
							>
								{signerStatus === 'signed' ? 'Signed' : 'Pending'}
							</span>
						</label>
					{/each}
				</div>
			</div>
		{/if}

		<ul class="es-field-list">
			{#each visibleFields as field (field.id)}
				{@const status = getFieldStatus(field)}
				{@const type = getFieldType(field)}
				{@const signer = getSigner(signers, field.signerId)}
				<li
					class={['es-field-card', field.signerId !== undefined && 'es-field-card-assigned']}
					style:--es-field-color={getSignerColor(signers, field.signerId)}
					data-testid="e-signature-field-card"
					data-field-id={field.id}
					data-field-type={type}
					data-signer-id={field.signerId}
					data-status={status}
				>
					<div class="es-field-icon">
						<SignatureIcon name={type === 'date' ? 'calendar' : type === 'initials' ? 'type' : 'file-pen'} />
					</div>
					<div class="es-field-main">
						<div class="es-field-row">
							<div class="es-field-label">{field.label}</div>
							<div class={['es-chip', status === 'signed' ? 'es-chip-signed' : 'es-chip-muted']}>
								{status === 'signed' ? 'Signed' : isFieldRequired(field) ? 'Unsigned' : 'Optional'}
							</div>
						</div>
						{#if field.signerId !== undefined}
							<div class="es-field-signer">
								<span class="es-signer-dot" aria-hidden="true"></span>
								<span>{signer?.name ?? field.signerId}</span>
							</div>
						{/if}
						<div class="es-field-meta">
							{Math.round(field.bbox.width)} x {Math.round(field.bbox.height)} on page {field.page}
						</div>
						{#if type === 'date' && status === 'signed'}
							<div class="es-field-value">{field.value}</div>
						{/if}
						<div class="es-field-actions">
							<button
								type="button"
								class={['es-button', 'es-grow', status === 'signed' ? 'es-outline' : 'es-primary']}
								onclick={() => onSign(field)}
							>
								<SignatureIcon name={type === 'date' ? 'calendar' : 'pen'} />
								{#if type === 'date'}
									{status === 'signed' ? 'Update date' : 'Add date'}
								{:else}
									{status === 'signed' ? 'Edit' : 'Sign'}
								{/if}
							</button>
							{#if status === 'signed'}
								<button type="button" class="es-button es-outline" onclick={() => onClear(field)}>
									Clear
								</button>
							{/if}
						</div>
					</div>
				</li>
			{/each}
		</ul>

		<button
			type="button"
			class="es-button es-primary es-block"
			disabled={!canExport || isDownloading}
			aria-describedby={showExportHint ? `${uid}-export-hint` : undefined}
			onclick={onDownload}
		>
			<SignatureIcon name="download" />
			{isDownloading ? 'Exporting...' : 'Export signed PDF'}
		</button>
		{#if showExportHint}
			<p id={`${uid}-export-hint`} class="es-export-hint">Sign every required field to export.</p>
		{/if}
		{#if exportError}
			<p class="es-export-error" role="alert">{exportError}</p>
		{/if}
	</div>
</div>

<style>
	.es-fields-panel {
		display: flex;
		flex-direction: column;
		min-height: 0;
		background: var(--es-bg);
		color: var(--es-fg);
	}

	.es-panel-body {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		min-height: 0;
		padding: 1rem;
		overflow: auto;
	}

	.es-panel-header {
		display: grid;
		gap: 0.25rem;
	}

	.es-panel-title {
		margin: 0;
		font-size: 0.875rem;
		font-weight: 500;
	}

	.es-panel-description {
		margin: 0;
		font-size: 0.75rem;
		color: var(--es-muted);
	}

	.es-title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.es-progress {
		margin: 0.25rem 0 0;
		font-size: 0.75rem;
		font-variant-numeric: tabular-nums;
	}

	.es-status-pending {
		background: var(--es-muted-bg);
		color: var(--es-muted);
	}

	.es-status-in-progress {
		background: rgb(245 158 11 / 0.12);
		color: var(--es-progress);
	}

	.es-status-completed {
		background: rgb(16 185 129 / 0.1);
		color: var(--es-signed);
	}

	.es-signer .es-chip {
		margin-left: auto;
	}

	.es-export-hint {
		margin: -0.5rem 0 0;
		font-size: 0.75rem;
		color: var(--es-muted);
	}

	.es-field-list {
		display: grid;
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.es-field-card {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		padding: 0.75rem;
		border: 1px solid var(--es-border);
		border-radius: 0.5rem;
		background: var(--es-bg);
	}

	.es-field-card-assigned {
		border-left: 3px solid var(--es-field-color, var(--es-field-accent));
	}

	.es-field-icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 2.25rem;
		height: 2.25rem;
		border-radius: 0.375rem;
		background: color-mix(in srgb, var(--es-field-color, var(--es-field-accent)) 12%, transparent);
		color: var(--es-field-color, var(--es-field-accent));
	}

	.es-field-signer {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		margin-top: 0.25rem;
		font-size: 0.75rem;
	}

	.es-section-title {
		margin: 0 0 0.375rem;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--es-muted);
	}

	.es-signer-list {
		display: grid;
		gap: 0.25rem;
	}

	.es-signer {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		position: relative;
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--es-border);
		border-radius: 0.5rem;
		cursor: pointer;
	}

	.es-signer:has(input:checked) {
		border-color: var(--es-field-color, var(--es-fg));
		background: var(--es-muted-bg);
	}

	.es-signer:has(input:focus-visible) {
		outline: 2px solid rgb(59 130 246 / 0.6);
		outline-offset: 2px;
	}

	.es-signer input {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		overflow: hidden;
		clip-path: inset(50%);
		opacity: 0;
	}

	.es-signer-dot {
		flex: none;
		width: 0.625rem;
		height: 0.625rem;
		border-radius: 9999px;
		background: var(--es-field-color, var(--es-field-accent));
	}

	.es-signer-dot-all {
		background: conic-gradient(#2563eb, #db2777, #059669, #d97706, #2563eb);
	}

	.es-signer-text {
		display: grid;
		min-width: 0;
	}

	.es-signer-name {
		overflow: hidden;
		font-size: 0.8125rem;
		font-weight: 500;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.es-signer-detail {
		overflow: hidden;
		font-size: 0.75rem;
		color: var(--es-muted);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.es-field-main {
		flex: 1;
		min-width: 0;
	}

	.es-field-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.es-field-label {
		min-width: 0;
		overflow: hidden;
		font-size: 0.875rem;
		font-weight: 500;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.es-chip {
		flex: none;
		padding: 0.125rem 0.5rem;
		border-radius: 9999px;
		font-size: 0.75rem;
		white-space: nowrap;
	}

	.es-chip-signed {
		background: rgb(16 185 129 / 0.1);
		color: var(--es-signed);
	}

	.es-chip-muted {
		background: var(--es-muted-bg);
		color: var(--es-muted);
	}

	.es-field-meta {
		margin-top: 0.5rem;
		font-size: 0.75rem;
		color: var(--es-muted);
	}

	.es-field-value {
		margin-top: 0.25rem;
		font-size: 0.75rem;
		font-variant-numeric: tabular-nums;
	}

	.es-field-actions {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.75rem;
	}

	.es-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.375rem;
		box-sizing: border-box;
		min-height: 2rem;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--es-border);
		border-radius: 0.5rem;
		background: transparent;
		color: var(--es-fg);
		font: inherit;
		font-size: 0.8125rem;
		font-weight: 500;
		line-height: 1.25;
		cursor: pointer;
	}

	.es-button:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.es-button:focus-visible {
		outline: 2px solid rgb(59 130 246 / 0.6);
		outline-offset: 2px;
	}

	.es-primary {
		border-color: var(--es-primary);
		background: var(--es-primary);
		color: var(--es-primary-fg);
	}

	.es-grow {
		flex: 1;
	}

	.es-block {
		width: 100%;
	}

	.es-export-error {
		margin: 0;
		font-size: 0.75rem;
		color: var(--es-error);
	}
</style>
