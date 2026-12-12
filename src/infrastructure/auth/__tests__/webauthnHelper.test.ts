import { createHash, generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  assertRpIdHash,
  base64UrlDecode,
  base64UrlEncode,
  cborDecode,
  cosePublicKeyToKeyObject,
  parseAuthenticatorData,
  parseClientData,
  resolveWebAuthnConfig,
  validateWebAuthnCeremony,
  verifyWebAuthnSignature,
  AUTH_DATA_FLAG_USER_PRESENT,
  AUTH_DATA_FLAG_USER_VERIFIED,
} from "../webauthnHelper";

// --- CBOR encoding mínimo para montar fixtures ES256 reais ---
function cborHead(major: number, value: number): Buffer {
  if (value < 24) return Buffer.from([(major << 5) | value]);
  if (value < 256) return Buffer.from([(major << 5) | 24, value]);
  if (value < 65536) {
    const buf = Buffer.alloc(3);
    buf[0] = (major << 5) | 25;
    buf.writeUInt16BE(value, 1);
    return buf;
  }
  const buf = Buffer.alloc(5);
  buf[0] = (major << 5) | 26;
  buf.writeUInt32BE(value, 1);
  return buf;
}
function cborInt(value: number): Buffer {
  return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
}
function cborBytes(bytes: Buffer): Buffer {
  return Buffer.concat([cborHead(2, bytes.length), bytes]);
}
function cborText(text: string): Buffer {
  const bytes = Buffer.from(text, "utf8");
  return Buffer.concat([cborHead(3, bytes.length), bytes]);
}
function cborMap(entries: Array<[Buffer, Buffer]>): Buffer {
  return Buffer.concat([cborHead(5, entries.length), ...entries.flatMap(([k, v]) => [k, v])]);
}

function buildEs256Fixture() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const x = Buffer.from(jwk.x, "base64url");
  const y = Buffer.from(jwk.y, "base64url");
  const cose = cborMap([
    [cborInt(1), cborInt(2)], // kty EC2
    [cborInt(3), cborInt(-7)], // alg ES256
    [cborInt(-1), cborInt(1)], // crv P-256
    [cborInt(-2), cborBytes(x)],
    [cborInt(-3), cborBytes(y)],
  ]);
  return { publicKey, privateKey, cose, x, y };
}

function sha256(data: Buffer): Buffer {
  return createHash("sha256").update(data).digest();
}

function buildAuthData(rpId: string, signCount: number, credentialId?: Buffer, cose?: Buffer): Buffer {
  const flags = AUTH_DATA_FLAG_USER_PRESENT | AUTH_DATA_FLAG_USER_VERIFIED;
  if (credentialId && cose) {
    const header = Buffer.alloc(37);
    sha256(Buffer.from(rpId, "utf8")).copy(header, 0);
    header[32] = flags | 0x40;
    header.writeUInt32BE(signCount, 33);
    const aaguid = Buffer.alloc(16);
    const len = Buffer.alloc(2);
    len.writeUInt16BE(credentialId.length, 0);
    return Buffer.concat([header, aaguid, len, credentialId, cose]);
  }
  const buffer = Buffer.alloc(37);
  sha256(Buffer.from(rpId, "utf8")).copy(buffer, 0);
  buffer[32] = flags;
  buffer.writeUInt32BE(signCount, 33);
  return buffer;
}

describe("webauthnHelper", () => {
  it("resolveWebAuthnConfig devolve localhost apenas fora de produção", () => {
    const prevEnv = process.env.NODE_ENV;
    const prevRp = process.env.WEBAUTHN_RP_ID;
    const prevOrigin = process.env.WEBAUTHN_ORIGIN;
    try {
      delete process.env.WEBAUTHN_RP_ID;
      delete process.env.WEBAUTHN_ORIGIN;
      (process.env as Record<string, string | undefined>).NODE_ENV = "test";
      expect(resolveWebAuthnConfig()).toEqual({
        rpId: "localhost",
        rpName: "WattFlow",
        origin: "http://localhost:3000",
      });

      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      expect(() => resolveWebAuthnConfig()).toThrow(/WEBAUTHN_RP_ID/);

      process.env.WEBAUTHN_RP_ID = "wattflow.example.com";
      process.env.WEBAUTHN_ORIGIN = "https://wattflow.example.com";
      expect(resolveWebAuthnConfig()).toEqual({
        rpId: "wattflow.example.com",
        rpName: "WattFlow",
        origin: "https://wattflow.example.com",
      });

      process.env.WEBAUTHN_ORIGIN = "http://evil.example.com";
      expect(() => resolveWebAuthnConfig()).toThrow();
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      if (prevRp === undefined) delete process.env.WEBAUTHN_RP_ID;
      else process.env.WEBAUTHN_RP_ID = prevRp;
      if (prevOrigin === undefined) delete process.env.WEBAUTHN_ORIGIN;
      else process.env.WEBAUTHN_ORIGIN = prevOrigin;
    }
  });

  it("cborDecode lê mapa COSE ES256", () => {
    const { cose } = buildEs256Fixture();
    const decoded = cborDecode(cose);
    expect(decoded).toBeInstanceOf(Map);
    const map = decoded as Map<number, unknown>;
    expect(map.get(1)).toBe(2);
    expect(map.get(3)).toBe(-7);
    expect(map.get(-2)).toBeInstanceOf(Buffer);
  });

  it("cosePublicKeyToKeyObject monta chave ES256 verificável", () => {
    const { cose } = buildEs256Fixture();
    const { keyObject, algorithm } = cosePublicKeyToKeyObject(cose);
    expect(algorithm).toBe(-7);
    expect(keyObject.asymmetricKeyType).toBe("ec");
  });

  it("parseAuthenticatorData extrai credencial atestada", () => {
    const { cose } = buildEs256Fixture();
    const credentialId = Buffer.from("cred-id-fixture-123");
    const authData = buildAuthData("localhost", 0, credentialId, cose);
    const parsed = parseAuthenticatorData(authData);
    expect(parsed.attestedCredentialId?.equals(credentialId)).toBe(true);
    expect(parsed.credentialPublicKeyCbor?.equals(cose)).toBe(true);
    expect(parsed.signCount).toBe(0);
    expect(parsed.flags & AUTH_DATA_FLAG_USER_VERIFIED).toBeTruthy();
  });

  it("validateWebAuthnCeremony exige UV, challenge, origin e tipo", () => {
    const config = { rpId: "localhost", rpName: "WattFlow", origin: "http://localhost:3000" };
    const good = { type: "webauthn.get", challenge: "abc", origin: config.origin, crossOrigin: false };
    expect(() =>
      validateWebAuthnCeremony({
        clientData: good,
        expectedType: "webauthn.get",
        expectedChallenge: "abc",
        config,
        authDataFlags: AUTH_DATA_FLAG_USER_PRESENT | AUTH_DATA_FLAG_USER_VERIFIED,
      })
    ).not.toThrow();

    expect(() =>
      validateWebAuthnCeremony({
        clientData: good,
        expectedType: "webauthn.get",
        expectedChallenge: "abc",
        config,
        authDataFlags: AUTH_DATA_FLAG_USER_PRESENT,
      })
    ).toThrow(/User verification/);

    expect(() =>
      validateWebAuthnCeremony({
        clientData: { ...good, challenge: "outro" },
        expectedType: "webauthn.get",
        expectedChallenge: "abc",
        config,
        authDataFlags: AUTH_DATA_FLAG_USER_PRESENT | AUTH_DATA_FLAG_USER_VERIFIED,
      })
    ).toThrow(/Desafio/);
  });

  it("assertRpIdHash rejeita RP divergente", () => {
    const authData = parseAuthenticatorData(buildAuthData("localhost", 1));
    expect(() => assertRpIdHash(authData, "localhost")).not.toThrow();
    expect(() => assertRpIdHash(authData, "wattflow.example.com")).toThrow(/rpIdHash/);
  });

  it("assinatura ES256 válida verifica; adulterada falha", () => {
    const { cose, privateKey } = buildEs256Fixture();
    const { keyObject, algorithm } = cosePublicKeyToKeyObject(cose);
    const authData = buildAuthData("localhost", 7);
    const clientDataJSON = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge: "xyz",
        origin: "http://localhost:3000",
        crossOrigin: false,
      })
    );
    const parsed = parseClientData(clientDataJSON);
    expect(parsed.type).toBe("webauthn.get");

    const message = Buffer.concat([authData, sha256(clientDataJSON)]);
    const signature = cryptoSign("sha256", message, privateKey);
    expect(
      verifyWebAuthnSignature({ keyObject, algorithm, authData, clientDataJSON, signature })
    ).toBe(true);

    const forged = Buffer.from(signature);
    forged[0] ^= 0xff;
    expect(
      verifyWebAuthnSignature({ keyObject, algorithm, authData, clientDataJSON, signature: forged })
    ).toBe(false);
  });

  it("cborDecode rejeita profundidade > 10, coleção/cabeçalho sem teto e bytes > 16KB", () => {
    function wrapDepth(depth: number): Buffer {
      let buf = cborInt(1);
      for (let i = 0; i < depth; i++) buf = Buffer.concat([Buffer.from([0x81]), buf]); // array(1)
      return buf;
    }
    expect(() => cborDecode(wrapDepth(11))).toThrow(/profundidade/);
    expect(cborDecode(wrapDepth(5))).toEqual(expect.anything());

    // array com argumento gigante mas buffer curto: rejeita por teto/buffer, sem loop até OOM
    const hugeArray = Buffer.concat([cborHead(4, 1_000_001), Buffer.from([0x00])]);
    expect(() => cborDecode(hugeArray)).toThrow(/coleção|excede/);

    const hugeMap = Buffer.concat([cborHead(5, 1_000_001), Buffer.from([0x00, 0x00])]);
    expect(() => cborDecode(hugeMap)).toThrow(/coleção|excede/);

    // byte string declarada > 16KB: teto por major type mesmo antes de ler o payload
    const hugeBytes = cborHead(2, 20_000);
    expect(() => cborDecode(hugeBytes)).toThrow(/comprimento/);
  });

  it("base64UrlDecode aceita base64 padrão e rejeita lixo", () => {
    const raw = Buffer.from([0xfb, 0xff, 0xfe]);
    const standard = raw.toString("base64");
    expect(base64UrlDecode(standard).equals(raw)).toBe(true);
    expect(base64UrlDecode(base64UrlEncode(raw)).equals(raw)).toBe(true);
    expect(() => base64UrlDecode("não é base64!!")).toThrow();
  });
});
