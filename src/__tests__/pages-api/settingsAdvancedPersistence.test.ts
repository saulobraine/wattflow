import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockUserFindUnique, mockFindUnique, mockUpsert, mockStopStream } = vi.hoisted(() => ({
  mockUserFindUnique: vi.fn(),
  mockFindUnique: vi.fn(),
  mockUpsert: vi.fn(),
  mockStopStream: vi.fn(),
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: {
    user: { findUnique: mockUserFindUnique },
    userConfiguration: { findUnique: mockFindUnique, upsert: mockUpsert },
  },
}));

vi.mock("../../infrastructure/services/EcoFlowMqttStreamService", () => ({
  EcoFlowMqttStreamService: {
    getInstance: vi.fn(() => ({ stopStream: mockStopStream })),
  },
}));

import handleSettings from "../../pages/api/settings";
import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";
import { SESSION_COOKIE_NAME } from "../../infrastructure/auth/sessionHelper";
import { encryptSecret } from "../../infrastructure/security/encryptionHelper";
import { settingsPostBodySchema } from "../../infrastructure/security/apiSchemas";

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const VALID_ENCRYPTION_KEY = "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";
const USER_ID = "usr-advanced-1";

function createMockApiResponse() {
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
      this.headers[key] = val;
      return this;
    }),
  };
  return res as unknown as NextApiResponse & {
    statusCode: number;
    body: Record<string, unknown>;
    headers: Record<string, unknown>;
  };
}

function buildCookieHeader(): string {
  const tokenService = new AuthenticationTokenService(VALID_AUTH_SECRET);
  const token = tokenService.createSessionToken(USER_ID, "adv@wattflow.local");
  let raw = "";
  token.transferToken((t) => {
    raw = t;
  });
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(raw)}`;
}

function buildExistingConfig() {
  return {
    userId: USER_ID,
    ecoflowEndpointRegion: "https://api.ecoflow.com",
    ecoflowAccessKey: "ecoflow-ak",
    ecoflowSerialNumber: "R601ZAB99999",
    ecoflowAccessSecret: encryptSecret("ecoflow-secret"),
    tuyaAccessSecret: "",
    telegramBotToken: "",
    whatsappApiKey: "",
    hysteresisWindowMinutes: 12,
    dailyReportMetricGeneration: true,
    dailyReportMetricSavings: true,
    dailyReportMetricAtsCycles: true,
    dailyReportMetricSoc: true,
    criticalAlertChannel: "#wattflow-alertas-criticos",
  };
}

describe("Persistência de estados avançados de /api/settings (Fase 2)", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;
  const originalEncryptionKey = process.env.ENCRYPTION_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
    mockUserFindUnique.mockResolvedValue({
      id: USER_ID,
      email: "adv@wattflow.local",
      tokenVersion: 0,
    });
    mockUpsert.mockResolvedValue({ id: "cfg-1" });
  });

  afterEach(() => {
    if (originalAuthSecret === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = originalAuthSecret;
    }
    if (originalEncryptionKey === undefined) {
      delete process.env.ENCRYPTION_KEY;
    } else {
      process.env.ENCRYPTION_KEY = originalEncryptionKey;
    }
  });

  it("GET devolve os campos persistidos (com defaults/nullabilidade)", async () => {
    mockFindUnique.mockResolvedValue(buildExistingConfig());
    const res = createMockApiResponse();

    await handleSettings(
      { method: "GET", headers: { cookie: buildCookieHeader() } } as unknown as NextApiRequest,
      res
    );

    expect(res.statusCode).toBe(200);
    const data = (res.body as { data: Record<string, unknown> }).data;
    expect(data.hysteresisWindowMinutes).toBe(12);
    expect(data.dailyReportMetricGeneration).toBe(true);
    expect(data.dailyReportMetricSoc).toBe(true);
    expect(data.criticalAlertChannel).toBe("#wattflow-alertas-criticos");
    // B1: GET sem maxAcChargingWatts persistido devolve o default 1200, nunca 0.
    expect(data.maxAcChargingWatts).toBe(1200);
    expect(data.ecoFlowStatus).toBeNull();
  });

  it("POST grava hysteresisWindowMinutes, métricas do relatório noturno e canal de alertas", async () => {
    mockFindUnique.mockResolvedValue(buildExistingConfig());
    const res = createMockApiResponse();

    await handleSettings(
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "sec-fetch-site": "same-origin",
          cookie: buildCookieHeader(),
        },
        body: {
          hysteresisWindowMinutes: 30,
          dailyReportMetricGeneration: false,
          dailyReportMetricSavings: false,
          dailyReportMetricAtsCycles: true,
          dailyReportMetricSoc: false,
          criticalAlertChannel: "#ops-alerts",
        },
      } as unknown as NextApiRequest,
      res
    );

    expect(res.statusCode).toBe(200);
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          hysteresisWindowMinutes: 30,
          dailyReportMetricGeneration: false,
          dailyReportMetricSavings: false,
          dailyReportMetricSoc: false,
          criticalAlertChannel: "#ops-alerts",
        }),
        create: expect.objectContaining({
          hysteresisWindowMinutes: 30,
          criticalAlertChannel: "#ops-alerts",
        }),
      })
    );
  });

  it("schema rejeita janela de histerese fora de 2..30 min e canal vazio", () => {
    expect(settingsPostBodySchema.safeParse({ hysteresisWindowMinutes: 1 }).success).toBe(false);
    expect(settingsPostBodySchema.safeParse({ hysteresisWindowMinutes: 31 }).success).toBe(false);
    expect(settingsPostBodySchema.safeParse({ criticalAlertChannel: "   " }).success).toBe(false);
    expect(settingsPostBodySchema.safeParse({ hysteresisWindowMinutes: 2 }).success).toBe(true);
    expect(settingsPostBodySchema.safeParse({ hysteresisWindowMinutes: 30 }).success).toBe(true);
  });
});