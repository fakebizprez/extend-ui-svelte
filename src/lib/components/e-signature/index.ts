// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
export { default as ESignature, type ESignatureProps } from './ESignature.svelte';
/** Upstream React export name. */
export { default as ESignatureBlock } from './ESignature.svelte';
export { default } from './ESignature.svelte';
export {
	applyFieldDate,
	applyFieldSignature,
	bboxToStyle,
	canExportSignedPdf,
	clearFieldValue,
	fieldRectOnPage,
	formatSignedDate,
	getDocumentStatus,
	getDocumentStatusLabel,
	getFieldStatus,
	getFieldType,
	getFieldTypeLabel,
	getSigningProgress,
	INITIAL_FIELD,
	isDrawnField,
	isFieldComplete,
	isFieldRequired,
	PAGE_HEIGHT,
	PAGE_WIDTH,
	setFieldBounds,
	type BoundingBox,
	type DocumentStatus,
	type SignatureField,
	type SignatureFieldStatus,
	type SignatureFieldType
} from './fields.js';
export {
	clientToPagePoint,
	MIN_FIELD_HEIGHT,
	MIN_FIELD_WIDTH,
	moveBoundingBox,
	normalizeBoundingBox,
	nudgeBoundingBox,
	type PagePoint
} from './geometry.js';
export {
	canSignField,
	getSigner,
	getSignerColor,
	getSignerFields,
	getSignerStatus,
	SIGNER_COLORS,
	type Signer,
	type SignerStatus
} from './signers.js';
export {
	clampPage,
	clampScale,
	dataUrlToBytes,
	DEFAULT_POSITION_X,
	DEFAULT_POSITION_Y,
	DEFAULT_SCALE,
	DEFAULT_SIGNATURE_HEIGHT,
	DEFAULT_SIGNATURE_WIDTH,
	defaultPlacementForPage,
	embedSignaturePng,
	ensurePdfExtension,
	getSignedDownloadFileName,
	MAX_SCALE,
	MIN_SCALE,
	resolvePlacement,
	stampSignedFields,
	type SignaturePlacement,
	type SignaturePlacementInput
} from './sign-pdf.js';
