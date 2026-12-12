import type { NextApiRequest, NextApiResponse } from "next";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getEncryptionKey } from "../security/encryptionHelper";

/**
 * Desafio WebAuthn stateless: cookie HttpOnly assinado (HMAC-SHA256 com a
 * ENCRYPTION_KEY), uso único lógico via Max-Age curto (5 min) + limpeza no
 * consumo. Carrega purpose ("register" | "authenticate"), userId e, no login,
 * o estado 2FA pendente (challengeToken) para encadear passkey -> 2FA.
 * ponytail: cookie assinado em vez de tabela de desafios — sem migration;
 * upgrade: persistir nonce com consumo atômico se replay entre requisições
 * paralelas virar requisito.
 */

export type WebAuthnChallengePurpose = "register" | "authenticate";

export interface WebAuthnChallengePayload {
  purpose: WebAuthnChallengePurpose;
  userId: string | null;
  challenge: string;
  twoFactorChallengeToken?: string | null;
  exp: number;
}

export const WEBAUTHN_CHALLENGE_COOKIE_NAME = "wattflow_webauthn_challenge";
export const WEBAUTHN_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const WEBAUTHN_CHALLENGE_MAX_AGE_SECONDS = WEBAUTHN_CHALLENGE_TTL_MS / 1000;

function signChallengePayload(payloadB64: string): string {
  return createHmac("sha256", getEncryptionKey()).update(payloadB64).digest("base64url");
}

function encodeChallenge(payload: WebAuthnChallengePayload): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${payloadB64}.${signChallengePayload(payloadB64)}`;
}

export function setWebAuthnChallengeCookie(
  response: NextApiResponse,
  payload: WebAuthnChallengePayload
): void {
  const isProduction = process.env.NODE_ENV === "production";
  const secureFlag = isProduction ? "; Secure" : "";
  const value = encodeChallenge(payload);
  response.setHeader(
    "Set-Cookie",
    `${WEBAUTHN_CHALLENGE_COOKIE_NAME}=${encodeURIComponent(value)}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=${WEBAUTHN_CHALLENGE_MAX_AGE_SECONDS}${secureFlag}`
  );
}

export function clearWebAuthnChallengeCookie(response: NextApiResponse): void {
  const isProduction = process.env.NODE_ENV === "production";
  const secureFlag = isProduction ? "; Secure" : "";
  response.setHeader(
    "Set-Cookie",
    `${WEBAUTHN_CHALLENGE_COOKIE_NAME}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureFlag}`
  );
}

export function readWebAuthnChallengeCookie(request: NextApiRequest): WebAuthnChallengePayload | null {
  const cookieHeader = request.headers?.cookie;
  if (!cookieHeader) return null;

  let rawValue: string | null = null;
  for (const entry of cookieHeader.split(";")) {
    const [name, ...rest] = entry.split("=");
    if (name?.trim() === WEBAUTHN_CHALLENGE_COOKIE_NAME) {
      rawValue = rest.join("=").trim();
      break;
    }
  }
  if (!rawValue) return null;

  let decodedValue: string;
  try {
    decodedValue = decodeURIComponent(rawValue);
  } catch {
    return null;
  }

  const [payloadB64, signatureB64, ...extra] = decodedValue.split(".");
  if (!payloadB64 || !signatureB64 || extra.length > 0) return null;

  const expectedSignature = signChallengePayload(payloadB64);
  const candidate = Buffer.from(signatureB64, "utf8");
  const expected = Buffer.from(expectedSignature, "utf8");
  if (candidate.byteLength !== expected.byteLength || !timingSafeEqual(candidate, expected)) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    const purpose = record.purpose;
    if (purpose !== "register" && purpose !== "authenticate") return null;
    if (typeof record.challenge !== "string" || record.challenge.length === 0) return null;
    if (typeof record.exp !== "number" || !Number.isFinite(record.exp)) return null;
    if (record.exp <= Date.now()) return null;
    const userId =
      typeof record.userId === "string" && record.userId.length > 0 ? record.userId : null;
    const twoFactorChallengeToken =
      typeof record.twoFactorChallengeToken === "string" && record.twoFactorChallengeToken.length > 0
        ? record.twoFactorChallengeToken
        : null;
    return { purpose, userId, challenge: record.challenge, twoFactorChallengeToken, exp: record.exp };
  } catch {
    return null;
  }
}

export function consumeWebAuthnChallenge(
  request: NextApiRequest,
  response: NextApiResponse,
  expectedPurpose: WebAuthnChallengePurpose
): WebAuthnChallengePayload | null {
  const payload = readWebAuthnChallengeCookie(request);
  clearWebAuthnChallengeCookie(response);
  if (!payload || payload.purpose !== expectedPurpose) return null;
  return payload;
}
