import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const {
  mockConfigFindUnique,
  mockLogFindMany,
  mockLogFindFirst,
  mockDailyFindMany,
  mockGetLatestTelemetry,
} = vi.hoisted(() => ({
  mockConfigFindUnique: vi.fn(),
  mockLogFindMany: vi.fn(),
  mockLogFindFirst: vi.fn(),
  mockDailyFindMany: vi.fn(),
  mockGetLatestTelemetry: vi.fn(),
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: {
    userConfiguration: { findUnique: mockConfigFindUnique },
    syncExecutionLog: { findMany: mockLogFindMany, findFirst: mockLogFindFirst },
    telemetryDailyAggregate: { findMany: mockDailyFindMany },
  },
}));

vi.mock("../../infrastructure/auth/sessionHelper", () => ({
  extractUserFromRequest: vi.fn().mockResolvedValue({
    provideIdentity: (fn: (id: string) => void) => fn("user-financial"),
  }),
}));

vi.mock("../../infrastructure/services/LiveTelemetryService", () => ({
  LiveTelemetryService: vi.fn(function () {
    return { syncIfStale: vi.fn().mockResolvedValue(null) };
  }),
}));

vi.mock("../../infrastructure/services/EcoFlowMqttStreamService", () => ({
  EcoFlowMqttStreamService: {
    getInstance: vi.fn(() => ({
      getLatestTelemetry: mockGetLatestTelemetry,
      isStreamConnected: vi.fn().mockReturnValue(true),
    })),
  },
}));

import handleStatistics, { clearStatisticsCache } from "../../pages/api/statistics";

const NOW = new Date("2026-12-10T21:00:00.000Z");
const NOW_MS = NOW.getTime();
const HOUR_MS = 60 * 60 * 1000;

function createMockReqRes() {
  const req = { method: "GET", headers: {}, query: {} } as unknown as NextApiRequest;
  const mockRes = {
    statusCode: 200,
    headers: {} as Record<string, unknown>,
    body: null as unknown,
    setHeader(name: string, value: unknown) {
      mockRes.headers[name.toLowerCase()] = value;
      return mockRes;
    },
    status(code: number) {
      mockRes.statusCode = code;
      return mock;
    },
    json(payload: unknown) {
      mockRes.body = payload;
      return mockRes;
    },
  };
  const mock = mockRes;
  return {
    req,
    res: mockRes as unknown as NextApiResponse & {
      body: { success: boolean; data: { financialSavings: Record<string, number> } };
      statusCode: number;
    },
  };
}

function log(id: string, watts: number, atMs: number) {
  return {
    id,
    batteryPercentage: 80,
    solarInputWatts: watts,
    outputWatts: 400,
    actionTriggered: "MONITORAMENTO",
    executionDetails: null,
    executedAt: new Date(atMs),
    batteryTempCelsius: 30,
    batterySoh: null,
    batteryCycles: null,
  };
}

// Dia atual com uma única amostra (hoje = 0 pelo engine de buckets / fallback).
function configWith(logs: ReturnType<typeof log>[]) {
  return {
    id: "cfg-financial",
    userId: "user-financial",
    energyCostPerKwh: 1.0,
    currencySymbol: "R$",
    batteryCapacityWh: 2048,
    atsCurrentCycles: 120,
    atsLifespanCycles: 10000,
    isDynamicTariffActive: false,
    createdAt: new Date("2026-11-16T00:00:00.000Z"),
    latitude: null,
    longitude: null,
    applianceProfiles: [],
    syncExecutionLogs: logs,
  };
}

describe("/api/statistics — Economia Financeira Real (mês/total medidos)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearStatisticsCache();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    mockGetLatestTelemetry.mockReturnValue({});
    mockDailyFindMany.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("total = soma medida das janelas, sem extrapolação média×dias", async () => {
    // Mês corrente (10/dez): 2 amostras — 1000 W às 12h, 0 W às 13h →
    // sample-and-hold = 1000 W × 1 h = 1,00 kWh.
    const monthLogs = [
      log("m1", 1000, NOW_MS - 9 * HOUR_MS),
      log("m2", 0, NOW_MS - 8 * HOUR_MS),
    ];
    // Mês anterior (20/nov): 500 W por 1 h = 0,50 kWh.
    const priorLogs = [
      log("p1", 500, new Date("2026-11-20T12:00:00.000Z").getTime()),
      log("p2", 0, new Date("2026-11-20T13:00:00.000Z").getTime()),
    ];
    mockConfigFindUnique.mockResolvedValue(configWith([monthLogs[0]]));
    // 1ª chamada do loader = janela do mês; 2ª = janela anterior ao mês.
    mockLogFindMany
      .mockResolvedValueOnce(monthLogs)
      .mockResolvedValueOnce(priorLogs);
    mockLogFindFirst.mockResolvedValue({
      executedAt: new Date("2026-11-20T12:00:00.000Z"),
    });

    const { req, res } = createMockReqRes();
    await handleStatistics(req, res);

    expect(res.statusCode).toBe(200);
    const savings = res.body.data.financialSavings;
    // Antes: totalKwh = média diária do mês (~4,8 kWh/dia no mês parcial de
    // 10 dias) × ~20 dias desde o log mais antigo ≈ 96 kWh fabricados.
    expect(savings.monthKwh).toBe(1.0);
    expect(savings.totalKwh).toBe(1.5);
    expect(savings.monthSavings).toBe(1.0);
    expect(savings.totalSavings).toBe(1.5);
    // Invariantes que a UI assume: hoje ≤ mês ≤ total.
    expect(savings.todayKwh).toBeLessThanOrEqual(savings.monthKwh);
    expect(savings.monthKwh).toBeLessThanOrEqual(savings.totalKwh);
  });

  it("sem histórico anterior ao mês: total = mês (sem inventar dias)", async () => {
    const monthLogs = [
      log("m1", 1000, NOW_MS - 9 * HOUR_MS),
      log("m2", 0, NOW_MS - 8 * HOUR_MS),
    ];
    mockConfigFindUnique.mockResolvedValue(configWith([monthLogs[0]]));
    mockLogFindMany.mockResolvedValue(monthLogs);
    mockLogFindFirst.mockResolvedValue({
      executedAt: new Date("2026-12-05T12:00:00.000Z"),
    });

    const { req, res } = createMockReqRes();
    await handleStatistics(req, res);

    expect(res.statusCode).toBe(200);
    const savings = res.body.data.financialSavings;
    expect(savings.monthKwh).toBe(1.0);
    expect(savings.totalKwh).toBe(1.0);
  });
});
