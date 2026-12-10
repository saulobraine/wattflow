import { createHash, createPublicKey, randomBytes, verify as cryptoVerify, type KeyObject } from "node:crypto";

/**
 * WebAuthn/FIDO2 mínimo e seguro sobre `node:crypto` — sem dependência nova.
 * Escopo deliberado (ponytail): `attestation: "none"` no cliente, logo NÃO há
 * cadeia de atestação para validar; o registro exige apenas integridade do
 * pacote (rpIdHash, challenge, UP/UV, tipo) e extrai a chave pública COSE.
 * Se um dia exigirmos atestação de hardware, trocar por @simplewebauthn/server.
 */

export interface WebAuthnConfig {
  rpId: string;
  rpName: string;
  origin: string;
}

const DEV_ORIGIN = "http://localhost:3000";
const COSE_ALG_ES256 = -7;
const COSE_ALG_RS256 = -257;
// Chaves públicas são montadas via JWK (node:crypto) em cosePublicKeyToKeyObject.
const EXPECTED_ORIGIN_PATTERN = /^https:\/\/[^\s/]+(?::\d+)?$/;

export function resolveWebAuthnConfig(): WebAuthnConfig {
  const isProduction = process.env.NODE_ENV === "production";
  const rpId = (process.env.WEBAUTHN_RP_ID ?? "").trim().toLowerCase();
  const origin = (process.env.WEBAUTHN_ORIGIN ?? "").trim().replace(/\/+$/, "");

  if (isProduction && (!rpId || !origin)) {
    throw new Error(
      "WebAuthn em produção exige WEBAUTHN_RP_ID e WEBAUTHN_ORIGIN configurados (fail-closed)."
    );
  }
  if (rpId && !/^[a-z0-9.-]+$/.test(rpId)) {
    throw new Error("WEBAUTHN_RP_ID inválido: esperado hostname simples (ex.: wattflow.example.com).");
  }
  if (origin) {
    if (!EXPECTED_ORIGIN_PATTERN.test(origin)) {
      throw new Error("WEBAUTHN_ORIGIN inválida: esperado https://<host>[:porta] sem caminho.");
    }
    const originHost = new URL(origin).hostname.toLowerCase();
    if (rpId && originHost !== rpId && !originHost.endsWith(`.${rpId}`)) {
      throw new Error("WEBAUTHN_ORIGIN não pertence ao WEBAUTHN_RP_ID configurado.");
    }
  }

  const effectiveRpId = rpId || "localhost";
  const effectiveOrigin = origin || DEV_ORIGIN;
  // Deriva o RP ID do origin configurado quando o env dedicado está ausente (dev).
  if (!rpId && origin) {
    return { rpId: new URL(effectiveOrigin).hostname.toLowerCase(), rpName: "WattFlow", origin: effectiveOrigin };
  }
  return { rpId: effectiveRpId, rpName: "WattFlow", origin: effectiveOrigin };
}

export function base64UrlEncode(bytes: Buffer | Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

export function base64UrlDecode(value: string): Buffer {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error("Valor base64url inválido.");
  }
  // Aceita base64url e base64 padrão (clientes legados via btoa), normalizando.
  const normalized = value.trim().replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (!/^[A-Za-z0-9_-]+$/.test(normalized)) {
    throw new Error("Valor base64url inválido.");
  }
  return Buffer.from(normalized, "base64url");
}

export function generateChallenge(): string {
  return base64UrlEncode(randomBytes(32));
}

/** ----- CBOR mínimo (decode) — só leitura, tamanhos limitados ----- */

type CborValue = number | bigint | string | Buffer | CborValue[] | Map<number | string, CborValue>;

const CBOR_MAX_DEPTH = 10;
// Tetos por major type: impedem alocação desproporcional a partir de um cabeçalho
// minúsculo (o limite externo de 16KB dos schemas Zod continua valendo).
const CBOR_MAX_BYTES_LENGTH = 16_384;
const CBOR_MAX_COLLECTION_LENGTH = 1_000;

class CborReader {
  private offset = 0;
  constructor(private readonly buffer: Buffer) {}

  get done(): boolean {
    return this.offset >= this.buffer.length;
  }

  readValue(depth = 0): CborValue {
    if (depth > CBOR_MAX_DEPTH) throw new Error("CBOR: profundidade máxima excedida.");
    const initial = this.readByte();
    const major = initial >> 5;
    let argument = initial & 0x1f;
    if (argument === 24) argument = this.readByte();
    else if (argument === 25) argument = this.readUint16();
    else if (argument === 26) argument = this.readUint32();
    else if (argument === 27) {
      const high = this.readUint32();
      const low = this.readUint32();
      argument = high * 2 ** 32 + low;
    } else if (argument >= 28 && argument <= 30) {
      throw new Error("CBOR: argumento reservado.");
    }

    switch (major) {
      case 0:
        return argument;
      case 1:
        return -1 - argument;
      case 2:
      case 3: {
        if (argument > CBOR_MAX_BYTES_LENGTH) throw new Error("CBOR: comprimento máximo excedido.");
        const bytes = this.readBytes(argument);
        return major === 2 ? bytes : bytes.toString("utf8");
      }
      case 4: {
        if (argument > CBOR_MAX_COLLECTION_LENGTH) throw new Error("CBOR: coleção máxima excedida.");
        if (this.offset + argument > this.buffer.length) throw new Error("CBOR: coleção excede o buffer.");
        const array: CborValue[] = [];
        for (let i = 0; i < argument; i++) array.push(this.readValue(depth + 1));
        return array;
      }
      case 5: {
        if (argument > CBOR_MAX_COLLECTION_LENGTH) throw new Error("CBOR: coleção máxima excedida.");
        if (this.offset + argument * 2 > this.buffer.length) throw new Error("CBOR: mapa excede o buffer.");
        const map = new Map<number | string, CborValue>();
        for (let i = 0; i < argument; i++) {
          const key = this.readValue(depth + 1);
          if (typeof key !== "number" && typeof key !== "string") throw new Error("CBOR: chave de mapa inválida.");
          map.set(key, this.readValue(depth + 1));
        }
        return map;
      }
      default:
        throw new Error("CBOR: major type não suportado (tags/break fora do escopo).");
    }
  }

  private readByte(): number {
    if (this.offset >= this.buffer.length) throw new Error("CBOR: fim inesperado do buffer.");
    return this.buffer[this.offset++];
  }

  private readBytes(length: number): Buffer {
    if (length < 0 || this.offset + length > this.buffer.length) throw new Error("CBOR: comprimento inválido.");
    const slice = this.buffer.subarray(this.offset, this.offset + length);
    this.offset += length;
    return Buffer.from(slice);
  }

  private readUint16(): number {
    return (this.readByte() << 8) | this.readByte();
  }

  private readUint32(): number {
    return ((this.readByte() << 24) | (this.readByte() << 16) | (this.readByte() << 8) | this.readByte()) >>> 0;
  }
}

export function cborDecode(buffer: Buffer): CborValue {
  return new CborReader(buffer).readValue();
}

/** ----- Parsers de pacotes WebAuthn ----- */

export interface ClientData {
  type: string;
  challenge: string;
  origin: string;
  crossOrigin: boolean;
}

export function parseClientData(clientDataJSON: Buffer): ClientData {
  const parsed: unknown = JSON.parse(clientDataJSON.toString("utf8"));
  if (typeof parsed !== "object" || parsed === null) throw new Error("clientDataJSON inválido.");
  const record = parsed as Record<string, unknown>;
  if (
    typeof record.type !== "string" ||
    typeof record.challenge !== "string" ||
    typeof record.origin !== "string"
  ) {
    throw new Error("clientDataJSON sem campos obrigatórios.");
  }
  return {
    type: record.type,
    challenge: record.challenge,
    origin: record.origin,
    crossOrigin: record.crossOrigin === true,
  };
}

export interface AuthenticatorData {
  rpIdHash: Buffer;
  flags: number;
  signCount: number;
  attestedCredentialData: Buffer | null;
  attestedCredentialId: Buffer | null;
  credentialPublicKeyCbor: Buffer | null;
}

export const AUTH_DATA_FLAG_USER_PRESENT = 0x01;
export const AUTH_DATA_FLAG_USER_VERIFIED = 0x04;
export const AUTH_DATA_FLAG_HAS_ATTESTED_CREDENTIAL_DATA = 0x40;

export function parseAuthenticatorData(authData: Buffer): AuthenticatorData {
  if (authData.byteLength < 37) throw new Error("authenticatorData curto demais.");
  const rpIdHash = Buffer.from(authData.subarray(0, 32));
  const flags = authData[32];
  const signCount = authData.readUInt32BE(33);

  let attestedCredentialData: Buffer | null = null;
  let attestedCredentialId: Buffer | null = null;
  let credentialPublicKeyCbor: Buffer | null = null;
  if ((flags & AUTH_DATA_FLAG_HAS_ATTESTED_CREDENTIAL_DATA) !== 0) {
    // Layout: rpIdHash(32) + flags(1) + signCount(4) + aaguid(16) + credIdLen(2) + credId + COSE.
    if (authData.byteLength < 55) throw new Error("attestedCredentialData truncado.");
    const credentialIdLength = authData.readUInt16BE(53);
    const credentialIdStart = 55;
    const credentialIdEnd = credentialIdStart + credentialIdLength;
    if (credentialIdEnd > authData.byteLength) throw new Error("credentialId excede authenticatorData.");
    attestedCredentialData = Buffer.from(authData.subarray(37, credentialIdEnd));
    attestedCredentialId = Buffer.from(authData.subarray(credentialIdStart, credentialIdEnd));
    credentialPublicKeyCbor = Buffer.from(authData.subarray(credentialIdEnd));
  }

  return { rpIdHash, flags, signCount, attestedCredentialData, attestedCredentialId, credentialPublicKeyCbor };
}

/** Extrai a chave pública COSE (ES256/RS256) e monta o KeyObject verificável via node:crypto. */
export function cosePublicKeyToKeyObject(coseKeyBytes: Buffer): { keyObject: KeyObject; algorithm: number } {
  const decoded = cborDecode(coseKeyBytes);
  if (!(decoded instanceof Map)) throw new Error("Chave pública COSE inválida.");
  const alg = decoded.get(3);
  if (typeof alg !== "number" || (alg !== COSE_ALG_ES256 && alg !== COSE_ALG_RS256)) {
    throw new Error("Algoritmo COSE não suportado (esperado ES256 ou RS256).");
  }

  if (alg === COSE_ALG_ES256) {
    const x = decoded.get(-2);
    const y = decoded.get(-3);
    if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.byteLength !== 32 || y.byteLength !== 32) {
      throw new Error("Coordenadas EC inválidas.");
    }
    const jwk = {
      kty: "EC",
      crv: "P-256",
      x: base64UrlEncode(x),
      y: base64UrlEncode(y),
    };
    return { keyObject: createPublicKey({ key: jwk, format: "jwk" }), algorithm: alg };
  }

  const n = decoded.get(-1);
  const e = decoded.get(-2);
  if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) throw new Error("Parâmetros RSA inválidos.");
  // RS256 no WebAuthn chega como JWK-like (n,e); o SPKI DER exige montagem manual via JWK do node:crypto.
  const jwk = {
    kty: "RSA",
    n: base64UrlEncode(n),
    e: base64UrlEncode(e),
  };
  return { keyObject: createPublicKey({ key: jwk, format: "jwk" }), algorithm: alg };
}

export function sha256(data: Buffer): Buffer {
  return createHash("sha256").update(data).digest();
}

/** Valida os invariantes comuns a registro e asserção. Lança Error com mensagem segura em qualquer falha. */
export function validateWebAuthnCeremony(params: {
  clientData: ClientData;
  expectedType: "webauthn.create" | "webauthn.get";
  expectedChallenge: string;
  config: WebAuthnConfig;
  authDataFlags: number;
}): void {
  if (params.clientData.type !== params.expectedType) {
    throw new Error("Tipo de cerimônia WebAuthn inesperado.");
  }
  if (params.clientData.challenge !== params.expectedChallenge) {
    throw new Error("Desafio WebAuthn não confere.");
  }
  if (params.clientData.origin !== params.config.origin) {
    throw new Error("Origin WebAuthn não confere com o esperado.");
  }
  if (params.clientData.crossOrigin) {
    throw new Error("Cerimônia cross-origin não é aceita.");
  }
  if (typeof params.authDataFlags !== "number") {
    throw new Error("Authenticator data ausente.");
  }
  if ((params.authDataFlags & AUTH_DATA_FLAG_USER_PRESENT) === 0) {
    throw new Error("User presence (UP) ausente no authenticatorData.");
  }
  if ((params.authDataFlags & AUTH_DATA_FLAG_USER_VERIFIED) === 0) {
    throw new Error("User verification (UV) obrigatória ausente.");
  }
}

export function assertRpIdHash(authData: AuthenticatorData, rpId: string): void {
  const expected = sha256(Buffer.from(rpId, "utf8"));
  if (authData.rpIdHash.byteLength !== expected.byteLength) throw new Error("rpIdHash inválido.");
  let mismatch = 0;
  for (let i = 0; i < expected.byteLength; i++) mismatch |= authData.rpIdHash[i] ^ expected[i];
  if (mismatch !== 0) throw new Error("rpIdHash não confere com o RP ID esperado.");
}

export function verifyWebAuthnSignature(params: {
  keyObject: KeyObject;
  algorithm: number;
  authData: Buffer;
  clientDataJSON: Buffer;
  signature: Buffer;
}): boolean {
  const message = Buffer.concat([params.authData, sha256(params.clientDataJSON)]);
  if (params.algorithm === COSE_ALG_ES256) {
    // Assinatura WebAuthn ES256 já vem em DER (authenticator) — node:crypto aceita direto.
    return cryptoVerify("sha256", message, params.keyObject, params.signature);
  }
  return cryptoVerify("sha256", message, params.keyObject, params.signature);
}
