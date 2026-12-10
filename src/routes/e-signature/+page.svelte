<!-- MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT). -->
<script lang="ts">
	import { docsTheme } from '../_shell/theme.svelte.js';
	import {
		ESignature,
		type DocumentStatus,
		type SignatureField,
		type Signer
	} from '#lib/components/e-signature/index.js';

	let isDark = $derived(docsTheme.isDark);
	let lastDownload = $state('');

	let contractFields: SignatureField[] = $state([
		{
			id: 'buyer-signature',
			label: 'Buyer signature',
			page: 1,
			bbox: { x: 72, y: 660, width: 220, height: 50 }
		},
		{
			id: 'seller-signature',
			label: 'Seller signature',
			page: 2,
			bbox: { x: 320, y: 660, width: 220, height: 50 }
		}
	]);
	const signedCount = $derived(contractFields.filter((field) => field.imageDataUrl).length);

	const initialsFields: SignatureField[] = [
		{
			id: 'tenant-signature',
			label: 'Tenant signature',
			page: 1,
			bbox: { x: 72, y: 640, width: 220, height: 50 }
		},
		{
			id: 'tenant-initials',
			label: 'Tenant initials',
			type: 'initials',
			page: 1,
			bbox: { x: 320, y: 640, width: 70, height: 50 }
		},
		{
			id: 'date-signed',
			label: 'Date signed',
			type: 'date',
			page: 1,
			bbox: { x: 420, y: 653, width: 120, height: 24 }
		}
	];

	const signers: Signer[] = [
		{ id: 'buyer', name: 'Jordan Lee', email: 'jordan@example.com' },
		{ id: 'seller', name: 'Sam Patel', email: 'sam@example.com' }
	];
	let activeSignerId: string | undefined = $state('buyer');
	let agreementStatus: DocumentStatus = $state('pending');

	let editableFields: SignatureField[] = $state([
		{
			id: 'signature-1',
			label: 'Signature',
			page: 1,
			bbox: { x: 300, y: 504, width: 250, height: 58 }
		}
	]);
	const editableBox = $derived(editableFields[0]);
	const signerFields: SignatureField[] = [
		{
			id: 'buyer-signature',
			label: 'Buyer signature',
			signerId: 'buyer',
			page: 1,
			bbox: { x: 72, y: 640, width: 220, height: 50 }
		},
		{
			id: 'buyer-date',
			label: 'Buyer date',
			type: 'date',
			signerId: 'buyer',
			page: 1,
			bbox: { x: 72, y: 700, width: 120, height: 24 }
		},
		{
			id: 'seller-signature',
			label: 'Seller signature',
			signerId: 'seller',
			page: 1,
			bbox: { x: 320, y: 640, width: 220, height: 50 }
		},
		{
			id: 'seller-date',
			label: 'Seller date',
			type: 'date',
			signerId: 'seller',
			page: 1,
			bbox: { x: 320, y: 700, width: 120, height: 24 }
		},
		{
			id: 'witness-initials',
			label: 'Witness initials',
			type: 'initials',
			required: false,
			page: 2,
			bbox: { x: 480, y: 700, width: 60, height: 40 }
		}
	];
</script>

<h1>E-Signature</h1>
<p>
	Svelte 5 port of the Extend UI e-signature block. The PDF viewer sits beside a
	<strong>Signature fields</strong> panel. Each field is overlaid on its page: click it (or its
	<em>Sign</em> button) to draw in the <em>Add signature</em> dialog with
	<code>signature_pad</code>. <em>Export signed PDF</em> stamps every signed field onto its page
	with <code>pdf-lib</code>.
</p>

<p>
	<label>
		<input type="checkbox" bind:checked={isDark} />
		Dark mode
	</label>
</p>

<h2>Signature field</h2>
<p>
	With no <code>fields</code>, the block shows upstream's single <em>Signature</em> field on page
	1. Field boxes use upstream's 612&times;792 page units, measured from the top-left corner, and
	scale to the real page size on export.
</p>
<ESignature
	file="/fixtures/sample.pdf"
	fileName="sample"
	{isDark}
	onSignedDownload={(name) => (lastDownload = name)}
/>
{#if lastDownload}
	<p data-testid="e-signature-last-download">Last download: {lastDownload}</p>
{/if}

<h2>Multiple fields</h2>
<p>
	Pass a <code>fields</code> list to place several fields on different pages. Bind it to read
	the drawn images back. Export stays disabled until every field is signed.
</p>
<ESignature file="/fixtures/sample.pdf" fileName="contract" {isDark} bind:fields={contractFields} />
<p data-testid="e-signature-contract-progress">
	{signedCount} of {contractFields.length} fields signed
</p>

<h2>Initials and dates</h2>
<p>
	Set a field's <code>type</code> to <code>'initials'</code> to draw initials in an
	<em>Add initials</em> dialog, or to <code>'date'</code> for a date field. Clicking a date field
	writes today's date (upstream's PDF editor date tool), and confirming a signature fills empty
	date fields automatically. Dates are written with <code>toLocaleDateString()</code> unless you
	pass <code>formatDate</code>, and export as text in the field box.
</p>
<ESignature file="/fixtures/sample.pdf" fileName="lease" {isDark} fields={initialsFields} />

<h2>Multiple signers</h2>
<p>
	Pass <code>signers</code> and set each field's <code>signerId</code>. Every signer gets a color
	(their own <code>color</code>, or the next one in <code>SIGNER_COLORS</code>). Pick a signer under
	<em>Signing as</em> to act as them: the panel lists only their fields and unassigned ones, and
	other signers' fields are locked on the page. Bind <code>activeSignerId</code> to drive it from
	outside. Fields with <code>required: false</code> are optional and do not block export.
</p>
<p>
	Each signer shows <em>Pending</em> until their required fields are signed, and the panel badge
	follows the whole document: <em>Awaiting signatures</em>, <em>Partially signed</em>, then
	<em>Completed</em> once it can be exported. <code>onStatusChange</code> reports each change.
</p>
<ESignature
	file="/fixtures/sample.pdf"
	fileName="purchase-agreement"
	{isDark}
	fields={signerFields}
	{signers}
	bind:activeSignerId
	onStatusChange={(status) => (agreementStatus = status)}
/>
<p data-testid="e-signature-active-signer">
	Signing as: {signers.find((signer) => signer.id === activeSignerId)?.name ?? 'All signers'}
</p>
<p data-testid="e-signature-agreement-status">Document status: {agreementStatus}</p>

<h2>Editable fields</h2>
<p>
	Set <code>editable</code> to place fields the way upstream's docs demo does. Drag a field to
	move it; a short press still opens the signature dialog. Turn on <em>Draw</em> in the toolbar
	and drag on any page to give the selected field a new box (at least 96&times;34). With a field
	focused, the arrow keys move it one unit (ten with Shift), and Escape leaves Draw mode.
</p>
<ESignature
	file="/fixtures/sample.pdf"
	fileName="editable"
	{isDark}
	editable
	bind:fields={editableFields}
/>
<p data-testid="e-signature-editable-box">
	Page {editableBox.page}: x {Math.round(editableBox.bbox.x)}, y {Math.round(editableBox.bbox.y)},
	{Math.round(editableBox.bbox.width)} &times; {Math.round(editableBox.bbox.height)}
</p>

<h2>Empty source</h2>
<ESignature {isDark} />

<section aria-labelledby="differences-from-upstream">
	<h2 id="differences-from-upstream">Differences from upstream</h2>
	<ul>
		<li>
			Exported as both <code>ESignature</code> and the upstream name
			<code>ESignatureBlock</code>. The upstream <code>file</code> prop is accepted;
			<code>src</code> is kept as an alias (<code>file</code> wins). <code>className</code> and
			<code>class</code> are both accepted.
		</li>
		<li>
			Port addition: a bindable <code>fields</code> list (with <code>onFieldsChange</code>)
			replaces upstream's single hard-coded field. Left unset it is upstream's
			<code>INITIAL_FIELD</code>.
		</li>
		<li>
			Port addition: field types. Upstream's block has signature fields only. Initials follow
			upstream's PDF editor (drawn in an <em>Add initials</em> dialog) and date fields its
			"Click to add today's date" tool (<code>toLocaleDateString()</code>, overridable with
			<code>formatDate</code>). Confirming a signature also fills empty date fields. Dates are
			stamped as Helvetica text; if a date holds text the standard PDF font cannot encode, the
			export stops with an error naming the field rather than stamping different text.
		</li>
		<li>
			Port addition: signers. Upstream's block has a single implicit signer. A
			<code>signers</code> list, each field's <code>signerId</code>, per-signer colors, and a
			<em>Signing as</em> list (bindable <code>activeSignerId</code> with
			<code>onActiveSignerChange</code>) that filters the panel and locks other signers' fields.
			Signing fills only that signer's empty date fields.
		</li>
		<li>
			Port addition: <code>required: false</code> marks a field optional. Export needs every
			required field (and at least one signed field) and stamps every signed field.
		</li>
		<li>
			Port addition: status. Fields keep upstream's <em>Signed</em>/<em>Unsigned</em> chips
			(<em>Optional</em> for optional ones); each signer shows <em>Signed</em> or
			<em>Pending</em>; and the document is <em>Awaiting signatures</em>,
			<em>Partially signed</em>, or <em>Completed</em> (exactly when export opens), with
			required-field progress, a hint under a disabled export button,
			<code>data-document-status</code> on the root, and <code>onStatusChange</code>.
		</li>
		<li>
			Port addition: <code>editable</code> (off by default, so the block keeps upstream's fixed
			fields) brings in the moving and <em>Draw</em> tools of upstream's docs demo. Unlike that
			demo, a box can be drawn on any page, the arrow keys nudge a focused field, Escape leaves
			Draw mode, and pointers are mapped through the page rotation.
		</li>
		<li>
			The signed download is named <code>&lt;name&gt;-signed.pdf</code> instead of upstream's
			fixed <code>signed-document.pdf</code>.
		</li>
		<li>
			The viewer's own download and upload controls are hidden, matching upstream's
			<code>PDFViewer</code> defaults; the toolbar <em>Download</em> button exports the signed
			PDF.
		</li>
		<li>
			The two-pane split stacks vertically below 900px instead of switching to a vertical
			resizable layout. Its width is saved under upstream's
			<code>pdf-block-e-signature</code> key.
		</li>
		<li>
			Dark mode is set by the parent through <code>isDark</code>; the block has no theme switch,
			so <code>onIsDarkChange</code> is never called.
		</li>
		<li>
			Removed props of the earlier single-signature port: <code>page</code>,
			<code>positionX</code>, <code>positionY</code>, <code>signatureWidth</code>,
			<code>signatureHeight</code>, and <code>scale</code>. The numeric placement controls and
			the inline pad are replaced by field overlays and the signature dialog.
		</li>
		<li>
			Port additions: <code>fields</code>, <code>onFieldsChange</code>, <code>editable</code>,
			<code>formatDate</code>,
			<code>signers</code>, <code>activeSignerId</code>, <code>onActiveSignerChange</code>,
			<code>onStatusChange</code>, <code>defaultViewerZoom</code> (from upstream's docs block), <code>height</code>,
			<code>fileName</code>, <code>penColor</code>, <code>backgroundColor</code>,
			<code>showDownload</code>, and the event callbacks.
		</li>
		<li>
			Port-only exports, the component under its port name, the field model, and the PDF
			stamping helpers and types: <code>ESignature</code>, <code>ESignatureProps</code>,
			<code>applyFieldDate</code>, <code>applyFieldSignature</code>, <code>bboxToStyle</code>,
			<code>canExportSignedPdf</code>, <code>clearFieldValue</code>,
			<code>fieldRectOnPage</code>, <code>formatSignedDate</code>, <code>getDocumentStatus</code>,
			<code>getDocumentStatusLabel</code>, <code>getFieldStatus</code>,
			<code>getFieldType</code>, <code>getFieldTypeLabel</code>, <code>getSigningProgress</code>,
			<code>INITIAL_FIELD</code>, <code>DocumentStatus</code>,
			<code>isDrawnField</code>, <code>isFieldComplete</code>, <code>isFieldRequired</code>,
			<code>PAGE_HEIGHT</code>, <code>PAGE_WIDTH</code>, <code>BoundingBox</code>,
			<code>SignatureField</code>, <code>SignatureFieldStatus</code>,
			<code>SignatureFieldType</code>, the signer model <code>canSignField</code>,
			<code>getSigner</code>, <code>getSignerColor</code>, <code>getSignerFields</code>,
			<code>getSignerStatus</code>, <code>SIGNER_COLORS</code>, <code>Signer</code>,
			<code>SignerStatus</code>, the field geometry <code>clientToPagePoint</code>,
			<code>MIN_FIELD_HEIGHT</code>, <code>MIN_FIELD_WIDTH</code>, <code>moveBoundingBox</code>,
			<code>normalizeBoundingBox</code>, <code>nudgeBoundingBox</code>, <code>PagePoint</code>,
			<code>setFieldBounds</code>,
			<code>stampSignedFields</code>, <code>dataUrlToBytes</code>,
			<code>ensurePdfExtension</code>, and <code>getSignedDownloadFileName</code>.
		</li>
		<li>
			Kept for compatibility with the earlier single-placement port (no longer used by the
			block): <code>clampPage</code>, <code>clampScale</code>, <code>DEFAULT_POSITION_X</code>,
			<code>DEFAULT_POSITION_Y</code>, <code>DEFAULT_SCALE</code>,
			<code>DEFAULT_SIGNATURE_HEIGHT</code>, <code>DEFAULT_SIGNATURE_WIDTH</code>,
			<code>defaultPlacementForPage</code>, <code>embedSignaturePng</code>,
			<code>MAX_SCALE</code>, <code>MIN_SCALE</code>, <code>resolvePlacement</code>,
			<code>SignaturePlacement</code>, and <code>SignaturePlacementInput</code>.
		</li>
	</ul>
</section>

<p><a href="/">Back to overview</a></p>

<style>
	h2 {
		margin-top: 2rem;
	}
</style>
