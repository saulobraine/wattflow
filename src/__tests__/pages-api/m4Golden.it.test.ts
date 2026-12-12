/**
 * Golden A12 (F6A): dataset semeado deterministico em Postgres REAL descartavel
 * + respostas esperadas (golden) das rotas de estatisticas do M4.
 *
 * NAO roda na suite padrao: so com WF_REAL_PG_URL (container loopback efemero;
 * comandos de geracao/teardown no impl-m4-backend.md).
 * Sem a variavel, o arquivo inteiro e pulado (describe.skipIf).
 *
 * Regenerar fixtures: WF_UPDATE_GOLDEN=1 npx vitest run m4Golden.it
 * Depois rode sem a variavel para provar que as fixtures batem (2a execucao).
 *
 * Determinismo: relogio congelado em FROZEN_NOW (2026-12-09T18:00-03:00),
 * seed por PRNG mulberry32 com semente fixa, config sem lat/long (pula o
 * forecast OpenMeteo), EcoFlow HTTP/MQTT mockados com valores fixos.
 * Campos volateis (generatedAt/updatedAt...) sao normalizados antes da
 * comparacao; CSVs comparam por conteudo exato (inclui BOM).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import type { NextApiRequest, NextApiResponse } from "next";

const REAL_PG_URL = process.env.WF_REAL_PG_URL;
const UPDATE_GOLDEN = process.env.WF_UPDATE_GOLDEN === "1";

const holders = vi.hoisted(() => ({
  prisma: null as unknown as PrismaClientType,
}));

type PrismaClientType = InstanceType<typeof PrismaClient>;

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: holders.prisma,
}));

vi.mock("../../infrastructure/http/EcoFlowHttpClient", () => ({
  EcoFlowHttpClient: vi.fn().mockImplementation(function () {
    return {
      fetchDeviceTelemetry: async () => ({
        batteryTempCelsius: 24.5,
        batterySoh: 98,
        batteryCycles: 123,
      }),
      fetchDeviceProperties: async () => ({}),
      setAcOutputState: async () => "[EcoFlow] stub golden",
      setAcChargingSpeed: async () => ({ isSuccess: true, feedbackMessage: "OK", appliedWatts: 0 }),
    };
  }),
}));

vi.mock("../../infrastructure/services/EcoFlowMqttStreamService", () => ({
  EcoFlowMqttStreamService: {
    getInstance: () => ({
      isStreamConnected: () => false,
      startForUser: vi.fn().mockResolvedValue(undefined),
      getLatestTelemetry: () => null,
      subscribeTelemetry: () => () => undefined,
      stopStream: vi.fn(),
    }),
  },
}));

import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";
import { encryptSecret } from "../../infrastructure/security/encryptionHelper";
import { resetRateLimiterState } from "../../infrastructure/security/rateLimiter";

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";
const USER_ID = "usr-f6a-golden";
const EMAIL = "f6a.golden@wattflow.local";
const COOKIE_JTI = "jti-f6a-golden";
const DAY_MS = 24 * 3600_000;
const HOUR_MS = 3600_000;
/** 2026-12-09T18:00:00-03:00 (18h em America/Sao_Paulo). */
const FROZEN_NOW = new Date("2026-12-09T21:00:00.000Z");

const FIXTURES_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "__fixtures__",
  "m4-golden"
);

type Handler = (req: NextApiRequest, res: NextApiResponse) => Promise<void>;

const handlers = {} as Record<string, Handler>;
let cookieHeader = "";
let seededConfigId = "";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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
    send: vi.fn(function (this: typeof res, payload: unknown) {
      this.body = payload;
      return this;
    }),
    setHeader: vi.fn(function (this: typeof res, key: string, val: unknown) {
      this.headers[key.toLowerCase()] = val;
      return this;
    }),
    flushHeaders: vi.fn(),
    write: vi.fn(function (this: typeof res, chunk: string) {
      this.writes.push(chunk);
      return true;
    }),
    end: vi.fn(function (this: typeof res, chunk?: unknown) {
      this.endCalls++;
      if (typeof chunk === "string") this.body = chunk;
      return this;
    }),
    on: vi.fn(),
  };
  return res as unknown as NextApiResponse & typeof res;
}

/**
 * Chaves cujo valor muda entre execucoes (relogio real) e sai do golden.
 * G2/F6E: "timestamp" FORA de proposito — sao os timestamps dos pontos do
 * history, derivados do seed + relogio congelado (deterministicos); mascarar
 * apagava o alinhamento temporal dos buckets das fixtures history-*.
 */
const VOLATILE_KEYS = new Set([
  "generatedAt",
  "updatedAt",
  "createdAt",
  "fetchedAt",
  "lastSyncAt",
  "syncedAt",
  "currentTime",
  "currentTimestamp",
  "now",
  "lastUpdatedAt",
  "checkedAt",
  "evaluatedAt",
  "lastForecastCheckAt",
]);

function normalize(value: unknown): unknown {
  if (value instanceof Date) {
    return normalizeString(value.toISOString());
  }
  if (Array.isArray(value)) {
    return value.map(normalize);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = VOLATILE_KEYS.has(key) ? "<volatile>" : normalize(val);
    }
    return out;
  }
  if (typeof value === "string") {
    return normalizeString(value);
  }
  return value;
}

function normalizeString(raw: string): string {
  let out = raw;
  if (seededConfigId) out = out.split(seededConfigId).join("<configId>");
  out = out.split(USER_ID).join("<userId>");
  out = out.split(EMAIL).join("<email>");
  // UUIDs gerados pelo banco a cada seed (logs/config) nao sao paridade numerica.
  out = out.replace(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
    "<uuid>"
  );
  return out;
}

function assertGolden(name: string, actual: unknown): void {
  const file = path.join(FIXTURES_DIR, `${name}.json`);
  if (UPDATE_GOLDEN) {
    fs.mkdirSync(FIXTURES_DIR, { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(actual, null, 2)}\n`, "utf8");
    return;
  }
  const expected: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  expect(actual).toEqual(expected);
}

function assertGoldenText(name: string, actual: string): void {
  const file = path.join(FIXTURES_DIR, `${name}.csv`);
  if (UPDATE_GOLDEN) {
    fs.mkdirSync(FIXTURES_DIR, { recursive: true });
    fs.writeFileSync(file, actual, "utf8");
    return;
  }
  expect(actual).toBe(fs.readFileSync(file, "utf8"));
}

async function capture(
  handlerName: string,
  query: Record<string, string> = {}
): Promise<{ status: number; body: unknown; headers: Record<string, unknown> }> {
  resetRateLimiterState();
  const handler = handlers[handlerName];
  if (!handler) throw new Error(`handler nao carregado: ${handlerName}`);
  const req = {
    method: "GET",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      cookie: cookieHeader,
    },
    query,
    body: undefined,
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as NextApiRequest;
  const res = createMockResponse();
  await handler(req, res);
  return { status: res.statusCode, body: res.body, headers: res.headers };
}

async function captureGoldenJson(
  name: string,
  handlerName: string,
  query: Record<string, string> = {}
): Promise<void> {
  const { status, body } = await capture(handlerName, query);
  expect(status, `${name} deve responder 200`).toBe(200);
  assertGolden(name, normalize(body));
}

async function captureGoldenCsv(
  name: string,
  handlerName: string,
  query: Record<string, string> = {}
): Promise<void> {
  const { status, body } = await capture(handlerName, query);
  expect(status, `${name} deve responder 200`).toBe(200);
  expect(typeof body, `${name} deve ser texto CSV`).toBe("string");
  assertGoldenText(name, body as string);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Meia-noite America/Sao_Paulo (UTC-3 fixo) do instante dado, em UTC. */
function brasiliaMidnightUtc(instant: Date): Date {
  const brt = new Date(instant.getTime() - 3 * HOUR_MS);
  return new Date(
    Date.UTC(brt.getUTCFullYear(), brt.getUTCMonth(), brt.getUTCDate(), 3, 0, 0, 0)
  );
}

async function seedGoldenDataset(prisma: PrismaClientType): Promise<void> {
  await prisma.user.deleteMany({ where: { id: USER_ID } });
  await prisma.user.create({
    data: { id: USER_ID, email: EMAIL, passwordHash: "hash-sintetico-golden", tokenVersion: 0 },
  });
  const configuration = await prisma.userConfiguration.create({
    data: {
      userId: USER_ID,
      ecoflowAccessKey: "ak-golden-f6a",
      ecoflowAccessSecret: encryptSecret("segredo-golden-f6a"),
      ecoflowSerialNumber: "EF-GOLDEN-F6A",
      ecoflowEndpointRegion: "https://api.ecoflow.com",
      turnOnThreshold: 90,
      turnOffThreshold: 30,
      isAutomationActive: true,
      energyCostPerKwh: 0.92,
      currencySymbol: "R$",
      batteryCapacityWh: 2048,
      installationDate: new Date(FROZEN_NOW.getTime() - 200 * DAY_MS),
      totalCapexBrl: 4500,
      annualEnergyInflationRate: 6.5,
      targetPaybackYears: 3,
      lastBatteryTempCelsius: 26.5,
      lastBatterySoh: 98,
      lastBatteryCycles: 132,
      maxRecordedBatteryTemp: 31.2,
    },
  });
  seededConfigId = configuration.id;

  const rand = mulberry32(42);
  const STEP_MS = 30 * 60_000;
  const TOTAL = 35 * 48 + 1;
  const rawLogs = [] as Array<Record<string, unknown>>;
  for (let k = 0; k < TOTAL; k++) {
    const t = new Date(FROZEN_NOW.getTime() - (TOTAL - 1 - k) * STEP_MS);
    const brt = new Date(t.getTime() - 3 * HOUR_MS);
    const hf = brt.getUTCHours() + brt.getUTCMinutes() / 60;
    const dayPhase = Math.sin((2 * Math.PI * (k % 96)) / 96);
    const solar =
      hf > 6 && hf < 18
        ? Math.max(0, Math.round(850 * Math.sin((Math.PI * (hf - 6)) / 12) * (0.75 + 0.5 * rand())))
        : 0;
    const output = Math.round(120 + rand() * 380 + (hf >= 18 && hf < 21 ? 250 : 0));
    const soc = Math.min(99, Math.max(12, Math.round(58 + 30 * dayPhase + (rand() * 4 - 2))));
    rawLogs.push({
      userConfigurationId: seededConfigId,
      executedAt: t,
      batteryPercentage: soc,
      solarInputWatts: solar,
      outputWatts: output,
      batteryTempCelsius: round1(24 + 3 * dayPhase + rand() * 2),
      batterySoh: 98,
      batteryCycles: 100 + Math.floor(k / 500),
      actionTriggered: solar >= output ? "CHARGING" : "DISCHARGING",
      executionDetails: null,
    });
  }
  for (let i = 0; i < rawLogs.length; i += 500) {
    await prisma.syncExecutionLog.createMany({
      data: rawLogs.slice(i, i + 500) as never,
    });
  }

  const dailyRows = [] as Array<Record<string, unknown>>;
  for (let ageDays = 369; ageDays >= 0; ageDays--) {
    const bucketStart = brasiliaMidnightUtc(new Date(FROZEN_NOW.getTime() - ageDays * DAY_MS));
    const avgSoc = 55 + (ageDays % 40);
    const avgTemp = round1(24 + (ageDays % 5) * 0.8);
    dailyRows.push({
      userConfigurationId: seededConfigId,
      bucketStart,
      avgSolarInputWatts: 260 + (ageDays % 5) * 45,
      avgOutputWatts: 230 + (ageDays % 3) * 55,
      avgBatteryPercentage: avgSoc,
      avgBatteryTempCelsius: avgTemp,
      minSoc: avgSoc - 15,
      maxSoc: Math.min(99, avgSoc + 15),
      minTempCelsius: round1(avgTemp - 3),
      maxTempCelsius: round1(avgTemp + 3),
      solarKwh: round2(6 + (ageDays % 5) * 0.7),
      consumptionKwh: round2(5 + (ageDays % 3) * 0.9),
      sampleCount: 48,
      acOnMinutes: 300 + (ageDays % 60),
      firstAt: bucketStart,
      lastAt: new Date(bucketStart.getTime() + 23 * HOUR_MS),
    });
  }
  await prisma.telemetryDailyAggregate.createMany({ data: dailyRows as never });

  const hourlyRows = [] as Array<Record<string, unknown>>;
  for (let ageHours = 72; ageHours >= 0; ageHours--) {
    const bucketStart = new Date(
      Math.floor((FROZEN_NOW.getTime() - ageHours * HOUR_MS) / HOUR_MS) * HOUR_MS
    );
    const avgSoc = 50 + (ageHours % 45);
    const avgTemp = round1(23 + (ageHours % 6) * 0.7);
    hourlyRows.push({
      userConfigurationId: seededConfigId,
      bucketStart,
      avgSolarInputWatts: 200 + (ageHours % 7) * 60,
      avgOutputWatts: 210 + (ageHours % 4) * 70,
      avgBatteryPercentage: avgSoc,
      avgBatteryTempCelsius: avgTemp,
      minSoc: avgSoc - 12,
      maxSoc: Math.min(99, avgSoc + 12),
      minTempCelsius: round1(avgTemp - 2),
      maxTempCelsius: round1(avgTemp + 2),
      solarKwh: round2(0.3 + (ageHours % 7) * 0.08),
      consumptionKwh: round2(0.25 + (ageHours % 4) * 0.06),
      sampleCount: 2,
      acOnMinutes: 20 + (ageHours % 35),
      firstAt: bucketStart,
      lastAt: new Date(bucketStart.getTime() + 59 * 60_000),
    });
  }
  await prisma.telemetryHourlyAggregate.createMany({ data: hourlyRows as never });
}

function rawToken(token: { transferToken: (fn: (t: string) => void) => void } | string): string {
  if (typeof token === "string") return token;
  let raw = "";
  token.transferToken((t) => {
    raw = t;
  });
  return raw;
}

describe.skipIf(!REAL_PG_URL)("A12 — golden M4 em Postgres real descartavel (F6A)", () => {
  beforeAll(async () => {
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
    process.env.DATABASE_URL = REAL_PG_URL as string;
    delete process.env.TELEMETRY_RAW_RETENTION_DAYS;
    delete process.env.TELEMETRY_HOURLY_RETENTION_DAYS;
    holders.prisma = new PrismaClient({
      datasources: { db: { url: REAL_PG_URL as string } },
    });

    await seedGoldenDataset(holders.prisma);

    const tokenService = new AuthenticationTokenService(VALID_AUTH_SECRET);
    const cookieToken = rawToken(
      tokenService.createSessionToken(USER_ID, EMAIL, 30, 0, COOKIE_JTI)
    );
    cookieHeader = `wattflow_session=${encodeURIComponent(cookieToken)}`;
    await holders.prisma.session.create({
      data: {
        userId: USER_ID,
        jti: COOKIE_JTI,
        expiresAt: new Date(FROZEN_NOW.getTime() + 30 * DAY_MS),
      },
    });

    handlers["statistics"] = (await import("../../pages/api/statistics")).default as never;
    handlers["statisticsHistory"] = (await import("../../pages/api/statistics/history")).default as never;
    handlers["statisticsAggregates"] = (await import("../../pages/api/statistics/aggregates")).default as never;
    handlers["statisticsExport"] = (await import("../../pages/api/statistics/export")).default as never;
    handlers["payback"] = (await import("../../pages/api/finance/payback")).default as never;
    handlers["reportsExport"] = (await import("../../pages/api/reports/export")).default as never;
    handlers["batteryHealth"] = (await import("../../pages/api/battery/health")).default as never;

    // Sem shouldAdvanceTime: relogio EXATO em FROZEN_NOW. Com advance, os
    // buckets de 5min do grafico de 30m viram na fronteira por ms de drift
    // e um ponto (17:35) aparece/some entre execucoes.
    // TZ fixo: o handler rotula buckets com toLocaleTimeString local.
    process.env.TZ = "America/Sao_Paulo";
    vi.useFakeTimers();
    vi.setSystemTime(FROZEN_NOW);
  }, 180_000);

  afterAll(async () => {
    vi.useRealTimers();
    const prisma = holders.prisma;
    if (prisma) {
      await prisma.session.deleteMany({ where: { userId: USER_ID } });
      await prisma.userConfiguration.deleteMany({ where: { userId: USER_ID } });
      await prisma.user.deleteMany({ where: { id: USER_ID } });
      await prisma.$disconnect();
    }
  });

  it("GET /api/statistics (principal) bate com o golden", async () => {
    await captureGoldenJson("statistics-main", "statistics");
  }, 60_000);

  it("N21 — GET /api/statistics/history ranges com valores do golden", async () => {
    await captureGoldenJson("history-24h", "statisticsHistory", { range: "24h" });
    await captureGoldenJson("history-7d", "statisticsHistory", { range: "7d" });
    await captureGoldenJson("history-30d", "statisticsHistory", { range: "30d" });
    await captureGoldenJson("history-year", "statisticsHistory", { range: "year" });
    await captureGoldenJson("history-today-vs-yesterday", "statisticsHistory", {
      range: "today-vs-yesterday",
    });
  }, 120_000);

  it("GET /api/statistics/aggregates hour/day (json+csv) bate com o golden", async () => {
    await captureGoldenJson("aggregates-hour", "statisticsAggregates", { granularity: "hour" });
    await captureGoldenJson("aggregates-day", "statisticsAggregates", { granularity: "day" });
    await captureGoldenCsv("aggregates-hour", "statisticsAggregates", {
      granularity: "hour",
      format: "csv",
    });
  }, 120_000);

  it("N22 — GET /api/statistics/export CSV: BOM + conteudo exato do golden", async () => {
    const { status, body } = await capture("statisticsExport", { range: "30d" });
    expect(status).toBe(200);
    expect(typeof body).toBe("string");
    expect((body as string).charCodeAt(0)).toBe(0xfeff);
    assertGoldenText("statistics-export-30d", body as string);
  }, 120_000);

  it("GET /api/finance/payback bate com o golden", async () => {
    await captureGoldenJson("payback", "payback");
  }, 60_000);

  it("GET /api/reports/export json/csv/pdf bate com o golden", async () => {
    await captureGoldenJson("reports-json-30d", "reportsExport", {
      format: "json",
      period: "30d",
    });
    const csv = await capture("reportsExport", { format: "csv", period: "30d" });
    expect(csv.status).toBe(200);
    expect(typeof csv.body).toBe("string");
    expect((csv.body as string).charCodeAt(0)).toBe(0xfeff);
    assertGoldenText("reports-csv-30d", csv.body as string);

    const pdf = await capture("reportsExport", { format: "pdf", period: "30d" });
    expect(pdf.status).toBe(200);
    expect(typeof pdf.body).toBe("string");
    assertGolden("reports-pdf-30d", { format: pdf.headers["content-type"], body: pdf.body });
  }, 120_000);

  it("GET /api/battery/health bate com o golden", async () => {
    await captureGoldenJson("battery-health", "batteryHealth");
  }, 60_000);
});
