import { randomBytes, scryptSync } from "node:crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakeDb = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const users = new Map<string, Row>();
  const sessions = new Map<string, Row>();
  const families = new Map<string, Row>();
  let seq = 0;
  const flags = { delayFamilyUpdateMs: 0, failNextFamilyPush: false };

  function sameValue(a: unknown, b: unknown): boolean {
    if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
    return a === b;
  }
  function matchWhere(row: Row, where: Row): boolean {
    for (const [key, cond] of Object.entries(where)) {
      if (key === "OR" && Array.isArray(cond)) {
        if (!cond.some((c) => matchWhere(row, c as Row))) return false;
        continue;
      }
      if (cond && typeof cond === "object" && !(cond instanceof Date)) {
        const c = cond as Row;
        if ("has" in c) {
          const arr = (row[key] as unknown[]) ?? [];
          if (!arr.includes(c.has as never)) return false;
          continue;
        }
        if ("not" in c) {
          if (sameValue(row[key], c.not)) return false;
          continue;
        }
        if ("lt" in c) {
          if (!((row[key] as number) < (c.lt as number))) return false;
          continue;
        }
        if ("gt" in c) {
          if (!((row[key] as number) > (c.gt as number))) return false;
          continue;
        }
        return false;
      }
      if (!sameValue(row[key], cond)) return false;
    }
    return true;
  }
  function applyData(row: Row, data: Row): Row {
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)) {
        const v = value as Row;
        if ("push" in v) {
          const arr = (row[key] as unknown[]) ?? [];
          arr.push(v.push);
          row[key] = arr;
          continue;
        }
        if ("increment" in v) {
          row[key] = ((row[key] as number) ?? 0) + (v.increment as number);
          continue;
        }
      }
      row[key] = value;
    }
    return row;
  }
  function findIn(map: Map<string, Row>, where: Row): Row | null {
    for (const row of map.values()) if (matchWhere(row, where)) return { ...row };
    return null;
  }

  const prisma = {
    user: {
      findUnique: async ({ where }: { where: Row }) => {
        if (where.id) return users.get(where.id as string) ?? null;
        for (const u of users.values()) if (u.email === where.email) return u;
        return null;
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = users.get(where.id as string);
        if (!row) throw new Error("user not found");
        return applyData(row, data);
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        let count = 0;
        for (const row of users.values())
          if (matchWhere(row, where)) {
            applyData(row, data);
            count++;
          }
        return { count };
      },
    },
    session: {
      create: async ({ data }: { data: Row }) => {
        const row: Row = {
          ...data,
          id: `sess-${++seq}`,
          userAgent: (data.userAgent as string) ?? null,
          ip: (data.ip as string) ?? null,
          revokedAt: null,
          lastSeenAt: new Date(),
          createdAt: new Date(),
        };
        sessions.set(row.jti as string, row);
        return row;
      },
      findUnique: async ({ where }: { where: Row }) => {
        if (where.jti) return sessions.get(where.jti as string) ?? null;
        return findIn(sessions, where);
      },
      findFirst: async ({ where }: { where: Row }) => findLive(sessions, where),
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = where.jti
          ? sessions.get(where.jti as string)
          : findIn(sessions, where);
        if (!row) throw new Error("session not found");
        return applyData(row, data);
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        let count = 0;
        for (const row of sessions.values())
          if (matchWhere(row, where)) {
            applyData(row, data);
            count++;
          }
        return { count };
      },
    },
    mobileSessionFamily: {
      create: async ({ data }: { data: Row }) => {
        const row = {
          ...data,
          id: `fam-${++seq}`,
          predecessorRefreshHash: null,
          predecessorGraceUntil: null,
          predecessorUsedAt: null,
          consumedRefreshHashes: [] as string[],
          revokedAt: null,
          lastRotatedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        families.set(row.id as string, row);
        return row;
      },
      findFirst: async ({ where }: { where: Row }) => findLive(families, where),
      findUnique: async ({ where }: { where: Row }) => findLive(families, where),
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const pushValue = (data.consumedRefreshHashes as { push?: unknown } | undefined)?.push;
        if (pushValue !== undefined && flags.failNextFamilyPush) {
          flags.failNextFamilyPush = false;
          throw new Error("push de hash consumido falhou (simulado)");
        }
        const row = findLive(families, where);
        if (!row) throw new Error("family not found");
        const stored = families.get(row.id as string)!;
        applyData(stored, data);
        stored.updatedAt = new Date();
        return stored;
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        if (flags.delayFamilyUpdateMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, flags.delayFamilyUpdateMs));
        }
        let count = 0;
        for (const row of families.values()) {
          if (matchWhere(row, where)) {
            applyData(row, data);
            row.updatedAt = new Date();
            count++;
          }
        }
        return { count };
      },
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
  };

  function findLive(map: Map<string, Row>, where: Row): Row | null {
    for (const row of map.values()) if (matchWhere(row, where)) return { ...row };
    return null;
  }

  return {
    prisma,
    store: {
      users,
      sessions,
      families,
      flags,
      reset() {
        users.clear();
        sessions.clear();
        families.clear();
        seq = 0;
        flags.delayFamilyUpdateMs = 0;
        flags.failNextFamilyPush = false;
      },
    },
  };
});

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: fakeDb.prisma,
}));

import handleLogin from "../../pages/api/auth/login";
import handleLoginTwoFactor from "../../pages/api/auth/login-2fa";
import handleRefresh from "../../pages/api/auth/refresh";
import handleLogoutDevice from "../../pages/api/auth/logout-device";
import handleMe from "../../pages/api/auth/me";
import handleTwoFactor from "../../pages/api/auth/2fa";
import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";
import { encryptSecret } from "../../infrastructure/security/encryptionHelper";
import { generateBase32Secret, generateTotpCode } from "../../infrastructure/auth/totpHelper";
import { resetRateLimiterState } from "../../infrastructure/security/rateLimiter";
import { SESSION_COOKIE_NAME } from "../../infrastructure/auth/sessionHelper";
import { revokeSessionById } from "../../infrastructure/auth/sessionRegistry";
import {
  hashMobileRefreshToken,
  rotateMobileFamily,
} from "../../infrastructure/auth/mobileSessionHelper";

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";
const USER_ID = "usr-refresh-1";
const EMAIL = "refresh@wattflow.local";
const DAY_MS = 24 * 60 * 60 * 1000;

type MobileSessionBody = {
  accessToken: string;
  accessExpiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
  tokenType: string;
};

function hashPasswordForTest(rawPassword: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(rawPassword, salt, 64).toString("hex")}`;
}

function createMockApiResponse() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, unknown>,
    status: vi.fn(function (this: typeof res, code: number) {
      this.statusCode = code;
      return this;
    }),
    json: vi.fn(function (this: typeof res, payload: unknown) {
      this.body = payload;
      return this;
    }),
    setHeader: vi.fn(function (this: typeof res, key: string, val: unknown) {
      this.headers[key] = val;
      return this;
    }),
  };
  return res as unknown as NextApiResponse & {
    statusCode: number;
    body: Record<string, any>;
    headers: Record<string, unknown>;
  };
}

function buildReq(
  method: string,
  body: unknown,
  headers: Record<string, string> = {}
): NextApiRequest {
  return {
    method,
    headers: { host: "localhost:3000", ...headers },
    body,
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as NextApiRequest;
}

function seedUser(overrides: Record<string, unknown> = {}) {
  fakeDb.store.users.set(USER_ID, {
    id: USER_ID,
    email: EMAIL,
    passwordHash: hashPasswordForTest("Senha-Correta-123!"),
    fullName: "Refresh User",
    tokenVersion: 0,
    twoFactorEnabled: false,
    twoFactorSecret: null,
    lastTotpCounter: null,
    ...overrides,
  });
}

async function loginAndGetPair(rememberMe = true): Promise<MobileSessionBody> {
  const res = createMockApiResponse();
  await handleLogin(
    buildReq("POST", { email: EMAIL, password: "Senha-Correta-123!", rememberMe }),
    res
  );
  expect(res.statusCode).toBe(200);
  expect(String(res.headers["Set-Cookie"] ?? "")).toContain(`${SESSION_COOKIE_NAME}=`);
  const pair = (res.body as { mobileSession?: MobileSessionBody }).mobileSession;
  expect(pair).toBeDefined();
  return pair as MobileSessionBody;
}

async function callRefresh(refreshToken: string) {
  const res = createMockApiResponse();
  await handleRefresh(buildReq("POST", { refreshToken }), res);
  return res;
}

function onlyFamily() {
  const families = [...fakeDb.store.families.values()];
  expect(families).toHaveLength(1);
  return families[0] as Record<string, any>;
}

describe("Contrato mobile — login/refresh/logout-device (A1)", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;
  const originalEncryptionKey = process.env.ENCRYPTION_KEY;

  beforeEach(() => {
    fakeDb.store.reset();
    resetRateLimiterState();
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
    seedUser();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = originalAuthSecret;
    if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalEncryptionKey;
  });

  it("login emite par mobile aditivo (access curto + refresh 30d) sem quebrar cookie web", async () => {
    const before = Date.now();
    const pair = await loginAndGetPair(true);
    expect(pair.tokenType).toBe("Bearer");
    expect(pair.accessToken).not.toBe(pair.refreshToken);
    const accessExp = new Date(pair.accessExpiresAt).getTime();
    expect(accessExp).toBeGreaterThan(before + 10 * 60_000);
    expect(accessExp).toBeLessThan(before + 30 * 60_000);
    const refreshExp = new Date(pair.refreshExpiresAt).getTime();
    expect(refreshExp).toBeGreaterThan(Date.now() + 29 * DAY_MS);
    expect(refreshExp).toBeLessThan(Date.now() + 31 * DAY_MS);
    expect(onlyFamily().revokedAt).toBeNull();
  });

  it("refresh rotaciona: novo par, anterior vira predecessor com tolerância de uma vez", async () => {
    const pair1 = await loginAndGetPair(true);
    const res2 = await callRefresh(pair1.refreshToken);
    expect(res2.statusCode).toBe(200);
    const pair2 = res2.body.mobileSession as MobileSessionBody;
    expect(pair2.refreshToken).not.toBe(pair1.refreshToken);

    // Reapresentar o predecessor dentro da graça devolve o sucessor corrente, sem revogar.
    const resGrace = await callRefresh(pair1.refreshToken);
    expect(resGrace.statusCode).toBe(200);
    expect((resGrace.body.mobileSession as MobileSessionBody).refreshToken).toBe(pair2.refreshToken);
    expect(onlyFamily().revokedAt).toBeNull();

    // Segunda reapresentação do predecessor = reuse detection: revoga a família.
    const resReuse = await callRefresh(pair1.refreshToken);
    expect(resReuse.statusCode).toBe(401);
    expect(onlyFamily().revokedAt).not.toBeNull();
    const resAfter = await callRefresh(pair2.refreshToken);
    expect(resAfter.statusCode).toBe(401);
  });

  it("reuse de ancestral (não é o predecessor) revoga a família", async () => {
    const pair1 = await loginAndGetPair(true);
    const res2 = await callRefresh(pair1.refreshToken);
    const pair2 = res2.body.mobileSession as MobileSessionBody;
    const res3 = await callRefresh(pair2.refreshToken);
    expect(res3.statusCode).toBe(200);
    const pair3 = res3.body.mobileSession as MobileSessionBody;

    const resAncestor = await callRefresh(pair1.refreshToken);
    expect(resAncestor.statusCode).toBe(401);
    expect(onlyFamily().revokedAt).not.toBeNull();
    const resCurrent = await callRefresh(pair3.refreshToken);
    expect(resCurrent.statusCode).toBe(401);
  });

  it("escopo trocado no refresh (access como refresh) é rejeitado com 401", async () => {
    const pair = await loginAndGetPair(true);
    const res = await callRefresh(pair.accessToken);
    expect(res.statusCode).toBe(401);
    expect(onlyFamily().revokedAt).toBeNull();
  });

  it("logout-device revoga só a família atual; outro aparelho segue válido", async () => {
    const pair1 = await loginAndGetPair(true);
    const pair2 = await loginAndGetPair(true);
    const res = createMockApiResponse();
    await handleLogoutDevice(
      buildReq("POST", {}, { authorization: `Bearer ${pair1.accessToken}` }),
      res
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ success: true, scope: "current_session" });
    const families = [...fakeDb.store.families.values()];
    expect(families).toHaveLength(2);
    expect(families.filter((f) => f.revokedAt !== null)).toHaveLength(1);
    expect((await callRefresh(pair1.refreshToken)).statusCode).toBe(401);
    expect((await callRefresh(pair2.refreshToken)).statusCode).toBe(200);
  });

  it("logout-device via cookie sem Origin continua barrado por CSRF (403)", async () => {
    const resLogin = createMockApiResponse();
    await handleLogin(
      buildReq("POST", { email: EMAIL, password: "Senha-Correta-123!", rememberMe: true }),
      resLogin
    );
    const setCookie = String(resLogin.headers["Set-Cookie"] ?? "");
    const cookieToken = decodeURIComponent(setCookie.split(";")[0].split("=").slice(1).join("="));
    const res = createMockApiResponse();
    await handleLogoutDevice(
      buildReq("POST", {}, { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(cookieToken)}` }),
      res
    );
    expect(res.statusCode).toBe(403);
    for (const session of fakeDb.store.sessions.values()) {
      expect(session.revokedAt).toBeNull();
    }
  });

  it("logout-device com sessão legada sem jti retorna 501 explícito", async () => {
    const service = new AuthenticationTokenService(VALID_AUTH_SECRET);
    const legacy = service.createSessionToken(USER_ID, EMAIL, 7, 0);
    let raw = "";
    legacy.transferToken((t) => {
      raw = t;
    });
    const res = createMockApiResponse();
    await handleLogoutDevice(
      buildReq("POST", {}, {
        cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(raw)}`,
        origin: "http://localhost:3000",
        "sec-fetch-site": "same-origin",
      }),
      res
    );
    expect(res.statusCode).toBe(501);
  });

  it("login-2fa emite par mobile com rememberMe do corpo (1 dia quando false)", async () => {
    const secret = generateBase32Secret(20);
    seedUser({ twoFactorEnabled: true, twoFactorSecret: encryptSecret(secret) });
    const service = new AuthenticationTokenService(VALID_AUTH_SECRET);
    const challengeToken = service.createTwoFactorChallengeToken(USER_ID, EMAIL, 5 * 60_000, 0);
    const res = createMockApiResponse();
    await handleLoginTwoFactor(
      buildReq("POST", { challengeToken, token: generateTotpCode(secret), rememberMe: false }),
      res
    );
    expect(res.statusCode).toBe(200);
    const pair = res.body.mobileSession as MobileSessionBody;
    expect(pair).toBeDefined();
    const refreshExp = new Date(pair.refreshExpiresAt).getTime();
    expect(refreshExp).toBeGreaterThan(Date.now() + 12 * 3600_000);
    expect(refreshExp).toBeLessThan(Date.now() + 36 * 3600_000);
  });

  it("GET /me: Bearer expirado => 401; sem credencial => 200 não-autenticado preservado", async () => {
    const pair = await loginAndGetPair(true);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 21 * 60_000);

    const resExpired = createMockApiResponse();
    await handleMe(
      buildReq("GET", {}, { authorization: `Bearer ${pair.accessToken}` }),
      resExpired
    );
    expect(resExpired.statusCode).toBe(401);
    expect(resExpired.body.isAuthenticated).toBe(false);

    const resAnon = createMockApiResponse();
    await handleMe(buildReq("GET", {}), resAnon);
    expect(resAnon.statusCode).toBe(200);
    expect(resAnon.body.isAuthenticated).toBe(false);
  });

  it("refresh respeita o teto por família (30/15min => 429)", async () => {
    let pair = await loginAndGetPair(true);
    for (let i = 0; i < 30; i++) {
      const res = await callRefresh(pair.refreshToken);
      expect(res.statusCode).toBe(200);
      pair = res.body.mobileSession as MobileSessionBody;
    }
    const limited = await callRefresh(pair.refreshToken);
    expect(limited.statusCode).toBe(429);
  });

  it("R1-01: revogar pela lista de sessões mata a família e o refresh", async () => {
    const pair = await loginAndGetPair(true);
    const family = onlyFamily();
    const sessionRow = [...fakeDb.store.sessions.values()].find(
      (s) => s.jti === family.sessionJti
    );
    expect(sessionRow).toBeDefined();

    const outcome = await revokeSessionById(
      fakeDb.prisma as never,
      USER_ID,
      sessionRow!.id as string,
      "jti-de-outra-sessao-atual"
    );
    expect(outcome).toBe("revoked");
    expect(onlyFamily().revokedAt).not.toBeNull();

    const res = await callRefresh(pair.refreshToken);
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe("invalid_refresh_token");
  });

  it("R1-01: sessão da família ausente ou expirada barra o refresh sem rotacionar", async () => {
    const pair = await loginAndGetPair(true);
    const family = onlyFamily();
    const hashBefore = family.currentRefreshHash as string;
    fakeDb.store.sessions.delete(family.sessionJti as string);

    const resMissing = await callRefresh(pair.refreshToken);
    expect(resMissing.statusCode).toBe(401);
    expect(resMissing.body.error).toBe("invalid_refresh_token");
    expect(onlyFamily().currentRefreshHash).toBe(hashBefore);
    expect(onlyFamily().predecessorRefreshHash).toBeNull();

    fakeDb.store.reset();
    resetRateLimiterState();
    seedUser();
    const pair2 = await loginAndGetPair(true);
    const family2 = onlyFamily();
    const sessionRow2 = [...fakeDb.store.sessions.values()].find(
      (s) => s.jti === family2.sessionJti
    );
    sessionRow2!.expiresAt = new Date(0);

    const resExpired = await callRefresh(pair2.refreshToken);
    expect(resExpired.statusCode).toBe(401);
    expect(resExpired.body.error).toBe("invalid_refresh_token");
    expect(onlyFamily().predecessorRefreshHash).toBeNull();
  });

  it("R1-02: falha ao gravar hash consumido propaga 500 sem emitir token novo", async () => {
    const pair = await loginAndGetPair(true);
    fakeDb.store.flags.failNextFamilyPush = true;

    const res = await callRefresh(pair.refreshToken);

    expect(res.statusCode).toBe(500);
    expect(res.body.mobileSession).toBeUndefined();
  });

  it("N4: rotação dupla em voo com updateMany adiado tem um único vencedor", async () => {
    const pair = await loginAndGetPair(true);
    const family = onlyFamily();
    const presentedHash = hashMobileRefreshToken(pair.refreshToken);
    const user = { id: USER_ID, email: EMAIL, tokenVersion: 0 };

    fakeDb.store.flags.delayFamilyUpdateMs = 60;
    const results = await Promise.all([
      rotateMobileFamily(fakeDb.prisma as never, family as never, presentedHash, user),
      rotateMobileFamily(fakeDb.prisma as never, family as never, presentedHash, user),
    ]);

    const winners = results.filter((r) => r !== null);
    expect(winners).toHaveLength(1);
    expect(results.filter((r) => r === null)).toHaveLength(1);
    // O consumido foi gravado uma única vez, dentro da transação vencedora.
    expect(onlyFamily().consumedRefreshHashes).toEqual([presentedHash]);
  });

  it("F3G/D1-H1: ativar 2FA via cookie web nao derruba a familia mobile existente", async () => {
    const totpSecret = generateBase32Secret(20);
    fakeDb.store.reset();
    resetRateLimiterState();
    seedUser({ pendingTwoFactorSecret: encryptSecret(totpSecret), lastTotpCounter: null });

    const loginRes = createMockApiResponse();
    await handleLogin(
      buildReq("POST", { email: EMAIL, password: "Senha-Correta-123!", rememberMe: true }),
      loginRes
    );
    expect(loginRes.statusCode).toBe(200);
    const pair = loginRes.body.mobileSession as MobileSessionBody;
    const cookie = String(loginRes.headers["Set-Cookie"] ?? "").split(";")[0];
    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=`);

    const enableRes = createMockApiResponse();
    await handleTwoFactor(
      buildReq(
        "POST",
        {
          action: "VERIFY_AND_ENABLE",
          token: generateTotpCode(totpSecret),
          currentPassword: "Senha-Correta-123!",
        },
        { cookie, origin: "http://localhost:3000" }
      ),
      enableRes
    );
    expect(enableRes.statusCode).toBe(200);
    expect(enableRes.body.data?.twoFactorEnabled).toBe(true);
    // Causa raiz: ativar 2FA nao pode avancar o epoch global do usuario.
    expect(fakeDb.store.users.get(USER_ID)?.tokenVersion).toBe(0);

    const refreshed = await callRefresh(pair.refreshToken);
    expect(refreshed.statusCode).toBe(200);
    const pair2 = refreshed.body.mobileSession as MobileSessionBody;

    const logoutRes = createMockApiResponse();
    await handleLogoutDevice(
      buildReq("POST", {}, { authorization: `Bearer ${pair2.accessToken}` }),
      logoutRes
    );
    expect(logoutRes.statusCode).toBe(200);
    expect(onlyFamily().revokedAt).not.toBeNull();
  });

  it("F3G/D1-H1: desativar 2FA via cookie web nao derruba a familia mobile existente", async () => {
    const { pair, cookie } = await (async () => {
      const loginRes = createMockApiResponse();
      await handleLogin(
        buildReq("POST", { email: EMAIL, password: "Senha-Correta-123!", rememberMe: true }),
        loginRes
      );
      expect(loginRes.statusCode).toBe(200);
      return {
        pair: loginRes.body.mobileSession as MobileSessionBody,
        cookie: String(loginRes.headers["Set-Cookie"] ?? "").split(";")[0],
      };
    })();

    const disableRes = createMockApiResponse();
    await handleTwoFactor(
      buildReq(
        "POST",
        { action: "DISABLE", currentPassword: "Senha-Correta-123!" },
        { cookie, origin: "http://localhost:3000" }
      ),
      disableRes
    );
    expect(disableRes.statusCode).toBe(200);
    expect(fakeDb.store.users.get(USER_ID)?.tokenVersion).toBe(0);
    expect(onlyFamily().revokedAt).toBeNull();

    const refreshed = await callRefresh(pair.refreshToken);
    expect(refreshed.statusCode).toBe(200);
  });
});

