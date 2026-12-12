import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const {
  mockConfigFindMany,
  mockLogFindMany,
  mockConfigUpdate,
  mockDispatch,
  mockVerifyCron,
} = vi.hoisted(() => ({
  mockConfigFindMany: vi.fn(),
  mockLogFindMany: vi.fn(),
  mockConfigUpdate: vi.fn(),
  mockDispatch: vi.fn(),
  mockVerifyCron: vi.fn(),
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: {
    userConfiguration: { findMany: mockConfigFindMany, update: mockConfigUpdate },
    syncExecutionLog: { findMany: mockLogFindMany },
  },
}));

vi.mock("../../infrastructure/auth/sessionHelper", () => ({
  enforceCsrfProtection: vi.fn(() => true),
  extractUserFromRequest: vi.fn().mockResolvedValue(null),
}));

vi.mock("../../infrastructure/security/cronAuthHelper", () => ({
  constantTimeSecretEquals: vi.fn(() => true),
  verifyCronRequestAuthorization: mockVerifyCron,
}));

vi.mock("../../infrastructure/security/secretMigrationHelper", () => ({
  decryptAndMigrateConfigurationSecrets: vi.fn().mockResolvedValue({
    whatsappApiKey: "",
    telegramBotToken: "",
  }),
}));

vi.mock("../../infrastructure/notifications/NotificationDispatcher", () => ({
  NotificationDispatcher: vi.fn(function () {
    return { dispatchNotification: mockDispatch };
  }),
}));

import handleDailyReportCron from "../../pages/api/cron/daily-report";

const NOW = new Date("2026-12-10T21:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;

function createMockReqRes() {
  const req = {
    method: "POST",
    headers: {},
    query: { force: "true" },
    body: {},
  } as unknown as NextApiRequest;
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
    res: mockRes as unknown as NextApiResponse & { body: unknown; statusCode: number },
  };
}

function log(watts: number, atMs: number) {
  return {
    id: `l-${atMs}`,
    batteryPercentage: 80,
    solarInputWatts: watts,
    outputWatts: 400,
    actionTriggered: "MONITORAMENTO",
    executedAt: new Date(atMs),
  };
}

function config() {
  return {
    id: "cfg-report",
    userId: "user-report",
    energyCostPerKwh: 1.0,
    currencySymbol: "R$",
    batteryCapacityWh: 2048,
    isDailyReportActive: true,
    isNotificationActive: true,
    lastDailyReportSentAt: null,
    dailyReportTime: "21:00",
    atsLifespanCycles: 10000,
    atsCurrentCycles: 0,
    isStormModeActive: false,
    isAutomationActive: true,
    whatsappPhoneNumber: null,
    telegramChatId: null,
    user: { email: "qa@wattflow.test", fullName: "QA" },
  };
}

describe("POST /api/cron/daily-report — energia sample-and-hold", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    mockVerifyCron.mockReturnValue({ isAuthorized: true });
    mockConfigFindMany.mockResolvedValue([config()]);
    mockConfigUpdate.mockResolvedValue({});
    mockDispatch.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("amostragem ao meio-dia: relatório usa 2,00 kWh (não 4,00 da média×span)", async () => {
    // 0 W às 06h, 1000 W às 12h e 13h, 0 W às 14h (desc).
    const logs24h = [
      log(0, NOW.getTime() - 7 * HOUR_MS),
      log(1000, NOW.getTime() - 8 * HOUR_MS),
      log(1000, NOW.getTime() - 9 * HOUR_MS),
      log(0, NOW.getTime() - 15 * HOUR_MS),
    ];
    const monthLogs = [...logs24h].reverse();
    mockLogFindMany
      .mockResolvedValueOnce(logs24h)
      .mockResolvedValueOnce(monthLogs);

    const { req, res } = createMockReqRes();
    await handleDailyReportCron(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    const message = mockDispatch.mock.calls[0][0].message as string;
    expect(message).toContain("Geração Solar Hoje: 2 kWh");
    expect(message).toContain("Economia de Hoje: R$");
  });
});
