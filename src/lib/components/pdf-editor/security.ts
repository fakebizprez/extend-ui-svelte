// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// Password protection on download, like upstream's Security dialog
// (EmbedPDF's setDocumentEncryption). pdf-lib cannot encrypt, so this writes
// PDF's standard security handler itself: AES-256, V 5 R 6 (ISO 32000-2),
// with WebCrypto for SHA-2 and AES. Every string and stream is encrypted.
import type { PDFDict, PDFObject } from 'pdf-lib';

/** Upstream's PdfPermissionFlag values: the /P bits a reader may allow. */
export const PDF_EDITOR_PERMISSIONS = {
	print: 1 << 2,
	modifyContents: 1 << 3,
	copyContents: 1 << 4,
	modifyAnnotations: 1 << 5,
	fillForms: 1 << 8,
	extractForAccessibility: 1 << 9,
	assembleDocument: 1 << 10,
	printHighQuality: 1 << 11
} as const;

export const PDF_EDITOR_ALL_PERMISSIONS = Object.values(PDF_EDITOR_PERMISSIONS).reduce((all, flag) => all | flag, 0);

export interface PdfEditorProtection {
	/** Password needed to open the file; empty opens without one. */
	userPassword?: string;
	/** Password that lifts the restrictions; defaults to the open password. */
	ownerPassword?: string;
	/** PDF_EDITOR_PERMISSIONS flags the reader allows. */
	permissions: number;
}

/** /P: the allowed flags plus the bits the spec requires set, as a signed 32-bit integer. */
export function permissionsValue(permissions: number): number {
	return (0xfffff0c0 | (permissions & PDF_EDITOR_ALL_PERMISSIONS)) | 0;
}

const subtle = () => globalThis.crypto.subtle;
const random = (length: number) => globalThis.crypto.getRandomValues(new Uint8Array(length));

function concat(...parts: Uint8Array[]): Uint8Array {
	const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
}

/** UTF-8, at most 127 bytes (the spec's limit; SASLprep is skipped). */
const passwordBytes = (password: string) => new TextEncoder().encode(password).subarray(0, 127);

async function digest(algorithm: string, data: Uint8Array): Promise<Uint8Array> {
	return new Uint8Array(await subtle().digest(algorithm, data as BufferSource));
}

async function aesKey(key: Uint8Array, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
	return subtle().importKey('raw', key as BufferSource, 'AES-CBC', false, [usage]);
}

/** AES-CBC over whole blocks without padding: WebCrypto pads, so the extra block is dropped. */
async function encryptBlocks(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
	const out = await subtle().encrypt({ name: 'AES-CBC', iv: iv as BufferSource }, await aesKey(key, 'encrypt'), data as BufferSource);
	return new Uint8Array(out, 0, data.length);
}

/** Inverse of encryptBlocks: a valid padding block is appended so WebCrypto accepts the input. */
async function decryptBlocks(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
	const last = data.subarray(data.length - 16);
	const pad = new Uint8Array(await subtle().encrypt({ name: 'AES-CBC', iv: last as BufferSource }, await aesKey(key, 'encrypt'), new Uint8Array()));
	const out = await subtle().decrypt({ name: 'AES-CBC', iv: iv as BufferSource }, await aesKey(key, 'decrypt'), concat(data, pad) as BufferSource);
	return new Uint8Array(out);
}

/** ISO 32000-2 algorithm 2.B: the revision 6 password hash. */
export async function hashR6(password: Uint8Array, salt: Uint8Array, userKey: Uint8Array): Promise<Uint8Array> {
	let k = await digest('SHA-256', concat(password, salt, userKey));
	let e: Uint8Array = new Uint8Array([0]);
	for (let round = 0; round < 64 || e[e.length - 1]! > round - 32; round++) {
		const block = concat(password, k, userKey);
		const repeated = new Uint8Array(block.length * 64);
		for (let i = 0; i < 64; i++) repeated.set(block, i * block.length);
		e = await encryptBlocks(k.subarray(0, 16), k.subarray(16, 32), repeated);
		const sum = e.subarray(0, 16).reduce((total, byte) => total + byte, 0) % 3;
		k = await digest(['SHA-256', 'SHA-384', 'SHA-512'][sum]!, e);
	}
	return k.subarray(0, 32);
}

const ZERO_IV = new Uint8Array(16);

/**
 * The file key from a password: `entry` is /U (or /O with `userKey` = /U)
 * and `keyEntry` /UE (or /OE). Null when the password is wrong.
 */
export async function unlockFileKey(
	password: string,
	entry: Uint8Array,
	keyEntry: Uint8Array,
	userKey: Uint8Array = new Uint8Array()
): Promise<Uint8Array | null> {
	const bytes = passwordBytes(password);
	const check = await hashR6(bytes, entry.subarray(32, 40), userKey);
	if (check.some((byte, index) => byte !== entry[index])) return null;
	return decryptBlocks(await hashR6(bytes, entry.subarray(40, 48), userKey), ZERO_IV, keyEntry);
}

/** AESV3 for one string or stream: a random IV, then AES-256-CBC with padding. */
async function encryptObject(fileKey: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
	const iv = random(16);
	return concat(iv, new Uint8Array(await subtle().encrypt({ name: 'AES-CBC', iv: iv as BufferSource }, fileKey, data as BufferSource)));
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Return `bytes` encrypted with `protection`: opening needs the open password, if any. */
export async function protectPdf(bytes: Uint8Array, protection: PdfEditorProtection): Promise<Uint8Array> {
	const lib = await import('pdf-lib');
	const { PDFArray, PDFDict, PDFHexString, PDFRawStream, PDFStream, PDFString } = lib;
	const doc = await lib.PDFDocument.load(bytes, { updateMetadata: false });
	const context = doc.context;

	const user = passwordBytes(protection.userPassword ?? '');
	const owner = passwordBytes(protection.ownerPassword || protection.userPassword || '');
	const fileKeyBytes = random(32);
	const [uvs, uks, ovs, oks] = [random(8), random(8), random(8), random(8)];
	const u = concat(await hashR6(user, uvs, new Uint8Array()), uvs, uks);
	const ue = await encryptBlocks(await hashR6(user, uks, new Uint8Array()), ZERO_IV, fileKeyBytes);
	const o = concat(await hashR6(owner, ovs, u), ovs, oks);
	const oe = await encryptBlocks(await hashR6(owner, oks, u), ZERO_IV, fileKeyBytes);
	const p = permissionsValue(protection.permissions);
	const permsPlain = new Uint8Array(16);
	new DataView(permsPlain.buffer).setInt32(0, p, true);
	permsPlain.set([0xff, 0xff, 0xff, 0xff, 0x54, 0x61, 0x64, 0x62], 4); // ffffffff 'T' (metadata encrypted) 'adb'
	permsPlain.set(random(4), 12);
	const perms = await encryptBlocks(fileKeyBytes, ZERO_IV, permsPlain); // one block: ECB
	const fileKey = await aesKey(fileKeyBytes, 'encrypt');

	async function encryptValue(value: PDFObject): Promise<PDFObject> {
		if (value instanceof PDFString || value instanceof PDFHexString) {
			return PDFHexString.of(toHex(await encryptObject(fileKey, value.asBytes())));
		}
		if (value instanceof PDFDict) {
			for (const [key, item] of value.entries()) value.set(key, await encryptValue(item));
		} else if (value instanceof PDFArray) {
			for (let index = 0; index < value.size(); index++) value.set(index, await encryptValue(value.get(index)));
		}
		return value;
	}

	for (const [ref, object] of context.enumerateIndirectObjects()) {
		if (object instanceof PDFStream) {
			await encryptValue(object.dict as PDFDict);
			context.assign(ref, PDFRawStream.of(object.dict, await encryptObject(fileKey, object.getContents())));
		} else {
			await encryptValue(object);
		}
	}

	const hex = (data: Uint8Array) => PDFHexString.of(toHex(data));
	const encrypt = context.obj({
		Filter: 'Standard',
		V: 5,
		R: 6,
		Length: 256,
		CF: { StdCF: { AuthEvent: 'DocOpen', CFM: 'AESV3', Length: 32 } },
		StmF: 'StdCF',
		StrF: 'StdCF',
		O: hex(o),
		U: hex(u),
		OE: hex(oe),
		UE: hex(ue),
		P: p,
		Perms: hex(perms),
		EncryptMetadata: true
	});
	context.trailerInfo.Encrypt = context.register(encrypt);
	if (!context.trailerInfo.ID) {
		const id = random(16);
		context.trailerInfo.ID = context.obj([hex(id), hex(id)]);
	}
	// Object streams would hide the encrypted objects inside an unencrypted stream.
	return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
}
