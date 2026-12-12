import type { PrismaClient } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockFetchDeviceTelemetry,
  mockSetAcOutputState,
  mockSetAcChargingSpeed,
  mockFindActiveConfigurationByUserId,
  mockFindLatestExecutionLog,
  mockFindLatestAtsTransitionLog,
  mockTryClaimAtsSwitch,
  mockRecordExecutionLog,
  mockIncrementAtsCycle,
  mockRollbackAtsSwitchClaim,
} = vi.hoisted(() => ({
  mockFetchDeviceTelemetry: vi.fn(),
  mockSetAcOutputState: vi.fn(),
  mockSetAcChargingSpeed: vi.fn(),
  mockFindActiveConfigurationByUserId: vi.fn(),
  mockFindLatestExecutionLog: vi.fn(),
  mockFindLatestAtsTransitionLog: vi.fn(),
  mockTryClaimAtsSwitch: vi.fn(),
  mockRecordExecutionLog: vi.fn(),
  mockIncrementAtsCycle: vi.fn(),
  mockRollbackAtsSwitchClaim: vi.fn(),
}));

vi.mock("../../http/EcoFlowHttpClient", () => ({
  EcoFlowHttpClient: vi.fn(function () {
    return {
      fetchDeviceTelemetry: mockFetchDeviceTelemetry,
      setAcOutputState: mockSetAcOutputState,
      setAcChargingSpeed: mockSetAcChargingSpeed,
    };
  }),
}));

vi.mock("../../repositories/ConfigurationRepository", () => ({
  ConfigurationRepository: vi.fn(function () {
    return {
      findActiveConfigurationByUserId: mockFindActiveConfigurationByUserId,
      findLatestExecutionLog: mockFindLatestExecutionLog,
      findLatestAtsTransitionLog: mockFindLatestAtsTransitionLog,
      tryClaimAtsSwitch: mockTryClaimAtsSwitch,
      recordExecutionLog: mockRecordExecutionLog,
      incrementAtsCycle: mockIncrementAtsCycle,
      rollbackAtsSwitchClaim: mockRollbackAtsSwitchClaim,
    };
  }),
}));

import { OrchestratorSyncUseCase } from "../../../application/OrchestratorSyncUseCase";
import type { RetrievedConfigurationRecord } from "../../repositories/ConfigurationRepository";
import { AccessKey } from "../../../domain/values/AccessKey";
import { AccessSecret } from "../../../domain/values/AccessSecret";
import { DeviceSerialNumber } from "../../../domain/values/DeviceSerialNumber";
import { EcoFlowCredentials } from "../../../domain/models/EcoFlowCredentials";
import { AutomationThresholdPair } from "../../../domain/models/AutomationThresholdPair";
import { PercentageValue } from "../../../domain/values/PercentageValue";
import { AutomationProfile } from "../../../domain/models/AutomationProfile";
import { DevicePair } from "../../../domain/models/DevicePair";
import { CredentialsBundle } from "../../../domain/models/CredentialsBundle";
import { OrchestratorConfiguration } from "../../../domain/models/OrchestratorConfiguration";
import { NotificationDispatcher } from "../../notifications/NotificationDispatcher";
import {
  isWithinDaylightWindow,
  OpenMeteoSolarForecastService,
  type SolarForecastResult,
} from "../OpenMeteoSolarForecastService";
import { EcoFlowMqttStreamService } from "../EcoFlowMqttStreamService";

// Todos os tempos aqui carregam o offset (-03:00) para representar HORARIOS LOCAL do
// usuario, assim os testes valem com TZ=UTC (CI) e TZ=America/Sao_Paulo (dev).
const NIGHT_TIME = new Date("2026-11-21T22:00:00-03:00");
const DAY_TIME = new Date("2026-11-21T12:00:00-03:00");

function buildRecord(
  recordId: string,
  overrides: Partial<RetrievedConfigurationRecord> = {}
): RetrievedConfigurationRecord {
  const credentials = new EcoFlowCredentials(new AccessKey("ak-night"), new AccessSecret("as-night"));
  const bundle = new CredentialsBundle(credentials);
  const devices = new DevicePair(new DeviceSerialNumber("SN-NIGHT-TEST"));
  const thresholds = new AutomationThresholdPair(new PercentageValue(85), new PercentageValue(30));
  const configuration = new OrchestratorConfiguration(bundle, new AutomationProfile(devices, thresholds));

  return {
    databaseRecordId: recordId,
    ecoflowEndpointRegion: "https://api.ecoflow.com",
    isAutomationActive: false,
    notificationConfig: {
      telegramBotToken: "",
      telegramChatId: "",
      whatsappPhoneNumber: "",
      whatsappApiKey: "",
      isNotificationActive: false,
    },
    configuration,
    lastBatteryPercentage: 60,
    isDaylightOnlyActive: true,
    latitude: null,
    longitude: null,
    ...overrides,
  } as unknown as RetrievedConfigurationRecord;
}

function buildUserState(overrides: Record<string, unknown> = {}) {
  return {
    client: null,
    latestTelemetry: {
      batteryPercentage: 85,
      solarInputWatts: 0,
      outputWatts: 90,
      isAcOutputEnabled: true,
      updatedAt: new Date(),
      batteryTempCelsius: 25,
    },
    subscribedTopic: null,
    lastPersistTimeMs: 0,
    lastPersistedAcState: null,
    isConnecting: false,
    lastEvaluatedSoc: null,
    lastEvaluatedAcState: null,
    lastEvaluationTimeMs: 0,
    isEvaluatingAutomation: false,
    isDaylightOnlyActive: true,
    latitude: null,
    longitude: null,
    sunrise: "06:00",
    sunset: "18:00",
    lastSolarCheckTimeMs: 0,
    ...overrides,
  };
}

function buildStreamConfig(userId: string) {
  return {
    userId,
    credentials: new EcoFlowCredentials(new AccessKey("ak-night"), new AccessSecret("as-night")),
    serialNumber: new DeviceSerialNumber("SN-NIGHT-TEST"),
    baseApiUrl: "https://api.ecoflow.com",
    databaseClient: {
      userConfiguration: { findUnique: vi.fn().mockResolvedValue({ id: "cfg-night" }) },
    } as unknown as PrismaClient,
    userConfigurationId: "cfg-night",
    isDaylightOnlyActive: true,
    sunrise: "06:00",
    sunset: "18:00",
  };
}

function mockForecast(sunrise: string, sunset: string, isDaylight: boolean): void {
  vi.spyOn(OpenMeteoSolarForecastService.getInstance(), "getForecast").mockResolvedValue({
    irradianceMj: 15,
    sunshineDurationSeconds: 28000,
    weatherCode: 1,
    expectationLevel: "SOLAR_GOOD",
    effectiveTurnOffThreshold: 25,
    forecastDate: "2026-11-21",
    isCached: false,
    fetchedAt: new Date(),
    forecastSummary: "Previsão de teste",
    peakSunHours: 4.2,
    irradianceKwhM2: 4.2,
    estimatedDailyGenerationKwh: 3.5,
    sunrise,
    sunset,
    isDaylight,
  } as SolarForecastResult);
}

const buildOrchestratorRepo = (record: RetrievedConfigurationRecord) => ({
  findActiveConfigurationByUserId: vi.fn().mockResolvedValue(record),
  findLatestExecutionLog: mockFindLatestExecutionLog,
  findLatestAtsTransitionLog: mockFindLatestAtsTransitionLog,
  tryClaimAtsSwitch: mockTryClaimAtsSwitch,
  recordExecutionLog: mockRecordExecutionLog,
  incrementAtsCycle: mockIncrementAtsCycle,
  rollbackAtsSwitchClaim: mockRollbackAtsSwitchClaim,
});

describe("Comutação noturna da ATS (fim da janela solar)", () => {
  let dispatchNotificationSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    OrchestratorSyncUseCase.resetLoggedStatesForTests();
    EcoFlowMqttStreamService.getInstance().stopStream();

    mockSetAcOutputState.mockResolvedValue("SUCCESS");
    mockSetAcChargingSpeed.mockResolvedValue(true);
    mockFetchDeviceTelemetry.mockResolvedValue({
      batteryLevel: { transferBatteryPercentage: (cb: (n: number) => void) => cb(80) },
      solarWatts: { transferNumericWatts: (cb: (n: number) => void) => cb(0) },
      outputWatts: 80,
      isAcOutputEnabled: true,
    });
    mockTryClaimAtsSwitch.mockResolvedValue({ claimed: true });
    mockRecordExecutionLog.mockResolvedValue(undefined);
    mockIncrementAtsCycle.mockResolvedValue(1);
    mockFindLatestExecutionLog.mockResolvedValue(null);
    mockFindLatestAtsTransitionLog.mockResolvedValue(null);
    mockRollbackAtsSwitchClaim.mockResolvedValue(undefined);

    dispatchNotificationSpy = vi
      .spyOn(NotificationDispatcher.prototype, "dispatchNotification")
      .mockResolvedValue({
        telegramSuccess: false,
        whatsappSuccess: false,
        summaryMessage: "notificação simulada",
      });
  });

  afterEach(() => {
    vi.useRealTimers();
    EcoFlowMqttStreamService.getInstance().stopStream();
  });

  describe("Caminho MQTT (EcoFlowMqttStreamService.evaluateAutomationThrottled)", () => {
    it("comuta exatamente 1x e alerta GRID à noite com a saída AC ligada", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-mqtt-night-on", { lastBatteryPercentage: 85 });
      mockFindActiveConfigurationByUserId.mockResolvedValue(record);

      const userState = buildUserState();
      await (EcoFlowMqttStreamService.getInstance() as any).evaluateAutomationThrottled(
        userState,
        buildStreamConfig("user-mqtt-night-on")
      );

      expect(mockSetAcOutputState).toHaveBeenCalledTimes(1);
      expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.any(DeviceSerialNumber), false);
      expect(mockRecordExecutionLog).toHaveBeenCalledTimes(1);
      expect(mockRecordExecutionLog).toHaveBeenCalledWith(
        "rec-mqtt-night-on",
        85,
        "DISABLE_ECOFLOW_AC",
        expect.any(String),
        0,
        0
      );
      expect(dispatchNotificationSpy).toHaveBeenCalledWith(
        expect.objectContaining({ actionState: "GRID" }),
        expect.anything()
      );
      // Sem mutação otimista do snapshot: próximo payload MQTT reconcilia o estado real.
      expect(userState.latestTelemetry.isAcOutputEnabled).toBe(true);
      // lastEvaluatedAcState não é atualizado em ENABLE/DISABLE (só reconcilia via payload).
      expect(userState.lastEvaluatedAcState).toBeNull();
    });

    it("não chama a API à noite quando a saída AC já está desligada", async () => {
      vi.setSystemTime(NIGHT_TIME);
      mockFindActiveConfigurationByUserId.mockResolvedValue(buildRecord("rec-mqtt-night-off"));

      const userState = buildUserState({
        latestTelemetry: {
          batteryPercentage: 85,
          solarInputWatts: 0,
          outputWatts: 0,
          isAcOutputEnabled: false,
          updatedAt: new Date(),
        },
      });
      await (EcoFlowMqttStreamService.getInstance() as any).evaluateAutomationThrottled(
        userState,
        buildStreamConfig("user-mqtt-night-off")
      );

      expect(mockSetAcOutputState).not.toHaveBeenCalled();
      expect(mockRecordExecutionLog).not.toHaveBeenCalled();
      expect(mockTryClaimAtsSwitch).not.toHaveBeenCalled();
      expect(userState.lastEvaluationTimeMs).toBe(0);
    });

    it("não comuta à noite quando não há leitura do estado AC (não adivinha)", async () => {
      vi.setSystemTime(NIGHT_TIME);
      mockFindActiveConfigurationByUserId.mockResolvedValue(buildRecord("rec-mqtt-night-unknown"));

      const userState = buildUserState({
        latestTelemetry: {
          batteryPercentage: 85,
          solarInputWatts: 0,
          outputWatts: 0,
          isAcOutputEnabled: null,
          updatedAt: new Date(),
        },
      });
      await (EcoFlowMqttStreamService.getInstance() as any).evaluateAutomationThrottled(
        userState,
        buildStreamConfig("user-mqtt-night-unknown")
      );

      expect(mockSetAcOutputState).not.toHaveBeenCalled();
      expect(mockRecordExecutionLog).not.toHaveBeenCalled();
      expect(mockTryClaimAtsSwitch).not.toHaveBeenCalled();
    });

    it("mantém o comportamento diurno intacto (avalia normalmente dentro da janela solar)", async () => {
      vi.setSystemTime(DAY_TIME);
      mockForecast("05:30", "18:30", true);
      mockFindActiveConfigurationByUserId.mockResolvedValue(buildRecord("rec-mqtt-day"));

      const userState = buildUserState({
        latestTelemetry: {
          batteryPercentage: 50,
          solarInputWatts: 300,
          outputWatts: 40,
          isAcOutputEnabled: false,
          updatedAt: new Date(),
        },
      });
      await (EcoFlowMqttStreamService.getInstance() as any).evaluateAutomationThrottled(
        userState,
        buildStreamConfig("user-mqtt-day")
      );

      expect(mockRecordExecutionLog).toHaveBeenCalledWith(
        "rec-mqtt-day",
        50,
        "MONITORAMENTO",
        expect.any(String),
        300,
        40
      );
      expect(mockSetAcOutputState).not.toHaveBeenCalled();
    });
  });

  describe("Caminho HTTP/cron (OrchestratorSyncUseCase.executeSyncForUser)", () => {
    it("comuta com telemetria MQTT informando AC ligado e bateria 100% (sem gate de bateria)", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-http-battery-100", { lastBatteryPercentage: 100 });
      const repo = buildOrchestratorRepo(record);
      const useCase = new OrchestratorSyncUseCase(repo as any, "https://api.ecoflow.com");

      const result = await useCase.executeSyncForUser("user-http-battery-100", {
        batteryPercentage: 100,
        solarWatts: 0,
        outputWatts: 150,
        isAcOutputEnabled: true,
      });

      expect(result.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
      expect(mockSetAcOutputState).toHaveBeenCalledTimes(1);
      expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.any(DeviceSerialNumber), false);

      // Idempotência: um segundo ciclo imediato não repete a comutação
      const secondResult = await useCase.executeSyncForUser("user-http-battery-100", {
        batteryPercentage: 100,
        solarWatts: 0,
        outputWatts: 150,
        isAcOutputEnabled: true,
      });
      expect(secondResult.triggeredAction).toBe("NONE");
      expect(mockSetAcOutputState).toHaveBeenCalledTimes(1);
    });

    it("resolve pelo último log de TRANSIÇÃO da ATS mesmo com MONITORAMENTO mais recente (N2)", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-http-last-log", { lastBatteryPercentage: 70 });
      const repo = buildOrchestratorRepo(record);
      // Caminho diurno grava MONITORAMENTO a cada variação de SOC >= 1% / 5min:
      mockFindLatestExecutionLog.mockResolvedValue({
        batteryPercentage: 71,
        actionTriggered: "MONITORAMENTO",
        executedAt: new Date(NIGHT_TIME.getTime() - 30_000),
      });
      // A última TRANSICAO real da ATS (mais antiga que o MONITORAMENTO) é o ENABLE:
      mockFindLatestAtsTransitionLog.mockResolvedValue({
        batteryPercentage: 70,
        actionTriggered: "ENABLE_ECOFLOW_AC",
        executedAt: new Date(NIGHT_TIME.getTime() - 60_000),
      });

      const useCase = new OrchestratorSyncUseCase(repo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-http-last-log");

      expect(result.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
      expect(result.isDaylightStandby).toBe(true);
      expect(mockFetchDeviceTelemetry).not.toHaveBeenCalled();
      expect(mockSetAcOutputState).toHaveBeenCalledTimes(1);
      expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.any(DeviceSerialNumber), false);
      expect(mockRecordExecutionLog).toHaveBeenCalledWith(
        "rec-http-last-log",
        70,
        "DISABLE_ECOFLOW_AC",
        expect.any(String),
        0,
        0
      );
    });

    it("não comuta quando o último log de TRANSIÇÃO é inconclusivo ou ausente (fail-safe)", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-http-inconclusive", { lastBatteryPercentage: 55 });
      const repo = buildOrchestratorRepo(record);
      mockFindLatestAtsTransitionLog.mockResolvedValue(null);
      mockFindLatestExecutionLog.mockResolvedValue({
        batteryPercentage: 55,
        actionTriggered: "MONITORAMENTO",
        executedAt: new Date(NIGHT_TIME.getTime() - 10_000),
      });

      const useCase = new OrchestratorSyncUseCase(repo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-http-inconclusive");

      expect(result.triggeredAction).toBe("NONE");
      expect(result.isDaylightStandby).toBe(true);
      expect(mockSetAcOutputState).not.toHaveBeenCalled();
      expect(mockTryClaimAtsSwitch).not.toHaveBeenCalled();
    });

    it("não reemite a comutação quando a última transição já foi AC->REDE (STORM_MODE_RESERVE) - B1", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-b1-storm", { lastBatteryPercentage: 60 });
      mockFindActiveConfigurationByUserId.mockResolvedValue(record);
      mockFindLatestAtsTransitionLog.mockResolvedValue({
        batteryPercentage: 60,
        actionTriggered: "STORM_MODE_RESERVE",
        executedAt: new Date(NIGHT_TIME.getTime() - 120_000),
      });

      const useCase = new OrchestratorSyncUseCase(buildOrchestratorRepo(record) as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-b1-storm");

      expect(result.triggeredAction).toBe("NONE");
      expect(result.isDaylightStandby).toBe(true);
      expect(mockSetAcOutputState).not.toHaveBeenCalled();
      expect(mockTryClaimAtsSwitch).not.toHaveBeenCalled();
      expect(mockRecordExecutionLog).not.toHaveBeenCalled();
    });

    it("não reemite a comutação quando a última transição é o alias legado BATTERY_LOW_RECHARGE - B1", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-b1-low", { lastBatteryPercentage: 45 });
      mockFindActiveConfigurationByUserId.mockResolvedValue(record);
      mockFindLatestAtsTransitionLog.mockResolvedValue({
        batteryPercentage: 45,
        actionTriggered: "BATTERY_LOW_RECHARGE",
        executedAt: new Date(NIGHT_TIME.getTime() - 60_000),
      });

      const useCase = new OrchestratorSyncUseCase(buildOrchestratorRepo(record) as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-b1-low");

      expect(result.triggeredAction).toBe("NONE");
      expect(mockSetAcOutputState).not.toHaveBeenCalled();
      expect(mockTryClaimAtsSwitch).not.toHaveBeenCalled();
    });

    it("comuta quando a última transição é o alias legado BATTERY_HIGH_DISCHARGE (saída AC ligada) - B1", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-b1-high", { lastBatteryPercentage: 90 });
      mockFindActiveConfigurationByUserId.mockResolvedValue(record);
      mockFindLatestAtsTransitionLog.mockResolvedValue({
        batteryPercentage: 90,
        actionTriggered: "BATTERY_HIGH_DISCHARGE",
        executedAt: new Date(NIGHT_TIME.getTime() - 60_000),
      });

      const useCase = new OrchestratorSyncUseCase(buildOrchestratorRepo(record) as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-b1-high");

      expect(result.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
      expect(mockSetAcOutputState).toHaveBeenCalledTimes(1);
      expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.any(DeviceSerialNumber), false);
      expect(mockTryClaimAtsSwitch).toHaveBeenCalledTimes(1);
    });

    it("falha da API não registra DISABLE_ECOFLOW_AC e permite retentativa no ciclo seguinte", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-http-retry", { lastBatteryPercentage: 65 });
      const repo = buildOrchestratorRepo(record);
      const lastTransitionAt = new Date(NIGHT_TIME.getTime() - 3_600_000);
      mockFindLatestAtsTransitionLog.mockResolvedValue({
        batteryPercentage: 65,
        actionTriggered: "ENABLE_ECOFLOW_AC",
        executedAt: lastTransitionAt,
      });

      const useCase = new OrchestratorSyncUseCase(repo as any, "https://api.ecoflow.com");
      mockSetAcOutputState.mockRejectedValueOnce(new Error("EcoFlow indisponível"));

      const failedResult = await useCase.executeSyncForUser("user-http-retry", {
        batteryPercentage: 65,
        solarWatts: 0,
        outputWatts: 100,
        isAcOutputEnabled: true,
      });

      expect(failedResult.triggeredAction).toBe("NONE");
      expect(failedResult.isDaylightStandby).toBe(true);
      expect(mockRecordExecutionLog).not.toHaveBeenCalled();
      // N1: falha da API desfaz o claim (ciclos + horário de comutação)
      expect(mockRollbackAtsSwitchClaim).toHaveBeenCalledTimes(1);
      expect(mockRollbackAtsSwitchClaim).toHaveBeenCalledWith("rec-http-retry", lastTransitionAt);
      // N1: com tryClaimAtsSwitch presente o contador de ciclos nunca é incrementado no caminho noturno
      expect(mockIncrementAtsCycle).not.toHaveBeenCalled();

      const retryResult = await useCase.executeSyncForUser("user-http-retry", {
        batteryPercentage: 65,
        solarWatts: 0,
        outputWatts: 100,
        isAcOutputEnabled: true,
      });

      // N1: sem trava de 15s um novo claim é feito imediatamente no ciclo seguinte
      expect(mockTryClaimAtsSwitch).toHaveBeenCalledTimes(2);
      expect(retryResult.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
      expect(mockSetAcOutputState).toHaveBeenCalledTimes(2);
      expect(mockRecordExecutionLog).toHaveBeenCalledTimes(1);
      expect(mockRecordExecutionLog).toHaveBeenCalledWith(
        "rec-http-retry",
        65,
        "DISABLE_ECOFLOW_AC",
        expect.any(String),
        0,
        0
      );
    });

    it("falha silenciosa da API (mensagem de erro sem exceção) não registra DISABLE_ECOFLOW_AC, não alerta GRID e libera retry", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-http-silent-failure", { lastBatteryPercentage: 70 });
      const repo = buildOrchestratorRepo(record);
      const lastTransitionAt = new Date(NIGHT_TIME.getTime() - 3_600_000);
      mockFindLatestAtsTransitionLog.mockResolvedValue({
        batteryPercentage: 70,
        actionTriggered: "ENABLE_ECOFLOW_AC",
        executedAt: lastTransitionAt,
      });

      const useCase = new OrchestratorSyncUseCase(repo as any, "https://api.ecoflow.com");
      mockSetAcOutputState.mockResolvedValueOnce(
        "[EcoFlow] Falha ao acionar saída AC: HTTP 503 (Service Unavailable)"
      );

      const failedResult = await useCase.executeSyncForUser("user-http-silent", {
        batteryPercentage: 70,
        solarWatts: 0,
        outputWatts: 100,
        isAcOutputEnabled: true,
      });

      expect(failedResult.triggeredAction).toBe("NONE");
      expect(failedResult.isDaylightStandby).toBe(true);
      expect(failedResult.detailMessage).not.toMatch(/ATS comutada/i);
      expect(mockRecordExecutionLog).not.toHaveBeenCalled();
      expect(dispatchNotificationSpy).not.toHaveBeenCalledWith(
        expect.objectContaining({ actionState: "GRID" }),
        expect.anything()
      );
      expect(mockRollbackAtsSwitchClaim).toHaveBeenCalledTimes(1);
      expect(mockRollbackAtsSwitchClaim).toHaveBeenCalledWith("rec-http-silent-failure", lastTransitionAt);

      const retryResult = await useCase.executeSyncForUser("user-http-silent", {
        batteryPercentage: 70,
        solarWatts: 0,
        outputWatts: 100,
        isAcOutputEnabled: true,
      });

      expect(mockTryClaimAtsSwitch).toHaveBeenCalledTimes(2);
      expect(retryResult.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
      expect(mockSetAcOutputState).toHaveBeenCalledTimes(2);
      expect(mockRecordExecutionLog).toHaveBeenCalledTimes(1);
    });
  });

  describe("Gate de estado AC pelo log de TRANSIÇÃO da ATS (C2) e bordas (S10/N1/N4)", () => {
    const buildNightUseCase = (record: RetrievedConfigurationRecord): OrchestratorSyncUseCase =>
      new OrchestratorSyncUseCase(buildOrchestratorRepo(record) as any, "https://api.ecoflow.com");

    it("C2.1: último log de TRANSIÇÃO = ENABLE_ECOFLOW_AC => comuta para a concessionária", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-c2-enable", { lastBatteryPercentage: 72 });
      mockFindLatestAtsTransitionLog.mockResolvedValue({
        batteryPercentage: 72,
        actionTriggered: "ENABLE_ECOFLOW_AC",
        executedAt: new Date(NIGHT_TIME.getTime() - 3_600_000),
      });

      const result = await buildNightUseCase(record).executeSyncForUser("user-c2-enable");

      expect(result.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
      expect(result.isDaylightStandby).toBe(true);
      expect(mockSetAcOutputState).toHaveBeenCalledTimes(1);
      expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.any(DeviceSerialNumber), false);
      expect(mockRecordExecutionLog).toHaveBeenCalledWith(
        "rec-c2-enable",
        72,
        "DISABLE_ECOFLOW_AC",
        expect.any(String),
        0,
        0
      );
    });

    it("C2.2: último log de TRANSIÇÃO = DISABLE_ECOFLOW_AC => NÃO comuta (já está na rede)", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-c2-disable");
      mockFindLatestAtsTransitionLog.mockResolvedValue({
        batteryPercentage: 40,
        actionTriggered: "DISABLE_ECOFLOW_AC",
        executedAt: new Date(NIGHT_TIME.getTime() - 7_200_000),
      });

      const result = await buildNightUseCase(record).executeSyncForUser("user-c2-disable");

      expect(result.triggeredAction).toBe("NONE");
      expect(result.isDaylightStandby).toBe(true);
      expect(mockSetAcOutputState).not.toHaveBeenCalled();
      expect(mockTryClaimAtsSwitch).not.toHaveBeenCalled();
      expect(mockRecordExecutionLog).not.toHaveBeenCalled();
    });

    it.each(["AUTO_STORM_DEFENSE", "THERMAL_CUTOFF_PROTECTION", "THERMAL_PROTECTION_DISARM"])(
      "C2.3: último log de TRANSIÇÃO = %s => NÃO comuta (fail-safe)",
      async (actionTriggered) => {
        vi.setSystemTime(NIGHT_TIME);
        const record = buildRecord(`rec-c2-${actionTriggered}`);
        mockFindLatestAtsTransitionLog.mockResolvedValue({
          batteryPercentage: 50,
          actionTriggered,
          executedAt: new Date(NIGHT_TIME.getTime() - 3_600_000),
        });

        const result = await buildNightUseCase(record).executeSyncForUser(`user-c2-${actionTriggered}`);

        expect(result.triggeredAction).toBe("NONE");
        expect(result.isDaylightStandby).toBe(true);
        expect(mockSetAcOutputState).not.toHaveBeenCalled();
        expect(mockTryClaimAtsSwitch).not.toHaveBeenCalled();
        expect(mockRecordExecutionLog).not.toHaveBeenCalled();
      }
    );

    it("C2.3b: sem log de TRANSIÇÃO (ausente) => NÃO comuta (fail-safe)", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-c2-absent", { lastBatteryPercentage: 55 });
      mockFindLatestAtsTransitionLog.mockResolvedValue(null);
      mockFindLatestExecutionLog.mockResolvedValue({
        batteryPercentage: 55,
        actionTriggered: "MONITORAMENTO",
        executedAt: new Date(NIGHT_TIME.getTime() - 5_000),
      });

      const result = await buildNightUseCase(record).executeSyncForUser("user-c2-absent");

      expect(result.triggeredAction).toBe("NONE");
      expect(result.isDaylightStandby).toBe(true);
      expect(mockSetAcOutputState).not.toHaveBeenCalled();
      expect(mockTryClaimAtsSwitch).not.toHaveBeenCalled();
    });

    it("S10: borda do pôr do sol — dentro da janela não comuta; fora dela comuta 1x", async () => {
      const record = buildRecord("rec-s10", { lastBatteryPercentage: 66 });
      mockFindLatestAtsTransitionLog.mockResolvedValue({
        batteryPercentage: 66,
        actionTriggered: "ENABLE_ECOFLOW_AC",
        executedAt: new Date("2026-11-21T12:00:00-03:00"),
      });
      const useCase = buildNightUseCase(record);

      // 17:59 — ainda dentro da janela (fallback 06:00-18:00) => nenhuma comutação noturna
      vi.setSystemTime(new Date("2026-11-21T17:59:00-03:00"));
      const daylightResult = await useCase.executeSyncForUser("user-s10-daylight", {
        batteryPercentage: 66,
        solarWatts: 0,
        outputWatts: 10,
        isAcOutputEnabled: true,
      });
      expect(daylightResult.isDaylightStandby).toBeUndefined();
      expect(mockSetAcOutputState).not.toHaveBeenCalled();

      // 18:00 — instante exato do pôr do sol: o limite superior é INCLUSIVO por contrato de produto
      // (isWithinDaylightWindow documenta "limite superior inclusivo (<=)" e daylightOnlyAutomation
      // fixa o mesmo contrato), portanto ainda é dia e a comutação noturna só ocorre no primeiro
      // minuto fora da janela.
      vi.setSystemTime(new Date("2026-11-21T18:00:00-03:00"));
      expect(isWithinDaylightWindow("06:00", "18:00", new Date())).toBe(true);

      // 18:01 — primeiro minuto fora da janela => noite => comuta exatamente 1x
      vi.setSystemTime(new Date("2026-11-21T18:01:00-03:00"));
      const nightfallResult = await useCase.executeSyncForUser("user-s10-nightfall");
      expect(nightfallResult.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
      expect(mockSetAcOutputState).toHaveBeenCalledTimes(1);
      expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.any(DeviceSerialNumber), false);
    });

    it("N4(b): telemetria sem leitura de AC (null) => NÃO comuta (fail-safe)", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-n4b", { lastBatteryPercentage: 58 });
      mockFindLatestAtsTransitionLog.mockResolvedValue({
        batteryPercentage: 58,
        actionTriggered: "ENABLE_ECOFLOW_AC",
        executedAt: new Date(NIGHT_TIME.getTime() - 3_600_000),
      });

      const result = await buildNightUseCase(record).executeSyncForUser("user-n4b", {
        batteryPercentage: 58,
        solarWatts: 0,
        outputWatts: 80,
        isAcOutputEnabled: null,
      });

      expect(result.triggeredAction).toBe("NONE");
      expect(result.isDaylightStandby).toBe(true);
      expect(mockSetAcOutputState).not.toHaveBeenCalled();
      expect(mockTryClaimAtsSwitch).not.toHaveBeenCalled();
    });

    it("N4(c): isDaylightOnlyActive desativado à noite mantém o fluxo legado (sem comutação forçada)", async () => {
      vi.setSystemTime(NIGHT_TIME);
      const record = buildRecord("rec-n4c", { isDaylightOnlyActive: false, lastBatteryPercentage: 55 });
      mockFindLatestAtsTransitionLog.mockResolvedValue({
        batteryPercentage: 55,
        actionTriggered: "ENABLE_ECOFLOW_AC",
        executedAt: new Date(NIGHT_TIME.getTime() - 3_600_000),
      });

      const result = await buildNightUseCase(record).executeSyncForUser("user-n4c", {
        batteryPercentage: 55,
        solarWatts: 0,
        outputWatts: 40,
        isAcOutputEnabled: true,
      });

      expect(result.triggeredAction).toBe("MONITORAMENTO");
      expect(result.isDaylightStandby).toBeUndefined();
      expect(mockSetAcOutputState).not.toHaveBeenCalled();
      // O caminho noturno nem é consultado quando o modo Daylight Only está desativado
      expect(mockFindLatestAtsTransitionLog).not.toHaveBeenCalled();
    });
  });
});
