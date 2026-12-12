import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakeDb = vi.hoisted(() => {
  type Row = Record<string, any>;
  const configs = new Map<string, Row>();
  const logs: Row[] = [];
  let seq = 0;
  const BASE_MS = new Date("2026-12-09T10:00:00.000Z").getTime();
  const calls = { findUnique: 0, findManyLogs: 0 };

  function bump(row: Row) {
    seq++;
    row.updatedAt = new Date(BASE_MS + seq * 1000);
  }
  function applyData(row: Row, data: Row) {
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === "object" && !(v instanceof Date) && !Array.isArray(v) && "increment" in (v as Row)) {
        row[k] = ((row[k] as number) ?? 0) + ((v as Row).increment as number);
      } else {
        row[k] = v;
      }
    }
    bump(row);
    return row;
  }
  function sameValue(a: unknown, b: unknown): boolean {
    if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
    return a === b;
  }
  function matchWhere(row: Row, where: Row): boolean {
    return Object.entries(where).every(([k, cond]) => sameValue(row[k], cond));
  }

  const prisma = {
    userConfiguration: {
      findUnique: vi.fn(async ({ where }: { where: Row }) => {
        calls.findUnique++;
        for (const row of configs.values()) {
          if (matchWhere(row, where) || where.userId) {
            return { ...row, syncExecutionLogs: [...logs] };
          }
        }
        const only = [...configs.values()][0];
        return only ? { ...only, syncExecutionLogs: [...logs] } : null;
      }),
      upsert: async ({ where, update, create }: { where: Row; update: Row; create: Row }) => {
        for (const row of configs.values()) {
          if (matchWhere(row, where)) {
            applyData(row, update);
            return { ...row };
          }
        }
        const row: Row = { id: `cfg-${configs.size + 1}`, updatedAt: new Date(BASE_MS), ...create };
        configs.set(row.userId as string, row);
        bump(row);
        return { ...row };
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        for (const row of configs.values()) {
          if (matchWhere(row, where)) {
            applyData(row, data);
            return { ...row };
          }
        }
        throw new Error("config not found");
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        let count = 0;
        for (const row of configs.values()) {
          if (matchWhere(row, where)) {
            applyData(row, data);
            count++;
          }
        }
        return { count };
      },
      create: async ({ data }: { data: Row }) => {
        const row: Row = { id: `cfg-${configs.size + 1}`, updatedAt: new Date(BASE_MS), ...data };
        configs.set(row.userId as string, row);
        bump(row);
        return { ...row };
      },
    },
    syncExecutionLog: {
      findMany: vi.fn(async () => {
        calls.findManyLogs++;
        return [...logs];
      }),
      findFirst: vi.fn(async () => null),
    },
    telemetryDailyAggregate: {
      findMany: vi.fn(async () => []),
    },
  };

  return {
    prisma,
    store: {
      configs,
      logs,
      calls,
      reset() {
        configs.clear();
        logs.length = 0;
        seq = 0;
        calls.findUnique = 0;
        calls.findManyLogs = 0;
      },
      seed(row: Row = {}) {
        const full: Row = {
          id: "config-1",
          userId: "usr-m4-inval",
          ecoflowAccessKey: "ak-teste",
          ecoflowAccessSecret: null,
          ecoflowSerialNumber: "EF-TESTE",
          ecoflowEndpointRegion: "https://api.ecoflow.com",
          energyCostPerKwh: 0.92,
          currencySymbol: "R$",
          turnOnThreshold: 90,
          turnOffThreshold: 30,
          isAutomationActive: true,
          totalCapexBrl: 10000,
          installationDate: new Date("2026-01-01T00:00:00.000Z"),
          updatedAt: new Date(BASE_MS),
          ...row,
        };
        configs.set(full.userId, full);
        return full;
      },
      row() {
        return configs.get("usr-m4-inval");
      },
      baseUpdatedAtIso() {
        return new Date(BASE_MS).toISOString();
      },
    },
  };
});

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: fakeDb.prisma,
}));

vi.mock("../../infrastructure/auth/sessionHelper", () => ({
  extractUserFromRequest: vi.fn().mockResolvedValue({
    provideIdentity: (fn: (id: string) => void) => fn("usr-m4-inval"),
  }),
  extractSessionWithMetaFromRequest: vi.fn().mockResolvedValue({
    identity: {
      provideIdentity: (fn: (id: string) => void) => fn("usr-m4-inval"),
    },
    expiresAt: Date.now() + 3600_000,
    tokenVersion: 0,
    jti: null,
    transport: "cookie",
  }),
  enforceCsrfProtection: vi.fn().mockReturnValue(true),
}));

vi.mock("../../infrastructure/services/LiveTelemetryService", () => ({
  LiveTelemetryService: vi.fn(function () {
    return {
      syncIfStale: vi.fn().mockResolvedValue(null),
    };
  }),
}));

vi.mock("../../infrastructure/services/EcoFlowMqttStreamService", () => ({
  EcoFlowMqttStreamService: {
    getInstance: vi.fn(() => ({
      getLatestTelemetry: vi.fn().mockReturnValue({
        batteryPercentage: 80,
        solarInputWatts: 350,
        outputWatts: 150,
      }),
      isStreamConnected: vi.fn().mockReturnValue(true),
      stopStream: vi.fn(),
    })),
  },
}));

import handleStatistics from "../../pages/api/statistics";
import handleSettings from "../../pages/api/settings";
import handleAutomations from "../../pages/api/automations";
import handlePayback from "../../pages/api/finance/payback";
import { clearStatisticsCache } from "../../pages/api/statistics";
import { clearPaybackCache } from "../../pages/api/finance/payback";
import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";
import { encryptSecret } from "../../infrastructure/security/encryptionHelper";

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";
const USER_ID = "usr-m4-inval";
const EMAIL = "m4inval@wattflow.local";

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
      this.headers[key.toLowerCase()] = val;
      return this;
    }),
  };
  return res as unknown as NextApiResponse & {
    statusCode: number;
    body: Record<string, any>;
    headers: Record<string, unknown>;
  };
}

function authHeaders(extra: Record<string, string> = {}) {
  const service = new AuthenticationTokenService(VALID_AUTH_SECRET);
  const token = service.createSessionToken(USER_ID, EMAIL);
  return {
    host: "localhost:3000",
    origin: "http://localhost:3000",
    cookie: `wattflow_session=${token}`,
    ...extra,
  };
}

function buildReq(
  method: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): NextApiRequest {
  return {
    method,
    headers: authHeaders(extraHeaders),
    body: body ?? {},
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as NextApiRequest;
}

async function getStatisticsCached() {
  const res = createMockApiResponse();
  await handleStatistics(buildReq("GET", undefined, { "x-enable-cache": "true" }), res);
  expect(res.statusCode).toBe(200);
  return res;
}

describe("SEN-24/P0-9a — writes invalidam o cache de statistics/payback na hora", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;
  const originalEncryptionKey = process.env.ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
    fakeDb.store.reset();
    fakeDb.store.seed({ ecoflowAccessSecret: encryptSecret("segredo-teste") });
    // 1 log nas ultimas 24h: sem logs o handler sai pelo caminho default (sem cache).
    fakeDb.store.logs.push({
      id: "log-m4-1",
      batteryPercentage: 80,
      solarInputWatts: 350,
      outputWatts: 150,
      actionTriggered: "MONITORAMENTO",
      executedAt: new Date(),
      batteryTempCelsius: 28,
      batterySoh: 98,
      batteryCycles: 85,
    });
    clearStatisticsCache();
    clearPaybackCache();
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (originalAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = originalAuthSecret;
    if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalEncryptionKey;
  });

  it("settings POST versionado com sucesso invalida statistics (proximo GET recomputa)", async () => {
    await getStatisticsCached();
    const afterFirst = fakeDb.store.calls.findUnique;
    const hit = await getStatisticsCached();
    expect(hit.headers["x-cache"]).toBe("HIT");
    expect(fakeDb.store.calls.findUnique).toBe(afterFirst);

    const saveRes = createMockApiResponse();
    await handleSettings(
      buildReq("POST", {
        energyCostPerKwh: 1.11,
        expectedUpdatedAt: fakeDb.store.row()?.updatedAt.toISOString(),
      }),
      saveRes
    );
    expect(saveRes.statusCode).toBe(200);

    const afterSaveCall = fakeDb.store.calls.findUnique;
    const afterSave = await getStatisticsCached();
    expect(afterSave.headers["x-cache"]).toBe("MISS");
    expect(fakeDb.store.calls.findUnique).toBeGreaterThan(afterSaveCall);
  });

  it("settings 409 (stale) NAO invalida o cache", async () => {
    await getStatisticsCached();
    const afterFirst = fakeDb.store.calls.findUnique;

    const saveRes = createMockApiResponse();
    await handleSettings(
      buildReq("POST", {
        energyCostPerKwh: 1.11,
        expectedUpdatedAt: "2026-01-01T00:00:00.000Z",
      }),
      saveRes
    );
    expect(saveRes.statusCode).toBe(409);

    const afterSaveCall = fakeDb.store.calls.findUnique;
    const after = await getStatisticsCached();
    expect(after.headers["x-cache"]).toBe("HIT");
    expect(fakeDb.store.calls.findUnique).toBe(afterSaveCall);
  });

  it("automations POST versionado com sucesso invalida statistics", async () => {
    await getStatisticsCached();
    const afterFirst = fakeDb.store.calls.findUnique;

    const saveRes = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 85,
        turnOffThreshold: 25,
        isAutomationActive: true,
        expectedUpdatedAt: fakeDb.store.baseUpdatedAtIso(),
      }),
      saveRes
    );
    expect(saveRes.statusCode).toBe(200);

    const afterSaveCall = fakeDb.store.calls.findUnique;
    const after = await getStatisticsCached();
    expect(after.headers["x-cache"]).toBe("MISS");
    expect(fakeDb.store.calls.findUnique).toBeGreaterThan(afterSaveCall);
  });

  it("settings POST tambem invalida o cache de payback (tarifas/CAPEX mudam o calculo)", async () => {
    const getPayback = async () => {
      const res = createMockApiResponse();
      await handlePayback(buildReq("GET", undefined, { "x-enable-cache": "true" }), res);
      return res;
    };

    const first = await getPayback();
    expect(first.statusCode).toBe(200);
    const afterFirst = fakeDb.store.calls.findManyLogs;
    const hit = await getPayback();
    expect(hit.headers["x-cache"]).toBe("HIT");
    expect(fakeDb.store.calls.findManyLogs).toBe(afterFirst);

    const saveRes = createMockApiResponse();
    await handleSettings(
      buildReq("POST", {
        energyCostPerKwh: 1.2,
        expectedUpdatedAt: fakeDb.store.row()?.updatedAt.toISOString(),
      }),
      saveRes
    );
    expect(saveRes.statusCode).toBe(200);

    const after = await getPayback();
    expect(after.headers["x-cache"]).toBe("MISS");
    expect(fakeDb.store.calls.findManyLogs).toBeGreaterThan(afterFirst);
  });

  it("N2/F6E: automations POST versionado com sucesso invalida payback (advanced escreve tarifas)", async () => {
    const getPayback = async () => {
      const res = createMockApiResponse();
      await handlePayback(buildReq("GET", undefined, { "x-enable-cache": "true" }), res);
      return res;
    };

    const first = await getPayback();
    expect(first.statusCode).toBe(200);
    const afterFirst = fakeDb.store.calls.findManyLogs;
    const hit = await getPayback();
    expect(hit.headers["x-cache"]).toBe("HIT");
    expect(fakeDb.store.calls.findManyLogs).toBe(afterFirst);

    const saveRes = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 85,
        turnOffThreshold: 25,
        isAutomationActive: true,
        isTimeOfUseActive: true,
        peakTariffPerKwh: 2.1,
        expectedUpdatedAt: fakeDb.store.baseUpdatedAtIso(),
      }),
      saveRes
    );
    expect(saveRes.statusCode).toBe(200);

    const after = await getPayback();
    expect(after.headers["x-cache"]).toBe("MISS");
    expect(fakeDb.store.calls.findManyLogs).toBeGreaterThan(afterFirst);
  });

  it("N2/F6E: automations 409 (stale) NAO invalida payback", async () => {
    const getPayback = async () => {
      const res = createMockApiResponse();
      await handlePayback(buildReq("GET", undefined, { "x-enable-cache": "true" }), res);
      return res;
    };

    const first = await getPayback();
    expect(first.statusCode).toBe(200);
    const afterFirst = fakeDb.store.calls.findManyLogs;

    const saveRes = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 85,
        turnOffThreshold: 25,
        isAutomationActive: true,
        expectedUpdatedAt: "2026-01-01T00:00:00.000Z",
      }),
      saveRes
    );
    expect(saveRes.statusCode).toBe(409);

    const after = await getPayback();
    expect(after.headers["x-cache"]).toBe("HIT");
    expect(fakeDb.store.calls.findManyLogs).toBe(afterFirst);
  });
});
