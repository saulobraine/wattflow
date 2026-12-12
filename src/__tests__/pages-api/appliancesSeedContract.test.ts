/**
 * SEN-44 (F7C) — contrato unitario do auto-seed de appliances:
 * configuracao via upsert atomico, seed com skipDuplicates (constraint unica
 * (userConfigurationId, name) no schema) e nome duplicado no POST -> 409 tipado.
 * A prova de atomicidade sob concorrencia real esta no gated
 * appliancesSeedRace.it.test.ts (Postgres descartavel).
 */
import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fakeDb = vi.hoisted(() => {
  type Row = Record<string, any>;
  let config: Row | null = null;
  const profiles: Row[] = [];
  let seq = 0;
  const calls = {
    upsert: 0,
    findUnique: 0,
    configCreate: 0,
    createManyArgs: [] as any[],
    create: 0,
  };

  function withProfiles(c: Row) {
    return {
      ...c,
      applianceProfiles: profiles.filter((p) => p.userConfigurationId === c.id),
    };
  }

  const prisma = {
    userConfiguration: {
      upsert: vi.fn(async ({ create }: { create: Row }) => {
        calls.upsert++;
        if (!config) {
          seq++;
          config = {
            id: `cfg-${seq}`,
            batteryCapacityWh: 2048,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...create,
          };
        }
        return withProfiles(config);
      }),
      findUnique: vi.fn(async () => {
        calls.findUnique++;
        return config ? withProfiles(config) : null;
      }),
      create: vi.fn(async () => {
        calls.configCreate++;
        throw new Error("userConfiguration.create nao deve ser usado (SEN-44)");
      }),
    },
    applianceLoadProfile: {
      createMany: vi.fn(async (args: { data: Row[]; skipDuplicates?: boolean }) => {
        calls.createManyArgs.push(args);
        let count = 0;
        for (const item of args.data) {
          const dup = profiles.some(
            (p) => p.userConfigurationId === item.userConfigurationId && p.name === item.name
          );
          if (dup && args.skipDuplicates) continue;
          seq++;
          profiles.push({
            id: `ap-${seq}`,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...item,
          });
          count++;
        }
        return { count };
      }),
      findMany: vi.fn(async ({ where }: { where: Row }) =>
        profiles.filter((p) => p.userConfigurationId === where.userConfigurationId)
      ),
      create: vi.fn(async ({ data }: { data: Row }) => {
        calls.create++;
        const dup = profiles.some(
          (p) => p.userConfigurationId === data.userConfigurationId && p.name === data.name
        );
        if (dup) {
          const err = new Error("Unique constraint failed on (userConfigurationId, name)") as Error & {
            code?: string;
          };
          err.code = "P2002";
          throw err;
        }
        seq++;
        const row = { id: `ap-${seq}`, createdAt: new Date(), updatedAt: new Date(), ...data };
        profiles.push(row);
        return row;
      }),
      updateMany: vi.fn(async () => ({ count: 0 })),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
  };

  return {
    prisma,
    store: {
      profiles,
      calls,
      reset() {
        config = null;
        profiles.length = 0;
        seq = 0;
        calls.upsert = 0;
        calls.findUnique = 0;
        calls.configCreate = 0;
        calls.createManyArgs.length = 0;
        calls.create = 0;
      },
      profileCount() {
        return profiles.length;
      },
    },
  };
});

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: fakeDb.prisma,
}));

vi.mock("../../infrastructure/auth/sessionHelper", () => ({
  extractUserFromRequest: vi.fn().mockResolvedValue({
    provideIdentity: (fn: (id: string) => void) => fn("usr-f7c-unit"),
  }),
  enforceCsrfProtection: vi.fn().mockReturnValue(true),
}));

vi.mock("../../infrastructure/services/EcoFlowMqttStreamService", () => ({
  EcoFlowMqttStreamService: {
    getInstance: () => ({
      getLatestTelemetry: () => null,
    }),
  },
}));

import handleAppliances from "../../pages/api/appliances";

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
    headers: { host: "localhost:3000", origin: "http://localhost:3000" },
    query: {},
    body: body ?? {},
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as NextApiRequest;
}

describe("SEN-44/F7C — appliances: upsert atomico + seed idempotente + 409 duplicado", () => {
  beforeEach(() => {
    fakeDb.store.reset();
    vi.clearAllMocks();
  });

  it("GET sem configuracao usa upsert (nunca find+create) e semeia 6 defaults com skipDuplicates", async () => {
    const res = createMockResponse();
    await handleAppliances(buildReq("GET"), res);

    expect(res.statusCode).toBe(200);
    expect(fakeDb.store.calls.upsert).toBe(1);
    expect(fakeDb.store.calls.configCreate).toBe(0);
    expect(fakeDb.store.calls.findUnique).toBe(0);
    expect(fakeDb.store.calls.createManyArgs).toHaveLength(1);
    expect(fakeDb.store.calls.createManyArgs[0].skipDuplicates).toBe(true);
    expect(fakeDb.store.profileCount()).toBe(6);
    const body = res.body as { data: { appliances: unknown[] } };
    expect(body.data.appliances).toHaveLength(6);
  });

  it("GET seguinte nao ressemeia (lista nao vazia, createMany nao chamado de novo)", async () => {
    const first = createMockResponse();
    await handleAppliances(buildReq("GET"), first);
    expect(fakeDb.store.calls.createManyArgs).toHaveLength(1);

    const second = createMockResponse();
    await handleAppliances(buildReq("GET"), second);
    expect(second.statusCode).toBe(200);
    expect(fakeDb.store.calls.createManyArgs).toHaveLength(1);
    expect(fakeDb.store.profileCount()).toBe(6);
  });

  it("POST com nome de aparelho padrao ja existente -> 409 duplicate_appliance_name", async () => {
    const seedRes = createMockResponse();
    await handleAppliances(buildReq("GET"), seedRes);
    expect(seedRes.statusCode).toBe(200);

    const res = createMockResponse();
    await handleAppliances(
      buildReq("POST", { name: "Geladeira Inverter", category: "ESSENTIAL", averageWatts: 100 }),
      res
    );

    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ success: false, error: "duplicate_appliance_name" });
  });

  it("POST com nome novo -> 201 (controle do caminho feliz)", async () => {
    const seedRes = createMockResponse();
    await handleAppliances(buildReq("GET"), seedRes);
    expect(seedRes.statusCode).toBe(200);

    const res = createMockResponse();
    await handleAppliances(
      buildReq("POST", { name: "Bomba da Piscina", category: "CUSTOM", averageWatts: 800 }),
      res
    );

    expect(res.statusCode).toBe(201);
    expect(fakeDb.store.profileCount()).toBe(7);
  });
});
