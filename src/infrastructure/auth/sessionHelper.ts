import type { NextApiRequest, NextApiResponse } from "next";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "../database/prismaClient";
import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";
import { UserSessionToken } from "../../domain/values/UserSessionToken";
import { UserIdentity } from "../../domain/models/UserIdentity";
import { UserEmail } from "../../domain/values/UserEmail";

export const SESSION_COOKIE_NAME = "wattflow_session";
export const PERSISTENT_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
export const SHORT_SESSION_MAX_AGE_SECONDS = 24 * 60 * 60;
export const SLIDING_REFRESH_THRESHOLD_MS = 29 * 24 * 60 * 60 * 1000;
/** Intervalo mínimo entre "touches" de Session.lastSeenAt (evita escrita a cada request). */
export const SESSION_TOUCH_INTERVAL_MS = 60 * 1000;

export type AuthTransport = "cookie" | "bearer";

export interface ExtractedSessionMeta {
  identity: UserIdentity;
  expiresAt: number;
  tokenVersion: number;
  /** Claim jti da sessão, quando emitida com registro de sessão. */
  jti: string | null;
  /** Transporte efetivo já validado pela extração (Bearer nunca faz downgrade para cookie). */
  transport: AuthTransport;
}

/**
 * Transporte validado por requisição, registrado somente após extração bem-sucedida.
 * É esse resultado (não a mera presença do header) que isenta o CSRF para Bearer.
 */
const validatedTransportByRequest = new WeakMap<object, AuthTransport>();

export function hasBearerAuthorization(request: NextApiRequest): boolean {
  const rawHeader = request.headers?.authorization;
  const headerValue = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  return typeof headerValue === "string" && /^Bearer\s+/i.test(headerValue.trim());
}

/**
 * Indica se o Bearer apresentado tem formato de token de sessão do WattFlow
 * (payload base64url com escopo `session`/`mobile_access`), sem verificar a assinatura.
 * Usado para não confundir tentativas de Bearer de cron com credencial de usuário
 * (a validação criptográfica continua integral na extração).
 */
export function hasBearerSessionToken(request: NextApiRequest): boolean {
  const rawHeader = request.headers?.authorization;
  const headerValue = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof headerValue !== "string") {
    return false;
  }
  const match = /^Bearer\s+([^\s]+)$/i.exec(headerValue.trim());
  if (!match) {
    return false;
  }
  const parts = match[1].trim().split(".");
  if (parts.length !== 2 || !parts[0]) {
    return false;
  }
  try {
    const payload: unknown = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (typeof payload !== "object" || payload === null) {
      return false;
    }
    const scope = (payload as { scope?: unknown }).scope;
    return scope === "session" || scope === "mobile_access";
  } catch {
    return false;
  }
}

function firstHeaderValue(request: NextApiRequest, name: string): string | null {
  const rawHeader = request.headers?.[name];
  const value = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  return typeof value === "string" ? value : null;
}

const MIN_AUTH_SECRET_LENGTH = 32;
const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const LOOPBACK_IPS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

export function getAuthenticationTokenService(): AuthenticationTokenService {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.trim().length < MIN_AUTH_SECRET_LENGTH) {
    throw new Error(
      `Variável de ambiente AUTH_SECRET obrigatória ausente ou com menos de ${MIN_AUTH_SECRET_LENGTH} caracteres.`
    );
  }
  return new AuthenticationTokenService(secret);
}

/**
 * Valida proteção contra CSRF em requisições mutáveis autenticadas por cookie:
 * - Exige correspondência exata entre Origin (ou Referer como fallback) e Host.
 * - Rejeita requisições cross-site sinalizadas via Sec-Fetch-Site ou sem cabeçalho de origem.
 */
export function validateCsrfOrigin(
  request: NextApiRequest,
  transport?: AuthTransport
): boolean {
  return validateCsrfOriginForMethod(request, transport);
}

function validateCsrfOriginForMethod(
  request: NextApiRequest,
  transport?: AuthTransport,
  methodOverride?: string
): boolean {
  // Bearer já validado pela extração é imune a CSRF baseado em Origin (H2/B-03).
  const effectiveTransport = transport ?? validatedTransportByRequest.get(request);
  if (effectiveTransport === "bearer") {
    return true;
  }
  const method = methodOverride ?? (request.method || "GET").toUpperCase();
  if (SAFE_HTTP_METHODS.has(method)) {
    return true;
  }

  const headers = request.headers ?? {};
  const rawSecFetchSite = headers["sec-fetch-site"];
  const secFetchSite = Array.isArray(rawSecFetchSite) ? rawSecFetchSite[0] : rawSecFetchSite;
  if (
    typeof secFetchSite === "string" &&
    secFetchSite.trim().length > 0 &&
    secFetchSite.trim().toLowerCase() !== "same-origin" &&
    secFetchSite.trim().toLowerCase() !== "none"
  ) {
    return false;
  }

  const expectedHost = resolveExpectedHost(request);
  if (!expectedHost) {
    return false;
  }

  const rawOrigin = headers.origin;
  const originHeader = Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin;
  if (typeof originHeader === "string" && originHeader.trim().length > 0) {
    const extractedOriginHost = extractHostFromUrlHeader(originHeader.trim());
    return extractedOriginHost !== null && extractedOriginHost === expectedHost;
  }

  const rawReferer = headers.referer;
  const refererHeader = Array.isArray(rawReferer) ? rawReferer[0] : rawReferer;
  if (typeof refererHeader === "string" && refererHeader.trim().length > 0) {
    const extractedRefererHost = extractHostFromUrlHeader(refererHeader.trim());
    return extractedRefererHost !== null && extractedRefererHost === expectedHost;
  }

  return false;
}

export function enforceCsrfProtection(
  request: NextApiRequest,
  response: NextApiResponse,
  transport?: AuthTransport
): boolean {
  const effectiveTransport = transport ?? validatedTransportByRequest.get(request);
  // Método seguro (GET/HEAD/OPTIONS) pula a checagem em validateCsrfOrigin, mas
  // quem chama este enforcer explicitamente (GET de CHALLENGE em passkey.ts) quer Origin válido:
  // valida como se mutável fosse, sem exigir Origin no GET puro das demais rotas.
  const isSafeMethod = SAFE_HTTP_METHODS.has((request.method || "GET").toUpperCase());
  const ok = isSafeMethod
    ? validateCsrfOriginForMethod(request, effectiveTransport, "POST")
    : validateCsrfOrigin(request, effectiveTransport);
  if (ok) {
    return true;
  }

  response.status(403).json({
    success: false,
    message: "Requisição bloqueada por proteção CSRF (Origin/Host inválido ou ausente).",
  });
  return false;
}

function resolveExpectedHost(request: NextApiRequest): string | null {
  const headers = request.headers ?? {};
  const socketIp = request.socket?.remoteAddress?.trim();
  const isTrustedProxy =
    Boolean(socketIp && LOOPBACK_IPS.has(socketIp)) || process.env.TRUST_PROXY === "true";

  if (isTrustedProxy) {
    const rawForwardedHost = headers["x-forwarded-host"];
    const forwardedHost = Array.isArray(rawForwardedHost)
      ? rawForwardedHost[0]
      : rawForwardedHost;
    if (typeof forwardedHost === "string" && forwardedHost.trim().length > 0) {
      const firstHost = forwardedHost.split(",")[0]?.trim().toLowerCase();
      if (firstHost) {
        return firstHost;
      }
    }
  }

  const rawHost = headers.host;
  const hostHeader = Array.isArray(rawHost) ? rawHost[0] : rawHost;
  if (typeof hostHeader === "string" && hostHeader.trim().length > 0) {
    return hostHeader.trim().toLowerCase();
  }

  return null;
}

function extractHostFromUrlHeader(rawUrl: string): string | null {
  if (rawUrl === "null") {
    return null;
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Extrai e valida a sessão e seus metadados (identidade, expiração e tokenVersion) a partir do cookie HTTP-Only,
 * verificando integridade HMAC, escopo "session", expiração e revogação via tokenVersion no banco.
 */
export async function extractSessionWithMetaFromRequest(
  request: NextApiRequest,
  databaseClient: PrismaClient = prisma
): Promise<ExtractedSessionMeta | null> {
  const authorizationHeader = firstHeaderValue(request, "authorization");
  const hasBearer = authorizationHeader !== null && /^Bearer\s+/i.test(authorizationHeader.trim());

  let rawToken: string;
  let transport: AuthTransport;
  if (hasBearer) {
    const bearerToken = authorizationHeader.trim().replace(/^Bearer\s+/i, "").trim();
    if (!bearerToken) {
      return null;
    }
    rawToken = bearerToken;
    transport = "bearer";
  } else {
    const cookieHeader = request.headers?.cookie;
    if (!cookieHeader) {
      return null;
    }
    const parsedCookies = parseCookiesFromHeader(cookieHeader);
    const rawCookieToken = parsedCookies[SESSION_COOKIE_NAME];
    if (!rawCookieToken) {
      return null;
    }
    rawToken = rawCookieToken;
    transport = "cookie";
  }

  const service = getAuthenticationTokenService();
  const inspectedToken =
    transport === "bearer"
      ? service.inspectBearerAccessToken(rawToken)
      : service.inspectSessionToken(new UserSessionToken(rawToken));
  if (!inspectedToken) {
    return null;
  }

  let tokenUserId = "";
  let tokenVersionFromCookie = 0;
  inspectedToken.identity.provideIdentity((userId, _email, tokenVersion) => {
    tokenUserId = userId;
    tokenVersionFromCookie = tokenVersion;
  });

  const persistedUser = await databaseClient.user.findUnique({
    where: { id: tokenUserId },
    select: {
      id: true,
      email: true,
      tokenVersion: true,
    },
  });

  if (!persistedUser) {
    return null;
  }

  const currentDbTokenVersion = persistedUser.tokenVersion ?? 0;
  if (currentDbTokenVersion !== tokenVersionFromCookie) {
    return null;
  }

  const tokenJti = inspectedToken.jti ?? null;
  const sessionState = await validateSessionRecord(databaseClient, tokenJti);
  if (!sessionState.valid) {
    return null;
  }
  if (sessionState.shouldTouch) {
    await touchSessionLastSeen(databaseClient, tokenJti);
  }

  try {
    const currentEmail = new UserEmail(persistedUser.email);
    const currentIdentity = new UserIdentity(persistedUser.id, currentEmail, currentDbTokenVersion);
    validatedTransportByRequest.set(request, transport);
    return {
      identity: currentIdentity,
      expiresAt: inspectedToken.expiresAt,
      tokenVersion: currentDbTokenVersion,
      jti: tokenJti,
      transport,
    };
  } catch {
    return null;
  }
}

interface SessionValidationState {
  valid: boolean;
  shouldTouch: boolean;
}

/**
 * Valida o registro da sessão apenas quando o token carrega `jti`.
 * Tokens legados (sem jti) continuam válidos — preserva o fluxo atual e o tokenVersion.
 * Fail-closed: se o delegate existir e a sessão estiver revogada/ausente, rejeita.
 * Sinaliza também quando `lastSeenAt` está defasado para um "touch" throttled.
 */
async function validateSessionRecord(
  databaseClient: PrismaClient,
  jti: string | null
): Promise<SessionValidationState> {
  if (jti === null) {
    return { valid: true, shouldTouch: false };
  }

  const sessionDelegate = (databaseClient as PrismaClient & {
    session?: { findUnique?: (args: unknown) => Promise<unknown> };
  }).session;
  if (typeof sessionDelegate?.findUnique !== "function") {
    return { valid: true, shouldTouch: false };
  }

  const persistedSession = (await sessionDelegate.findUnique({
    where: { jti },
    select: { revokedAt: true, expiresAt: true, lastSeenAt: true },
  })) as { revokedAt: Date | null; expiresAt: Date; lastSeenAt: Date } | null;

  if (!persistedSession) {
    return { valid: false, shouldTouch: false };
  }
  if (persistedSession.revokedAt !== null) {
    return { valid: false, shouldTouch: false };
  }

  const isValid = persistedSession.expiresAt.getTime() > Date.now();
  const lastSeenAt = persistedSession.lastSeenAt?.getTime?.() ?? 0;
  const isTouchDue = Date.now() - lastSeenAt >= SESSION_TOUCH_INTERVAL_MS;
  return { valid: isValid, shouldTouch: isValid && isTouchDue };
}

/**
 * Atualiza `Session.lastSeenAt` de forma best-effort (nunca quebra a autenticação).
 * O throttle (~1x/60s) é decidido em `validateSessionRecord`.
 */
async function touchSessionLastSeen(
  databaseClient: PrismaClient,
  jti: string | null
): Promise<void> {
  if (jti === null) {
    return;
  }

  const sessionDelegate = (databaseClient as PrismaClient & {
    session?: { update?: (args: unknown) => Promise<unknown> };
  }).session;
  if (typeof sessionDelegate?.update !== "function") {
    return;
  }

  try {
    await sessionDelegate.update({
      where: { jti },
      data: { lastSeenAt: new Date() },
    });
  } catch (touchError) {
    console.warn("[SessionRegistry] Falha ao atualizar lastSeenAt:", touchError);
  }
}

/**
 * Extrai e valida a identidade do usuário a partir do cookie de sessão HTTP-Only.
 */
export async function extractUserFromRequest(
  request: NextApiRequest,
  databaseClient: PrismaClient = prisma
): Promise<UserIdentity | null> {
  const sessionMeta = await extractSessionWithMetaFromRequest(request, databaseClient);
  if (!sessionMeta) {
    return null;
  }
  return sessionMeta.identity;
}

export function setSessionCookie(
  response: NextApiResponse,
  sessionToken: UserSessionToken,
  maxAgeSeconds = PERSISTENT_SESSION_MAX_AGE_SECONDS
): void {
  let tokenString = "";
  sessionToken.transferToken((token) => {
    tokenString = token;
  });

  const isProduction = process.env.NODE_ENV === "production";
  const secureFlag = isProduction ? "; Secure" : "";
  const expiresUtc = new Date(Date.now() + maxAgeSeconds * 1000).toUTCString();

  const cookieHeaderValue = `${SESSION_COOKIE_NAME}=${encodeURIComponent(tokenString)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}; Expires=${expiresUtc}${secureFlag}`;
  response.setHeader("Set-Cookie", cookieHeaderValue);
}

export function clearSessionCookie(response: NextApiResponse): void {
  const isProduction = process.env.NODE_ENV === "production";
  const secureFlag = isProduction ? "; Secure" : "";

  const cookieHeaderValue = `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureFlag}`;
  response.setHeader("Set-Cookie", cookieHeaderValue);
}

export function parseCookiesFromHeader(cookieHeader: string): Record<string, string> {
  const cookiesMap: Record<string, string> = {};
  if (typeof cookieHeader !== "string" || cookieHeader.length === 0) {
    return cookiesMap;
  }

  const cookieEntries = cookieHeader.split(";");

  for (const entry of cookieEntries) {
    const separatorIndex = entry.indexOf("=");
    if (separatorIndex <= 0) {
      continue;
    }
    const key = entry.slice(0, separatorIndex).trim();
    const rawValue = entry.slice(separatorIndex + 1).trim();
    try {
      cookiesMap[key] = decodeURIComponent(rawValue);
    } catch {
      // Ignora cookie com percent-encoding malformado sem lançar URIError (SEC-11)
      continue;
    }
  }

  return cookiesMap;
}

/**
 * Extrai o User-Agent normalizado (max 255 chars) para o registro da sessão.
 */
export function extractUserAgentHeader(request: NextApiRequest): string | null {
  const rawHeader = request.headers?.["user-agent"];
  const headerValue = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof headerValue !== "string") {
    return null;
  }
  const trimmed = headerValue.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 255) : null;
}
