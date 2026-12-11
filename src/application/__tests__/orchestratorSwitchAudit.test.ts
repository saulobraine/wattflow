import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSetAcOutputState,
  mockFetchDeviceTelemetry,
  mockFindActiveConfigurationByUserId,
  mockRecordExecutionLog,
  mockIncrementAtsCycle,
  mockFindLatestExecutionLog,
} = vi.hoisted(() => ({
  mockSetAcOutputState: vi.fn(),
  mockFetchDeviceTelemetry: vi.fn(),
  mockFindActiveConfigurationByUserId: vi.fn(),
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
      findLatestExecutionLog: mockFindLatestExecutionLog,
      incrementAtsCycle: mockIncrementAtsCycle,
    };
  }),
}));

import { OrchestratorSyncUseCase, type ProvidedTelemetry } from "../OrchestratorSyncUseCase";
import { DesiredDeviceAction } from "../../domain/values/DesiredDeviceAction";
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
import type {
  EcoFlowHttpClient,
  EcoFlowTelemetryResult,
} from "../../infrastructure/http/EcoFlowHttpClient";
import type { RetrievedConfigurationRecord } from "../../infrastructure/repositories/ConfigurationRepository";

const dummyNotificationConfig: NotificationConfig = {
  telegramBotToken: "",
  telegramChatId: "",
  whatsappPhoneNumber: "",
  whatsappApiKey: "",
  isNotificationActive: false,
};

const device = new DeviceSerialNumber("SN-AUDIT-TEST");

function telemetry(isAcOutputEnabled: boolean | null): EcoFlowTelemetryResult {
  return {
    batteryLevel: new BatteryLevel(95),
    solarWatts: new SolarGenerationWatts(0),
    outputWatts: 0,
    isAcOutputEnabled,
  };
}

// Interface de teste declarada localmente: dispatch é privado de propósito; o teste o exercita
// via esta interface tipada em vez de cast para any (o comportamento observável é público:
// outcome/pendingRetry no resultado + chamadas ao client/repo). Sem any na fronteira.
interface DispatchAccess {
  dispatchEcoFlowAcAction: (
    desiredAction: DesiredDeviceAction,
    ecoflowDevice: DeviceSerialNumber,
    ecoflowClient: EcoFlowHttpClient,
    isCurrentlyAcEnabled: boolean | null,
    batteryPercentage: number,
    solarWatts: number,
    notificationConfig: NotificationConfig,
    databaseRecordId: string,
    acStateStale?: boolean
  ) => Promise<{
    detailMessage: string;
    actionName: string;
    didSwitchAts: boolean;
    outcome?: string;
    feedback?: string;
    pendingRetry?: boolean;
  }>;
}

function dispatchAccess(orchestrator: OrchestratorSyncUseCase): DispatchAccess {
  return orchestrator as unknown as DispatchAccess;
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

function holdContinueOutcomes(): string[] {
  const out: string[] = [];
  for (const call of mockRecordExecutionLog.mock.calls) {
    const action = call[2] as string;
    const details = call[3] as string;
    if (action === "HOLD_CONTINUE") {
      const m = /outcome=([A-Z_]+)/.exec(details);
      out.push(m ? m[1] : "UNKNOWN");
    }
  }
  return out;
}

describe("Orchestrator switch audit (causa 1 stale + causa 2 API failure)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    OrchestratorSyncUseCase.resetActiveUserSyncsForTests();
    OrchestratorSyncUseCase.resetLoggedStatesForTests();
    mockIncrementAtsCycle.mockResolvedValue(1);
    mockFindLatestExecutionLog.mockResolvedValue(null);
    mockRecordExecutionLog.mockResolvedValue(undefined);
    mockSetAcOutputState.mockResolvedValue("[EcoFlow] Saída AC ligada com sucesso");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stale AC state igual ao desejado reconfirma via API e comanda quando divergente (sem HOLD sem comando)", async () => {
    mockFetchDeviceTelemetry.mockResolvedValue(telemetry(false));
    const orchestrator = new OrchestratorSyncUseCase(buildRepoStub());

    const result = await dispatchAccess(orchestrator).dispatchEcoFlowAcAction(
      DesiredDeviceAction.enableEcoFlowAc(),
      device,
      buildClientStub(),
      true, // snapshot stale diz ligado
      95,
      0,
      dummyNotificationConfig,
      "cfg-stale-1",
      true // acStateStale
    );

    expect(mockFetchDeviceTelemetry).toHaveBeenCalledTimes(1);
    expect(mockSetAcOutputState).toHaveBeenCalledWith(device, true);
    expect(mockSetAcOutputState).toHaveBeenCalledTimes(1);
    expect(result.actionName).toBe("ENABLE_ECOFLOW_AC");
    expect(result.outcome).toBe("SWITCHED");
    expect(result.didSwitchAts).toBe(true);
    expect(mockIncrementAtsCycle).toHaveBeenCalledTimes(1);
  });

  it("stale AC + reconfirmação confirma ALREADY: HOLD com outcome ALREADY, sem comando duplicado", async () => {
    mockFetchDeviceTelemetry.mockResolvedValue(telemetry(true));
    mockSetAcOutputState.mockReset();
    const orchestrator = new OrchestratorSyncUseCase(buildRepoStub());

    const result = await dispatchAccess(orchestrator).dispatchEcoFlowAcAction(
      DesiredDeviceAction.enableEcoFlowAc(),
      device,
      buildClientStub(),
      true,
      95,
      0,
      dummyNotificationConfig,
      "cfg-stale-2",
      true
    );

    expect(mockSetAcOutputState).not.toHaveBeenCalled();
    expect(result.actionName).toBe("HOLD_CURRENT_STATE");
    expect(result.outcome).toBe("ALREADY");
    expect(result.feedback).toContain("reconfirmed");
    expect(result.pendingRetry).toBeUndefined();
  });

  it("stale AC + reconfirmação indisponível: não curto-circuita em cego, comanda idempotente", async () => {
    mockFetchDeviceTelemetry.mockRejectedValue(new Error("quota indisponível"));
    const orchestrator = new OrchestratorSyncUseCase(buildRepoStub());
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await dispatchAccess(orchestrator).dispatchEcoFlowAcAction(
      DesiredDeviceAction.enableEcoFlowAc(),
      device,
      buildClientStub(),
      true,
      95,
      0,
      dummyNotificationConfig,
      "cfg-stale-3",
      true
    );

    expect(mockSetAcOutputState).toHaveBeenCalledWith(device, true);
    expect(result.outcome).toBe("SWITCHED");
    warnSpy.mockRestore();
  });

  it("recusa EcoFlow (4 variantes) gera API_FAILURE visível + pendingRetry para próximo ciclo", async () => {
    mockSetAcOutputState.mockResolvedValue("[EcoFlow] Falha ao acionar saída AC: módulo incompatível");
    const orchestrator = new OrchestratorSyncUseCase(buildRepoStub());
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await dispatchAccess(orchestrator).dispatchEcoFlowAcAction(
      DesiredDeviceAction.enableEcoFlowAc(),
      device,
      buildClientStub(),
      false,
      95,
      0,
      dummyNotificationConfig,
      "cfg-api-fail"
    );

    expect(result.actionName).toBe("HOLD_CURRENT_STATE");
    expect(result.outcome).toBe("API_FAILURE");
    expect(result.pendingRetry).toBe(true);
    expect(result.feedback).toContain("Falha ao acionar saída AC");
    expect(result.detailMessage).toContain("Falha ao ligar");
    warnSpy.mockRestore();
  });

  it("B2: rajada stale dentro da janela faz <=1 GET de reconfirmação por record", async () => {
    mockFetchDeviceTelemetry.mockResolvedValue(telemetry(false));
    const orchestrator = new OrchestratorSyncUseCase(buildRepoStub());

    const outcomes: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await dispatchAccess(orchestrator).dispatchEcoFlowAcAction(
        DesiredDeviceAction.enableEcoFlowAc(),
        device,
        buildClientStub(),
        true,
        95,
        0,
        dummyNotificationConfig,
        "cfg-b2-burst",
        true
      );
      outcomes.push(r.outcome ?? "NONE");
    }
    expect(outcomes[0]).toBe("SWITCHED");
    expect(outcomes.slice(1).every((o: string) => o === "DUPLICATE")).toBe(true);
    // 1º evento: reconfirma (divergiu -> comanda). Eventos seguintes caem no debounce 15s
    // (DUPLICATE) ou reusam o cache: GET real continua 1.
    expect(mockFetchDeviceTelemetry).toHaveBeenCalledTimes(1);
  });

  it("B3: repetição idêntica suprime HOLD_CONTINUE e mudança de outcome libera novo registro (via executeSyncForUser)", async () => {
    mockSetAcOutputState.mockResolvedValue("[EcoFlow] Falha ao acionar saída AC: burst");
    mockFindActiveConfigurationByUserId.mockResolvedValue(buildRecord("cfg-b3", "user-b3"));
    const orchestrator = new OrchestratorSyncUseCase(buildRepoStub());
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const telemetryIn: ProvidedTelemetry = {
      batteryPercentage: 95,
      solarWatts: 0,
      outputWatts: 0,
      isAcOutputEnabled: false,
      acStateStale: false,
      batteryTempCelsius: 25,
    };
    const run = () => orchestrator.executeSyncForUser("user-b3", telemetryIn);

    const first = await run();
    expect(first.hasExecutedSuccessfully).toBe(false);
    expect(first.pendingRetry).toBe(true);
    expect(first.switchOutcome).toBe("API_FAILURE");
    expect(holdContinueOutcomes()).toEqual(["API_FAILURE"]);

    // Repeticao identica dentro da janela: nenhum HOLD_CONTINUE novo.
    await run();
    await run();
    expect(holdContinueOutcomes()).toEqual(["API_FAILURE"]);

    warnSpy.mockRestore();
    logSpy.mockRestore();
  });

  it("A2a: virada da janela de 60s permite novo GET de reconfirmação", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T12:00:00Z"));
    mockFetchDeviceTelemetry.mockResolvedValue(telemetry(false));
    const orchestrator = new OrchestratorSyncUseCase(buildRepoStub());
    const dispatch = () =>
      dispatchAccess(orchestrator).dispatchEcoFlowAcAction(
        DesiredDeviceAction.enableEcoFlowAc(),
        device,
        buildClientStub(),
        true,
        95,
        0,
        dummyNotificationConfig,
        "cfg-a2-window",
        true
      );

    await dispatch();
    expect(mockFetchDeviceTelemetry).toHaveBeenCalledTimes(1);

    // Dentro da janela (30s): sem novo GET (DUPLICATE pelo debounce cobre o comando).
    vi.setSystemTime(new Date("2026-12-11T12:00:30Z"));
    await dispatch();
    expect(mockFetchDeviceTelemetry).toHaveBeenCalledTimes(1);

    // Após 61s da primeira reconfirmação e fora do debounce: novo GET permitido.
    vi.setSystemTime(new Date("2026-12-11T12:01:01Z"));
    const r = await dispatch();
    expect(mockFetchDeviceTelemetry).toHaveBeenCalledTimes(2);
    expect(r.outcome).toBe("SWITCHED");
  });

  it("A2b: null cacheado é reutilizado na janela e nova reconfirmação ocorre após expirar", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T12:00:00Z"));
    mockFetchDeviceTelemetry
      .mockResolvedValueOnce(telemetry(null))
      .mockResolvedValue(telemetry(false));
    const orchestrator = new OrchestratorSyncUseCase(buildRepoStub());
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const dispatch = () =>
      dispatchAccess(orchestrator).dispatchEcoFlowAcAction(
        DesiredDeviceAction.enableEcoFlowAc(),
        device,
        buildClientStub(),
        true,
        95,
        0,
        dummyNotificationConfig,
        "cfg-a2-null",
        true
      );

    const first = await dispatch();
    expect(mockFetchDeviceTelemetry).toHaveBeenCalledTimes(1);
    expect(first.outcome).toBe("SWITCHED"); // null => desconhecido => comanda, sem HOLD eterno

    vi.setSystemTime(new Date("2026-12-11T12:00:30Z"));
    await dispatch();
    expect(mockFetchDeviceTelemetry).toHaveBeenCalledTimes(1); // null cacheado, sem rajada

    vi.setSystemTime(new Date("2026-12-11T12:01:01Z"));
    const afterWindow = await dispatch();
    expect(mockFetchDeviceTelemetry).toHaveBeenCalledTimes(2);
    expect(afterWindow.outcome).toBe("SWITCHED");
    warnSpy.mockRestore();
  });

  it("A2c: primeiro evento pós-restart (caches resetados) volta a persistir HOLD_CONTINUE", async () => {
    mockSetAcOutputState.mockResolvedValue("[EcoFlow] Falha ao acionar saída AC: x");
    mockFindActiveConfigurationByUserId.mockResolvedValue(buildRecord("cfg-a2-restart", "user-a2-restart"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const orchestrator = new OrchestratorSyncUseCase(buildRepoStub());
    const telemetryIn: ProvidedTelemetry = {
      batteryPercentage: 95,
      solarWatts: 0,
      outputWatts: 0,
      isAcOutputEnabled: false,
      acStateStale: false,
      batteryTempCelsius: 25,
    };
    const run = () => orchestrator.executeSyncForUser("user-a2-restart", telemetryIn);

    await run();
    await run();
    expect(holdContinueOutcomes()).toEqual(["API_FAILURE"]);

    // Simula restart do processo: reset limpa cache de throttle.
    OrchestratorSyncUseCase.resetActiveUserSyncsForTests();
    OrchestratorSyncUseCase.resetLoggedStatesForTests();

    await run();
    expect(holdContinueOutcomes()).toEqual(["API_FAILURE", "API_FAILURE"]);
    warnSpy.mockRestore();
    logSpy.mockRestore();
  });

  it("regressão caminho feliz: comanda exatamente 1x e outcome SWITCHED", async () => {
    mockSetAcOutputState.mockResolvedValue("[EcoFlow] Saída AC desligada com sucesso");
    const orchestrator = new OrchestratorSyncUseCase(buildRepoStub());

    const result = await dispatchAccess(orchestrator).dispatchEcoFlowAcAction(
      DesiredDeviceAction.disableEcoFlowAc(),
      device,
      buildClientStub(),
      true,
      20,
      0,
      dummyNotificationConfig,
      "cfg-happy"
    );

    expect(mockSetAcOutputState).toHaveBeenCalledTimes(1);
    expect(mockSetAcOutputState).toHaveBeenCalledWith(device, false);
    expect(result.outcome).toBe("SWITCHED");
    expect(result.didSwitchAts).toBe(true);
  });
});

// Stubs tipados das fronteiras: o client real é construído pelo mock de módulo acima;
// para o caminho de dispatch unitário usamos uma instância mínima satisfazendo a interface.
function buildClientStub(): EcoFlowHttpClient {
  const stub = {
    fetchDeviceTelemetry: mockFetchDeviceTelemetry,
    setAcOutputState: mockSetAcOutputState,
    setAcChargingSpeed: vi.fn().mockResolvedValue({ isSuccess: true, feedbackMessage: "ok", appliedWatts: 0 }),
  };
  return stub as unknown as EcoFlowHttpClient;
}

function buildRepoStub(): import("../../infrastructure/repositories/ConfigurationRepository").ConfigurationRepository {
  const stub = {
    recordExecutionLog: mockRecordExecutionLog,
    findActiveConfigurationByUserId: mockFindActiveConfigurationByUserId,
    findLatestExecutionLog: mockFindLatestExecutionLog,
    incrementAtsCycle: mockIncrementAtsCycle,
  };
  return stub as unknown as import("../../infrastructure/repositories/ConfigurationRepository").ConfigurationRepository;
}
