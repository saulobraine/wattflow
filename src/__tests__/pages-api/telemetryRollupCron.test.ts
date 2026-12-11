import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextApiRequest, NextApiResponse } from "next";

const {
  mockVerifyCron,
  mockExtractUser,
  mockEnforceCsrf,
  mockRunRollup,
  mockPruneHourly,
} = vi.hoisted(() => ({
  mockVerifyCron: vi.fn(),
  mockExtractUser: vi.fn(),
  mockEnforceCsrf: vi.fn(),
  mockRunRollup: vi.fn(),
  mockPruneHourly: vi.fn(),
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: { userConfiguration: { findUnique: vi.fn() } },
}));

vi.mock("../../infrastructure/auth/sessionHelper", () => ({
  extractUserFromRequest: mockExtractUser,
  enforceCsrfProtection: mockEnforceCsrf,
}));

vi.mock("../../infrastructure/security/cronAuthHelper", () => ({
  verifyCronRequestAuthorization: mockVerifyCron,
}));

vi.mock("../../infrastructure/services/TelemetryRetentionService", () => ({
  runTelemetryRollup: mockRunRollup,
  pruneHourlyAggregates: mockPruneHourly,
}));

import handleTelemetryRollupCron from "../../pages/api/cron/telemetry-rollup";

function createMockReqRes(query: Record<string, string> = {}, method = "POST") {
  const req = { method, headers: {}, query, body: {} } as unknown as NextApiRequest;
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
  };
  return { req, res: mockRes as unknown as NextApiResponse };
}

describe("POST /api/cron/telemetry-rollup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifyCron.mockReturnValue({ hasValidSecretConfigured: true, isAuthorized: true });
    mockExtractUser.mockResolvedValue(null);
    mockEnforceCsrf.mockReturnValue(true);
    mockRunRollup.mockResolvedValue({
      configurationsProcessed: 1,
      hourlyBucketsCreated: 2,
      dailyBucketsUpserted: 1,
      rawRowsDeleted: 0,
    });
    mockPruneHourly.mockResolvedValue(0);
  });

  it("rejeita quando nem cron nem sessão válidos (401)", async () => {
    mockVerifyCron.mockReturnValueOnce({ hasValidSecretConfigured: true, isAuthorized: false });
    const { req, res } = createMockReqRes();
    await handleTelemetryRollupCron(req, res);
    expect((res as unknown as { statusCode: number }).statusCode).toBe(401);
    expect(mockRunRollup).not.toHaveBeenCalled();
  });

  it("from/to explícitos forçam backfill=true e NÃO podam", async () => {
    const { req, res } = createMockReqRes({
      from: "2026-11-01T00:00:00.000Z",
      to: "2026-12-02T00:00:00.000Z",
    });
    await handleTelemetryRollupCron(req, res);

    expect(mockRunRollup).toHaveBeenCalledTimes(1);
    const args = mockRunRollup.mock.calls[0][1];
    expect(args.backfill).toBe(true);
    expect(args.from).toBeInstanceOf(Date);
    expect(args.to).toBeInstanceOf(Date);
    expect(mockPruneHourly).not.toHaveBeenCalled();

    const responseObj = res as unknown as {
      statusCode: number;
      body: { message: string; hourlyAggregatesPruned: number };
    };
    expect(responseObj.statusCode).toBe(200);
    expect(responseObj.body.message).toContain("Backfill");
    expect(responseObj.body.hourlyAggregatesPruned).toBe(0);
  });

  it("sem from/to mantém o ciclo normal (poda horária chamada)", async () => {
    const { req, res } = createMockReqRes();
    await handleTelemetryRollupCron(req, res);

    const args = mockRunRollup.mock.calls[0][1];
    expect(args.backfill).toBe(false);
    expect(mockPruneHourly).toHaveBeenCalledTimes(1);
  });

  it("retorna 500 com mensagem genérica (não vaza error.message)", async () => {
    mockRunRollup.mockRejectedValueOnce(new Error("detalhe interno sensível"));
    const { req, res } = createMockReqRes();
    await handleTelemetryRollupCron(req, res);

    const responseObj = res as unknown as { statusCode: number; body: { message: string } };
    expect(responseObj.statusCode).toBe(500);
    expect(responseObj.body.message).toBe("Erro interno ao executar o rollup de telemetria.");
    expect(responseObj.body.message).not.toContain("sensível");
  });
});