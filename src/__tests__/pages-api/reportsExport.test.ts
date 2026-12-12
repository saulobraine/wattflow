import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const {
  mockFindUniqueConfig,
  mockLogFindMany,
  mockLogFindFirst,
  mockDailyFindMany,
  mockResolveDateRange,
  mockConsolidateReport,
  mockGenerateCsv,
} = vi.hoisted(() => ({
  mockFindUniqueConfig: vi.fn(),
  mockLogFindMany: vi.fn(),
  mockLogFindFirst: vi.fn(),
  mockDailyFindMany: vi.fn(),
  mockResolveDateRange: vi.fn(),
  mockConsolidateReport: vi.fn(),
  mockGenerateCsv: vi.fn(),
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: {
    userConfiguration: { findUnique: mockFindUniqueConfig },
    syncExecutionLog: { findMany: mockLogFindMany, findFirst: mockLogFindFirst },
    telemetryDailyAggregate: { findMany: mockDailyFindMany },
  },
}));

vi.mock("../../infrastructure/auth/sessionHelper", () => ({
  extractUserFromRequest: vi.fn().mockResolvedValue({
    provideIdentity: (fn: (id: string) => void) => fn("user-report"),
  }),
}));

vi.mock("../../domain/services/AnalyticalReportService", () => ({
  AnalyticalReportService: {
    getInstance: vi.fn(() => ({
      resolveDateRange: mockResolveDateRange,
      consolidateReport: mockConsolidateReport,
      generateCsv: mockGenerateCsv,
      generatePrintableHtml: vi.fn(() => "<html></html>"),
    })),
  },
}));

import handleReportsExport from "../../pages/api/reports/export";
import { extractUserFromRequest } from "../../infrastructure/auth/sessionHelper";

function createMockReqRes(query: Record<string, string> = {}, method = "GET") {
  const req = { method, headers: {}, query } as unknown as NextApiRequest;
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
    send(payload: unknown) {
      mockRes.body = payload;
      return mockRes;
    },
  };
  return {
    req,
    res: mockRes as unknown as NextApiResponse & {
      body: any;
      statusCode: number;
      headers: Record<string, unknown>;
    },
  };
}

describe("GET /api/reports/export — integração com a janela de telemetria", () => {
  const originalRaw = process.env.TELEMETRY_RAW_RETENTION_DAYS;

  beforeEach(() => {
    vi.clearAllMocks();
    mockFindUniqueConfig.mockResolvedValue({
      id: "cfg-rep",
      energyCostPerKwh: 0.92,
      currencySymbol: "R$",
      isDynamicTariffActive: false,
    });
    mockLogFindMany.mockResolvedValue([]);
    mockLogFindFirst.mockResolvedValue(null);
    mockDailyFindMany.mockResolvedValue([]);
    mockResolveDateRange.mockReturnValue({
      startDate: new Date("2026-12-01T00:00:00.000Z"),
      endDate: new Date("2026-12-15T12:00:00.000Z"),
      periodLabel: "Custom",
    });
    mockConsolidateReport.mockReturnValue({ summary: { totalSolarGeneratedKwh: 0 } });
    mockGenerateCsv.mockReturnValue("\uFEFFData\n");
    vi.mocked(extractUserFromRequest).mockResolvedValue({
      provideIdentity: (fn: (id: string) => void) => fn("user-report"),
    } as unknown as Awaited<ReturnType<typeof extractUserFromRequest>>);
  });

  afterEach(() => {
    if (originalRaw === undefined) {
      delete process.env.TELEMETRY_RAW_RETENTION_DAYS;
    } else {
      process.env.TELEMETRY_RAW_RETENTION_DAYS = originalRaw;
    }
  });

  it("rejeita métodos diferentes de GET com 405", async () => {
    const { req, res } = createMockReqRes({}, "POST");
    await handleReportsExport(req, res);
    expect(res.statusCode).toBe(405);
  });

  it("rejeita requisição não autenticada com 401", async () => {
    vi.mocked(extractUserFromRequest).mockResolvedValueOnce(null);
    const { req, res } = createMockReqRes({ format: "json" });
    await handleReportsExport(req, res);
    expect(res.statusCode).toBe(401);
  });

  it("retorna 404 quando não há configuração", async () => {
    mockFindUniqueConfig.mockResolvedValueOnce(null);
    const { req, res } = createMockReqRes({ format: "json" });
    await handleReportsExport(req, res);
    expect(res.statusCode).toBe(404);
  });

  it("janela longa reconstrói do diário antes de consolidar o relatório", async () => {
    process.env.TELEMETRY_RAW_RETENTION_DAYS = "1";
    mockDailyFindMany.mockResolvedValue([
      {
        bucketStart: new Date("2026-12-01T00:00:00.000Z"),
        avgSolarInputWatts: 500,
        avgOutputWatts: 200,
        avgBatteryPercentage: 66,
        avgBatteryTempCelsius: 24,
      },
    ]);

    const { req, res } = createMockReqRes({ format: "json" });
    await handleReportsExport(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockDailyFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userConfigurationId: "cfg-rep" }),
      })
    );
    // Logs reconstruídos do diário são repassados ao consolidador do relatório.
    const reportedLogs = mockConsolidateReport.mock.calls[0][0].logs;
    expect(reportedLogs).toHaveLength(24);
    expect(mockConsolidateReport).toHaveBeenCalledTimes(1);
  });

  it("exporta CSV com BOM e attachment", async () => {
    const { req, res } = createMockReqRes({ format: "csv" });
    await handleReportsExport(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(String(res.headers["content-disposition"])).toContain("wattflow-relatorio");
    expect(String(res.body).startsWith("\uFEFF")).toBe(true);
  });
});
