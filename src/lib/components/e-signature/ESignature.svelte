<!--
	MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
	E-signature block: the shared PdfViewer beside a "Signature fields" panel
	in a resizable split. Fields are overlaid on their pages; clicking one (or
	its Sign button) opens the "Add signature" dialog with signature_pad, and
	"Export signed PDF" / Download stamps every signed field with pdf-lib.
	Ported from apps/v4/registry/new-york-v4/blocks/e-signature.tsx (ESignatureBlock).

	Deliberate changes vs the React block:
	- Also exported as the upstream name ESignatureBlock. The upstream `file`
	  prop is accepted; `src` is kept as an alias (file wins). `className` is an
	  alias of `class`.
	- Port addition: a `fields` list (bindable) replaces upstream's single
	  hard-coded field; left unset it is upstream's INITIAL_FIELD. Boxes use
	  upstream's 612x792 top-left page units. `onFieldsChange` reports edits.
	- Port addition: field `type` 'initials' (drawn in an "Add initials"
	  dialog, after upstream's PDF editor) and 'date' (filled with today's
	  date on click, like upstream's PDF editor date tool, and auto-filled
	  when a signature is confirmed; `formatDate` sets the text, default
	  `toLocaleDateString()`). Dates are stamped as Helvetica text; a date
	  the standard font cannot encode blocks the export with an error that
	  names the field, rather than stamping different text.
	- Port addition: signers. Upstream has one implicit signer. `signers` lists
	  who signs; a field's `signerId` assigns it and colors it (signer `color`
	  or SIGNER_COLORS by position). The panel's "Signing as" list sets the
	  bindable `activeSignerId` (`onActiveSignerChange`): the panel then shows
	  that signer's and unassigned fields, and other signers' overlays are
	  locked. Signing fills only that signer's empty date fields.
	- Port addition: `required: false` marks a field optional ("Optional"
	  chip). Export needs every required field and at least one signed field;
	  it stamps every signed field, whichever signer is active.
	- Port addition: status. Fields are signed or pending (upstream's
	  Signed/Unsigned chips), each signer is signed or pending, and the
	  document is pending ("Awaiting signatures"), in progress ("Partially
	  signed") or completed ("Completed", exactly when export opens). The
	  panel shows the badge, required-field progress and a hint under a
	  disabled Export; the root carries data-document-status, and
	  `onStatusChange` reports changes.
	- Port addition: signatures belong to their document. Changing `file`/`src`
	  clears the values of fields the parent did not replace along with it
	  (the change callbacks fire), closes a pending dialog and clears an export
	  error; a new `fields` list passed with the new source is kept as given.
	- Port addition: `editable` (default false, so the block keeps upstream's
	  fixed fields) brings in upstream's docs-block editing: drag a field to
	  move it (a press under 3px still signs), and a toolbar Draw toggle to
	  drag out a new box (min 96x34) for the selected field. Unlike upstream,
	  the box can be drawn on any page (the field moves there), the arrow keys
	  nudge a focused field (Shift: 10 units), Escape leaves Draw mode, and
	  pointers are mapped through the page rotation.
	- The signed file is named "<name>-signed.pdf" (fileName or the source name)
	  instead of upstream's fixed "signed-document.pdf".
	- The viewer's own download and upload controls are hidden, as upstream's
	  PDFViewer defaults them off; the toolbar Download stamps the signed PDF.
	- The split stacks vertically below 900px instead of switching to a
	  vertical resizable layout; the panel width is saved under upstream's
	  autoSaveId "pdf-block-e-signature".
	- Dark mode is parent-controlled (isDark). Like upstream there is no theme
	  switch inside the block, so onIsDarkChange is accepted and never called.
	- Removed port-only props of the earlier single-signature port: page,
	  positionX, positionY, signatureWidth, signatureHeight and scale (the
	  numeric placement controls), superseded by `fields`.
	- Port additions: fields, onFieldsChange, editable, formatDate, signers, activeSignerId,
	  onActiveSignerChange, onStatusChange, defaultViewerZoom (upstream docs
	  block), height, fileName, penColor, backgroundColor, showDownload, and the
	  other on* event callbacks.
-->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import PdfViewer from '../pdf-viewer/PdfViewer.svelte';
	import type { PdfViewerZoomLevel } from '../pdf-viewer/zoom.js';
	import {
		applyFieldDate,
		applyFieldSignature,
		bboxToStyle,
		canExportSignedPdf,
		clearFieldValue,
		formatSignedDate,
		getDocumentStatus,
		getFieldStatus,
		getFieldType,
		getFieldTypeLabel,
		INITIAL_FIELD,
		isDrawnField,
		isFieldComplete,
		setFieldBounds,
		type BoundingBox,
		type DocumentStatus,
		type SignatureField
	} from './fields.js';
	import {
		clientToPagePoint,
		moveBoundingBox,
		normalizeBoundingBox,
		nudgeBoundingBox,
		type PagePoint
	} from './geometry.js';
	import { getSignedDownloadFileName, stampSignedFields } from './sign-pdf.js';
	import { canSignField, getSigner, getSignerColor, type Signer } from './signers.js';
	import SignatureDialog from './SignatureDialog.svelte';
	import SignatureFieldsPanel from './SignatureFieldsPanel.svelte';
	import SignatureIcon from './SignatureIcon.svelte';

	export interface ESignatureProps {
		/** PDF URL to sign, matching the upstream prop. Empty renders the no-document prompt. */
		file?: string;
		/** Alias of `file`; `file` wins when both are given. */
		src?: string;
		/** Fields to complete, in 612x792 top-left page units. Defaults to upstream's single field. */
		fields?: SignatureField[];
		/** Called with the new list whenever a field is signed, cleared, moved or redrawn. */
		onFieldsChange?: (fields: SignatureField[]) => void;
		/** Let fields be dragged, nudged with the arrow keys, and redrawn with a toolbar Draw toggle (upstream docs block). */
		editable?: boolean;
		/** Text written into date fields; defaults to upstream's `toLocaleDateString()`. */
		formatDate?: (date: Date) => string;
		/** Signers fields can be assigned to (`signerId`); none hides the signer list. */
		signers?: Signer[];
		/** The signer acted as (bindable); unset lets every field be signed. */
		activeSignerId?: string;
		/** Called when a signer is picked in the "Signing as" list. */
		onActiveSignerChange?: (signerId: string | undefined) => void;
		/** Download base name; "-signed.pdf" is appended. */
		fileName?: string;
		/** Initial viewer zoom (upstream docs block prop). */
		defaultViewerZoom?: PdfViewerZoomLevel;
		/** PDF viewport height in px. */
		height?: number;
		/** Ink color for the signature pad. */
		penColor?: string;
		/** Pad background; unset keeps the stamped PNG transparent. */
		backgroundColor?: string;
		/** Show the toolbar Download button. */
		showDownload?: boolean;
		/** Parent-controlled dark mode flag. */
		isDark?: boolean;
		/** Accepted for contract parity; the block renders no theme switch, so it is never called. */
		onIsDarkChange?: (isDark: boolean) => void;
		/** Called when the document gains its first signed field or loses its last one. */
		onSignatureChange?: (hasSignature: boolean) => void;
		/** Called when the document status changes: 'pending', 'in-progress' or 'completed'. */
		onStatusChange?: (status: DocumentStatus) => void;
		/** Called with the page count once the document loads. */
		onDocumentLoadSuccess?: (numPages: number) => void;
		/** Called when the active viewer page changes. */
		onPageChange?: (page: number) => void;
		/** Called with the file name when the signed PDF downloads. */
		onSignedDownload?: (fileName: string) => void;
		class?: string;
		/** Alias of `class`, matching the upstream React prop. */
		className?: string;
	}

	let {
		file,
		src,
		fields = $bindable([INITIAL_FIELD]),
		onFieldsChange,
		editable = false,
		formatDate = formatSignedDate,
		signers = [],
		activeSignerId = $bindable(),
		onActiveSignerChange,
		fileName,
		defaultViewerZoom = 1,
		height = 600,
		penColor = '#000000',
		backgroundColor,
		showDownload = true,
		isDark = false,
		onIsDarkChange,
		onSignatureChange,
		onStatusChange,
		onDocumentLoadSuccess,
		onPageChange,
		onSignedDownload,
		class: classProp = '',
		className = ''
	}: ESignatureProps = $props();

	// Upstream PdfBlockResizableShell settings for this block.
	const AUTO_SAVE_ID = 'pdf-block-e-signature';
	const RIGHT_DEFAULT = 34;
	const RIGHT_MIN = 24;
	const RIGHT_MAX = 52;

	const pdfUrl = $derived(file ?? src);

	let rightSize = $state(RIGHT_DEFAULT);
	let resizing = false;
	let loadedUrl: string | null = $state(null);
	let dialogOpen = $state(false);
	let dialogFieldId: string | null = $state(null);
	let isDownloading = $state(false);
	let exportError = $state('');

	const pdfReady = $derived(Boolean(pdfUrl) && loadedUrl === pdfUrl);
	const canExport = $derived(Boolean(pdfUrl) && canExportSignedPdf(fields));
	const dialogField = $derived(fields.find((field) => field.id === dialogFieldId));
	const documentStatus = $derived(getDocumentStatus(fields));

	onMount(() => {
		try {
			const saved = Number(localStorage.getItem(AUTO_SAVE_ID));
			if (saved >= RIGHT_MIN && saved <= RIGHT_MAX) rightSize = saved;
		} catch {
			// Storage can be blocked; keep the default split.
		}
	});

	function commit(next: SignatureField[]): void {
		const before = fields.some(isFieldComplete);
		const statusBefore = documentStatus;
		fields = next;
		onFieldsChange?.(next);
		const after = next.some(isFieldComplete);
		if (before !== after) onSignatureChange?.(after);
		const statusAfter = getDocumentStatus(next);
		if (statusAfter !== statusBefore) onStatusChange?.(statusAfter);
	}

	// Signatures belong to the document they were captured on. When the source
	// changes, fields the parent did not replace along with it are cleared, and a
	// pending dialog or export error from the old document is dropped. A new list
	// passed with the new source is kept as given. An effect rather than a
	// $derived: the reset writes the bindable `fields` back to the parent and
	// fires the change callbacks, and `dialogOpen` is bound to the dialog. It runs
	// before the DOM updates, so Download never shows enabled for the new source.
	// Non-reactive bookkeeping: the source and fields list (by identity) last seen.
	let syncedUrl = untrack(() => pdfUrl);
	let syncedFields = untrack(() => fields);

	$effect.pre(() => {
		const url = pdfUrl;
		const current = fields;
		if (url === syncedUrl) {
			syncedFields = current;
			return;
		}
		const replaced = current !== syncedFields;
		syncedUrl = url;
		syncedFields = current;
		untrack(() => resetForNewDocument(replaced));
	});

	function resetForNewDocument(fieldsReplaced: boolean): void {
		dialogOpen = false;
		dialogFieldId = null;
		exportError = '';
		dragBox = null;
		press = null;
		stopDrawing();
		const filled = fields.filter(
			(field) => field.imageDataUrl !== undefined || field.value !== undefined || field.signedAt !== undefined
		);
		if (fieldsReplaced || filled.length === 0) return;
		commit(filled.reduce((next, field) => clearFieldValue(next, field.id), fields));
	}

	function setActiveSigner(signerId: string | undefined): void {
		activeSignerId = signerId;
		onActiveSignerChange?.(signerId);
	}

	// Editing, from upstream's docs block: drag a field to move it, nudge it with
	// the arrow keys, or toggle Draw and drag out a new box for the selected field.
	/** Pointer travel in px before a press on a field becomes a drag. */
	const DRAG_THRESHOLD = 3;
	const NUDGE_KEYS: Record<string, [number, number]> = {
		ArrowLeft: [-1, 0],
		ArrowRight: [1, 0],
		ArrowUp: [0, -1],
		ArrowDown: [0, 1]
	};

	type FieldPointerEvent = PointerEvent & { currentTarget: HTMLElement };

	let selectedFieldId: string | null = $state(null);
	let isDrawing = $state(false);
	/** The dragged field's box, committed when the pointer is released. */
	let dragBox: { id: string; bbox: BoundingBox } | null = $state(null);
	/** The box being drawn, on the page it is drawn on. */
	let draft: { page: number; bbox: BoundingBox } | null = $state(null);
	let press: {
		id: string;
		pointerId: number;
		clientX: number;
		clientY: number;
		offset: PagePoint;
		moved: boolean;
	} | null = null;
	let drawStart: PagePoint | null = null;
	let suppressClick = false;

	/** The field Draw redraws: the last one focused or pressed, else the first open one. */
	const selectedField = $derived(
		fields.find((field) => field.id === selectedFieldId && canSignField(field, activeSignerId)) ??
			fields.find((field) => canSignField(field, activeSignerId))
	);

	/** The pointer in page units on the page layer it is over. */
	function layerPoint(event: FieldPointerEvent, rotation: number): PagePoint | null {
		const layer = event.currentTarget.closest<HTMLElement>('.es-page-layer');
		if (!layer) return null;
		return clientToPagePoint(
			{ x: event.clientX, y: event.clientY },
			layer.getBoundingClientRect(),
			{ width: layer.offsetWidth, height: layer.offsetHeight },
			rotation
		);
	}

	function releasePointer(event: FieldPointerEvent): void {
		if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
	}

	function startMove(event: FieldPointerEvent, field: SignatureField, rotation: number): void {
		suppressClick = false;
		if (!editable || isDrawing || event.button !== 0 || !canSignField(field, activeSignerId)) return;
		selectedFieldId = field.id;
		const point = layerPoint(event, rotation);
		if (!point) return;
		event.currentTarget.setPointerCapture?.(event.pointerId);
		press = {
			id: field.id,
			pointerId: event.pointerId,
			clientX: event.clientX,
			clientY: event.clientY,
			offset: { x: point.x - field.bbox.x, y: point.y - field.bbox.y },
			moved: false
		};
	}

	function continueMove(event: FieldPointerEvent, field: SignatureField, rotation: number): void {
		if (!press || press.pointerId !== event.pointerId || press.id !== field.id) return;
		const travel = Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY);
		if (!press.moved && travel < DRAG_THRESHOLD) return;
		press.moved = true;
		const point = layerPoint(event, rotation);
		if (point) dragBox = { id: field.id, bbox: moveBoundingBox(field.bbox, point, press.offset) };
	}

	function endMove(event: FieldPointerEvent, field: SignatureField, cancelled = false): void {
		if (!press || press.pointerId !== event.pointerId) return;
		releasePointer(event);
		const moved = press.moved;
		press = null;
		const box = dragBox;
		dragBox = null;
		if (!moved || cancelled) return;
		// The click that ends a drag must not open the signature dialog.
		suppressClick = true;
		if (box?.id === field.id) commit(setFieldBounds(fields, field.id, box.bbox));
	}

	function handleFieldClick(field: SignatureField): void {
		if (suppressClick) {
			suppressClick = false;
			return;
		}
		openSign(field);
	}

	function nudgeField(event: KeyboardEvent, field: SignatureField): void {
		const step = NUDGE_KEYS[event.key];
		if (!editable || isDrawing || !step) return;
		event.preventDefault();
		const distance = event.shiftKey ? 10 : 1;
		commit(
			setFieldBounds(fields, field.id, nudgeBoundingBox(field.bbox, step[0] * distance, step[1] * distance))
		);
	}

	function stopDrawing(): void {
		isDrawing = false;
		drawStart = null;
		draft = null;
	}

	function startDraw(event: FieldPointerEvent, page: number, rotation: number): void {
		if (event.button !== 0) return;
		const point = layerPoint(event, rotation);
		if (!point) return;
		event.currentTarget.setPointerCapture?.(event.pointerId);
		drawStart = point;
		draft = { page, bbox: normalizeBoundingBox(point, point) };
	}

	function continueDraw(event: FieldPointerEvent, page: number, rotation: number): void {
		if (!drawStart || draft?.page !== page) return;
		const point = layerPoint(event, rotation);
		if (point) draft = { page, bbox: normalizeBoundingBox(drawStart, point) };
	}

	// Like upstream, releasing the pointer places the box and leaves Draw mode.
	function endDraw(event: FieldPointerEvent, page: number, rotation: number): void {
		if (!drawStart || draft?.page !== page) return;
		releasePointer(event);
		const point = layerPoint(event, rotation);
		const bbox = point ? normalizeBoundingBox(drawStart, point) : draft.bbox;
		const target = selectedField;
		stopDrawing();
		if (target) commit(setFieldBounds(fields, target.id, bbox, page));
	}

	// Drawn fields open the dialog; a date field fills in today's date at once.
	// Another signer's field stays locked while acting as a signer.
	function openSign(field: SignatureField): void {
		if (!canSignField(field, activeSignerId)) return;
		if (!isDrawnField(field)) {
			commit(applyFieldDate(fields, field.id, { formatDate }));
			return;
		}
		dialogFieldId = field.id;
		dialogOpen = true;
	}

	function confirmSignature(imageDataUrl: string): void {
		if (dialogFieldId) {
			commit(applyFieldSignature(fields, dialogFieldId, imageDataUrl, { formatDate }));
		}
	}

	/** Accessible name of a field overlay: what clicking it does, or whose it is when locked. */
	function overlayLabel(field: SignatureField, signed: boolean): string {
		if (!canSignField(field, activeSignerId)) {
			return `${field.label}, assigned to ${getSigner(signers, field.signerId)?.name ?? field.signerId}`;
		}
		if (!isDrawnField(field)) {
			return signed ? `Update ${field.label} to today` : `Add today's date to ${field.label}`;
		}
		return `${signed ? 'Edit' : 'Sign'} ${field.label}`;
	}

	function clearField(field: SignatureField): void {
		commit(clearFieldValue(fields, field.id));
	}

	function saveBlob(bytes: Uint8Array, name: string): void {
		const blob = new Blob([new Uint8Array(bytes).buffer as ArrayBuffer], { type: 'application/pdf' });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.setAttribute('download', name);
		document.body.appendChild(anchor);
		anchor.click();
		anchor.remove();
		URL.revokeObjectURL(url);
	}

	// Like upstream's downloadSignedPdf: fetch the source, stamp, and download.
	async function handleDownload(): Promise<void> {
		const source = pdfUrl;
		if (!source || !canExport || isDownloading) return;
		// Read with the URL, so a record switched during the fetch cannot stamp its fields onto this PDF.
		const signed = $state.snapshot(fields);
		const name = getSignedDownloadFileName(fileName, source);
		isDownloading = true;
		exportError = '';
		try {
			const response = await fetch(source);
			if (!response.ok) throw new Error(`Unable to load the PDF (status ${response.status}).`);
			const bytes = new Uint8Array(await response.arrayBuffer());
			const stamped = await stampSignedFields(bytes, signed);
			saveBlob(stamped, name);
			onSignedDownload?.(name);
		} catch (failure: unknown) {
			exportError =
				failure instanceof Error ? failure.message : 'Unable to export the signed PDF.';
		} finally {
			isDownloading = false;
		}
	}

	function setRightSize(size: number): void {
		rightSize = Math.round(Math.min(Math.max(size, RIGHT_MIN), RIGHT_MAX) * 10) / 10;
		try {
			localStorage.setItem(AUTO_SAVE_ID, String(rightSize));
		} catch {
			// Storage can be blocked; the size still applies for this session.
		}
	}

	// The handle sits inside the split, so its parent is the shell to measure.
	function handleResizeMove(event: PointerEvent & { currentTarget: HTMLElement }): void {
		const shell = event.currentTarget.parentElement;
		if (!resizing || !shell) return;
		const rect = shell.getBoundingClientRect();
		if (rect.width) setRightSize(((rect.right - event.clientX) / rect.width) * 100);
	}

	function handleResizeKeydown(event: KeyboardEvent): void {
		const next: Record<string, number> = {
			ArrowLeft: rightSize + 2,
			ArrowRight: rightSize - 2,
			Home: RIGHT_MIN,
			End: RIGHT_MAX
		};
		if (!(event.key in next)) return;
		event.preventDefault();
		setRightSize(next[event.key]);
	}
</script>

<svelte:window
	onkeydown={(event) => {
		if (isDrawing && event.key === 'Escape') stopDrawing();
	}}
/>

<div
	class={['e-signature', isDark && 'dark', classProp, className]}
	data-dark={String(isDark)}
	data-pdf-ready={String(pdfReady)}
	data-document-status={documentStatus}
	data-testid="e-signature"
>
	<div class="es-shell" style={`--es-right: ${rightSize}%;`}>
		<div class="es-left" data-testid="e-signature-viewer-pane">
			{#if pdfUrl}
				<PdfViewer
					src={pdfUrl}
					defaultZoom={defaultViewerZoom}
					showDownload={false}
					showUpload={false}
					{height}
					{isDark}
					{onIsDarkChange}
					onDocumentLoadSuccess={(count) => {
						loadedUrl = pdfUrl ?? null;
						onDocumentLoadSuccess?.(count);
					}}
					onActivePageChange={(page) => onPageChange?.(page)}
				>
					{#snippet toolbarActions()}
						{#if editable}
							<button
								type="button"
								class="es-toolbar-button"
								aria-pressed={isDrawing}
								title={selectedField ? `Draw a new box for ${selectedField.label}` : undefined}
								disabled={!selectedField}
								onclick={() => (isDrawing ? stopDrawing() : (isDrawing = true))}
							>
								<SignatureIcon name="square-dashed" />
								Draw
							</button>
						{/if}
						{#if showDownload}
							<button
								type="button"
								class="es-toolbar-button"
								aria-label="Download signed PDF"
								disabled={!canExport || isDownloading}
								onclick={() => void handleDownload()}
							>
								<SignatureIcon name="download" />
								Download
							</button>
						{/if}
					{/snippet}
					{#snippet pageOverlay(overlay)}
						<div class="es-page-layer" data-layer-page={overlay.pageNumber}>
						{#each fields.filter((field) => field.page === overlay.pageNumber) as field (field.id)}
							{@const status = getFieldStatus(field)}
							{@const type = getFieldType(field)}
							{@const dragging = dragBox?.id === field.id}
							<button
								type="button"
								class={[
									'es-field',
									status === 'signed' && 'es-field-signed',
									editable && 'es-field-editable',
									dragging && 'es-field-dragging'
								]}
								style={bboxToStyle(dragging && dragBox ? dragBox.bbox : field.bbox)}
								style:--es-field-color={getSignerColor(signers, field.signerId)}
								disabled={!canSignField(field, activeSignerId)}
								data-testid="e-signature-field"
								data-field-id={field.id}
								data-field-type={type}
								data-signer-id={field.signerId}
								data-status={status}
								data-selected={editable && selectedField?.id === field.id ? 'true' : undefined}
								aria-label={overlayLabel(field, status === 'signed')}
								onpointerdown={(event) => startMove(event, field, overlay.rotation)}
								onpointermove={(event) => continueMove(event, field, overlay.rotation)}
								onpointerup={(event) => endMove(event, field)}
								onpointercancel={(event) => endMove(event, field, true)}
								onkeydown={(event) => nudgeField(event, field)}
								onfocus={() => (selectedFieldId = field.id)}
								onclick={() => handleFieldClick(field)}
							>
								{#if type === 'date' && status === 'signed'}
									<span class="es-field-text">{field.value}</span>
								{:else if type !== 'date' && field.imageDataUrl}
									<img src={field.imageDataUrl} alt="" class="es-field-image" draggable="false" />
								{:else}
									<span class="es-field-placeholder">
										<SignatureIcon
											name={type === 'date' ? 'calendar' : type === 'initials' ? 'type' : 'pen'}
											size={14}
										/>
										{getFieldTypeLabel(type)}
									</span>
								{/if}
							</button>
						{/each}
						{#if isDrawing}
							<!-- Pointer-only, as upstream; the arrow keys move a focused field instead. -->
							<div
								class="es-draw-layer"
								data-testid="e-signature-draw-layer"
								role="presentation"
								onpointerdown={(event) => startDraw(event, overlay.pageNumber, overlay.rotation)}
								onpointermove={(event) => continueDraw(event, overlay.pageNumber, overlay.rotation)}
								onpointerup={(event) => endDraw(event, overlay.pageNumber, overlay.rotation)}
								onpointercancel={stopDrawing}
							></div>
						{/if}
						{#if draft?.page === overlay.pageNumber}
							<div class="es-draft" data-testid="e-signature-draft" style={bboxToStyle(draft.bbox)}></div>
						{/if}
						</div>
					{/snippet}
				</PdfViewer>
			{:else}
				<div class="es-empty">
					<p class="es-empty-title">Choose a PDF to sign</p>
					<p class="es-empty-hint">Pass a PDF URL with the <code>file</code> prop.</p>
				</div>
			{/if}
		</div>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			class="es-handle"
			role="separator"
			tabindex="0"
			aria-label="Resize signature fields panel"
			aria-orientation="vertical"
			aria-valuenow={rightSize}
			aria-valuemin={RIGHT_MIN}
			aria-valuemax={RIGHT_MAX}
			onpointerdown={(event) => {
				resizing = true;
				event.currentTarget.setPointerCapture?.(event.pointerId);
			}}
			onpointermove={handleResizeMove}
			onpointerup={() => (resizing = false)}
			onpointercancel={() => (resizing = false)}
			onkeydown={handleResizeKeydown}
		>
			<span class="es-grip" aria-hidden="true"></span>
		</div>
		<div class="es-right">
			<SignatureFieldsPanel
				class="es-panel"
				{fields}
				{signers}
				{activeSignerId}
				onActiveSignerChange={setActiveSigner}
				{canExport}
				{isDownloading}
				{exportError}
				onSign={openSign}
				onClear={clearField}
				onDownload={() => void handleDownload()}
			/>
		</div>
	</div>

	<SignatureDialog
		bind:open={dialogOpen}
		fieldBbox={dialogField?.bbox ?? INITIAL_FIELD.bbox}
		initialValue={dialogField?.imageDataUrl}
		{...dialogField && getFieldType(dialogField) === 'initials'
			? {
					title: 'Add initials',
					description: 'Draw your initials to place them into the selected PDF field.'
				}
			: {}}
		{penColor}
		{backgroundColor}
		{isDark}
		onConfirm={confirmSignature}
	/>
</div>

<style>
	.e-signature {
		--es-bg: #ffffff;
		--es-fg: #171717;
		--es-muted: #737373;
		--es-muted-bg: #f5f5f5;
		--es-border: #e5e5e5;
		--es-primary: #171717;
		--es-primary-fg: #fafafa;
		--es-field-accent: #2563eb;
		--es-field-text: #1d4ed8;
		--es-signed: #059669;
		--es-progress: #b45309;
		--es-error: #dc2626;
		container-type: inline-size;
		width: 100%;
		overflow: hidden;
		background: var(--es-bg);
		color: var(--es-fg);
		border: 1px solid var(--es-border);
		border-radius: 0.75rem;
		font-family:
			system-ui,
			-apple-system,
			'Segoe UI',
			sans-serif;
		font-size: 13px;
	}

	.e-signature.dark {
		--es-bg: #0a0a0a;
		--es-fg: #e5e5e5;
		--es-muted: #a3a3a3;
		--es-muted-bg: #262626;
		--es-border: rgb(255 255 255 / 0.1);
		--es-primary: #e5e5e5;
		--es-primary-fg: #171717;
		--es-field-accent: #93c5fd;
		--es-field-text: #93c5fd;
		--es-signed: #6ee7b7;
		--es-progress: #fcd34d;
		--es-error: #f87171;
	}

	.es-shell {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 1px var(--es-right);
		min-height: 420px;
		overflow: hidden;
	}

	.es-left {
		min-width: 0;
		overflow: hidden;
	}

	/* The viewer sits inside the block's border. */
	.es-left :global(.pdf-viewer) {
		border: 0;
		border-radius: 0;
	}

	.es-handle {
		position: relative;
		z-index: 10;
		background: var(--es-border);
		cursor: col-resize;
		touch-action: none;
		outline: none;
	}

	/* Wider invisible hit area around the 1px line. */
	.es-handle::before {
		content: '';
		position: absolute;
		inset: 0 -4px;
	}

	.es-handle:focus-visible {
		box-shadow: 0 0 0 2px rgb(59 130 246 / 0.5);
	}

	.es-grip {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 12px;
		height: 16px;
		transform: translate(-50%, -50%);
		border: 1px solid var(--es-border);
		border-radius: 3px;
		background: var(--es-border);
	}

	.es-right {
		position: relative;
		min-width: 0;
		background: var(--es-bg);
	}

	.es-right :global(.es-panel) {
		position: absolute;
		inset: 0;
	}

	@container (max-width: 899px) {
		.es-shell {
			grid-template-columns: minmax(0, 1fr);
		}

		.es-handle {
			display: none;
		}

		.es-right {
			border-top: 1px solid var(--es-border);
		}

		.es-right :global(.es-panel) {
			position: static;
		}
	}

	.es-empty {
		display: grid;
		gap: 0.25rem;
		place-content: center;
		min-height: 420px;
		padding: 2rem 1rem;
		text-align: center;
		color: var(--es-muted);
	}

	.es-empty-title {
		margin: 0;
		font-weight: 600;
		color: var(--es-fg);
	}

	.es-empty-hint {
		margin: 0;
		font-size: 12px;
	}

	.es-toolbar-button {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: 0.375rem;
		padding: 0.375rem 0.625rem;
		border: 1px solid var(--es-border);
		border-radius: 0.375rem;
		background: transparent;
		color: var(--es-fg);
		font: inherit;
		line-height: 1.25;
		cursor: pointer;
	}

	.es-toolbar-button:disabled {
		opacity: 0.45;
		cursor: default;
	}

	/* Field overlays: upstream's SignatureFieldOverlay. The overlay layer ignores
		pointers, so each field opts back in. */
	.es-toolbar-button[aria-pressed='true'] {
		border-color: var(--es-primary);
		background: var(--es-primary);
		color: var(--es-primary-fg);
	}

	/* Fills the viewer's overlay layer for one page; only fields take pointers. */
	.es-page-layer {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	/* --es-field-color is the field's signer color; unassigned fields keep upstream's blue. */
	.es-field {
		--es-field-tint: var(--es-field-color, #3b82f6);
		position: absolute;
		z-index: 20;
		box-sizing: border-box;
		display: block;
		margin: 0;
		padding: 0;
		overflow: hidden;
		border: 1px solid color-mix(in srgb, var(--es-field-tint) 70%, transparent);
		border-radius: 3px;
		background: color-mix(in srgb, var(--es-field-tint) 10%, transparent);
		color: var(--es-field-color, var(--es-field-text));
		font: inherit;
		pointer-events: auto;
		cursor: pointer;
		transition: background-color 150ms;
		container-type: size;
	}

	.es-field:hover {
		background: color-mix(in srgb, var(--es-field-tint) 15%, transparent);
	}

	.es-field-signed {
		background: transparent;
	}

	.es-field-signed:hover {
		background: color-mix(in srgb, var(--es-field-tint) 5%, transparent);
	}

	/* Another signer's field while acting as a signer. */
	.es-field:disabled {
		cursor: not-allowed;
	}

	.es-field:disabled:not(.es-field-signed) {
		opacity: 0.5;
	}

	.es-field:disabled:hover {
		background: color-mix(in srgb, var(--es-field-tint) 10%, transparent);
	}

	.es-field-signed:disabled:hover {
		background: transparent;
	}

	.es-field-editable {
		cursor: move;
		touch-action: none;
		user-select: none;
	}

	.es-field-editable[data-selected='true'] {
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--es-field-tint) 35%, transparent);
	}

	.es-field-dragging {
		z-index: 30;
		opacity: 0.85;
	}

	/* Draw mode: drag anywhere on a page to place the selected field (upstream). */
	.es-draw-layer {
		position: absolute;
		inset: 0;
		z-index: 40;
		cursor: crosshair;
		touch-action: none;
		pointer-events: auto;
	}

	.es-draft {
		position: absolute;
		z-index: 50;
		box-sizing: border-box;
		border: 1px dashed rgb(59 130 246 / 0.7);
		border-radius: 3px;
		background: rgb(59 130 246 / 0.1);
		pointer-events: none;
	}

	.es-field:focus-visible {
		outline: 2px solid rgb(59 130 246 / 0.6);
		outline-offset: 1px;
	}

	.es-field-image {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: fill;
		pointer-events: none;
	}

	/* A filled date scales with the field, like the stamped text (60% of its height). */
	.es-field-text {
		display: flex;
		align-items: center;
		width: 100%;
		height: 100%;
		box-sizing: border-box;
		padding: 0 4%;
		overflow: hidden;
		color: #000000;
		font-family: Helvetica, Arial, sans-serif;
		font-size: 60cqh;
		line-height: 1;
		white-space: nowrap;
	}

	.es-field-placeholder {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.375rem;
		width: 100%;
		height: 100%;
		box-sizing: border-box;
		padding: 0 0.5rem;
		font-size: 11px;
		font-weight: 500;
		white-space: nowrap;
	}
</style>
