import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakeDb = vi.hoisted(() => {
  type Row = Record<string, any>;
  const configs = new Map<string, Row>(); // userId -> row
  const idemRows = new Map<string, Row>(); // id -> row
  let seq = 0;
  const flags = {
    delayConfigUpsertMs: 0,
    delayConfigUpdateManyMs: 0,
  };

  function sameValue(a: unknown, b: unknown): boolean {
    if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
    return a === b;
  }
  function matchWhere(row: Row, where: Row): boolean {
    for (const [key, cond] of Object.entries(where)) {
      if (!sameValue(row[key], cond)) return false;
    }
    return true;
  }
  function applyData(row: Row, data: Row): Row {
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)) {
        const v = value as Row;
        if ("increment" in v) {
          row[key] = ((row[key] as number) ?? 0) + (v.increment as number);
          continue;
        }
      }
      row[key] = value;
    }
    return row;
  }
  function findConfig(where: Row): Row | null {
    for (const row of configs.values()) {
      if (where.userId && row.userId !== where.userId) continue;
      if (where.id && row.id !== where.id) continue;
      return row;
    }
    return null;
  }
  function configDefaults(data: Row): Row {
    return {
      id: `cfg-${++seq}`,
      isStormModeActive: false,
      atsCurrentCycles: 0,
      atsLastSwitchedAt: null,
      ecoflowAccessKey: null,
      ecoflowAccessSecret: null,
      ecoflowSerialNumber: null,
      ecoflowEndpointRegion: null,
      ...data,
    };
  }
  const uniqueViolation = () => {
    const err = new Error("Unique constraint failed") as Error & { code?: string };
    err.code = "P2002";
    return err;
  };

  const prisma = {
    userConfiguration: {
      findUnique: async ({ where }: { where: Row }) => {
        const row = findConfig(where);
        return row ? { ...row } : null;
      },
      create: async ({ data }: { data: Row }) => {
        if (data.userId && configs.has(data.userId as string)) throw uniqueViolation();
        const row = configDefaults(data);
        configs.set(row.userId as string, row);
        return { ...row };
      },
      upsert: async ({ where, update, create }: { where: Row; update: Row; create: Row }) => {
        if (flags.delayConfigUpsertMs > 0) {
          await new Promise((r) => setTimeout(r, flags.delayConfigUpsertMs));
        }
        const existing = findConfig(where);
        if (existing) {
          applyData(existing, update);
          return { ...existing };
        }
        if (create.userId && configs.has(create.userId as string)) throw uniqueViolation();
        const row = configDefaults(create);
        configs.set(row.userId as string, row);
        return { ...row };
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = findConfig(where);
        if (!row) throw new Error("config not found");
        applyData(row, data);
        return { ...row };
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        if (flags.delayConfigUpdateManyMs > 0) {
          await new Promise((r) => setTimeout(r, flags.delayConfigUpdateManyMs));
        }
        // Match+apply sincrono (atomico no event loop, como o UPDATE condicional real).
        let count = 0;
        for (const row of configs.values()) {
          if (matchWhere(row, where)) {
            applyData(row, data);
            count++;
          }
        }
        return { count };
      },
    },
    idempotencyKey: {
      findFirst: async ({ where }: { where: Row }) => {
        for (const row of idemRows.values()) {
          if (matchWhere(row, where)) return { ...row };
        }
        return null;
      },
      create: async ({ data }: { data: Row }) => {
        for (const row of idemRows.values()) {
          if (
            row.userId === data.userId &&
            row.action === data.action &&
            row.key === data.key
          ) {
            throw uniqueViolation();
          }
        }
        const row = {
          id: `idem-${++seq}`,
          responseStatus: null,
          responseBody: null,
          createdAt: new Date(),
          ...data,
        };
        idemRows.set(row.id as string, row);
        return { ...row };
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = idemRows.get(where.id as string);
        if (!row) throw new Error("idempotency row not found");
        applyData(row, data);
        return { ...row };
      },
      delete: async ({ where }: { where: Row }) => {
        idemRows.delete(where.id as string);
        return {};
      },
    },
  };

  return {
    prisma,
    store: {
      configs,
      idemRows,
      flags,
      reset() {
        configs.clear();
        idemRows.clear();
        seq = 0;
        flags.delayConfigUpsertMs = 0;
        flags.delayConfigUpdateManyMs = 0;
      },
      configOf(userId: string) {
        return configs.get(userId);
      },
    },
  };
});

const ecoflowMock = vi.hoisted(() => ({
  telemetryCalls: 0,
  acOutputCalls: [] as boolean[],
  telemetryDelayMs: 0,
  reset() {
    this.telemetryCalls = 0;
    this.acOutputCalls = [];
    this.telemetryDelayMs = 0;
  },
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: fakeDb.prisma,
}));

vi.mock("../../infrastructure/auth/sessionHelper", () => ({
  extractUserFromRequest: vi.fn().mockResolvedValue({
    provideIdentity: (fn: (id: string) => void) => fn("usr-m2"),
  }),
  enforceCsrfProtection: vi.fn().mockReturnValue(true),
}));

vi.mock("../../infrastructure/http/EcoFlowHttpClient", () => ({
  EcoFlowHttpClient: vi.fn().mockImplementation(function () {
    return {
      fetchDeviceTelemetry: async () => {
        ecoflowMock.telemetryCalls++;
        if (ecoflowMock.telemetryDelayMs > 0) {
          await new Promise((r) => setTimeout(r, ecoflowMock.telemetryDelayMs));
        }
        return { isAcOutputEnabled: true };
      },
      setAcOutputState: async (_device: unknown, enabled: boolean) => {
        ecoflowMock.acOutputCalls.push(enabled);
        return "[EcoFlow] Saída AC comutada com sucesso (cmdSet 32).";
      },
      setAcChargingSpeed: async () => ({ isSuccess: true, feedbackMessage: "OK" }),
    };
  }),
}));

import handleStormMode from "../../pages/api/storm-mode";
import handleTestControl from "../../pages/api/test-control";
import { encryptSecret } from "../../infrastructure/security/encryptionHelper";
import { resetRateLimiterState } from "../../infrastructure/security/rateLimiter";

const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";
const USER_ID = "usr-m2";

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

function buildReq(body: unknown, idempotencyKey?: string): NextApiRequest {
  return {
    method: "POST",
    headers: {
      host: "localhost:3000",
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
    },
    body,
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as NextApiRequest;
}

function seedConfig(overrides: Record<string, unknown> = {}) {
  fakeDb.prisma.userConfiguration.create({
    data: {
      userId: USER_ID,
      isStormModeActive: false,
      ecoflowAccessKey: "ak-teste",
      ecoflowAccessSecret: encryptSecret("segredo-teste"),
      ecoflowSerialNumber: "EF-DELTA2-TESTE",
      ecoflowEndpointRegion: "https://api.ecoflow.com",
      ...overrides,
    },
  });
}

describe("M2 backend — SEN-05 claim atomico do storm + SEN-06 Idempotency-Key", () => {
  const originalEncryptionKey = process.env.ENCRYPTION_KEY;

  beforeEach(async () => {
    fakeDb.store.reset();
    ecoflowMock.reset();
    resetRateLimiterState();
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
    await seedConfig();
  });

  afterEach(() => {
    if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalEncryptionKey;
  });

  it("SEN-05: duas ativacoes concorrentes comutam e contam ciclo uma unica vez", async () => {
    fakeDb.store.flags.delayConfigUpsertMs = 80;
    fakeDb.store.flags.delayConfigUpdateManyMs = 80;

    const res1 = createMockApiResponse();
    const res2 = createMockApiResponse();
    await Promise.all([
      handleStormMode(buildReq({ isStormModeActive: true }), res1),
      handleStormMode(buildReq({ isStormModeActive: true }), res2),
    ]);

    expect(res1.statusCode).toBe(200);
    expect(res2.statusCode).toBe(200);
    expect(ecoflowMock.acOutputCalls).toEqual([false]);
    expect(fakeDb.store.configOf(USER_ID)?.atsCurrentCycles).toBe(1);
    expect(fakeDb.store.configOf(USER_ID)?.isStormModeActive).toBe(true);
  });

  it("SEN-06 storm: mesma chave devolve o mesmo resultado sem segundo efeito fisico", async () => {
    const res1 = createMockApiResponse();
    await handleStormMode(buildReq({ isStormModeActive: true }, "storm-key-1"), res1);
    expect(res1.statusCode).toBe(200);
    expect(ecoflowMock.acOutputCalls).toEqual([false]);

    const res2 = createMockApiResponse();
    await handleStormMode(buildReq({ isStormModeActive: true }, "storm-key-1"), res2);
    expect(res2.statusCode).toBe(200);
    expect(res2.body).toEqual(res1.body);
    expect(res2.headers["x-idempotency-replayed"]).toBe("true");
    expect(ecoflowMock.acOutputCalls).toEqual([false]);
    expect(fakeDb.store.configOf(USER_ID)?.atsCurrentCycles).toBe(1);
  });

  it("SEN-06 storm: mesma chave com corpo diferente retorna 409 sem efeito fisico", async () => {
    const res1 = createMockApiResponse();
    await handleStormMode(buildReq({ isStormModeActive: true }, "storm-key-2"), res1);
    expect(res1.statusCode).toBe(200);

    const res2 = createMockApiResponse();
    await handleStormMode(buildReq({ isStormModeActive: false }, "storm-key-2"), res2);
    expect(res2.statusCode).toBe(409);
    expect(res2.body.error).toBe("idempotency_key_reused");
    expect(ecoflowMock.acOutputCalls).toEqual([false]);
  });

  it("SEN-06 storm: duplicata concorrente com a mesma chave recebe 409 em andamento", async () => {
    ecoflowMock.telemetryDelayMs = 150;
    const res1 = createMockApiResponse();
    const first = handleStormMode(buildReq({ isStormModeActive: true }, "storm-key-3"), res1);
    await new Promise((r) => setTimeout(r, 40));

    const res2 = createMockApiResponse();
    await handleStormMode(buildReq({ isStormModeActive: true }, "storm-key-3"), res2);
    await first;

    expect(res1.statusCode).toBe(200);
    expect(res2.statusCode).toBe(409);
    expect(res2.body.error).toBe("idempotency_in_progress");
    expect(ecoflowMock.acOutputCalls).toEqual([false]);
  });

  it("SEN-06 test-control: retry com a mesma chave nao repete o efeito fisico nem o ciclo", async () => {
    const res1 = createMockApiResponse();
    await handleTestControl(buildReq({ actionTarget: "ECOFLOW_ON" }, "tc-key-1"), res1);
    expect(res1.statusCode).toBe(200);
    expect(res1.body.success).toBe(true);
    expect(ecoflowMock.acOutputCalls).toEqual([true]);
    expect(fakeDb.store.configOf(USER_ID)?.atsCurrentCycles).toBe(1);

    const res2 = createMockApiResponse();
    await handleTestControl(buildReq({ actionTarget: "ECOFLOW_ON" }, "tc-key-1"), res2);
    expect(res2.statusCode).toBe(200);
    expect(res2.body).toEqual(res1.body);
    expect(res2.headers["x-idempotency-replayed"]).toBe("true");
    expect(ecoflowMock.acOutputCalls).toEqual([true]);
    expect(fakeDb.store.configOf(USER_ID)?.atsCurrentCycles).toBe(1);
  });

  it("SEN-06 test-control: chave diferente executa um novo efeito fisico", async () => {
    const res1 = createMockApiResponse();
    await handleTestControl(buildReq({ actionTarget: "ECOFLOW_ON" }, "tc-key-a"), res1);
    expect(res1.statusCode).toBe(200);

    // Outro serial = outro bucket de cooldown fisico (10s), sem dormir no teste.
    fakeDb.store.configOf(USER_ID)!.ecoflowSerialNumber = "EF-OUTRO-SERIAL";
    const res2 = createMockApiResponse();
    await handleTestControl(buildReq({ actionTarget: "ECOFLOW_ON" }, "tc-key-b"), res2);
    expect(res2.statusCode).toBe(200);
    expect(ecoflowMock.acOutputCalls).toEqual([true, true]);
    expect(fakeDb.store.configOf(USER_ID)?.atsCurrentCycles).toBe(2);
  });

  it("sem Idempotency-Key o comportamento legado permanece (executa normalmente)", async () => {
    const res = createMockApiResponse();
    await handleTestControl(buildReq({ actionTarget: "ECOFLOW_ON" }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(ecoflowMock.acOutputCalls).toEqual([true]);
  });
});
