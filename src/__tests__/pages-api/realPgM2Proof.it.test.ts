/**
 * R-M2-1 (F5A): prova dos mecanismos M2/SEN-12 contra Postgres REAL descartavel.
 *
 * NAO roda na suite padrao: so com WF_REAL_PG_URL apontando para o banco efemero
 * (container proprio em loopback, prisma push so nele; comandos no impl-m3-backend.md).
 * Sem a variavel, o arquivo inteiro e pulado (describe.skipIf).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { NextApiRequest, NextApiResponse } from "next";

const REAL_PG_URL = process.env.WF_REAL_PG_URL;

const holders = vi.hoisted(() => ({
  prisma: null as unknown as PrismaClientType,
}));

type PrismaClientType = InstanceType<typeof PrismaClient>;

const ecoflowCounters = vi.hoisted(() => ({
  acOutputCalls: [] as boolean[],
  telemetryCalls: 0,
  reset() {
    this.acOutputCalls = [];
    this.telemetryCalls = 0;
  },
}));

const streamStubState = vi.hoisted(() => ({
  unsubscribeCalls: 0,
  reset() {
    this.unsubscribeCalls = 0;
  },
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: holders.prisma,
}));

vi.mock("../../infrastructure/http/EcoFlowHttpClient", () => ({
  EcoFlowHttpClient: vi.fn().mockImplementation(function () {
    return {
      fetchDeviceTelemetry: async () => {
        ecoflowCounters.telemetryCalls++;
        return { isAcOutputEnabled: true };
      },
      setAcOutputState: async (_device: unknown, enabled: boolean) => {
        ecoflowCounters.acOutputCalls.push(enabled);
        return "[EcoFlow] Saída AC comutada com sucesso (cmdSet 32).";
      },
      setAcChargingSpeed: async () => ({ isSuccess: true, feedbackMessage: "OK", appliedWatts: 0 }),
    };
  }),
}));

vi.mock("../../infrastructure/services/EcoFlowMqttStreamService", () => ({
  EcoFlowMqttStreamService: {
    getInstance: () => ({
      isStreamConnected: () => true,
      startForUser: vi.fn().mockResolvedValue(undefined),
      getLatestTelemetry: () => null,
      subscribeTelemetry: () => () => {
        streamStubState.unsubscribeCalls++;
      },
      stopStream: vi.fn(),
    }),
  },
}));

vi.mock("../../lib/kioskTelemetry", () => ({
  buildKioskTelemetryExtras: vi.fn().mockResolvedValue({}),
}));

import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";
import { encryptSecret } from "../../infrastructure/security/encryptionHelper";
import { resetRateLimiterState } from "../../infrastructure/security/rateLimiter";

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";
const USER_ID = "usr-f5a-realpg";
const EMAIL = "f5a.realpg@wattflow.local";
const COOKIE_JTI = "jti-f5a-cookie";
const BEARER_JTI = "jti-f5a-bearer";
const STREAM_JTI = "jti-f5a-stream";
const DAY_MS = 24 * 3600_000;

let stormHandler: (req: NextApiRequest, res: NextApiResponse) => Promise<void>;
let settingsHandler: (req: NextApiRequest, res: NextApiResponse) => Promise<void>;
let streamHandler: (req: NextApiRequest, res: NextApiResponse) => Promise<void>;
let testControlHandler: (req: NextApiRequest, res: NextApiResponse) => Promise<void>;

function bearerHeader(token: string): string {
  return ["Bearer", token].join(" ");
}

function createMockResponse() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, unknown>,
    writes: [] as string[],
    endCalls: 0,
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
    flushHeaders: vi.fn(),
    write: vi.fn(function (this: typeof res, chunk: string) {
      this.writes.push(chunk);
      return true;
    }),
    end: vi.fn(function (this: typeof res) {
      this.endCalls++;
      return this;
    }),
    on: vi.fn(),
  };
  return res as unknown as NextApiResponse & typeof res;
}

function rawToken(token: { transferToken: (fn: (t: string) => void) => void } | string): string {
  if (typeof token === "string") return token;
  let raw = "";
  token.transferToken((t) => {
    raw = t;
  });
  return raw;
}

describe.skipIf(!REAL_PG_URL)("R-M2-1 — prova em Postgres real descartavel (F5A)", () => {
  let cookieHeader = "";
  let bearerAccessToken = "";

  beforeAll(async () => {
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
    process.env.DATABASE_URL = REAL_PG_URL as string;
    holders.prisma = new PrismaClient({
      datasources: { db: { url: REAL_PG_URL as string } },
    });

    const prisma = holders.prisma;

    await prisma.user.deleteMany({ where: { id: USER_ID } });
    await prisma.user.create({
      data: { id: USER_ID, email: EMAIL, passwordHash: "hash-sintetico-f5a", tokenVersion: 0 },
    });
    await prisma.userConfiguration.create({
      data: {
        userId: USER_ID,
        ecoflowAccessKey: "ak-realpg",
        ecoflowAccessSecret: encryptSecret("segredo-realpg"),
        ecoflowSerialNumber: "EF-REALPG-TESTE",
        ecoflowEndpointRegion: "https://api.ecoflow.com",
        turnOnThreshold: 90,
        turnOffThreshold: 30,
        isAutomationActive: true,
      },
    });

    const tokenService = new AuthenticationTokenService(VALID_AUTH_SECRET);
    const cookieToken = rawToken(
      tokenService.createSessionToken(USER_ID, EMAIL, 30, 0, COOKIE_JTI)
    );
    cookieHeader = `wattflow_session=${encodeURIComponent(cookieToken)}`;
    bearerAccessToken = tokenService.createMobileAccessToken({
      userId: USER_ID,
      email: EMAIL,
      tokenVersion: 0,
      familyJti: BEARER_JTI,
    });
    const streamAccessToken = tokenService.createMobileAccessToken({
      userId: USER_ID,
      email: EMAIL,
      tokenVersion: 0,
      familyJti: STREAM_JTI,
    });
    (describe as unknown as { streamAccessToken?: string }).streamAccessToken = streamAccessToken;

    for (const jti of [COOKIE_JTI, BEARER_JTI, STREAM_JTI]) {
      await prisma.session.create({
        data: { userId: USER_ID, jti, expiresAt: new Date(Date.now() + 30 * DAY_MS) },
      });
    }
    for (const jti of [BEARER_JTI, STREAM_JTI]) {
      await prisma.mobileSessionFamily.create({
        data: {
          userId: USER_ID,
          sessionJti: jti,
          currentRefreshHash: `hash-${jti}`,
          currentRefreshEnc: "enc-sintetico-f5a",
          tokenVersion: 0,
          accessExpiresAt: new Date(Date.now() + 20 * 60_000),
          expiresAt: new Date(Date.now() + 30 * DAY_MS),
        },
      });
    }

    stormHandler = (await import("../../pages/api/storm-mode")).default as never;
    settingsHandler = (await import("../../pages/api/settings")).default as never;
    streamHandler = (await import("../../pages/api/telemetry/stream")).default as never;
    testControlHandler = (await import("../../pages/api/test-control")).default as never;
  });

  afterAll(async () => {
    vi.useRealTimers();
    const prisma = holders.prisma;
    if (prisma) {
      await prisma.idempotencyKey.deleteMany({ where: { userId: USER_ID } });
      await prisma.mobileSessionFamily.deleteMany({ where: { userId: USER_ID } });
      await prisma.session.deleteMany({ where: { userId: USER_ID } });
      await prisma.userConfiguration.deleteMany({ where: { userId: USER_ID } });
      await prisma.user.deleteMany({ where: { id: USER_ID } });
      await prisma.$disconnect();
    }
  });

  it("claim atomico do storm sob concorrencia real: 2 simultaneas = 1 vencedor", async () => {
    const prisma = holders.prisma;
    await prisma.userConfiguration.update({
      where: { userId: USER_ID },
      data: { isStormModeActive: false, atsCurrentCycles: 0 },
    });
    ecoflowCounters.reset();
    resetRateLimiterState();

    const mkReq = () =>
      ({
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: cookieHeader,
        },
        body: { isStormModeActive: true },
        socket: { remoteAddress: "127.0.0.1" },
      }) as unknown as NextApiRequest;

    const res1 = createMockResponse();
    const res2 = createMockResponse();
    await Promise.all([stormHandler(mkReq(), res1), stormHandler(mkReq(), res2)]);

    expect(res1.statusCode).toBe(200);
    expect(res2.statusCode).toBe(200);
    expect(ecoflowCounters.acOutputCalls).toEqual([false]);

    const row = await prisma.userConfiguration.findUnique({ where: { userId: USER_ID } });
    expect(row?.isStormModeActive).toBe(true);
    expect(row?.atsCurrentCycles).toBe(1);
  });

  it("SEN-12 real: revogar a familia derruba o stream aberto em ate 15s", async () => {
    // Timers REAIS: a revalidacao faz roundtrips ao Postgres real a cada
    // heartbeat de 15s; a prova mede o tempo real ate a queda (<= ~15s + folga).
    vi.useRealTimers();
    streamStubState.reset();

    const streamAccessToken = (
      describe as unknown as { streamAccessToken?: string }
    ).streamAccessToken as string;
    const reqHandlers = new Map<string, () => void>();
    const req = {
      method: "GET",
      headers: {
        host: "localhost:3000",
        authorization: bearerHeader(streamAccessToken),
      },
      on: vi.fn((event: string, handler: () => void) => {
        reqHandlers.set(event, handler);
      }),
    } as unknown as NextApiRequest;
    const res = createMockResponse();

    await streamHandler(req, res);
    expect(res.writes.some((w) => w.includes("event: telemetry"))).toBe(true);

    const revokedAtMs = Date.now();
    await holders.prisma.mobileSessionFamily.updateMany({
      where: { sessionJti: STREAM_JTI },
      data: { revokedAt: new Date() },
    });

    const deadlineMs = revokedAtMs + 20000;
    while (res.endCalls === 0 && Date.now() < deadlineMs) {
      await new Promise((r) => setTimeout(r, 200));
    }
    expect(res.endCalls).toBeGreaterThanOrEqual(1);
    expect(Date.now() - revokedAtMs).toBeLessThanOrEqual(17000);
    expect(streamStubState.unsubscribeCalls).toBe(1);
  }, 60000);

  it("SEN-01 2 atores (cookie + Bearer): versao velha = 409 sem perder campo alheio; retry aplica", async () => {
    const prisma = holders.prisma;
    const before = await prisma.userConfiguration.findUnique({ where: { userId: USER_ID } });
    const v0 = before!.updatedAt.toISOString();

    const cookieRes = createMockResponse();
    await settingsHandler(
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: cookieHeader,
        },
        body: { energyCostPerKwh: 1.11, expectedUpdatedAt: v0 },
        socket: { remoteAddress: "127.0.0.1" },
      } as unknown as NextApiRequest,
      cookieRes
    );
    expect(cookieRes.statusCode).toBe(200);
    const v1 = (cookieRes.body as { data?: { updatedAt?: string } }).data?.updatedAt;
    expect(typeof v1).toBe("string");

    const bearerRes = createMockResponse();
    await settingsHandler(
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          authorization: bearerHeader(bearerAccessToken),
        },
        body: { currencySymbol: "US$", expectedUpdatedAt: v0 },
        socket: { remoteAddress: "127.0.0.1" },
      } as unknown as NextApiRequest,
      bearerRes
    );
    expect(bearerRes.statusCode).toBe(409);
    expect((bearerRes.body as { error?: string }).error).toBe("settings_conflict");

    const midRow = await prisma.userConfiguration.findUnique({ where: { userId: USER_ID } });
    expect(midRow?.energyCostPerKwh).toBeCloseTo(1.11);
    expect(midRow?.currencySymbol).not.toBe("US$");

    const retryRes = createMockResponse();
    await settingsHandler(
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          authorization: bearerHeader(bearerAccessToken),
        },
        body: { currencySymbol: "US$", expectedUpdatedAt: v1 },
        socket: { remoteAddress: "127.0.0.1" },
      } as unknown as NextApiRequest,
      retryRes
    );
    expect(retryRes.statusCode).toBe(200);

    const finalRow = await prisma.userConfiguration.findUnique({ where: { userId: USER_ID } });
    expect(finalRow?.energyCostPerKwh).toBeCloseTo(1.11);
    expect(finalRow?.currencySymbol).toBe("US$");
  });

  it("idempotencia persiste apos restart do processo backend: mesma chave = replay sem novo efeito", async () => {
    const prisma = holders.prisma;
    await prisma.userConfiguration.update({
      where: { userId: USER_ID },
      data: { atsCurrentCycles: 0 },
    });
    ecoflowCounters.reset();
    resetRateLimiterState();

    const mkReq = () =>
      ({
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: cookieHeader,
          "idempotency-key": "f5a-restart-key-1",
        },
        body: { actionTarget: "ECOFLOW_ON" },
        socket: { remoteAddress: "127.0.0.1" },
      }) as unknown as NextApiRequest;

    const res1 = createMockResponse();
    await testControlHandler(mkReq(), res1);
    expect(res1.statusCode).toBe(200);
    expect(ecoflowCounters.acOutputCalls).toEqual([true]);
    const effectsBeforeRestart = ecoflowCounters.acOutputCalls.length;

    // RESTART: desconecta o client, reseta os modulos e importa o handler de novo
    // com um PrismaClient NOVO — estado em memoria morre; so o Postgres prova o replay.
    await prisma.$disconnect();
    holders.prisma = new PrismaClient({
      datasources: { db: { url: REAL_PG_URL as string } },
    });
    vi.resetModules();
    const freshTestControl = (await import("../../pages/api/test-control")).default as (
      req: NextApiRequest,
      res: NextApiResponse
    ) => Promise<void>;

    const res2 = createMockResponse();
    await freshTestControl(mkReq(), res2);
    expect(res2.statusCode).toBe(200);
    expect(res2.headers["x-idempotency-replayed"]).toBe("true");
    expect(res2.body).toEqual(res1.body);
    expect(ecoflowCounters.acOutputCalls.length).toBe(effectsBeforeRestart);

    const row = await holders.prisma.userConfiguration.findUnique({
      where: { userId: USER_ID },
    });
    expect(row?.atsCurrentCycles).toBe(1);
  }, 60000);
});
