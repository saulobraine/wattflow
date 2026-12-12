import type { NextApiRequest } from "next";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuthenticationTokenService } from "../../../domain/services/AuthenticationTokenService";
import { UserSessionToken } from "../../../domain/values/UserSessionToken";
import {
  extractSessionWithMetaFromRequest,
  validateCsrfOrigin,
  SESSION_COOKIE_NAME,
} from "../sessionHelper";
import { resetRateLimiterState } from "../../security/rateLimiter";

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";

const USER_A = { id: "usr-mobile-a", email: "a@wattflow.local", tokenVersion: 3 };
const USER_B = { id: "usr-mobile-b", email: "b@wattflow.local", tokenVersion: 1 };
const FAMILY_JTI = "family-jti-a";
const WEB_JTI_B = "web-jti-b";

function rawOf(token: UserSessionToken): string {
  let raw = "";
  token.transferToken((t) => {
    raw = t;
  });
  return raw;
}

function makeFakePrisma() {
  const users = new Map([
    [USER_A.id, USER_A],
    [USER_B.id, USER_B],
  ]);
  const sessions = new Map<string, { jti: string; revokedAt: Date | null; expiresAt: Date; lastSeenAt: Date }>();
  const active = (jti: string) =>
    sessions.set(jti, {
      jti,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 30 * 24 * 3600_000),
      lastSeenAt: new Date(Date.now() - 120_000),
    });
  active(FAMILY_JTI);
  active(WEB_JTI_B);
  return {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
    },
    session: {
      findUnique: async ({ where }: { where: { jti: string } }) => sessions.get(where.jti) ?? null,
      update: async () => ({}),
    },
  } as never;
}

function bearerReq(token: string, extra: Record<string, string> = {}): NextApiRequest {
  return {
    method: "POST",
    headers: { host: "localhost:3000", authorization: `Bearer ${token}`, ...extra },
  } as unknown as NextApiRequest;
}

function cookieReq(token: string, extra: Record<string, string> = {}): NextApiRequest {
  return {
    method: "POST",
    headers: {
      host: "localhost:3000",
      cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      ...extra,
    },
  } as unknown as NextApiRequest;
}

describe("Contrato Bearer dual — extração e CSRF (A1)", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;
  const originalEncryptionKey = process.env.ENCRYPTION_KEY;
  const service = new AuthenticationTokenService(VALID_AUTH_SECRET);
  const fakePrisma = makeFakePrisma();

  beforeEach(() => {
    resetRateLimiterState();
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
  });

  afterEach(() => {
    if (originalAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = originalAuthSecret;
    if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalEncryptionKey;
  });

  it("Bearer mobile_access válido é aceito e marca transporte bearer", async () => {
    const access = service.createMobileAccessToken({
      userId: USER_A.id,
      email: USER_A.email,
      tokenVersion: USER_A.tokenVersion,
      familyJti: FAMILY_JTI,
    });
    const meta = await extractSessionWithMetaFromRequest(bearerReq(access), fakePrisma);
    expect(meta).not.toBeNull();
    expect(meta?.transport).toBe("bearer");
    expect(meta?.jti).toBe(FAMILY_JTI);
    meta?.identity.provideIdentity((id) => expect(id).toBe(USER_A.id));
  });

  it("Bearer inválido retorna null mesmo com cookie válido (sem fallback/downgrade)", async () => {
    const cookieToken = rawOf(
      service.createSessionToken(USER_A.id, USER_A.email, 7, USER_A.tokenVersion, FAMILY_JTI)
    );
    const req = bearerReq("token-lixo-invalido", {
      cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(cookieToken)}`,
    });
    const meta = await extractSessionWithMetaFromRequest(req, fakePrisma);
    expect(meta).toBeNull();
  });

  it("escopo errado é rejeitado: mobile_refresh como Bearer de acesso => null", async () => {
    const refresh = service.createMobileRefreshToken({
      userId: USER_A.id,
      email: USER_A.email,
      tokenVersion: USER_A.tokenVersion,
      familyJti: FAMILY_JTI,
      refreshJti: "refresh-jti-1",
      rememberMe: true,
    });
    const meta = await extractSessionWithMetaFromRequest(bearerReq(refresh), fakePrisma);
    expect(meta).toBeNull();
  });

  it("token web de escopo session via Bearer também é aceito (H1)", async () => {
    const webToken = rawOf(
      service.createSessionToken(USER_A.id, USER_A.email, 7, USER_A.tokenVersion, FAMILY_JTI)
    );
    const meta = await extractSessionWithMetaFromRequest(bearerReq(webToken), fakePrisma);
    expect(meta?.transport).toBe("bearer");
  });

  it("cookie web continua funcionando com transporte cookie", async () => {
    const webToken = rawOf(
      service.createSessionToken(USER_B.id, USER_B.email, 7, USER_B.tokenVersion, WEB_JTI_B)
    );
    const meta = await extractSessionWithMetaFromRequest(cookieReq(webToken), fakePrisma);
    expect(meta?.transport).toBe("cookie");
    meta?.identity.provideIdentity((id) => expect(id).toBe(USER_B.id));
  });

  it("Bearer válido vence sobre cookie de outro usuário (sem downgrade)", async () => {
    const accessA = service.createMobileAccessToken({
      userId: USER_A.id,
      email: USER_A.email,
      tokenVersion: USER_A.tokenVersion,
      familyJti: FAMILY_JTI,
    });
    const cookieB = rawOf(
      service.createSessionToken(USER_B.id, USER_B.email, 7, USER_B.tokenVersion, WEB_JTI_B)
    );
    const req = bearerReq(accessA, {
      cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(cookieB)}`,
    });
    const meta = await extractSessionWithMetaFromRequest(req, fakePrisma);
    meta?.identity.provideIdentity((id) => expect(id).toBe(USER_A.id));
  });

  it("CSRF: Bearer validado dispensa Origin; cookie sem Origin continua barrado", async () => {
    const access = service.createMobileAccessToken({
      userId: USER_A.id,
      email: USER_A.email,
      tokenVersion: USER_A.tokenVersion,
      familyJti: FAMILY_JTI,
    });
    const bearerRequest = bearerReq(access);
    await extractSessionWithMetaFromRequest(bearerRequest, fakePrisma);
    expect(validateCsrfOrigin(bearerRequest)).toBe(true);
    expect(validateCsrfOrigin(bearerRequest, "bearer")).toBe(true);

    const cookieToken = rawOf(
      service.createSessionToken(USER_A.id, USER_A.email, 7, USER_A.tokenVersion, FAMILY_JTI)
    );
    const cookieRequest = cookieReq(cookieToken);
    await extractSessionWithMetaFromRequest(cookieRequest, fakePrisma);
    expect(validateCsrfOrigin(cookieRequest)).toBe(false);
    expect(validateCsrfOrigin(cookieRequest, "cookie")).toBe(false);
    expect(
      validateCsrfOrigin(
        cookieReq(cookieToken, { origin: "http://localhost:3000", "sec-fetch-site": "same-origin" })
      )
    ).toBe(true);
  });

  it("CSRF: presença de header Authorization inválido não isenta por si só", async () => {
    const req = bearerReq("lixo");
    await extractSessionWithMetaFromRequest(req, fakePrisma);
    expect(validateCsrfOrigin(req)).toBe(false);
  });
});
