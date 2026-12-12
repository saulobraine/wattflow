/**
 * SEN-44 (F7C): prova em Postgres REAL descartavel da corrida de auto-seed do
 * GET /api/appliances no 1o uso — 2 GETs simultaneos numa conta nova (sem
 * configuracao) nao podem duplicar os 6 aparelhos padrao nem quebrar com
 * P2002 na criacao lazy da configuracao.
 *
 * NAO roda na suite padrao: so com WF_REAL_PG_URL (container loopback do
 * runbook smoke-descartavel; comandos no impl-m5-backend.md). Sem a variavel,
 * o arquivo inteiro e pulado (describe.skipIf).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { NextApiRequest, NextApiResponse } from "next";

const REAL_PG_URL = process.env.WF_REAL_PG_URL;

const holders = vi.hoisted(() => ({
  prisma: null as unknown as PrismaClientType,
}));

type PrismaClientType = InstanceType<typeof PrismaClient>;

const USER_ID = "usr-f7c-appliances";

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: holders.prisma,
}));

vi.mock("../../infrastructure/auth/sessionHelper", () => ({
  extractUserFromRequest: vi.fn().mockResolvedValue({
    provideIdentity: (fn: (id: string) => void) => fn(USER_ID),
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

type Handler = (req: NextApiRequest, res: NextApiResponse) => Promise<void>;

let appliancesHandler: Handler;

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

function getReq(): NextApiRequest {
  return {
    method: "GET",
    headers: { host: "localhost:3000" },
    query: {},
    body: {},
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as NextApiRequest;
}

describe.skipIf(!REAL_PG_URL)(
  "SEN-44 — corrida de auto-seed de appliances no 1o uso (F7C, PG real descartavel)",
  () => {
    beforeAll(async () => {
      holders.prisma = new PrismaClient({
        datasources: { db: { url: REAL_PG_URL as string } },
      });
      const prisma = holders.prisma;
      await prisma.user.deleteMany({ where: { id: USER_ID } });
      await prisma.user.create({
        data: {
          id: USER_ID,
          email: "f7c.appliances@wattflow.local",
          passwordHash: "hash-sintetico-f7c",
          tokenVersion: 0,
        },
      });
      appliancesHandler = (await import("../../pages/api/appliances")).default as never;
    }, 60_000);

    afterAll(async () => {
      const prisma = holders.prisma;
      if (prisma) {
        await prisma.userConfiguration.deleteMany({ where: { userId: USER_ID } });
        await prisma.user.deleteMany({ where: { id: USER_ID } });
        await prisma.$disconnect();
      }
    });

    it("2 GETs simultaneos no 1o uso: ambos 200 e seed unico de 6 aparelhos padrao", async () => {
      const res1 = createMockResponse();
      const res2 = createMockResponse();

      await Promise.all([
        appliancesHandler(getReq(), res1),
        appliancesHandler(getReq(), res2),
      ]);

      expect(res1.statusCode).toBe(200);
      expect(res2.statusCode).toBe(200);

      const config = await holders.prisma.userConfiguration.findUnique({
        where: { userId: USER_ID },
      });
      expect(config).not.toBeNull();

      const rows = await holders.prisma.applianceLoadProfile.findMany({
        where: { userConfigurationId: config!.id },
      });
      expect(rows).toHaveLength(6);
      expect(new Set(rows.map((r) => r.name)).size).toBe(6);

      const body1 = res1.body as { data: { appliances: unknown[] } };
      const body2 = res2.body as { data: { appliances: unknown[] } };
      expect(body1.data.appliances).toHaveLength(6);
      expect(body2.data.appliances).toHaveLength(6);
    }, 60_000);
  }
);
