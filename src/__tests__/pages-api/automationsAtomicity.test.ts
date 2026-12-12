import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fakeDb = vi.hoisted(() => {
  type Row = Record<string, any>;
  const configs = new Map<string, Row>();
  let seq = 0;
  const BASE_MS = new Date("2026-12-09T11:00:00.000Z").getTime();
  const flags = {
    findUniqueThrows: false,
    failSecondWriteInTx: false,
    failNextUpdateMany: false,
    writesInTx: 0,
    delayUpdateManyMs: 0,
  };

  function bump(row: Row) {
    seq++;
    row.updatedAt = new Date(BASE_MS + seq * 1000);
  }
  function applyData(row: Row, data: Row) {
    for (const [k, v] of Object.entries(data)) row[k] = v;
    bump(row);
    return row;
  }
  function guardWrite() {
    if (flags.failSecondWriteInTx) {
      flags.writesInTx++;
      if (flags.writesInTx >= 2) {
        throw new Error("falha simulada na segunda escrita da transacao");
      }
    }
  }
  function matchRow(row: Row, where: Row): boolean {
    return Object.entries(where).every(([k, cond]) => {
      const actual = row[k];
      if (actual instanceof Date && cond instanceof Date) {
        return actual.getTime() === cond.getTime();
      }
      return actual === cond;
    });
  }

  const userConfiguration = {
    findUnique: async ({ where }: { where: Row }) => {
      if (flags.findUniqueThrows) throw new Error("banco indisponivel (simulado)");
      for (const row of configs.values()) {
        if (matchRow(row, where)) return { ...row };
      }
      return null;
    },
    create: async ({ data }: { data: Row }) => {
      guardWrite();
      const row: Row = {
        id: `cfg-${configs.size + 1}`,
        updatedAt: new Date(BASE_MS),
        atsCurrentCycles: 0,
        hysteresisWindowMinutes: 12, // default do schema real
        ...data,
      };
      configs.set(row.userId as string, row);
      bump(row);
      return { ...row };
    },
    upsert: async ({ where, update, create }: { where: Row; update: Row; create: Row }) => {
      guardWrite();
      for (const row of configs.values()) {
        if (matchRow(row, where)) {
          applyData(row, update);
          return { ...row };
        }
      }
      const row: Row = {
        id: `cfg-${configs.size + 1}`,
        updatedAt: new Date(BASE_MS),
        hysteresisWindowMinutes: 12,
        ...create,
      };
      configs.set(row.userId as string, row);
      bump(row);
      return { ...row };
    },
    update: async ({ where, data }: { where: Row; data: Row }) => {
      guardWrite();
      for (const row of configs.values()) {
        if (matchRow(row, where)) {
          applyData(row, data);
          return { ...row };
        }
      }
      throw new Error("config not found");
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (flags.delayUpdateManyMs > 0) {
        await new Promise((r) => setTimeout(r, flags.delayUpdateManyMs));
      }
      if (flags.failNextUpdateMany) {
        flags.failNextUpdateMany = false;
        throw new Error("falha simulada no statement combinado");
      }
      guardWrite();
      let count = 0;
      for (const row of configs.values()) {
        if (matchRow(row, where)) {
          applyData(row, data);
          count++;
        }
      }
      return { count };
    },
  };

  const prisma = {
    userConfiguration,
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const snapshot = new Map(
        [...configs.entries()].map(([k, v]) => [k, structuredClone(v)])
      );
      const seqSnapshot = seq;
      flags.writesInTx = 0;
      try {
        return await fn(prisma);
      } catch (err) {
        configs.clear();
        for (const [k, v] of snapshot) configs.set(k, v);
        seq = seqSnapshot;
        throw err;
      }
    },
  };

  return {
    prisma,
    store: {
      configs,
      flags,
      reset() {
        configs.clear();
        seq = 0;
        flags.findUniqueThrows = false;
        flags.failSecondWriteInTx = false;
        flags.failNextUpdateMany = false;
        flags.writesInTx = 0;
        flags.delayUpdateManyMs = 0;
      },
      seed(row: Row = {}) {
        const full = {
          id: "cfg-auto-1",
          userId: "usr-automations",
          turnOnThreshold: 90,
          turnOffThreshold: 30,
          hysteresisWindowMinutes: 12,
          isAutoStormActive: false,
          autoStormReserveThreshold: 85,
          updatedAt: new Date(BASE_MS),
          ...row,
        };
        configs.set(full.userId, full);
        return full;
      },
      row() {
        return configs.get("usr-automations");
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
    provideIdentity: (fn: (id: string) => void) => fn("usr-automations"),
  }),
  extractSessionWithMetaFromRequest: vi.fn().mockImplementation(async () => ({
    identity: {
      provideIdentity: (fn: (id: string) => void) => fn("usr-automations"),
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
      getLatestTelemetry: () => null,
    }),
  },
}));

import handleAutomations from "../../pages/api/automations";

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

describe("M3 backend — automacoes atomica, versionada e com load-failure tipado", () => {
  beforeEach(() => {
    fakeDb.store.reset();
    fakeDb.store.seed();
    authTransportState.transport = "cookie";
  });

  it("salva thresholds + advanced num unico passo e devolve updatedAt novo", async () => {
    const res = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 85,
        turnOffThreshold: 25, isAutomationActive: true,
        expectedUpdatedAt: fakeDb.store.baseUpdatedAtIso(),
        advanced: { isAutoStormActive: true, autoStormReserveThreshold: 80 },
      }),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(typeof res.body.data?.updatedAt).toBe("string");
    expect(fakeDb.store.row()?.turnOnThreshold).toBe(85);
    expect(fakeDb.store.row()?.turnOffThreshold).toBe(25);
    expect(fakeDb.store.row()?.isAutoStormActive).toBe(true);
    expect(fakeDb.store.row()?.autoStormReserveThreshold).toBe(80);
  });

  it("advanced invalido responde 400 e nao persiste nem os thresholds (sem partial save)", async () => {
    const res = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 85,
        turnOffThreshold: 25, isAutomationActive: true,
        advanced: { autoStormReserveThreshold: 150 },
      }),
      res
    );

    expect(res.statusCode).toBe(400);
    expect(fakeDb.store.row()?.turnOnThreshold).toBe(90);
    expect(fakeDb.store.row()?.turnOffThreshold).toBe(30);
  });

  it("M3-B1: escrita unica combinada — falha no statement nao persiste nada (sem partial)", async () => {
    fakeDb.store.flags.failNextUpdateMany = true;
    const res = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 85,
        turnOffThreshold: 25, isAutomationActive: true,
        expectedUpdatedAt: fakeDb.store.baseUpdatedAtIso(),
        advanced: { isAutoStormActive: true },
      }),
      res
    );

    expect(res.statusCode).toBe(500);
    expect(res.body.error).toBe("automations_unavailable");
    expect(fakeDb.store.row()?.turnOnThreshold).toBe(90);
    expect(fakeDb.store.row()?.isAutoStormActive).toBe(false);
  });

  it("expectedUpdatedAt velho responde 409 tipado sem persistir nada", async () => {
    const res = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 85,
        turnOffThreshold: 25, isAutomationActive: true,
        expectedUpdatedAt: "2026-12-09T09:00:00.000Z",
        advanced: { isAutoStormActive: true },
      }),
      res
    );

    expect(res.statusCode).toBe(409);
    expect(res.body.error).toBe("automations_conflict");
    expect(fakeDb.store.row()?.turnOnThreshold).toBe(90);
    expect(fakeDb.store.row()?.isAutoStormActive).toBe(false);
  });

  it("GET com banco falhando responde 500 tipado (nunca defaults)", async () => {
    fakeDb.store.flags.findUniqueThrows = true;
    const res = createMockApiResponse();
    await handleAutomations(buildReq("GET"), res);

    expect(res.statusCode).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe("automations_unavailable");
    expect(res.body.data).toBeUndefined();
  });

  it("GET sem configuracao devolve defaults declarados com updatedAt null (nao configurado)", async () => {
    fakeDb.store.configs.clear();
    const res = createMockApiResponse();
    await handleAutomations(buildReq("GET"), res);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.turnOnThreshold).toBe(90);
    expect(res.body.data.updatedAt).toBeNull();
  });

  it("M3-B1: dois POSTs simultaneos com a MESMA versao => exatamente um 200 e um 409, sem lost update", async () => {
    fakeDb.store.flags.delayUpdateManyMs = 60;
    const v0 = fakeDb.store.baseUpdatedAtIso();

    const resA = createMockApiResponse();
    const resB = createMockApiResponse();
    await Promise.all([
      handleAutomations(
        buildReq("POST", {
          turnOnThreshold: 85,
          turnOffThreshold: 25,
          isAutomationActive: true,
          expectedUpdatedAt: v0,
          advanced: { isAutoStormActive: true },
        }),
        resA
      ),
      handleAutomations(
        buildReq("POST", {
          turnOnThreshold: 80,
          turnOffThreshold: 20,
          isAutomationActive: true,
          expectedUpdatedAt: v0,
        }),
        resB
      ),
    ]);

    const codes = [resA.statusCode, resB.statusCode].sort();
    expect(codes).toEqual([200, 409]);

    const winnerIsA = resA.statusCode === 200;
    const loser = winnerIsA ? resB : resA;
    expect(loser.body.error).toBe("automations_conflict");

    const row = fakeDb.store.row();
    if (winnerIsA) {
      expect(row?.turnOnThreshold).toBe(85);
      expect(row?.turnOffThreshold).toBe(25);
      expect(row?.isAutoStormActive).toBe(true);
    } else {
      expect(row?.turnOnThreshold).toBe(80);
      expect(row?.turnOffThreshold).toBe(20);
      expect(row?.isAutoStormActive).toBe(false);
    }
  });

  it("M3-B1/F4: hysteresis ausente no payload preserva o valor gravado (12) e a resposta ecoa o gravado", async () => {
    const res = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 85,
        turnOffThreshold: 25,
        isAutomationActive: true,
        expectedUpdatedAt: fakeDb.store.baseUpdatedAtIso(),
      }),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(fakeDb.store.row()?.hysteresisWindowMinutes).toBe(12);
    expect(res.body.data.hysteresisWindowMinutes).toBe(12);
  });

  it("M3-B1: create sem hysteresis usa o default do schema (12), nao 5", async () => {
    fakeDb.store.configs.clear();
    const res = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 85,
        turnOffThreshold: 25,
        isAutomationActive: true,
        advanced: { isAutoStormActive: true },
      }),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(fakeDb.store.row()?.hysteresisWindowMinutes).toBe(12);
    expect(res.body.data.hysteresisWindowMinutes).toBe(12);
  });

  it("F1: Bearer sem expectedUpdatedAt recebe 400 version_required (legado so no cookie)", async () => {
    authTransportState.transport = "bearer";
    const res = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 85,
        turnOffThreshold: 25,
        isAutomationActive: true,
      }),
      res
    );

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe("version_required");
    expect(fakeDb.store.row()?.turnOnThreshold).toBe(90);
  });

  it("M3D-B1 CT1: Bearer sem versao e SEM linha cria a primeira configuracao (defaults do schema)", async () => {
    authTransportState.transport = "bearer";
    fakeDb.store.configs.clear();
    const res = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 85,
        turnOffThreshold: 25,
        isAutomationActive: true,
        advanced: { isAutoStormActive: true },
      }),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(fakeDb.store.row()?.turnOnThreshold).toBe(85);
    expect(fakeDb.store.row()?.hysteresisWindowMinutes).toBe(12);
    expect(typeof res.body.data?.updatedAt).toBe("string");
  });

  it("M3D-B1 CT3: Bearer com expectedUpdatedAt null explicito e SEM linha tambem cria", async () => {
    authTransportState.transport = "bearer";
    fakeDb.store.configs.clear();
    const res = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 85,
        turnOffThreshold: 25,
        isAutomationActive: true,
        expectedUpdatedAt: null,
        advanced: { isAutoStormActive: true },
      }),
      res
    );

    expect(res.statusCode).toBe(200);
    expect(fakeDb.store.row()?.turnOnThreshold).toBe(85);

    // E com linha existente, null explicito continua barrado (400).
    const res2 = createMockApiResponse();
    await handleAutomations(
      buildReq("POST", {
        turnOnThreshold: 80,
        turnOffThreshold: 20,
        isAutomationActive: true,
        expectedUpdatedAt: null,
      }),
      res2
    );
    expect(res2.statusCode).toBe(400);
    expect(res2.body.error).toBe("version_required");
    expect(fakeDb.store.row()?.turnOnThreshold).toBe(85);
  });
});
