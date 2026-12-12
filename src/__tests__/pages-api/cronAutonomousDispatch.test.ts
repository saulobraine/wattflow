import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSetAcOutputState,
  mockFetchDeviceTelemetry,
  mockFindActiveConfigurationByUserId,
  mockFindAllActiveConfigurations,
  mockRecordExecutionLog,
  mockIncrementAtsCycle,
  mockFindLatestExecutionLog,
} = vi.hoisted(() => ({
  mockSetAcOutputState: vi.fn(),
  mockFetchDeviceTelemetry: vi.fn(),
  mockFindActiveConfigurationByUserId: vi.fn(),
  mockFindAllActiveConfigurations: vi.fn(),
  mockRecordExecutionLog: vi.fn(),
  mockIncrementAtsCycle: vi.fn(),
  mockFindLatestExecutionLog: vi.fn(),
}));

vi.mock("../../infrastructure/http/EcoFlowHttpClient", () => ({
  EcoFlowHttpClient: vi.fn(function () {
    return {
      fetchDeviceTelemetry: mockFetchDeviceTelemetry,
      setAcOutputState: mockSetAcOutputState,
      setAcChargingSpeed: vi.fn().mockResolvedValue({ isSuccess: true, feedbackMessage: "ok", appliedWatts: 0 }),
    };
  }),
}));

vi.mock("../../infrastructure/repositories/ConfigurationRepository", () => ({
  ConfigurationRepository: vi.fn(function () {
    return {
      recordExecutionLog: mockRecordExecutionLog,
      findActiveConfigurationByUserId: mockFindActiveConfigurationByUserId,
      findAllActiveConfigurations: mockFindAllActiveConfigurations,
      findLatestExecutionLog: mockFindLatestExecutionLog,
      incrementAtsCycle: mockIncrementAtsCycle,
    };
  }),
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: {},
}));

import handleSync from "../../pages/api/sync";
import { OrchestratorSyncUseCase, type SyncExecutionResult } from "../../application/OrchestratorSyncUseCase";
import { DeviceSerialNumber } from "../../domain/values/DeviceSerialNumber";
import { BatteryLevel } from "../../domain/values/BatteryLevel";
import { SolarGenerationWatts } from "../../domain/values/SolarGenerationWatts";
import { AccessKey } from "../../domain/values/AccessKey";
import { AccessSecret } from "../../domain/values/AccessSecret";
import { EcoFlowCredentials } from "../../domain/models/EcoFlowCredentials";
import { CredentialsBundle } from "../../domain/models/CredentialsBundle";
import { DevicePair } from "../../domain/models/DevicePair";
import { AutomationProfile } from "../../domain/models/AutomationProfile";
import { AutomationThresholdPair } from "../../domain/models/AutomationThresholdPair";
import { PercentageValue } from "../../domain/values/PercentageValue";
import { OrchestratorConfiguration } from "../../domain/models/OrchestratorConfiguration";
import type { NotificationConfig } from "../../infrastructure/notifications/NotificationDispatcher";
import type { EcoFlowTelemetryResult } from "../../infrastructure/http/EcoFlowHttpClient";
import type { RetrievedConfigurationRecord } from "../../infrastructure/repositories/ConfigurationRepository";

// Token cron válido (>=32 chars, timing-safe no handler) — nenhum navegador/sessão envolvido.
const VALID_CRON_SECRET = "cron-autonomous-token-at-least-32ch";

const dummyNotificationConfig: NotificationConfig = {
  telegramBotToken: "",
  telegramChatId: "",
  whatsappPhoneNumber: "",
  whatsappApiKey: "",
  isNotificationActive: false,
};

const device = new DeviceSerialNumber("SN-CRON-AUTO-TEST");

// SOC 95% >= turnOnThreshold 80%, AC atualmente desligado: cenário real do bug
// (cruzamento do teto sem navegador aberto deve comandar exatamente 1x).
function telemetryCrossingThreshold(): EcoFlowTelemetryResult {
  return {
    batteryLevel: new BatteryLevel(95),
    solarWatts: new SolarGenerationWatts(300),
    outputWatts: 0,
    isAcOutputEnabled: false,
  };
}

function buildRecord(recordId: string, userId: string): RetrievedConfigurationRecord {
  const credentials = new EcoFlowCredentials(new AccessKey("ak-test"), new AccessSecret("as-test"));
  const bundle = new CredentialsBundle(credentials);
  const devices = new DevicePair(device);
  const thresholds = new AutomationThresholdPair(new PercentageValue(80), new PercentageValue(30));
  const profile = new AutomationProfile(devices, thresholds);
  const configuration = new OrchestratorConfiguration(bundle, profile);

  return {
    databaseRecordId: recordId,
    userId,
    ecoflowEndpointRegion: "https://api.ecoflow.com",
    isAutomationActive: true,
    notificationConfig: dummyNotificationConfig,
    configuration,
    atsLifespanCycles: 10000,
    atsCurrentCycles: 0,
    atsLastSwitchedAt: null,
    energyCostPerKwh: 0.8,
    currencySymbol: "R$",
    batteryCapacityWh: 2000,
    isStormModeActive: false,
    isDailyReportActive: false,
    dailyReportTime: "08:00",
    lastDailyReportSentAt: null,
    latitude: null,
    longitude: null,
    isAdaptiveHysteresisActive: false,
    minAdaptiveThreshold: 20,
    maxAdaptiveThreshold: 50,
    lastSolarIrradianceMj: null,
    lastSolarForecastCheckAt: null,
    thermalWarningThreshold: 42,
    thermalShutdownThreshold: 48,
    lastBatteryTempCelsius: 25,
    lastBatterySoh: 100,
    lastBatteryCycles: 10,
    maxRecordedBatteryTemp: 25,
    lastBatteryPercentage: 95,
    isDynamicTariffActive: false,
    peakTariffPerKwh: 1,
    intermediateTariffPerKwh: 0.6,
    offPeakTariffPerKwh: 0.4,
    peakStartTime: "18:00",
    peakEndTime: "21:00",
    intermediateStartTime1: "17:00",
    intermediateEndTime1: "18:00",
    intermediateStartTime2: "21:00",
    intermediateEndTime2: "22:00",
    peakReserveThreshold: 20,
    inverterMaxWatts: 2400,
    isAlertOnBlackout: false,
    isAlertOnGridRestore: false,
    isAlertOnOverload: false,
    isAlertOnThermalRisk: false,
    isAlertOnAtsFailure: false,
    alertCooldownMinutes: 10,
    isSmartChargingActive: false,
    minAcChargingWatts: 200,
    maxAcChargingWatts: 1200,
    currentAcChargingWatts: 400,
    chargeOnlyOffPeak: false,
    cloudyPrechargeActive: false,
    lastSmartChargeAdjustAt: null,
  };
}

interface SyncBody {
  success: boolean;
  skipped?: boolean;
  message: string;
  data: SyncExecutionResult | SyncExecutionResult[];
}

function createMockApiResponse(): NextApiResponse & {
  statusCode: number;
  body: SyncBody;
  headers: Record<string, unknown>;
} {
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
    body: SyncBody;
    headers: Record<string, unknown>;
  };
}

function cronRequest(token?: string): NextApiRequest {
  const headers: Record<string, string> = {};
  if (token !== undefined) {
    headers.authorization = `Bearer ${token}`;
  }
  return {
    method: "GET",
    headers,
    query: {},
  } as unknown as NextApiRequest;
}

describe("Cron autonomous dispatch via GET /api/sync (P1 gate 2)", () => {
  const originalCronSecret = process.env.CRON_SECRET_TOKEN;
  const originalDisableLocalCron = process.env.DISABLE_LOCAL_CRON;

  beforeEach(() => {
    vi.clearAllMocks();
    OrchestratorSyncUseCase.resetActiveUserSyncsForTests();
    OrchestratorSyncUseCase.resetLoggedStatesForTests();
    process.env.CRON_SECRET_TOKEN = VALID_CRON_SECRET;
    process.env.DISABLE_LOCAL_CRON = "true";
    mockFindAllActiveConfigurations.mockResolvedValue([buildRecord("cfg-cron-1", "user-cron")]);
    mockFindActiveConfigurationByUserId.mockResolvedValue(buildRecord("cfg-cron-1", "user-cron"));
    mockFetchDeviceTelemetry.mockResolvedValue(telemetryCrossingThreshold());
    mockSetAcOutputState.mockResolvedValue("[EcoFlow] Saída AC ligada com sucesso (moduleType 5 acOutCfg).");
    mockIncrementAtsCycle.mockResolvedValue(1);
    mockFindLatestExecutionLog.mockResolvedValue(null);
    mockRecordExecutionLog.mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET_TOKEN;
    } else {
      process.env.CRON_SECRET_TOKEN = originalCronSecret;
    }
    if (originalDisableLocalCron === undefined) {
      delete process.env.DISABLE_LOCAL_CRON;
    } else {
      process.env.DISABLE_LOCAL_CRON = originalDisableLocalCron;
    }
  });

  it("cron Bearer válido + DISABLE_LOCAL_CRON=true executa executeSyncAll e comanda AC 1x sem sessão", async () => {
    const res = createMockApiResponse();
    await handleSync(cronRequest(VALID_CRON_SECRET), res);

    expect(res.statusCode).toBe(200);
    expect(res.body.skipped).toBeUndefined();
    expect(res.body.success).toBe(true);
    expect(mockFindAllActiveConfigurations).toHaveBeenCalledTimes(1);
    expect(mockSetAcOutputState).toHaveBeenCalledTimes(1);
    expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.any(DeviceSerialNumber), true);

    const results = res.body.data as SyncExecutionResult[];
    expect(results).toHaveLength(1);
    expect(results[0].triggeredAction).toBe("ENABLE_ECOFLOW_AC");
    expect(results[0].switchOutcome).toBe("SWITCHED");
    expect(results[0].hasExecutedSuccessfully).toBe(true);
    expect(results[0].pendingRetry).toBe(false);
  });

  it("sem Bearer: 401 e ZERO dispatch AC", async () => {
    const res = createMockApiResponse();
    await handleSync(cronRequest(undefined), res);

    expect(res.statusCode).toBe(401);
    expect(res.body.success).toBe(false);
    expect(mockSetAcOutputState).not.toHaveBeenCalled();
    expect(mockFindAllActiveConfigurations).not.toHaveBeenCalled();
  });

  it("token inválido: 401 e ZERO dispatch AC", async () => {
    const res = createMockApiResponse();
    await handleSync(cronRequest("token-errado-com-mais-de-32-caracteres"), res);

    expect(res.statusCode).toBe(401);
    expect(res.body.success).toBe(false);
    expect(mockSetAcOutputState).not.toHaveBeenCalled();
    expect(mockFindAllActiveConfigurations).not.toHaveBeenCalled();
  });
});
