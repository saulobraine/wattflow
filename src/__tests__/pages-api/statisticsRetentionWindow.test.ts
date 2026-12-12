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
    provideIdentity: (fn: (id: string) => void) => fn("user-window"),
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

const NOW = new Date("2026-12-15T12:00:00.000Z");
const NOW_MS = NOW.getTime();

const SHAPE_KEYS = [
  "currentWatts",
  "currentOutputWatts",
  "netWatts",
  "peakWatts",
  "averageWatts",
  "averageOutputWatts",
  "estimatedEnergyWattHours",
  "estimatedEnergyKwh",
  "estimatedConsumedWattHours",
  "estimatedConsumedKwh",
  "netEnergyWattHours",
  "netEnergyKwh",
  "totalReadingsCount",
  "chartPoints",
  "recentLogs",
  "atsHealth",
  "financialSavings",
  "autonomyEstimate",
  "solarForecast",
  "bmsAnalytics",
  "applianceSimulation",
];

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
      return mockRes;
    },
    json(payload: unknown) {
      mockRes.body = payload;
      return mockRes;
    },
  };
  return {
    req,
    res: mockRes as unknown as NextApiResponse & {
      body: { success: boolean; data: Record<string, unknown> };
      statusCode: number;
    },
  };
}

function todayLogs() {
  return [
    {
      id: "l1",
      batteryPercentage: 80,
      solarInputWatts: 1000,
      outputWatts: 400,
      actionTriggered: "MONITORAMENTO",
      executionDetails: null,
      executedAt: new Date(NOW_MS),
      batteryTempCelsius: 30,
      batterySoh: null,
      batteryCycles: null,
    },
    {
      id: "l2",
      batteryPercentage: 78,
      solarInputWatts: 900,
      outputWatts: 350,
      actionTriggered: "MONITORAMENTO",
      executionDetails: null,
      executedAt: new Date(NOW_MS - 5 * 60 * 1000),
      batteryTempCelsius: 29,
      batterySoh: null,
      batteryCycles: null,
    },
    {
      id: "l3",
      batteryPercentage: 76,
      solarInputWatts: 800,
      outputWatts: 300,
      actionTriggered: "MONITORAMENTO",
      executionDetails: null,
      executedAt: new Date(NOW_MS - 10 * 60 * 1000),
      batteryTempCelsius: 28,
      batterySoh: null,
      batteryCycles: null,
    },
  ];
}

function configWith(logs: ReturnType<typeof todayLogs>) {
  return {
    id: "cfg-window",
    userId: "user-window",
    energyCostPerKwh: 0.92,
    currencySymbol: "R$",
    batteryCapacityWh: 2048,
    atsCurrentCycles: 120,
    atsLifespanCycles: 10000,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    latitude: null,
    longitude: null,
    applianceProfiles: [],
    syncExecutionLogs: logs,
  };
}

describe("/api/statistics — integração bruto vs. agregado diário", () => {
  const originalRaw = process.env.TELEMETRY_RAW_RETENTION_DAYS;

  beforeEach(() => {
    vi.clearAllMocks();
    clearStatisticsCache();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    mockGetLatestTelemetry.mockReturnValue({});
    mockLogFindFirst.mockResolvedValue({ executedAt: new Date("2026-12-01T00:00:00.000Z") });
    mockDailyFindMany.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalRaw === undefined) {
      delete process.env.TELEMETRY_RAW_RETENTION_DAYS;
    } else {
      process.env.TELEMETRY_RAW_RETENTION_DAYS = originalRaw;
    }
  });

  it("janela curta (dentro da retenção) lê direto do bruto, sem consultar o diário", async () => {
    process.env.TELEMETRY_RAW_RETENTION_DAYS = "30";
    const logs = todayLogs();
    mockConfigFindUnique.mockResolvedValue(configWith(logs));
    mockLogFindMany.mockResolvedValue(logs);

    const { req, res } = createMockReqRes();
    await handleStatistics(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockLogFindMany).toHaveBeenCalled();
    expect(mockDailyFindMany).not.toHaveBeenCalled();
    expect(res.body.data.totalReadingsCount).toBe(logs.length);
  });

  it("janela longa (> retenção) sintetiza do diário sem mudar o shape e mantém totalReadingsCount", async () => {
    process.env.TELEMETRY_RAW_RETENTION_DAYS = "1";
    const logs = todayLogs();
    mockConfigFindUnique.mockResolvedValue(configWith(logs));
    mockLogFindMany.mockResolvedValue(logs);
    mockDailyFindMany.mockResolvedValue([
      {
        bucketStart: new Date("2026-12-01T00:00:00.000Z"),
        avgSolarInputWatts: 500,
        avgOutputWatts: 200,
        avgBatteryPercentage: 66,
        avgBatteryTempCelsius: 24,
      },
    ]);

    const { req, res } = createMockReqRes();
    await handleStatistics(req, res);

    expect(res.statusCode).toBe(200);
    // A parcela anterior à retenção do bruto é reconstruída a partir do diário.
    expect(mockDailyFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userConfigurationId: "cfg-window",
          bucketStart: expect.objectContaining({ lt: expect.any(Date) }),
        }),
      })
    );
    // Kiosk: contador de leituras reflete apenas o bruto do dia, intacto.
    expect(res.body.data.totalReadingsCount).toBe(logs.length);
    // Shape inalterado (mesmo contrato de saída do engine).
    expect(Object.keys(res.body.data).sort()).toEqual([...SHAPE_KEYS].sort());
    expect(res.body.success).toBe(true);
  });
});
