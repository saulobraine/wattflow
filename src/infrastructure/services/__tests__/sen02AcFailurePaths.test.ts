import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrchestratorSyncUseCase } from "../../../application/OrchestratorSyncUseCase";
import {
  ConfigurationRepository,
  RetrievedConfigurationRecord,
} from "../../repositories/ConfigurationRepository";
import { OpenMeteoSolarForecastService } from "../OpenMeteoSolarForecastService";
import { TariffScheduleService } from "../../../domain/services/TariffScheduleService";
import { DeviceSerialNumber } from "../../../domain/values/DeviceSerialNumber";
import { EcoFlowCredentials } from "../../../domain/models/EcoFlowCredentials";
import { AccessKey } from "../../../domain/values/AccessKey";
import { AccessSecret } from "../../../domain/values/AccessSecret";
import { CredentialsBundle } from "../../../domain/models/CredentialsBundle";
import { DevicePair } from "../../../domain/models/DevicePair";
import { PercentageValue } from "../../../domain/values/PercentageValue";
import { AutomationThresholdPair } from "../../../domain/models/AutomationThresholdPair";
import { AutomationProfile } from "../../../domain/models/AutomationProfile";
import { OrchestratorConfiguration } from "../../../domain/models/OrchestratorConfiguration";

const AC_FAILURE_FEEDBACK = "[EcoFlow] Falha ao acionar saída AC: timeout simulado";

const mockSetAcOutputState = vi.fn().mockResolvedValue("SUCCESS");
const mockSetAcChargingSpeed = vi
  .fn()
  .mockResolvedValue({ isSuccess: true, feedbackMessage: "OK" });
const mockFetchDeviceTelemetry = vi.fn().mockResolvedValue({
  batteryLevel: {
    transferBatteryPercentage: (fn: (v: number) => void) => fn(40),
  },
  solarWatts: {
    transferNumericWatts: (fn: (v: number) => void) => fn(100),
  },
  isAcOutputEnabled: true,
  outputWatts: 150,
});

vi.mock("../../http/EcoFlowHttpClient", () => {
  return {
    EcoFlowHttpClient: vi.fn().mockImplementation(function () {
      return {
        setAcOutputState: mockSetAcOutputState,
        setAcChargingSpeed: mockSetAcChargingSpeed,
        fetchDeviceTelemetry: mockFetchDeviceTelemetry,
        fetchMqttCertification: vi.fn().mockResolvedValue({
          protocol: "mqtts",
          brokerHost: "mqtt.ecoflow.com",
          brokerPort: 8883,
          certificateAccount: "test-cert",
        }),
      };
    }),
  };
});

function buildRecord(
  databaseRecordId: string,
  overrides: Partial<RetrievedConfigurationRecord> = {}
): RetrievedConfigurationRecord {
  const credentialsBundle = new CredentialsBundle(
    new EcoFlowCredentials(new AccessKey("ak-test"), new AccessSecret("as-test"))
  );
  const devicePair = new DevicePair(new DeviceSerialNumber("EF-DELTA2-TEST"));
  const thresholdPair = new AutomationThresholdPair(
    new PercentageValue(90),
    new PercentageValue(30)
  );
  const profile = new AutomationProfile(devicePair, thresholdPair);
  const configuration = new OrchestratorConfiguration(credentialsBundle, profile);

  return {
    databaseRecordId,
    ecoflowEndpointRegion: "https://api.ecoflow.com",
    isAutomationActive: true,
    notificationConfig: {
      telegramBotToken: "mock-token",
      telegramChatId: "123456",
      whatsappPhoneNumber: "5511999999999",
      whatsappApiKey: "test-key",
      isNotificationActive: true,
    },
    configuration,
    atsLifespanCycles: 10000,
    atsCurrentCycles: 120,
    atsLastSwitchedAt: new Date(),
    energyCostPerKwh: 0.92,
    currencySymbol: "R$",
    batteryCapacityWh: 2048,
    isStormModeActive: false,
    isDailyReportActive: true,
    dailyReportTime: "21:00",
    lastDailyReportSentAt: null,
    latitude: -23.5505,
    longitude: -46.6333,
    isAdaptiveHysteresisActive: false,
    minAdaptiveThreshold: 20,
    maxAdaptiveThreshold: 50,
    lastSolarIrradianceMj: 21.4,
    lastSolarForecastCheckAt: new Date(),
    thermalWarningThreshold: 45.0,
    thermalShutdownThreshold: 50.0,
    lastBatteryTempCelsius: 32.0,
    lastBatterySoh: 99,
    lastBatteryCycles: 84,
    maxRecordedBatteryTemp: 38.0,
    isDynamicTariffActive: false,
    peakTariffPerKwh: 1.85,
    intermediateTariffPerKwh: 1.15,
    offPeakTariffPerKwh: 0.65,
    peakStartTime: "17:30",
    peakEndTime: "20:30",
    intermediateStartTime1: "16:30",
    intermediateEndTime1: "17:30",
    intermediateStartTime2: "20:30",
    intermediateEndTime2: "21:30",
    peakReserveThreshold: 15,
    inverterMaxWatts: 2400,
    isAlertOnBlackout: true,
    isAlertOnGridRestore: true,
    isAlertOnOverload: true,
    isAlertOnThermalRisk: true,
    isAlertOnAtsFailure: true,
    alertCooldownMinutes: 10,
    isSmartChargingActive: false,
    minAcChargingWatts: 200,
    maxAcChargingWatts: 1200,
    currentAcChargingWatts: 400,
    chargeOnlyOffPeak: true,
    cloudyPrechargeActive: true,
    lastSmartChargeAdjustAt: null,
    isAutoStormActive: false,
    autoStormReserveThreshold: 85,
    autoStormRainThresholdMm: 20.0,
    autoStormPrechargeAc: false,
    isStormAlertActive: false,
    lastStormAlertCode: null,
    lastStormAlertDescription: null,
    lastStormAlertTriggeredAt: null,
    lastStormAlertEndedAt: null,
    isTimeOfUseActive: false,
    timeOfUseWeekdaysOnly: false,
    intermediateStartTime: "16:30",
    intermediateEndTime: "21:30",
    peakDischargeReserveLimit: 20,
    blockAcChargingDuringPeak: true,
    ...overrides,
  } as RetrievedConfigurationRecord;
}

function makeRepo(record: RetrievedConfigurationRecord) {
  const fakePrisma = {
    syncExecutionLog: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
    userConfiguration: {
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue({}),
      upsert: vi.fn().mockResolvedValue({}),
    },
  };
  const repo = new ConfigurationRepository(fakePrisma as never);
  const patched = repo as unknown as Record<string, unknown>;
  const incrementAtsCycle = vi.fn().mockResolvedValue(121);
  const updateCurrentAcChargingWatts = vi.fn().mockResolvedValue(undefined);
  const updateThermalState = vi.fn().mockResolvedValue(undefined);
  patched.findActiveConfigurationByUserId = vi.fn().mockResolvedValue(record);
  patched.recordExecutionLog = vi.fn().mockResolvedValue(undefined);
  patched.incrementAtsCycle = incrementAtsCycle;
  patched.findLatestExecutionLog = vi.fn().mockResolvedValue(null);
  patched.updateCurrentAcChargingWatts = updateCurrentAcChargingWatts;
  patched.updateThermalState = updateThermalState;
  patched.updateStormAlertStatus = vi.fn().mockResolvedValue(undefined);
  patched.updateSolarForecast = vi.fn().mockResolvedValue(undefined);
  return { repo, incrementAtsCycle, updateCurrentAcChargingWatts, updateThermalState };
}

describe("SEN-02 — caminhos nao-histerese nao contam ciclo quando EcoFlow falha silenciosamente", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    OrchestratorSyncUseCase.resetLoggedStatesForTests();
    OpenMeteoSolarForecastService.getInstance().clearCacheForTests();
    mockSetAcOutputState.mockResolvedValue("SUCCESS");
    mockSetAcChargingSpeed.mockResolvedValue({ isSuccess: true, feedbackMessage: "OK" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("corte termico: falha no desligamento nao incrementa ciclo e o registro e honesto", async () => {
    const record = buildRecord("rec-sen02-termico");
    const { repo, incrementAtsCycle, updateThermalState } = makeRepo(record);
    mockSetAcOutputState.mockResolvedValue(AC_FAILURE_FEEDBACK);

    const res = await new OrchestratorSyncUseCase(repo).executeSyncForUser("user-sen02", {
      batteryPercentage: 80,
      solarWatts: 200,
      outputWatts: 150,
      isAcOutputEnabled: true,
      batteryTempCelsius: 52.0,
      batterySoh: 98,
      batteryCycles: 85,
    });

    expect(res.hasExecutedSuccessfully).toBe(true);
    expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.any(DeviceSerialNumber), false);
    expect(incrementAtsCycle).not.toHaveBeenCalled();
    const thermalUpdate = updateThermalState.mock.calls.at(-1);
    expect(String(thermalUpdate?.[1]?.lastThermalActionMessage ?? "")).toContain("NÃO confirmado");
  });

  it("SEN-04: falha ao zerar recarga (0W) nao persiste 0W como aplicado", async () => {
    const record = buildRecord("rec-sen04-termico");
    const { repo, incrementAtsCycle, updateCurrentAcChargingWatts } = makeRepo(record);
    mockSetAcChargingSpeed.mockResolvedValue({
      isSuccess: false,
      feedbackMessage: "[EcoFlow] Falha ao modular recarga AC: recusado",
    });

    await new OrchestratorSyncUseCase(repo).executeSyncForUser("user-sen02", {
      batteryPercentage: 80,
      solarWatts: 200,
      outputWatts: 150,
      isAcOutputEnabled: true,
      batteryTempCelsius: 52.0,
      batterySoh: 98,
      batteryCycles: 85,
    });

    // Saida AC desligou com sucesso (ciclo conta); a velocidade nao foi aplicada.
    expect(incrementAtsCycle).toHaveBeenCalledWith("rec-sen04-termico");
    expect(updateCurrentAcChargingWatts).not.toHaveBeenCalledWith("rec-sen04-termico", 0);
  });

  it("storm-mode: falha no desligamento nao incrementa ciclo", async () => {
    const record = buildRecord("rec-sen02-storm", { isStormModeActive: true });
    const { repo, incrementAtsCycle } = makeRepo(record);
    mockSetAcOutputState.mockResolvedValue(AC_FAILURE_FEEDBACK);

    await new OrchestratorSyncUseCase(repo).executeSyncForUser("user-sen02", {
      batteryPercentage: 60,
      solarWatts: 200,
      outputWatts: 150,
      isAcOutputEnabled: true,
      batteryTempCelsius: 30,
    });

    expect(incrementAtsCycle).not.toHaveBeenCalled();
  });

  it("storm-mode com sucesso confirmado continua contando exatamente um ciclo (controle)", async () => {
    const record = buildRecord("rec-sen02-storm-ok", { isStormModeActive: true });
    const { repo, incrementAtsCycle } = makeRepo(record);

    await new OrchestratorSyncUseCase(repo).executeSyncForUser("user-sen02", {
      batteryPercentage: 60,
      solarWatts: 200,
      outputWatts: 150,
      isAcOutputEnabled: true,
      batteryTempCelsius: 30,
    });

    expect(incrementAtsCycle).toHaveBeenCalledTimes(1);
    expect(incrementAtsCycle).toHaveBeenCalledWith("rec-sen02-storm-ok");
  });

  it("ponta liga: falha ao ligar nao incrementa ciclo", async () => {
    vi.spyOn(TariffScheduleService.prototype, "getBrasiliaTime").mockReturnValue({
      dayOfWeek: 5,
      hours: 18,
      minutes: 0,
      timeInMinutes: 18 * 60,
      timeString: "18:00",
    });
    const record = buildRecord("rec-sen02-peak-on", {
      isTimeOfUseActive: true,
      isDynamicTariffActive: true,
      peakDischargeReserveLimit: 20,
      blockAcChargingDuringPeak: true,
    });
    const { repo, incrementAtsCycle } = makeRepo(record);
    mockSetAcOutputState.mockResolvedValue(AC_FAILURE_FEEDBACK);

    await new OrchestratorSyncUseCase(repo).executeSyncForUser("user-sen02", {
      batteryPercentage: 60,
      solarWatts: 0,
      outputWatts: 0,
      isAcOutputEnabled: false,
    });

    expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.any(DeviceSerialNumber), true);
    expect(incrementAtsCycle).not.toHaveBeenCalled();
  });

  it("ponta desliga: falha ao desligar nao incrementa ciclo", async () => {
    vi.spyOn(TariffScheduleService.prototype, "getBrasiliaTime").mockReturnValue({
      dayOfWeek: 5,
      hours: 19,
      minutes: 0,
      timeInMinutes: 19 * 60,
      timeString: "19:00",
    });
    const record = buildRecord("rec-sen02-peak-off", {
      isTimeOfUseActive: true,
      isDynamicTariffActive: true,
      peakDischargeReserveLimit: 20,
      blockAcChargingDuringPeak: true,
    });
    const { repo, incrementAtsCycle } = makeRepo(record);
    mockSetAcOutputState.mockResolvedValue(AC_FAILURE_FEEDBACK);

    await new OrchestratorSyncUseCase(repo).executeSyncForUser("user-sen02", {
      batteryPercentage: 18,
      solarWatts: 0,
      outputWatts: 450,
      isAcOutputEnabled: true,
    });

    expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.any(DeviceSerialNumber), false);
    expect(incrementAtsCycle).not.toHaveBeenCalled();
  });

  it("auto-storm: falha no desligamento nao incrementa ciclo", async () => {
    const record = buildRecord("rec-sen02-autostorm", {
      isAutoStormActive: true,
      autoStormReserveThreshold: 85,
      autoStormPrechargeAc: false,
      isStormAlertActive: false,
    });
    const { repo, incrementAtsCycle } = makeRepo(record);
    mockSetAcOutputState.mockResolvedValue(AC_FAILURE_FEEDBACK);

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        daily: {
          time: ["2026-11-20"],
          weather_code: [96],
          precipitation_sum: [40.0],
          precipitation_probability_max: [90],
          wind_speed_10m_max: [68.0],
          temperature_2m_max: [25.0],
          temperature_2m_min: [18.0],
        },
      }),
    } as Response);

    await new OrchestratorSyncUseCase(repo).executeSyncForUser("user-sen02", {
      batteryPercentage: 60,
      solarWatts: 200,
      outputWatts: 350,
      isAcOutputEnabled: true,
    });

    expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.any(DeviceSerialNumber), false);
    expect(incrementAtsCycle).not.toHaveBeenCalled();
  });
});
