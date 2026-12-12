import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const { mockFindUniqueConfig, mockHourlyFindMany, mockDailyFindMany } = vi.hoisted(() => ({
  mockFindUniqueConfig: vi.fn(),
  mockHourlyFindMany: vi.fn(),
  mockDailyFindMany: vi.fn(),
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: {
    userConfiguration: { findUnique: mockFindUniqueConfig },
    telemetryHourlyAggregate: { findMany: mockHourlyFindMany },
    telemetryDailyAggregate: { findMany: mockDailyFindMany },
  },
}));

vi.mock("../../infrastructure/auth/sessionHelper", () => ({
  extractUserFromRequest: vi.fn().mockResolvedValue({
    provideIdentity: (fn: (id: string) => void) => fn("user-agg-test"),
  }),
}));

import handleStatisticsAggregates from "../../pages/api/statistics/aggregates";
import { extractUserFromRequest } from "../../infrastructure/auth/sessionHelper";

function createMockReqRes(query: Record<string, string> = {}, method = "GET") {
  const req = { method, headers: {}, query } as unknown as NextApiRequest;
  const mockRes = {
    statusCode: 200,
    headers: {} as Record<string, string | string[]>,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(key: string, value: string | string[]) {
      this.headers[key.toLowerCase()] = value;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
    send(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return { req, res: mockRes as unknown as NextApiResponse };
}

const sampleBucket = {
  bucketStart: new Date("2026-12-02T09:00:00.000Z"),
  avgSolarInputWatts: 1500,
  avgOutputWatts: 500,
  avgBatteryPercentage: 70,
  avgBatteryTempCelsius: 32,
  minSoc: 60,
  maxSoc: 80,
  minTempCelsius: 30,
  maxTempCelsius: 34,
  solarKwh: 0.75,
  consumptionKwh: 0.25,
  sampleCount: 2,
  acOnMinutes: 30,
};

describe("GET /api/statistics/aggregates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindUniqueConfig.mockResolvedValue({ id: "config-agg-1" });
    mockHourlyFindMany.mockResolvedValue([sampleBucket]);
    mockDailyFindMany.mockResolvedValue([]);
    vi.mocked(extractUserFromRequest).mockResolvedValue({
      provideIdentity: (fn: (id: string) => void) => fn("user-agg-test"),
    } as unknown as Awaited<ReturnType<typeof extractUserFromRequest>>);
  });

  it("rejeita métodos diferentes de GET com 405", async () => {
    const { req, res } = createMockReqRes({}, "POST");
    await handleStatisticsAggregates(req, res);
    expect((res as unknown as { statusCode: number }).statusCode).toBe(405);
  });

  it("rejeita requisição não autenticada com 401", async () => {
    vi.mocked(extractUserFromRequest).mockResolvedValueOnce(null);
    const { req, res } = createMockReqRes();
    await handleStatisticsAggregates(req, res);
    expect((res as unknown as { statusCode: number }).statusCode).toBe(401);
  });

  it("rejeita granularidade inválida com 400", async () => {
    const { req, res } = createMockReqRes({ granularity: "minute" });
    await handleStatisticsAggregates(req, res);
    expect((res as unknown as { statusCode: number }).statusCode).toBe(400);
  });

  it("retorna 404 quando não há configuração", async () => {
    mockFindUniqueConfig.mockResolvedValueOnce(null);
    const { req, res } = createMockReqRes({ granularity: "hour" });
    await handleStatisticsAggregates(req, res);
    expect((res as unknown as { statusCode: number }).statusCode).toBe(404);
  });

  it("retorna 200 com buckets horários em JSON", async () => {
    const { req, res } = createMockReqRes({ granularity: "hour" });
    await handleStatisticsAggregates(req, res);

    const responseObj = res as unknown as {
      statusCode: number;
      body: { success: boolean; granularity: string; buckets: Array<Record<string, unknown>> };
    };
    expect(responseObj.statusCode).toBe(200);
    expect(responseObj.body.success).toBe(true);
    expect(responseObj.body.granularity).toBe("hour");
    expect(responseObj.body.buckets).toHaveLength(1);
    expect(responseObj.body.buckets[0].solarKwh).toBe(0.75);
    expect(responseObj.body.buckets[0].bucketStart).toBe("2026-12-02T09:00:00.000Z");
    expect(mockHourlyFindMany).toHaveBeenCalledTimes(1);
  });

  it("usa o agregado diário quando granularity=day", async () => {
    mockDailyFindMany.mockResolvedValueOnce([sampleBucket]);
    const { req, res } = createMockReqRes({ granularity: "day" });
    await handleStatisticsAggregates(req, res);

    expect(mockDailyFindMany).toHaveBeenCalledTimes(1);
    expect(mockHourlyFindMany).not.toHaveBeenCalled();
    expect((res as unknown as { statusCode: number }).statusCode).toBe(200);
  });

  it("exporta CSV com BOM e cabeçalho de agregados", async () => {
    const { req, res } = createMockReqRes({ granularity: "hour", format: "csv" });
    await handleStatisticsAggregates(req, res);

    const responseObj = res as unknown as {
      statusCode: number;
      headers: Record<string, string>;
      body: string;
    };
    expect(responseObj.statusCode).toBe(200);
    expect(responseObj.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(responseObj.headers["content-disposition"]).toContain("wattflow-agregados-hour");
    expect(responseObj.body.startsWith("\uFEFF")).toBe(true);
    expect(responseObj.body).toContain("Media_Geracao_Solar_W");
  });

  it("rejeita from posterior a to com 400", async () => {
    const { req, res } = createMockReqRes({
      granularity: "hour",
      from: "2026-12-02T12:00:00.000Z",
      to: "2026-12-01T12:00:00.000Z",
    });
    await handleStatisticsAggregates(req, res);
    expect((res as unknown as { statusCode: number }).statusCode).toBe(400);
  });

  it("rejeita datas inválidas em from/to com 400", async () => {
    const { req, res } = createMockReqRes({ granularity: "hour", from: "não-é-data" });
    await handleStatisticsAggregates(req, res);
    expect((res as unknown as { statusCode: number }).statusCode).toBe(400);
  });

  it("sanitiza CSV contra formula injection e faz escape RFC 4180", async () => {
    mockHourlyFindMany.mockResolvedValueOnce([
      {
        ...sampleBucket,
        avgSolarInputWatts: "=2+2" as unknown as number,
        avgOutputWatts: '1,"x"' as unknown as number,
      },
    ]);
    const { req, res } = createMockReqRes({ granularity: "hour", format: "csv" });
    await handleStatisticsAggregates(req, res);

    const body = (res as unknown as { body: string }).body;
    expect(body.startsWith("\uFEFF")).toBe(true);
    expect(body).toContain("'=2+2");
    expect(body).toContain('"1,""x"""');
  });

  it("escopa os agregados apenas à configuração do próprio usuário (IDOR)", async () => {
    const { req, res } = createMockReqRes({
      granularity: "hour",
      userConfigurationId: "cfg-de-outro",
    });
    await handleStatisticsAggregates(req, res);

    expect((res as unknown as { statusCode: number }).statusCode).toBe(200);
    expect(mockFindUniqueConfig).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "user-agg-test" } })
    );
    expect(mockHourlyFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userConfigurationId: "config-agg-1" }),
      })
    );
    expect(mockHourlyFindMany).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userConfigurationId: "cfg-de-outro" }),
      })
    );
  });
});
