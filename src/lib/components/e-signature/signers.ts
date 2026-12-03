// MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
// Port addition: framework-free signer model for the e-signature block.
// Upstream's block has one implicit signer; here fields can be assigned to
// signers (`SignatureField.signerId`), each drawn in its own color, and the
// block can act as one signer at a time.
import { canExportSignedPdf, type SignatureField } from './fields.js';

/** Whether a signer is done: 'signed' once their part of the document is complete. */
export type SignerStatus = 'signed' | 'pending';

/** Someone who completes fields on the document. */
export interface Signer {
	id: string;
	/** Display name in the signer list and on field cards. */
	name: string;
	/** Shown under the name in the signer list. */
	email?: string;
	/** Any CSS color for the signer's fields; defaults to SIGNER_COLORS by position. */
	color?: string;
}

/**
 * Default signer colors, in order: blue, pink, emerald, amber, violet, cyan
 * (Tailwind 600 shades, readable on white and on the dark theme's tint).
 */
export const SIGNER_COLORS: readonly string[] = [
	'#2563eb',
	'#db2777',
	'#059669',
	'#d97706',
	'#7c3aed',
	'#0891b2'
];

/** The signer with this id, if any. */
export function getSigner(
	signers: readonly Signer[],
	signerId: string | undefined
): Signer | undefined {
	return signerId === undefined ? undefined : signers.find((signer) => signer.id === signerId);
}

/** The signer's own color, else the palette color for their position; none for unknown ids. */
export function getSignerColor(
	signers: readonly Signer[],
	signerId: string | undefined
): string | undefined {
	if (signerId === undefined) return undefined;
	const index = signers.findIndex((signer) => signer.id === signerId);
	if (index < 0) return undefined;
	return signers[index].color ?? SIGNER_COLORS[index % SIGNER_COLORS.length];
}

/** The fields assigned to one signer. */
export function getSignerFields(
	fields: readonly SignatureField[],
	signerId: string
): SignatureField[] {
	return fields.filter((field) => field.signerId === signerId);
}

/**
 * A signer is signed once their own fields pass the document's export rule:
 * every required field complete and at least one field complete. A signer
 * with no fields stays pending.
 */
export function getSignerStatus(fields: readonly SignatureField[], signerId: string): SignerStatus {
	return canExportSignedPdf(getSignerFields(fields, signerId)) ? 'signed' : 'pending';
}

/**
 * Whether the active signer may complete the field: their own fields and
 * unassigned ones. With no active signer every field is open.
 */
export function canSignField(field: SignatureField, activeSignerId: string | undefined): boolean {
	return activeSignerId === undefined || field.signerId === undefined || field.signerId === activeSignerId;
}
