// MIT License — Svelte 5 port of Extend UI pdf-editor. Upstream: extend-hq/ui (MIT).
// PDF's standard security handler, which pdf-lib lacks (upstream gets it from
// PDFium through EmbedPDF):
// - protectPdf writes AES-256, V 5 R 6 (ISO 32000-2) for upstream's Security
//   dialog (setDocumentEncryption). Every string and stream is encrypted.
// - unlockPdf decrypts an opened file so it can be edited and saved: RC4
//   40/128-bit (R 2, 3), AES-128 (R 4) and AES-256 (R 5, 6), objects in
//   object streams included. It reports whether the password was the owner's
//   (upstream's isOwnerUnlocked) and the file's permissions.
// - reprotectPdf encrypts the saved copy again with the file's own key and
//   Encrypt dictionary, so its passwords and permissions stay unless removed.
// WebCrypto does SHA-2 and AES; MD5 and RC4 (not in WebCrypto) are below.
import type { PDFContext, PDFDict, PDFObject, PDFRawStream, PDFRef } from 'pdf-lib';
import type { PdfEditorResolvedFeatures } from './types.js';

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

/** The revision 5 (Adobe extension level 3) or 6 password hash. */
async function passwordHash(revision: number, password: Uint8Array, salt: Uint8Array, userKey: Uint8Array): Promise<Uint8Array> {
	return revision === 5 ? digest('SHA-256', concat(password, salt, userKey)) : hashR6(password, salt, userKey);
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
	userKey: Uint8Array = new Uint8Array(),
	revision = 6
): Promise<Uint8Array | null> {
	const bytes = passwordBytes(password);
	const check = await passwordHash(revision, bytes, entry.subarray(32, 40), userKey);
	if (check.some((byte, index) => byte !== entry[index])) return null;
	return decryptBlocks(await passwordHash(revision, bytes, entry.subarray(40, 48), userKey), ZERO_IV, keyEntry.subarray(0, 32));
}

const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const MD5_TABLE = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);

/** RFC 1321 MD5, which the revision 2-4 handlers use. */
export function md5(data: Uint8Array): Uint8Array {
	const padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
	padded.set(data);
	padded[data.length] = 0x80;
	const view = new DataView(padded.buffer);
	view.setUint32(padded.length - 8, (data.length * 8) >>> 0, true);
	view.setUint32(padded.length - 4, Math.floor(data.length / 0x20000000), true);
	const state = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
	for (let offset = 0; offset < padded.length; offset += 64) {
		let [a, b, c, d] = state as [number, number, number, number];
		for (let i = 0; i < 64; i++) {
			const round = i >> 4;
			const f = [(b & c) | (~b & d), (d & b) | (~d & c), b ^ c ^ d, c ^ (b | ~d)][round]!;
			const g = [i, (5 * i + 1) % 16, (3 * i + 5) % 16, (7 * i) % 16][round]!;
			const sum = (a + f + MD5_TABLE[i]! + view.getInt32(offset + g * 4, true)) | 0;
			const shift = MD5_SHIFTS[round * 4 + (i % 4)]!;
			[a, d, c] = [d, c, b];
			b = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0;
		}
		state[0] = (state[0]! + a) | 0;
		state[1] = (state[1]! + b) | 0;
		state[2] = (state[2]! + c) | 0;
		state[3] = (state[3]! + d) | 0;
	}
	const out = new Uint8Array(16);
	state.forEach((word, i) => new DataView(out.buffer).setInt32(i * 4, word, true));
	return out;
}

/** RC4: encrypting and decrypting are the same. */
export function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
	const s = Uint8Array.from({ length: 256 }, (_, i) => i);
	for (let i = 0, j = 0; i < 256; i++) {
		j = (j + s[i]! + key[i % key.length]!) & 255;
		[s[i], s[j]] = [s[j]!, s[i]!];
	}
	const out = new Uint8Array(data.length);
	for (let k = 0, i = 0, j = 0; k < data.length; k++) {
		i = (i + 1) & 255;
		j = (j + s[i]!) & 255;
		[s[i], s[j]] = [s[j]!, s[i]!];
		out[k] = data[k]! ^ s[(s[i]! + s[j]!) & 255]!;
	}
	return out;
}

/** Algorithm 2's padding string for revision 2-4 passwords. */
const PASSWORD_PAD = new Uint8Array([
	0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68,
	0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a
]);

/** A revision 2-4 password: Latin-1 bytes, padded or cut to 32. */
const padPassword = (password: Uint8Array) => concat(password.subarray(0, 32), PASSWORD_PAD).subarray(0, 32);
const latin1Password = (password: string) => Uint8Array.from(password, (char) => char.charCodeAt(0) & 0xff);
const equalBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

/** The standard security handler's entries. */
interface StandardHandler {
	revision: number;
	/** File key length in bytes. */
	keyLength: number;
	o: Uint8Array;
	u: Uint8Array;
	oe: Uint8Array;
	ue: Uint8Array;
	p: number;
	id0: Uint8Array;
	encryptMetadata: boolean;
}

/** Algorithms 2 and 6: the revision 2-4 file key when `padded` is the user password. */
function legacyUserKey(handler: StandardHandler, padded: Uint8Array): Uint8Array | null {
	const { revision, keyLength: n } = handler;
	const p = new Uint8Array(4);
	new DataView(p.buffer).setInt32(0, handler.p, true);
	const noMetadata = revision >= 4 && !handler.encryptMetadata ? new Uint8Array([255, 255, 255, 255]) : new Uint8Array();
	let hash = md5(concat(padded, handler.o.subarray(0, 32), p, handler.id0, noMetadata));
	if (revision >= 3) for (let i = 0; i < 50; i++) hash = md5(hash.subarray(0, n));
	const key = hash.subarray(0, n);
	let check: Uint8Array;
	if (revision === 2) {
		check = rc4(key, PASSWORD_PAD);
	} else {
		check = rc4(key, md5(concat(PASSWORD_PAD, handler.id0)));
		for (let i = 1; i <= 19; i++) check = rc4(key.map((byte) => byte ^ i), check);
	}
	const length = revision === 2 ? 32 : 16;
	return equalBytes(check.subarray(0, length), handler.u.subarray(0, length)) ? key : null;
}

/** Algorithm 7: the owner password recovers the user password from /O. */
function legacyOwnerKey(handler: StandardHandler, password: Uint8Array): Uint8Array | null {
	let hash = md5(padPassword(password));
	if (handler.revision >= 3) for (let i = 0; i < 50; i++) hash = md5(hash);
	const key = hash.subarray(0, handler.keyLength);
	let user = handler.o.subarray(0, 32);
	if (handler.revision === 2) user = rc4(key, user);
	else for (let i = 19; i >= 0; i--) user = rc4(key.map((byte) => byte ^ i), user);
	return legacyUserKey(handler, user);
}

/** The file key, if `password` is the owner (or user) password. */
async function fileKeyFor(handler: StandardHandler, password: string, as: 'owner' | 'user'): Promise<Uint8Array | null> {
	if (handler.revision >= 5) {
		return as === 'owner'
			? unlockFileKey(password, handler.o, handler.oe, handler.u.subarray(0, 48), handler.revision)
			: unlockFileKey(password, handler.u, handler.ue, new Uint8Array(), handler.revision);
	}
	const bytes = latin1Password(password);
	return as === 'owner' ? legacyOwnerKey(handler, bytes) : legacyUserKey(handler, padPassword(bytes));
}

type CryptMethod = 'None' | 'V2' | 'AESV2' | 'AESV3';

interface PdfCipher {
	key: Uint8Array;
	strings: CryptMethod;
	streams: CryptMethod;
	encryptMetadata: boolean;
}

/** One string's or stream's bytes through the cipher, keyed by its object like the spec's algorithm 1. */
async function crypt(cipher: PdfCipher, method: CryptMethod, ref: PDFRef, data: Uint8Array, encrypt: boolean): Promise<Uint8Array> {
	if (method === 'None') return data;
	let key = cipher.key;
	if (method !== 'AESV3') {
		const { objectNumber: n, generationNumber: g } = ref;
		const salt = method === 'AESV2' ? [0x73, 0x41, 0x6c, 0x54] : [];
		const suffix = new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, g & 255, (g >> 8) & 255, ...salt]);
		key = md5(concat(key, suffix)).subarray(0, Math.min(key.length + 5, 16));
	}
	if (method === 'V2') return rc4(key, data);
	if (encrypt) return encryptObject(await aesKey(key, 'encrypt'), data);
	if (data.length < 32) return new Uint8Array();
	const iv = data.subarray(0, 16);
	try {
		return new Uint8Array(await subtle().decrypt({ name: 'AES-CBC', iv: iv as BufferSource }, await aesKey(key, 'decrypt'), data.subarray(16) as BufferSource));
	} catch (failure) {
		// Some writers pad badly: keep the blocks as they decrypt.
		if (data.length % 16 === 0) return decryptBlocks(key, iv, data.subarray(16));
		throw failure;
	}
}

type PdfLib = typeof import('pdf-lib');

/** Encrypt or decrypt every string and stream of `context` in place, except the Encrypt dictionary. */
async function transformContext(lib: PdfLib, context: PDFContext, cipher: PdfCipher, encrypt: boolean, skip?: PDFRef): Promise<void> {
	const { PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFStream, PDFString } = lib;
	for (const [ref, object] of context.enumerateIndirectObjects()) {
		if (ref === skip) continue;
		const strings = async (value: PDFObject): Promise<PDFObject> => {
			if (value instanceof PDFString || value instanceof PDFHexString) {
				return PDFHexString.of(toHex(await crypt(cipher, cipher.strings, ref, value.asBytes(), encrypt)));
			}
			if (value instanceof PDFDict) {
				for (const [key, item] of value.entries()) value.set(key, await strings(item));
			} else if (value instanceof PDFArray) {
				for (let index = 0; index < value.size(); index++) value.set(index, await strings(value.get(index)));
			}
			return value;
		};
		if (object instanceof PDFStream) {
			await strings(object.dict);
			if (!cipher.encryptMetadata && object.dict.get(PDFName.of('Type')) === PDFName.of('Metadata')) continue;
			context.assign(ref, PDFRawStream.of(object.dict, await crypt(cipher, cipher.streams, ref, object.getContents(), encrypt)));
		} else {
			// An indirect string is replaced, not changed in place.
			const next = await strings(object);
			if (next !== object) context.assign(ref, next);
		}
	}
}

/** The loaded file's own encryption, kept to save it encrypted again or to check the owner password. */
export interface PdfSourceSecurity {
	/** PDF_EDITOR_PERMISSIONS flags the file allows without the owner password. */
	permissions: number;
	/** The password given was the owner password (upstream's isOwnerUnlocked). */
	ownerUnlocked: boolean;
	handler: StandardHandler;
	cipher: PdfCipher;
	/** The original Encrypt dictionary and trailer /ID, written again by reprotectPdf. */
	dict: PDFDict;
	id: Uint8Array[];
}

/** Thrown when a PDF uses an encryption handler this editor cannot decrypt or rewrite. */
export class UnsupportedEncryptionError extends Error {
	constructor() {
		super('This encryption is not supported.');
		this.name = 'UnsupportedEncryptionError';
	}
}

/** Thrown when neither the owner nor the user password opens the file. */
export class IncorrectPasswordError extends Error {
	constructor() {
		super('The password is incorrect.');
		this.name = 'IncorrectPasswordError';
	}
}

/** Read the standard handler and its crypt filters from an Encrypt dictionary. */
function readHandler(lib: PdfLib, context: PDFContext, encrypt: PDFDict): { handler: StandardHandler; strings: CryptMethod; streams: CryptMethod } {
	const { PDFBool, PDFDict, PDFHexString, PDFName, PDFNumber, PDFString } = lib;
	const name = (key: string) => encrypt.lookupMaybe(PDFName.of(key), PDFName)?.decodeText();
	const number = (key: string) => encrypt.lookupMaybe(PDFName.of(key), PDFNumber)?.asNumber();
	const bytes = (key: string) => {
		const value = encrypt.lookup(PDFName.of(key));
		return value instanceof PDFString || value instanceof PDFHexString ? value.asBytes() : new Uint8Array();
	};
	const v = number('V') ?? 0;
	const revision = number('R') ?? 0;
	if (name('Filter') !== 'Standard' || ![1, 2, 4, 5].includes(v) || revision < 2 || revision > 6) throw new UnsupportedEncryptionError();
	const method = (key: 'StmF' | 'StrF'): CryptMethod => {
		if (v < 4) return 'V2';
		const filter = name(key) ?? 'Identity';
		if (filter === 'Identity') return 'None';
		const cfm = encrypt.lookupMaybe(PDFName.of('CF'), PDFDict)?.lookupMaybe(PDFName.of(filter), PDFDict)?.lookupMaybe(PDFName.of('CFM'), PDFName)?.decodeText();
		if (cfm === 'None' || cfm === 'V2' || cfm === 'AESV2' || cfm === 'AESV3') return cfm;
		throw new UnsupportedEncryptionError();
	};
	const id = context.trailerInfo.ID;
	const first = id instanceof lib.PDFArray ? id.get(0) : undefined;
	const handler: StandardHandler = {
		revision,
		keyLength: v === 1 ? 5 : v === 5 ? 32 : (number('Length') ?? (v === 4 ? 128 : 40)) / 8,
		o: bytes('O'),
		u: bytes('U'),
		oe: bytes('OE'),
		ue: bytes('UE'),
		p: number('P') ?? -1,
		id0: first instanceof PDFString || first instanceof PDFHexString ? first.asBytes() : new Uint8Array(),
		encryptMetadata: encrypt.lookupMaybe(PDFName.of('EncryptMetadata'), PDFBool)?.asBoolean() ?? true
	};
	return { handler, strings: method('StrF'), streams: method('StmF') };
}

const ENDOBJ = Array.from('endobj', (char) => char.charCodeAt(0));

/** pdf-lib 1.17's private parser members used below. */
interface ParserInternals {
	context: PDFContext;
	parseIndirectObject(): Promise<PDFRef>;
	parseIndirectObjectHeader(): PDFRef;
	skipWhitespaceAndComments(): void;
	parseObject(): PDFObject;
	matchKeyword(keyword: number[]): boolean;
}

/**
 * Parse `bytes` with pdf-lib, keeping object streams aside: they are
 * encrypted, so they can only be read after the file key is known.
 */
async function parseKeepingObjectStreams(
	lib: PdfLib,
	bytes: Uint8Array
): Promise<{ context: PDFContext; parsed: (PDFRef | [PDFRef, PDFRawStream])[] }> {
	const { PDFName, PDFRawStream } = lib;
	const parser = lib.PDFParser.forBytesWithOptions(bytes);
	const internals = parser as unknown as ParserInternals;
	// Objects and object streams in file order: in an updated file, a later copy of an object wins.
	const parsed: (PDFRef | [PDFRef, PDFRawStream])[] = [];
	// shortcut: replaces pdf-lib 1.17's private parseIndirectObject (same steps, minus parsing ObjStm);
	// recheck it if pdf-lib is upgraded.
	internals.parseIndirectObject = async function (this: ParserInternals) {
		const ref = this.parseIndirectObjectHeader();
		this.skipWhitespaceAndComments();
		const object = this.parseObject();
		this.skipWhitespaceAndComments();
		this.matchKeyword(ENDOBJ);
		const type = object instanceof PDFRawStream ? object.dict.lookup(PDFName.of('Type')) : undefined;
		if (type === PDFName.of('XRef')) lib.PDFXRefStreamParser.forStream(object as PDFRawStream).parseIntoContext();
		else if (type === PDFName.of('ObjStm')) parsed.push([ref, object as PDFRawStream]);
		else {
			this.context.assign(ref, object);
			parsed.push(ref);
		}
		return ref;
	};
	return { context: await parser.parseDocument(), parsed };
}

/**
 * Decrypt a file opened with `password` (the owner or user password).
 * Returns the bytes unchanged and no security when the file is not encrypted.
 */
export async function unlockPdf(bytes: Uint8Array, password: string): Promise<{ bytes: Uint8Array; security: PdfSourceSecurity | null }> {
	const lib = await import('pdf-lib');
	const { context, parsed } = await parseKeepingObjectStreams(lib, bytes);
	const encryptEntry = context.trailerInfo.Encrypt;
	if (!encryptEntry) return { bytes, security: null };
	const encrypt = context.lookup(encryptEntry, lib.PDFDict);
	const { handler, strings, streams } = readHandler(lib, context, encrypt);
	const ownerKey = await fileKeyFor(handler, password, 'owner');
	const key = ownerKey ?? (await fileKeyFor(handler, password, 'user'));
	if (!key) throw new IncorrectPasswordError();
	const cipher: PdfCipher = { key, strings, streams, encryptMetadata: handler.encryptMetadata };

	await transformContext(lib, context, cipher, false, encryptEntry instanceof lib.PDFRef ? encryptEntry : undefined);
	// Objects in object streams are not encrypted one by one: decrypt the stream, then read them.
	// Replayed in file order, so whichever copy of an object comes last wins, inside a stream or not.
	const outside = new Map(context.enumerateIndirectObjects());
	for (const entry of parsed) {
		if (entry instanceof lib.PDFRef) {
			const object = outside.get(entry);
			if (object) context.assign(entry, object);
			continue;
		}
		const [ref, stream] = entry;
		const plain = lib.PDFRawStream.of(stream.dict, await crypt(cipher, cipher.streams, ref, stream.contents, false));
		await lib.PDFObjectStreamParser.forStream(plain).parseIntoContext();
	}

	if (encryptEntry instanceof lib.PDFRef) context.delete(encryptEntry);
	context.trailerInfo.Encrypt = undefined;
	const id = context.trailerInfo.ID;
	const security: PdfSourceSecurity = {
		permissions: handler.p & PDF_EDITOR_ALL_PERMISSIONS,
		ownerUnlocked: ownerKey !== null,
		handler,
		cipher,
		dict: encrypt,
		id: id instanceof lib.PDFArray ? id.asArray().map((item) => (item as InstanceType<typeof lib.PDFHexString>).asBytes()) : []
	};
	return { bytes: await lib.PDFWriter.forContext(context, Infinity).serializeToBuffer(), security };
}

/** Upstream's unlockOwnerPermissions: whether `password` is the file's owner password. */
export async function checkOwnerPassword(security: PdfSourceSecurity, password: string): Promise<boolean> {
	return (await fileKeyFor(security.handler, password, 'owner')) !== null;
}

/** Encrypt `bytes` (an edited copy of the file unlockPdf decrypted) with that file's key and Encrypt dictionary. */
export async function reprotectPdf(bytes: Uint8Array, security: PdfSourceSecurity): Promise<Uint8Array> {
	const lib = await import('pdf-lib');
	const doc = await lib.PDFDocument.load(bytes, { updateMetadata: false });
	const context = doc.context;
	await transformContext(lib, context, security.cipher, true);
	// shortcut: a shallow copy; an Encrypt dictionary with indirect members (none seen in practice) would lose them.
	context.trailerInfo.Encrypt = context.register(security.dict.clone(context));
	// The revision 2-4 file key depends on the first /ID entry, so the original one is kept.
	context.trailerInfo.ID = security.id.length ? context.obj(security.id.map((id) => lib.PDFHexString.of(toHex(id)))) : undefined;
	return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
}

/**
 * Upstream's permission checks: without the owner password, the features
 * a file's permissions forbid are off (annotating, signing, stamps, forms,
 * redaction, print).
 */
export function restrictFeatures(features: PdfEditorResolvedFeatures, permissions: number): PdfEditorResolvedFeatures {
	const has = (flag: number) => (permissions & flag) !== 0;
	const P = PDF_EDITOR_PERMISSIONS;
	return {
		...features,
		annotate: features.annotate && has(P.modifyAnnotations),
		sign: features.sign && has(P.modifyAnnotations),
		stamps: features.stamps && has(P.modifyAnnotations),
		forms: features.forms && (has(P.fillForms) || has(P.modifyAnnotations)),
		redact: features.redact && has(P.modifyContents),
		print: features.print && has(P.print)
	};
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
	const { PDFHexString } = lib;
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
	await transformContext(lib, context, { key: fileKeyBytes, strings: 'AESV3', streams: 'AESV3', encryptMetadata: true }, true);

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
