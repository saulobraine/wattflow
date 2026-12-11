/**
 * F9A/M7 Fase 0 — contrato de POST/DELETE /api/mobile/devices/push-token:
 * posse B-10 (userId derivado da sessao, nunca do corpo), upsert por
 * tokenHash com transferencia de posse, teto de 10/usuario, rate-limits
 * 10/h por usuario e 30/h por IP, e DELETE logico indistinguivel (404).
 * A corrida real (transferencia simultanea + teto concorrente) esta no
 * gated pushTokenRace.it.test.ts (Postgres descartavel).
 */
import { createHash } from "node:crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";

const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";

const fakeDb = vi.hoisted(() => {
  type Row = Record<string, any>;
  const devices: Row[] = [];
  let seq = 0;
  const auth = { userId: null as string | null };

  function matchesWhere(row: Row, where: Row): boolean {
    if (where.userId !== undefined && row.userId !== where.userId) return false;
    if (where.tokenHash !== undefined && row.tokenHash !== where.tokenHash) return false;
    if (where.revokedAt === null && row.revokedAt !== null) return false;
    if (where.revokedAt === undefined && "revokedAt" in where) return false;
    return true;
  }

  const mobileDevice = {
    findUnique: vi.fn(async ({ where }: { where: Row }) =>
      devices.find((d) => matchesWhere(d, where)) ?? null
    ),
    findMany: vi.fn(async ({ where }: { where?: Row }) =>
      devices.filter((d) => matchesWhere(d, where ?? {}))
    ),
    count: vi.fn(async ({ where }: { where: Row }) =>
      devices.filter((d) => matchesWhere(d, where)).length
    ),
    create: vi.fn(async ({ data }: { data: Row }) => {
      if (devices.some((d) => d.tokenHash === data.tokenHash)) {
        const err = new Error("Unique constraint failed on tokenHash") as Error & { code?: string };
        err.code = "P2002";
        throw err;
      }
      seq++;
      const row = {
        id: `md-${seq}`,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastSeenAt: new Date(),
        revokedAt: null,
        ...data,
      };
      devices.push(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
      const row = devices.find((d) => matchesWhere(d, where));
      if (!row) throw new Error("Registro nao encontrado para update");
      Object.assign(row, data);
      row.updatedAt = new Date();
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
      let count = 0;
      for (const row of devices) {
        if (matchesWhere(row, where)) {
          Object.assign(row, data);
          count++;
        }
      }
      return { count };
    }),
  };

  const txClient = { mobileDevice, $queryRaw: vi.fn(async () => []) };
  const prisma = {
    mobileDevice,
    $transaction: vi.fn(async (cb: (tx: typeof txClient) => Promise<unknown>) => cb(txClient)),
    $queryRaw: vi.fn(async () => []),
  };

  return {
    prisma,
    auth,
    store: {
      devices,
      reset() {
        devices.length = 0;
        seq = 0;
        auth.userId = null;
      },
      setUser(id: string | null) {
        auth.userId = id;
      },
      seed(userId: string, token: string, opts?: { revoked?: boolean }): Row {
        const tokenHash = createHash("sha256").update(token).digest("hex");
        seq++;
        const row = {
          id: `md-${seq}`,
          userId,
          deviceId: `dev-${seq}`,
          tokenHash,
          tokenEncrypted: "enc:v1:seed",
          platform: "android",
          appVersion: "1.0.0",
          lastSeenAt: new Date(),
          revokedAt: opts?.revoked ? new Date() : null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        devices.push(row);
        return row;
      },
    },
  };
});

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: fakeDb.prisma,
}));

vi.mock("../../infrastructure/auth/sessionHelper", () => ({
  extractSessionWithMetaFromRequest: vi.fn(async () =>
    fakeDb.auth.userId === null
      ? null
      : {
          identity: {
            provideIdentity: (fn: (id: string) => void) => fn(fakeDb.auth.userId as string),
          },
          transport: "bearer",
          jti: "jti-push-1",
        }
  ),
  enforceCsrfProtection: vi.fn(() => true),
}));

import handlePushToken from "../../pages/api/mobile/devices/push-token";
import { resetRateLimiterState } from "../../infrastructure/security/rateLimiter";

const USER_A = "usr-push-a";
const USER_B = "usr-push-b";

function createMockResponse() {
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
      this.headers[key.toLowerCase()] = val;
      return this;
    }),
  };
  return res as unknown as NextApiResponse & typeof res;
}

function buildReq(method: string, body?: unknown): NextApiRequest {
  return {
    method,
    headers: { host: "localhost:3000" },
    query: {},
    body: body ?? {},
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as NextApiRequest;
}

function sha256(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function validBody(token = "fcm-token-aaa"): Record<string, unknown> {
  return { token, deviceId: "install-1", platform: "android", appVersion: "2.4.0" };
}

describe("F9A — POST/DELETE /api/mobile/devices/push-token", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fakeDb.store.reset();
    resetRateLimiterState();
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
  });

  it("POST sem sessao -> 401 e nunca faz upsert anonimo", async () => {
    fakeDb.store.setUser(null);
    const res = createMockResponse();
    await handlePushToken(buildReq("POST", validBody()), res);

    expect(res.statusCode).toBe(401);
    expect(fakeDb.store.devices).toHaveLength(0);
  });

  it("POST com userId no corpo -> 400 tipado (B-10), sem persistir", async () => {
    fakeDb.store.setUser(USER_A);
    const res = createMockResponse();
    await handlePushToken(buildReq("POST", { ...validBody(), userId: USER_B }), res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({ success: false, error: "user_id_not_allowed" });
    expect(fakeDb.store.devices).toHaveLength(0);
  });

  it("POST valido -> 200, persiste hash SHA-256 + token cifrado (nunca em claro)", async () => {
    fakeDb.store.setUser(USER_A);
    const res = createMockResponse();
    await handlePushToken(buildReq("POST", validBody("fcm-token-aaa")), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ success: true });
    expect(fakeDb.store.devices).toHaveLength(1);
    const row = fakeDb.store.devices[0];
    expect(row.userId).toBe(USER_A);
    expect(row.tokenHash).toBe(sha256("fcm-token-aaa"));
    expect(row.tokenEncrypted).not.toBe("fcm-token-aaa");
    expect(row.tokenEncrypted).toMatch(/^enc:v1:/);
    expect(row.revokedAt).toBeNull();
    // Token/hash nunca ecoados na resposta.
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain("fcm-token-aaa");
    expect(raw).not.toContain(sha256("fcm-token-aaa"));
  });

  it("POST com campos invalidos/ausentes -> 400 tipado sem persistir", async () => {
    fakeDb.store.setUser(USER_A);
    const res = createMockResponse();
    await handlePushToken(buildReq("POST", { deviceId: "install-1", platform: "android" }), res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({ success: false, error: "invalid_push_registration" });
    expect(fakeDb.store.devices).toHaveLength(0);
  });

  it("upsert idempotente: mesmo token+usuario atualiza deviceId/lastSeenAt sem duplicar", async () => {
    fakeDb.store.setUser(USER_A);
    const first = createMockResponse();
    await handlePushToken(buildReq("POST", validBody("fcm-token-aaa")), first);
    expect(first.statusCode).toBe(200);

    const second = createMockResponse();
    await handlePushToken(
      buildReq("POST", { token: "fcm-token-aaa", deviceId: "install-2", platform: "android", appVersion: "2.5.0" }),
      second
    );
    expect(second.statusCode).toBe(200);
    expect(fakeDb.store.devices).toHaveLength(1);
    expect(fakeDb.store.devices[0].deviceId).toBe("install-2");
    expect(fakeDb.store.devices[0].appVersion).toBe("2.5.0");
  });

  it("transferencia de posse: Bearer do novo dono reatribui o token de outro usuario", async () => {
    const seeded = fakeDb.store.seed(USER_A, "fcm-token-shared");
    fakeDb.store.setUser(USER_B);

    const res = createMockResponse();
    await handlePushToken(buildReq("POST", validBody("fcm-token-shared")), res);

    expect(res.statusCode).toBe(200);
    expect(fakeDb.store.devices).toHaveLength(1);
    expect(fakeDb.store.devices[0].id).toBe(seeded.id);
    expect(fakeDb.store.devices[0].userId).toBe(USER_B);
  });

  it("transferencia sem Bearer valido -> 401 e posse permanece com o dono original", async () => {
    fakeDb.store.seed(USER_A, "fcm-token-shared");
    fakeDb.store.setUser(null);

    const res = createMockResponse();
    await handlePushToken(buildReq("POST", validBody("fcm-token-shared")), res);

    expect(res.statusCode).toBe(401);
    expect(fakeDb.store.devices[0].userId).toBe(USER_A);
  });

  it("teto de 10: 11o aparelho novo -> 409 device_limit; upsert existente nao conta", async () => {
    fakeDb.store.setUser(USER_A);
    for (let i = 0; i < 10; i++) {
      fakeDb.store.seed(USER_A, `fcm-token-${i}`);
    }

    const eleventh = createMockResponse();
    await handlePushToken(buildReq("POST", validBody("fcm-token-new")), eleventh);
    expect(eleventh.statusCode).toBe(409);
    expect(eleventh.body).toMatchObject({ success: false, error: "device_limit" });
    expect(fakeDb.store.devices).toHaveLength(10);

    const existing = createMockResponse();
    await handlePushToken(buildReq("POST", validBody("fcm-token-3")), existing);
    expect(existing.statusCode).toBe(200);
    expect(fakeDb.store.devices).toHaveLength(10);
  });

  it("P3a: transferencia para usuario no teto -> 409 sem atribuir (registro fica com o dono original)", async () => {
    for (let i = 0; i < 10; i++) {
      fakeDb.store.seed(USER_B, `fcm-token-b-${i}`);
    }
    const shared = fakeDb.store.seed(USER_A, "fcm-token-shared-full");
    fakeDb.store.setUser(USER_B);
    resetRateLimiterState();

    const res = createMockResponse();
    await handlePushToken(buildReq("POST", validBody("fcm-token-shared-full")), res);

    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ success: false, error: "device_limit" });
    const row = fakeDb.store.devices.find((d) => d.id === shared.id);
    expect(row?.userId).toBe(USER_A);
    expect(row?.revokedAt).toBeNull();
  });

  it("P3a: revival de token revogado do proprio usuario no teto -> 409 sem reativar", async () => {
    for (let i = 0; i < 10; i++) {
      fakeDb.store.seed(USER_B, `fcm-token-b2-${i}`);
    }
    const revoked = fakeDb.store.seed(USER_B, "fcm-token-revived", { revoked: true });
    fakeDb.store.setUser(USER_B);
    resetRateLimiterState();

    const res = createMockResponse();
    await handlePushToken(buildReq("POST", validBody("fcm-token-revived")), res);

    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ success: false, error: "device_limit" });
    const row = fakeDb.store.devices.find((d) => d.id === revoked.id);
    expect(row?.revokedAt).not.toBeNull();
  });

  it("P3a controle: revival com vaga (9 ativos) reativa normalmente", async () => {
    for (let i = 0; i < 9; i++) {
      fakeDb.store.seed(USER_B, `fcm-token-b3-${i}`);
    }
    const revoked = fakeDb.store.seed(USER_B, "fcm-token-revived-ok", { revoked: true });
    fakeDb.store.setUser(USER_B);
    resetRateLimiterState();

    const res = createMockResponse();
    await handlePushToken(buildReq("POST", validBody("fcm-token-revived-ok")), res);

    expect(res.statusCode).toBe(200);
    const row = fakeDb.store.devices.find((d) => d.id === revoked.id);
    expect(row?.revokedAt).toBeNull();
    expect(row?.userId).toBe(USER_B);
  });

  it("rate-limit por usuario: 11o registro na hora -> 429", async () => {
    fakeDb.store.setUser(USER_A);
    resetRateLimiterState();
    for (let i = 0; i < 10; i++) {
      const res = createMockResponse();
      await handlePushToken(buildReq("POST", validBody(`fcm-rl-${i}`)), res);
      expect(res.statusCode).toBe(200);
    }
    // Reusar token existente ainda conta como tentativa de registro.
    const limited = createMockResponse();
    await handlePushToken(buildReq("POST", validBody("fcm-rl-0")), limited);
    expect(limited.statusCode).toBe(429);
  });

  it("rate-limit por IP: 31a tentativa de IP novo usuario -> 429", async () => {
    resetRateLimiterState();
    for (const user of [USER_A, USER_B, "usr-push-c"]) {
      fakeDb.store.setUser(user);
      for (let i = 0; i < 10; i++) {
        const res = createMockResponse();
        await handlePushToken(buildReq("POST", validBody(`fcm-ip-${user}-${i}`)), res);
        expect(res.statusCode).toBe(200);
      }
    }
    fakeDb.store.setUser("usr-push-d");
    const res = createMockResponse();
    await handlePushToken(buildReq("POST", validBody("fcm-ip-d-0")), res);
    expect(res.statusCode).toBe(429);
  });

  it("DELETE proprio -> 200 com revogacao logica; repetir -> 404 indistinguivel", async () => {
    fakeDb.store.setUser(USER_A);
    fakeDb.store.seed(USER_A, "fcm-token-del");

    const res = createMockResponse();
    await handlePushToken(buildReq("DELETE", { token: "fcm-token-del" }), res);
    expect(res.statusCode).toBe(200);
    expect(fakeDb.store.devices[0].revokedAt).not.toBeNull();

    const again = createMockResponse();
    await handlePushToken(buildReq("DELETE", { token: "fcm-token-del" }), again);
    expect(again.statusCode).toBe(404);
  });

  it("DELETE de token alheio -> 404 e registro do outro usuario intacto", async () => {
    fakeDb.store.seed(USER_B, "fcm-token-other");
    fakeDb.store.setUser(USER_A);

    const res = createMockResponse();
    await handlePushToken(buildReq("DELETE", { token: "fcm-token-other" }), res);

    expect(res.statusCode).toBe(404);
    expect(fakeDb.store.devices[0].userId).toBe(USER_B);
    expect(fakeDb.store.devices[0].revokedAt).toBeNull();
  });

  it("DELETE com userId no corpo -> 400 tipado; sem sessao -> 401", async () => {
    fakeDb.store.seed(USER_A, "fcm-token-del");
    fakeDb.store.setUser(USER_A);
    const withUserId = createMockResponse();
    await handlePushToken(
      buildReq("DELETE", { token: "fcm-token-del", userId: USER_B }),
      withUserId
    );
    expect(withUserId.statusCode).toBe(400);
    expect(withUserId.body).toMatchObject({ success: false, error: "user_id_not_allowed" });
    expect(fakeDb.store.devices[0].revokedAt).toBeNull();

    fakeDb.store.setUser(null);
    const anon = createMockResponse();
    await handlePushToken(buildReq("DELETE", { token: "fcm-token-del" }), anon);
    expect(anon.statusCode).toBe(401);
    expect(fakeDb.store.devices[0].revokedAt).toBeNull();
  });
});
