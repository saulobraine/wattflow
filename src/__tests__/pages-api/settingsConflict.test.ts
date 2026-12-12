import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakeDb = vi.hoisted(() => {
  type Row = Record<string, any>;
  const configs = new Map<string, Row>();
  let seq = 0;
  const BASE_MS = new Date("2026-12-09T10:00:00.000Z").getTime();

  function bumpUpdatedAt(row: Row) {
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
    bumpUpdatedAt(row);
    return row;
  }
  function sameValue(a: unknown, b: unknown): boolean {
    if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
    if (a instanceof Date && typeof b === "string") return a.toISOString() === b;
    return a === b;
  }
  function matchWhere(row: Row, where: Row): boolean {
    return Object.entries(where).every(([k, cond]) => sameValue(row[k], cond));
  }

  const prisma = {
    userConfiguration: {
      findUnique: async ({ where }: { where: Row }) => {
        for (const row of configs.values()) {
          if (matchWhere(row, where)) return { ...row };
        }
        return null;
      },
      upsert: async ({ where, update, create }: { where: Row; update: Row; create: Row }) => {
        for (const row of configs.values()) {
          if (matchWhere(row, where)) {
            applyData(row, update);
            return { ...row };
          }
        }
        const row: Row = { id: `cfg-${configs.size + 1}`, updatedAt: new Date(BASE_MS), ...create };
        configs.set(row.userId as string, row);
        bumpUpdatedAt(row);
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
    },
  };

  return {
    prisma,
    store: {
      configs,
      reset() {
        configs.clear();
        seq = 0;
      },
      seed(row: Row) {
        const full = {
          id: "cfg-settings-conflict",
          userId: "usr-settings-conflict",
          ecoflowAccessKey: "ak-teste",
          ecoflowAccessSecret: null,
          ecoflowSerialNumber: "EF-TESTE",
          ecoflowEndpointRegion: "https://api.ecoflow.com",
          energyCostPerKwh: 0.92,
          currencySymbol: "R$",
          atsCurrentCycles: 7,
          updatedAt: new Date(BASE_MS),
          ...row,
        };
        configs.set(full.userId, full);
        return full;
      },
      row() {
        return configs.get("usr-settings-conflict");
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

const authTransportState = vi.hoisted(() => ({ transport: "cookie" as "cookie" | "bearer" }));

vi.mock("../../infrastructure/auth/sessionHelper", () => ({
  extractUserFromRequest: vi.fn().mockResolvedValue({
    provideIdentity: (fn: (id: string) => void) => fn("usr-settings-conflict"),
  }),
  extractSessionWithMetaFromRequest: vi.fn().mockImplementation(async () => ({
    identity: {
      provideIdentity: (fn: (id: string) => void) => fn("usr-settings-conflict"),
    },
    expiresAt: Date.now() + 3600_000,
    tokenVersion: 0,
    jti: null,
    transport: authTransportState.transport,
  })),
  enforceCsrfProtection: vi.fn().mockReturnValue(true),
}));

vi.mock("../../infrastructure/services/EcoFlowMqttStreamService", () => ({
  EcoFlowMqttStreamService: {
    getInstance: () => ({
      stopStream: vi.fn(),
      getLatestTelemetry: () => null,
    }),
  },
}));

import handleSettings from "../../pages/api/settings";
import { encryptSecret } from "../../infrastructure/security/encryptionHelper";

const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";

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

function buildReq(method: string, body?: unknown): NextApiRequest {
  return {
    method,
    headers: { host: "localhost:3000" },
    body: body ?? {},
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as NextApiRequest;
}

describe("SEN-01/P0-4 — settings com optimistic locking por updatedAt (2 atores)", () => {
  const originalEncryptionKey = process.env.ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
    fakeDb.store.reset();
    fakeDb.store.seed({ ecoflowAccessSecret: encryptSecret("segredo-teste") });
    authTransportState.transport = "cookie";
  });

  afterEach(() => {
    if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalEncryptionKey;
  });

  it("GET expoe updatedAt como versao para o cliente", async () => {
    const res = createMockApiResponse();
    await handleSettings(buildReq("GET"), res);
    expect(res.statusCode).toBe(200);
    expect(res.body.data.updatedAt).toBe(fakeDb.store.baseUpdatedAtIso());
  });

  it("dois atores na mesma versao: o segundo recebe 409 tipado e o campo do primeiro sobrevive; retry com versao nova aplica os dois", async () => {
    const v0 = fakeDb.store.baseUpdatedAtIso();

    const actorA = createMockApiResponse();
    await handleSettings(
      buildReq("POST", { energyCostPerKwh: 1.11, expectedUpdatedAt: v0 }),
      actorA
    );
    expect(actorA.statusCode).toBe(200);
    const v1 = actorA.body.data?.updatedAt as string;
    expect(typeof v1).toBe("string");
    expect(v1).not.toBe(v0);
    expect(fakeDb.store.row()?.energyCostPerKwh).toBeCloseTo(1.11);

    const actorB = createMockApiResponse();
    await handleSettings(
      buildReq("POST", { currencySymbol: "US$", expectedUpdatedAt: v0 }),
      actorB
    );
    expect(actorB.statusCode).toBe(409);
    expect(actorB.body.error).toBe("settings_conflict");
    expect(actorB.body.data?.updatedAt).toBe(v1);
    expect(fakeDb.store.row()?.energyCostPerKwh).toBeCloseTo(1.11);
    expect(fakeDb.store.row()?.currencySymbol).toBe("R$");

    const retryB = createMockApiResponse();
    await handleSettings(
      buildReq("POST", { currencySymbol: "US$", expectedUpdatedAt: v1 }),
      retryB
    );
    expect(retryB.statusCode).toBe(200);
    expect(fakeDb.store.row()?.energyCostPerKwh).toBeCloseTo(1.11);
    expect(fakeDb.store.row()?.currencySymbol).toBe("US$");
  });

  it("F1: Bearer sem expectedUpdatedAt recebe 400 version_required e nada persiste", async () => {
    authTransportState.transport = "bearer";
    const res = createMockApiResponse();
    await handleSettings(buildReq("POST", { energyCostPerKwh: 1.5 }), res);

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe("version_required");
    expect(fakeDb.store.row()?.energyCostPerKwh).toBeCloseTo(0.92);
  });

  it("M3D-B1 CT1: Bearer sem versao e SEM linha cria a primeira configuracao", async () => {
    authTransportState.transport = "bearer";
    fakeDb.store.configs.clear();
    const res = createMockApiResponse();
    await handleSettings(
      buildReq("POST", {
        ecoflowAccessKey: "ak-novo",
        ecoflowAccessSecret: "segredo-novo",
        ecoflowSerialNumber: "EF-NOVO-1",
        energyCostPerKwh: 1.2,
      }),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(fakeDb.store.row()?.energyCostPerKwh).toBeCloseTo(1.2);
    expect(typeof res.body.data?.updatedAt).toBe("string");

    // Segundo save do mesmo aparelho ja sai versionado pela resposta.
    const v1 = res.body.data.updatedAt as string;
    const res2 = createMockApiResponse();
    await handleSettings(
      buildReq("POST", { energyCostPerKwh: 1.3, expectedUpdatedAt: v1 }),
      res2
    );
    expect(res2.statusCode).toBe(200);
    expect(fakeDb.store.row()?.energyCostPerKwh).toBeCloseTo(1.3);
  });

  it("M3D-B1 CT3: Bearer com expectedUpdatedAt null explicito e SEM linha tambem cria", async () => {
    authTransportState.transport = "bearer";
    fakeDb.store.configs.clear();
    const res = createMockApiResponse();
    await handleSettings(
      buildReq("POST", {
        ecoflowAccessKey: "ak-novo",
        ecoflowAccessSecret: "segredo-novo",
        ecoflowSerialNumber: "EF-NOVO-2",
        expectedUpdatedAt: null,
      }),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(fakeDb.store.row()?.ecoflowSerialNumber).toBe("EF-NOVO-2");
  });

  it("server-owned atsCurrentCycles nunca e persistido a partir do corpo", async () => {
    const res = createMockApiResponse();
    await handleSettings(
      buildReq("POST", {
        atsCurrentCycles: 999,
        energyCostPerKwh: 0.5,
        expectedUpdatedAt: fakeDb.store.baseUpdatedAtIso(),
      }),
      res
    );
    expect(res.statusCode).toBe(200);
    expect(fakeDb.store.row()?.atsCurrentCycles).toBe(7);
    expect(fakeDb.store.row()?.energyCostPerKwh).toBeCloseTo(0.5);
  });
});
