import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OpenMeteoSolarForecastService,
  formatSolarTime,
  withExplicitUtcOffset,
  isWithinDaylightWindow,
  type SolarForecastResult,
} from "../OpenMeteoSolarForecastService";
import { settingsPostBodySchema } from "../../security/apiSchemas";
import { OrchestratorSyncUseCase } from "../../../application/OrchestratorSyncUseCase";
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
import { BatteryLevel } from "../../../domain/values/BatteryLevel";
import { SolarGenerationWatts } from "../../../domain/values/SolarGenerationWatts";
import type { RetrievedConfigurationRecord } from "../../repositories/ConfigurationRepository";
import { EcoFlowMqttStreamService } from "../EcoFlowMqttStreamService";

const {
  mockFetchDeviceTelemetry,
  mockSetAcOutputState,
  mockSetAcChargingSpeed,
} = vi.hoisted(() => ({
  mockFetchDeviceTelemetry: vi.fn(),
  mockSetAcOutputState: vi.fn(),
  mockSetAcChargingSpeed: vi.fn(),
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

/**
 * Regra de fuso destes testes: todo `new Date(...)` que representa um HORARIO LOCAL
 * do usuario carrega o offset (-03:00). Assim o resultado nao depende do TZ da maquina
 * que roda a suíte (a CI roda UTC), e ainda assim verifica a logica correta.
 */
const NOON_BRASILIA = new Date("2026-11-21T12:00:00-03:00");
const MORNING_BRASILIA = new Date("2026-11-21T04:30:00-03:00");
const NIGHT_BRASILIA = new Date("2026-11-21T21:00:00-03:00");

function buildMockRecord(
  recordId: string,
  overrides: Partial<RetrievedConfigurationRecord> = {}
): RetrievedConfigurationRecord {
  const credentials = new EcoFlowCredentials(new AccessKey("ak-daylight"), new AccessSecret("as-daylight"));
  const bundle = new CredentialsBundle(credentials);
  const serial = new DeviceSerialNumber("SN-DAYLIGHT-TEST");
  const devices = new DevicePair(serial);
  const thresholds = new AutomationThresholdPair(
    new PercentageValue(85),
    new PercentageValue(30)
  );
  const profile = new AutomationProfile(devices, thresholds);
  const configuration = new OrchestratorConfiguration(bundle, profile);

  return {
    databaseRecordId: recordId,
    ecoflowEndpointRegion: "https://api.ecoflow.com",
    isAutomationActive: true,
    notificationConfig: {
      telegramBotToken: "",
      telegramChatId: "",
      whatsappPhoneNumber: "",
      whatsappApiKey: "",
      isNotificationActive: false,
    },
    configuration,
    atsLifespanCycles: 10000,
    atsCurrentCycles: 50,
    atsLastSwitchedAt: null,
    energyCostPerKwh: 0.92,
    currencySymbol: "R$",
    batteryCapacityWh: 2048,
    isStormModeActive: false,
    isDailyReportActive: true,
    dailyReportTime: "21:00",
    lastDailyReportSentAt: null,
    latitude: -23.55,
    longitude: -46.63,
    isAdaptiveHysteresisActive: false,
    minAdaptiveThreshold: 20,
    maxAdaptiveThreshold: 50,
    isDaylightOnlyActive: false,
    lastSolarIrradianceMj: null,
    lastSolarForecastCheckAt: null,
    thermalWarningThreshold: 42,
    thermalShutdownThreshold: 48,
    lastBatteryTempCelsius: 30,
    lastBatterySoh: 99,
    lastBatteryCycles: 50,
    maxRecordedBatteryTemp: 35,
    lastBatteryPercentage: 65,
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
    autoStormPrechargeAc: true,
    isStormAlertActive: false,
    lastStormAlertCode: null,
    lastStormAlertDescription: null,
    lastStormAlertTriggeredAt: null,
    lastStormAlertEndedAt: null,
    ...overrides,
  };
}

function mockNightForecast(): void {
  const solarService = OpenMeteoSolarForecastService.getInstance();
  vi.spyOn(solarService, "getForecast").mockResolvedValue({
    irradianceMj: 15,
    sunshineDurationSeconds: 28000,
    weatherCode: 1,
    expectationLevel: "SOLAR_GOOD",
    effectiveTurnOffThreshold: 25,
    forecastDate: "2026-11-21",
    isCached: false,
    fetchedAt: new Date(),
    forecastSummary: "Boa radiação",
    peakSunHours: 4.2,
    irradianceKwhM2: 4.2,
    estimatedDailyGenerationKwh: 3.5,
    sunrise: "05:30",
    sunset: "18:30",
    isDaylight: false,
  });
}

describe("Operação Exclusiva em Período Solar (Daylight Only Automation)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchDeviceTelemetry.mockResolvedValue({
      batteryLevel: new BatteryLevel(80),
      solarWatts: new SolarGenerationWatts(250),
      outputWatts: 150,
      isAcOutputEnabled: true,
    });
    mockSetAcOutputState.mockResolvedValue("SUCCESS");
    mockSetAcChargingSpeed.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("Função Utilitária isWithinDaylightWindow", () => {
    it("interpreta sunrise/sunset sem offset no fuso local (nunca horas de UTC)", () => {
      // Mesmo instante absoluto do meio-dia BRT (15:00Z). Como os 05:30/18:30 vêm
      // sem offset, devem ser lidos no fuso do local, nao em horas da maquina.
      expect(isWithinDaylightWindow("05:30", "18:30", new Date("2026-11-21T15:00:00Z"))).toBe(true);
      expect(isWithinDaylightWindow("05:30", "18:30", new Date("2026-11-21T07:30:00Z"))).toBe(false);
      expect(isWithinDaylightWindow("05:30", "18:30", new Date("2026-11-22T00:00:00Z"))).toBe(false);
    });

    it("aplica fallback padrao (06:00 a 18:00) no fuso local quando sao nulos", () => {
      expect(isWithinDaylightWindow(null, null, new Date("2026-11-21T15:00:00Z"))).toBe(true);
      expect(isWithinDaylightWindow(null, null, new Date("2026-11-21T07:30:00Z"))).toBe(false);
      expect(isWithinDaylightWindow(null, null, new Date("2026-11-22T00:00:00Z"))).toBe(false);
    });

    it("aplica fallback padrao (06:00 a 18:00) quando sunrise ou sunset forem nulos", () => {
      const nowMidday = new Date("2026-11-21T14:00:00Z");
      const nowNight = new Date("2026-11-22T02:00:00Z");

      expect(isWithinDaylightWindow(null, null, nowMidday)).toBe(true);
      expect(isWithinDaylightWindow(null, null, nowNight)).toBe(false);
    });

    it("interpreta ISO com offset explícito independentemente do fuso do processo (fix de fuso)", () => {
      const sunriseIso = "2026-12-01T05:11:00-03:00";
      const sunsetIso = "2026-12-01T18:39:00-03:00";
      // 16:00Z = 13:00 BRT (dia) | 22:00Z = 19:00 BRT (noite)
      expect(isWithinDaylightWindow(sunriseIso, sunsetIso, new Date("2026-12-01T16:00:00Z"))).toBe(true);
      expect(isWithinDaylightWindow(sunriseIso, sunsetIso, new Date("2026-12-01T22:00:00Z"))).toBe(false);
    });

    it("mantém limite superior INCLUSIVO no instante exato do pôr do sol", () => {
      expect(
        isWithinDaylightWindow(
          "2026-12-01T05:11:00-03:00",
          "2026-12-01T18:39:00-03:00",
          new Date("2026-12-01T21:39:00Z")
        )
      ).toBe(true);
    });

    it("retorna true quando o horário está no meio do dia solar (ex: 12:00)", () => {
      const result = isWithinDaylightWindow("05:30", "18:30", NOON_BRASILIA);
      expect(result).toBe(true);
    });

    it("retorna false quando é de madrugada antes do nascer do sol (ex: 04:30)", () => {
      const result = isWithinDaylightWindow("05:30", "18:30", MORNING_BRASILIA);
      expect(result).toBe(false);
    });

    it("retorna false quando é à noite após o pôr do sol (ex: 21:00)", () => {
      const result = isWithinDaylightWindow("05:30", "18:30", NIGHT_BRASILIA);
      expect(result).toBe(false);
    });

    it("interpreta timestamps ISO do Open-Meteo corretamente", () => {
      const nowMidday = new Date("2026-11-21T14:15:00Z");
      const nowNight = new Date("2026-11-21T22:30:00Z");
      const sunriseIso = "2026-11-21T05:20:00Z";
      const sunsetIso = "2026-11-21T18:45:00Z";

      expect(isWithinDaylightWindow(sunriseIso, sunsetIso, nowMidday)).toBe(true);
      expect(isWithinDaylightWindow(sunriseIso, sunsetIso, nowNight)).toBe(false);
    });

    it("mantém compatibilidade com o formato HH:mm legado (compara horas locais de texto)", () => {
      const midday = new Date("2026-11-21T12:00:00-03:00");
      const night = new Date("2026-11-21T23:00:00-03:00");
      expect(isWithinDaylightWindow("05:30", "18:30", midday)).toBe(true);
      expect(isWithinDaylightWindow("05:30", "18:30", night)).toBe(false);
    });

    it("fecha a janela no pôr do sol e reabre no nascer (limites inclusivos no local)", () => {
      const atSunset = new Date("2026-11-21T18:30:00-03:00");
      const justAfterSunset = new Date("2026-11-21T18:30:01-03:00");
      const justBeforeSunrise = new Date("2026-11-21T05:29:59-03:00");
      const atSunrise = new Date("2026-11-21T05:30:00-03:00");

      expect(isWithinDaylightWindow("05:30", "18:30", atSunset)).toBe(true);
      expect(isWithinDaylightWindow("05:30", "18:30", justAfterSunset)).toBe(false);
      expect(isWithinDaylightWindow("05:30", "18:30", justBeforeSunrise)).toBe(false);
      expect(isWithinDaylightWindow("05:30", "18:30", atSunrise)).toBe(true);
    });

    it("resolve a janela de um dia antigo quando a consulta ocorre já após o pôr do sol", () => {
      // 2026-11-22 00:10 BRT = 03:10Z: ainda é da tarde do dia anterior (18:30 BRT),
      // então a janela já fechou antes das 18:30 de 2026-11-21.
      expect(isWithinDaylightWindow("05:30", "18:30", new Date("2026-11-22T03:10:00Z"))).toBe(false);
      expect(isWithinDaylightWindow("05:30", "18:30", new Date("2026-11-22T05:00:00Z"))).toBe(false);
    });

    it("aceita uma janela que atravessa a meia-noite (ex.: 23:00-05:00) no fuso do local", () => {
      const lateNight = new Date("2026-11-21T23:30:00-03:00");
      const earlyMorning = new Date("2026-11-22T02:00:00-03:00");
      const midday = new Date("2026-11-21T12:00:00-03:00");

      expect(isWithinDaylightWindow("23:00", "05:00", lateNight)).toBe(true);
      expect(isWithinDaylightWindow("23:00", "05:00", earlyMorning)).toBe(true);
      expect(isWithinDaylightWindow("23:00", "05:00", midday)).toBe(false);
    });

    it("formatSolarTime devolve a hora local (HH:mm) a partir de ISO com offset", () => {
      expect(formatSolarTime("2026-12-01T05:11:00-03:00")).toBe("05:11");
      expect(formatSolarTime("2026-12-01T18:39:00-03:00")).toBe("18:39");
      expect(formatSolarTime("05:30")).toBe("05:30");
      expect(formatSolarTime(null)).toBe("--:--");
    });

    it("withExplicitUtcOffset anexa o offset e preserva HH:mm / entradas não-ISO", () => {
      expect(withExplicitUtcOffset("2026-12-01T05:11", -10800)).toBe("2026-12-01T05:11:00-03:00");
      expect(withExplicitUtcOffset("2026-12-01T05:11:30", 19800)).toBe("2026-12-01T05:11:30+05:30");
      expect(withExplicitUtcOffset("06:00", -10800)).toBe("06:00");
      expect(withExplicitUtcOffset(null, -10800)).toBeNull();
    });
  });

  describe("Validação de Schema (settingsPostBodySchema)", () => {
    it("aceita isDaylightOnlyActive como booleano", () => {
      const resultTrue = settingsPostBodySchema.safeParse({ isDaylightOnlyActive: true });
      expect(resultTrue.success).toBe(true);

      const resultFalse = settingsPostBodySchema.safeParse({ isDaylightOnlyActive: false });
      expect(resultFalse.success).toBe(true);
    });

    it("rejeita isDaylightOnlyActive quando não for booleano", () => {
      const result = settingsPostBodySchema.safeParse({ isDaylightOnlyActive: "sim" });
      expect(result.success).toBe(false);
    });
  });

  describe("OpenMeteoSolarForecastService - Sunrise, Sunset e Daylight", () => {
    it("inclui sunrise, sunset e isDaylight no retorno de getForecast", async () => {
      const service = OpenMeteoSolarForecastService.getInstance();
      service.clearCacheForTests();

      const mockResponse = {
        daily: {
          shortwave_radiation_sum: [19.5],
          sunshine_duration: [36000],
          weathercode: [0],
          time: ["2026-11-21"],
          sunrise: ["2026-11-21T05:15"],
          sunset: ["2026-11-21T18:40"],
        },
      };

      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      } as Response);

      const result = await service.getForecast(-23.55, -46.63);

      expect(result.sunrise).toBe("2026-11-21T05:15");
      expect(result.sunset).toBe("2026-11-21T18:40");
      expect(typeof result.isDaylight).toBe("boolean");
    });

    it("anexa offset explícito a sunrise/sunset a partir de utc_offset_seconds", async () => {
      const service = OpenMeteoSolarForecastService.getInstance();
      service.clearCacheForTests();

      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          utc_offset_seconds: -10800,
          timezone: "America/Sao_Paulo",
          daily: {
            shortwave_radiation_sum: [19.5],
            sunshine_duration: [36000],
            weathercode: [0],
            time: ["2026-12-01"],
            sunrise: ["2026-12-01T05:11"],
            sunset: ["2026-12-01T18:39"],
          },
        }),
      } as Response);

      const result = await service.getForecast(-23.55, -46.63);

      expect(result.sunrise).toBe("2026-12-01T05:11:00-03:00");
      expect(result.sunset).toBe("2026-12-01T18:39:00-03:00");
    });

    it("usa o fuso local para isDaylight no fallback quando a chamada HTTP falhar", async () => {
      const service = OpenMeteoSolarForecastService.getInstance();
      service.clearCacheForTests();

      vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("Network Error"));

      const result = await service.getForecast(-23.55, -46.63);

      expect(result.sunrise).toBe("06:00");
      expect(result.sunset).toBe("18:00");
      expect(result.isDaylight).toBe(isWithinDaylightWindow("06:00", "18:00", new Date()));
    });

    it("calcula isDaylight no fuso do local, nunca no fuso do processo", async () => {
      const service = OpenMeteoSolarForecastService.getInstance();
      const buildResponse = () =>
        ({
          ok: true,
          json: async () => ({
            daily: {
              shortwave_radiation_sum: [19.5],
              sunshine_duration: [36000],
              weathercode: [0],
              time: ["2026-11-21"],
              sunrise: ["2026-11-21T05:15"],
              sunset: ["2026-11-21T18:40"],
            },
          }),
        }) as Response;

      // 20:00Z = 17:00 BRT: dentro da janela local, embora em UTC ja fossem 20h.
      service.clearCacheForTests();
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(buildResponse());
      vi.setSystemTime(new Date("2026-11-21T20:00:00Z"));
      const daylight = await service.getForecast(-23.55, -46.63);
      expect(daylight.isDaylight).toBe(true);

      // 22:00Z = 19:00 BRT: depois do por do sol local.
      service.clearCacheForTests();
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(buildResponse());
      vi.setSystemTime(new Date("2026-11-21T22:00:00Z"));
      const night = await service.getForecast(-23.55, -46.63);
      expect(night.isDaylight).toBe(false);
    });

    it("respeita o timeZone informado nas options", async () => {
      const service = OpenMeteoSolarForecastService.getInstance();
      const buildResponse = () =>
        ({
          ok: true,
          json: async () => ({
            daily: {
              shortwave_radiation_sum: [19.5],
              sunshine_duration: [36000],
              weathercode: [0],
              time: ["2026-11-21"],
              sunrise: ["2026-11-21T05:15"],
              sunset: ["2026-11-21T18:40"],
            },
          }),
        }) as Response;

      // 06:30Z = 03:30 BRT: madrugada aqui e dentro da janela padrao em UTC.
      service.clearCacheForTests();
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(buildResponse());
      vi.setSystemTime(new Date("2026-11-21T06:30:00Z"));
      const inUtc = await service.getForecast(-23.55, -46.63, 20, 50, 400, {
        timeZone: "UTC",
      });
      expect(inUtc.isDaylight).toBe(true);

      service.clearCacheForTests();
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(buildResponse());
      vi.setSystemTime(new Date("2026-11-21T06:30:00Z"));
      const inBrazil = await service.getForecast(-23.55, -46.63);
      expect(inBrazil.isDaylight).toBe(false);
    });
  });

  describe("OrchestratorSyncUseCase - Comportamento de Suspensão Noturna", () => {
    it("suspende a sincronização e telemetria à noite quando isDaylightOnlyActive está ativo", async () => {
      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn(),
        findAllActiveConfigurations: vi.fn(),
        findActiveConfiguration: vi.fn(),
        findLatestExecutionLog: vi.fn().mockResolvedValue(null),
      };

      const record = buildMockRecord("rec-night", {
        isDaylightOnlyActive: true,
        latitude: -23.55,
        longitude: -46.63,
        lastBatteryPercentage: 72,
      });

      mockRepo.findActiveConfigurationByUserId.mockResolvedValue(record);

      mockNightForecast();

      // Simula horário noturno (22:00 BRT = 2026-11-22T01:00:00Z)
      vi.setSystemTime(new Date("2026-11-22T01:00:00Z"));

      const useCase = new OrchestratorSyncUseCase(mockRepo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-daylight-test");

      expect(result.hasExecutedSuccessfully).toBe(true);
      expect(result.triggeredAction).toBe("NONE");
      expect(result.actionTaken).toBe("NONE");
      expect(result.isDaylightStandby).toBe(true);
      expect(result.detailMessage).toContain("Modo Noturno (Standby)");
      expect(result.batteryPercentage).toBe(72);

      // Sem estado AC conhecido não há o que comutar: nenhuma chamada à EcoFlow (standby preservado)
      expect(mockFetchDeviceTelemetry).not.toHaveBeenCalled();
      expect(mockSetAcOutputState).not.toHaveBeenCalled();
    });

    it("comuta a ATS para a rede ao fim da janela solar com saída AC ligada, independente da bateria", async () => {
      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn(),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        tryClaimAtsSwitch: vi.fn().mockResolvedValue({ claimed: true }),
      };

      const record = buildMockRecord("rec-night-ac-on", {
        isDaylightOnlyActive: true,
        lastBatteryPercentage: 95,
      });
      mockRepo.findActiveConfigurationByUserId.mockResolvedValue(record);

      mockNightForecast();
      vi.setSystemTime(new Date("2026-11-22T01:00:00Z"));

      const useCase = new OrchestratorSyncUseCase(mockRepo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-night-ac-on", {
        batteryPercentage: 95,
        solarWatts: 0,
        outputWatts: 120,
        isAcOutputEnabled: true,
      });

      expect(result.isDaylightStandby).toBe(true);
      expect(result.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
      expect(mockSetAcOutputState).toHaveBeenCalledTimes(1);
      expect(mockSetAcOutputState).toHaveBeenCalledWith(expect.anything(), false);
      expect(mockRepo.tryClaimAtsSwitch).toHaveBeenCalledWith("rec-night-ac-on", 15_000);
      expect(mockRepo.recordExecutionLog).toHaveBeenCalledWith(
        "rec-night-ac-on",
        95,
        "DISABLE_ECOFLOW_AC",
        expect.any(String),
        0,
        0
      );
      // Standby preservado: nenhuma telemetria HTTP buscada no modo noturno
      expect(mockFetchDeviceTelemetry).not.toHaveBeenCalled();
    });

    it("não chama a API EcoFlow à noite quando a saída AC já está desligada", async () => {
      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn(),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        tryClaimAtsSwitch: vi.fn().mockResolvedValue({ claimed: true }),
      };

      const record = buildMockRecord("rec-night-ac-off", { isDaylightOnlyActive: true });
      mockRepo.findActiveConfigurationByUserId.mockResolvedValue(record);

      mockNightForecast();
      vi.setSystemTime(new Date("2026-11-22T01:00:00Z"));

      const useCase = new OrchestratorSyncUseCase(mockRepo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-night-ac-off", {
        batteryPercentage: 40,
        solarWatts: 0,
        outputWatts: 0,
        isAcOutputEnabled: false,
      });

      expect(result.triggeredAction).toBe("NONE");
      expect(result.isDaylightStandby).toBe(true);
      expect(mockSetAcOutputState).not.toHaveBeenCalled();
      expect(mockRepo.tryClaimAtsSwitch).not.toHaveBeenCalled();
      expect(mockRepo.recordExecutionLog).not.toHaveBeenCalled();
    });

    it("mantém a comutação pendente quando a API EcoFlow falha, sem registrar lastAction", async () => {
      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn(),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        tryClaimAtsSwitch: vi.fn().mockResolvedValue({ claimed: true }),
      };

      const record = buildMockRecord("rec-night-api-fail", { isDaylightOnlyActive: true });
      mockRepo.findActiveConfigurationByUserId.mockResolvedValue(record);

      mockNightForecast();
      vi.setSystemTime(new Date("2026-11-22T01:00:00Z"));
      mockSetAcOutputState.mockRejectedValueOnce(new Error("EcoFlow indisponível"));

      const useCase = new OrchestratorSyncUseCase(mockRepo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-night-api-fail", {
        batteryPercentage: 60,
        solarWatts: 0,
        outputWatts: 90,
        isAcOutputEnabled: true,
      });

      expect(result.triggeredAction).toBe("NONE");
      expect(result.isDaylightStandby).toBe(true);
      expect(mockRepo.recordExecutionLog).not.toHaveBeenCalled();
    });

    it("executa a sincronização normalmente durante o dia quando isDaylightOnlyActive está ativo", async () => {
      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn(),
        findAllActiveConfigurations: vi.fn(),
        findActiveConfiguration: vi.fn(),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        updateBatteryState: vi.fn().mockResolvedValue(undefined),
        incrementAtsCycle: vi.fn().mockResolvedValue(undefined),
        updateCurrentAcChargingWatts: vi.fn().mockResolvedValue(undefined),
      };

      const record = buildMockRecord("rec-day", {
        isDaylightOnlyActive: true,
        latitude: -23.55,
        longitude: -46.63,
        lastBatteryPercentage: 75,
      });

      mockRepo.findActiveConfigurationByUserId.mockResolvedValue(record);

      const solarService = OpenMeteoSolarForecastService.getInstance();
      vi.spyOn(solarService, "getForecast").mockResolvedValue({
        irradianceMj: 20,
        sunshineDurationSeconds: 36000,
        weatherCode: 0,
        expectationLevel: "SOLAR_EXCELLENT",
        effectiveTurnOffThreshold: 20,
        forecastDate: "2026-11-21",
        isCached: false,
        fetchedAt: new Date(),
        forecastSummary: "Sol pleno",
        peakSunHours: 5.5,
        irradianceKwhM2: 5.5,
        estimatedDailyGenerationKwh: 4.8,
        sunrise: "2026-11-21T05:30:00-03:00",
        sunset: "2026-11-21T18:30:00-03:00",
        isDaylight: true,
      });

      // Simula horário diurno (12:00 BRT)
      vi.setSystemTime(new Date("2026-11-21T15:00:00Z"));

      const useCase = new OrchestratorSyncUseCase(mockRepo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-daylight-day");

      expect(result.hasExecutedSuccessfully).toBe(true);
      expect(result.isDaylightStandby).toBeFalsy();
      expect(mockFetchDeviceTelemetry).toHaveBeenCalled();
    });

    it("executa a sincronização normalmente à noite se isDaylightOnlyActive estiver desativado", async () => {
      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn(),
        findAllActiveConfigurations: vi.fn(),
        findActiveConfiguration: vi.fn(),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        updateBatteryState: vi.fn().mockResolvedValue(undefined),
        incrementAtsCycle: vi.fn().mockResolvedValue(undefined),
        updateCurrentAcChargingWatts: vi.fn().mockResolvedValue(undefined),
      };

      const record = buildMockRecord("rec-inactive", {
        isDaylightOnlyActive: false,
        latitude: -23.55,
        longitude: -46.63,
      });

      mockRepo.findActiveConfigurationByUserId.mockResolvedValue(record);

      // Simula horário noturno (23:00 BRT)
      vi.setSystemTime(new Date("2026-11-22T02:00:00Z"));

      const useCase = new OrchestratorSyncUseCase(mockRepo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-inactive");

      expect(result.hasExecutedSuccessfully).toBe(true);
      expect(result.isDaylightStandby).toBeFalsy();
      expect(mockFetchDeviceTelemetry).toHaveBeenCalled();
    });
  });

  describe("EcoFlowMqttStreamService - Daylight Only Night Log Pause", () => {
    afterEach(() => {
      vi.useRealTimers();
      EcoFlowMqttStreamService.getInstance().stopStream();
    });

    it("isDaylightNow identifica corretamente noite e suspende logs quando isDaylightOnlyActive = true", () => {
      const service = EcoFlowMqttStreamService.getInstance();
      const mockUserState = {
        client: null,
        latestTelemetry: null,
        subscribedTopic: null,
        lastPersistTimeMs: 0,
        lastPersistedAcState: null,
        isConnecting: false,
        lastEvaluatedSoc: null,
        lastEvaluatedAcState: null,
        lastEvaluationTimeMs: 0,
        isEvaluatingAutomation: false,
        isDaylightOnlyActive: true,
        latitude: -23.55,
        longitude: -46.63,
        sunrise: "06:00",
        sunset: "18:00",
        lastSolarCheckTimeMs: 0,
      };

      // À noite (22:00 BRT)
      vi.setSystemTime(new Date("2026-11-22T01:00:00Z"));
      expect(service.isDaylightNow(mockUserState as any)).toBe(false);

      // De dia (12:00 BRT)
      vi.setSystemTime(new Date("2026-11-21T15:00:00Z"));
      expect(service.isDaylightNow(mockUserState as any)).toBe(true);

      // À noite mas com isDaylightOnlyActive = false (deve liberar logs normalmente)
      mockUserState.isDaylightOnlyActive = false;
      vi.setSystemTime(new Date("2026-11-22T01:00:00Z"));
      expect(service.isDaylightNow(mockUserState as any)).toBe(true);
    });

    it("updateDaylightConfig atualiza dinamicamente as flags no userState", () => {
      const service = EcoFlowMqttStreamService.getInstance();
      const userId = "user-dyn-daylight";

      // Cria o estado interno chamando updateDaylightConfig
      service.updateDaylightConfig(userId, true, -23.55, -46.63, "05:45", "18:45");

      // Simula horário noturno (20:00 BRT)
      vi.setSystemTime(new Date("2026-11-22T00:00:00Z"));
      const userState = (service as any).streamsByUser?.get(userId);
      expect(userState).toBeDefined();
      expect(service.isDaylightNow(userState)).toBe(false);

      // Desliga dinamicamente
      service.updateDaylightConfig(userId, false);
      expect(service.isDaylightNow(userState)).toBe(true);
    });
  });

  describe("OpenMeteoSolarForecastService - Fallback Multi-Dia e Timezone America/Sao_Paulo", () => {
    const originalFetch = global.fetch;
    const MOCK_LATITUDE = -23.55;
    const MOCK_LONGITUDE = -46.63;

    beforeEach(() => {
      vi.clearAllMocks();
      OpenMeteoSolarForecastService.getInstance().clearCacheForTests();
    });

    afterEach(() => {
      global.fetch = originalFetch;
      vi.useRealTimers();
    });

    it("retorna dailyForecast com 7 dias quando a API responde com sucesso", async () => {
      const service = OpenMeteoSolarForecastService.getInstance();

      const mockResponse = {
        utc_offset_seconds: -10800,
        daily: {
          shortwave_radiation_sum: [19.5, 18.2, 15.8, 12.1, 8.5, 6.2, 4.9],
          sunshine_duration: [36000, 34200, 30000, 25000, 20000, 18000, 15000],
          weathercode: [0, 1, 2, 3, 45, 51, 61],
          time: [
            "2026-12-08",
            "2026-12-09",
            "2026-12-10",
            "2026-12-11",
            "2026-12-12",
            "2026-12-13",
            "2026-12-14",
          ],
          sunrise: [
            "2026-12-08T05:11",
            "2026-12-09T05:11",
            "2026-12-10T05:12",
            "2026-12-11T05:12",
            "2026-12-12T05:13",
            "2026-12-13T05:13",
            "2026-12-14T05:14",
          ],
          sunset: [
            "2026-12-08T18:39",
            "2026-12-09T18:40",
            "2026-12-10T18:40",
            "2026-12-11T18:41",
            "2026-12-12T18:41",
            "2026-12-13T18:42",
            "2026-12-14T18:42",
          ],
        },
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockResponse,
      } as Response);

      const result = await service.getForecast(MOCK_LATITUDE, MOCK_LONGITUDE);

      expect(result.dailyForecast).toBeDefined();
      expect(result.dailyForecast!.length).toBe(7);
      expect(result.dailyForecast![0].date).toBe("2026-12-08");
      expect(result.dailyForecast![6].date).toBe("2026-12-14");
      expect(result.dailyForecast![0].sunrise).toBe("2026-12-08T05:11:00-03:00");
      expect(result.dailyForecast![0].sunset).toBe("2026-12-08T18:39:00-03:00");
      expect(result.dailyForecast![0].radiationMj).toBe(19.5);
      expect(result.dailyForecast![0].weatherCode).toBe(0);
      expect(result.dailyForecast![0].isDaylight).toBeDefined();
    });

    it("anexa offset explicito -03:00 (America/Sao_Paulo) a sunrise/sunset via utc_offset_seconds", async () => {
      const service = OpenMeteoSolarForecastService.getInstance();

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          utc_offset_seconds: -10800,
          timezone: "America/Sao_Paulo",
          daily: {
            shortwave_radiation_sum: [19.5],
            sunshine_duration: [36000],
            weathercode: [0],
            time: ["2026-12-08"],
            sunrise: ["2026-12-08T05:11"],
            sunset: ["2026-12-08T18:39"],
          },
        }),
      } as Response);

      const result = await service.getForecast(MOCK_LATITUDE, MOCK_LONGITUDE);

      expect(result.sunrise).toBe("2026-12-08T05:11:00-03:00");
      expect(result.sunset).toBe("2026-12-08T18:39:00-03:00");
      expect(result.dailyForecast![0].sunrise).toBe("2026-12-08T05:11:00-03:00");
      expect(result.dailyForecast![0].sunset).toBe("2026-12-08T18:39:00-03:00");
    });

    it("usa timezone America/Sao_Paulo por padrao no fallback quando options.timeZone nao informado", async () => {
      const service = OpenMeteoSolarForecastService.getInstance();
      service.clearCacheForTests();

      global.fetch = vi.fn().mockRejectedValue(new Error("Network Error"));

      // Simula horario noturno em UTC (22:00 BRT = 01:00Z do dia seguinte)
      vi.setSystemTime(new Date("2026-12-09T01:00:00Z"));

      const result = await service.getForecast(MOCK_LATITUDE, MOCK_LONGITUDE);

      // Fallback hardcoded: sunrise 06:00, sunset 18:00 no fuso America/Sao_Paulo
      // 01:00Z = 22:00 BRT (noite) => isDaylight deve ser false
      expect(result.sunrise).toBe("06:00");
      expect(result.sunset).toBe("18:00");
      expect(result.isDaylight).toBe(false);
    });

    it("usa timezone America/Sao_Paulo no fallback diurno quando options.timeZone nao informado", async () => {
      const service = OpenMeteoSolarForecastService.getInstance();
      service.clearCacheForTests();

      global.fetch = vi.fn().mockRejectedValue(new Error("Network Error"));

      // Simula horario diurno em UTC (12:00 BRT = 15:00Z)
      vi.setSystemTime(new Date("2026-12-08T15:00:00Z"));

      const result = await service.getForecast(MOCK_LATITUDE, MOCK_LONGITUDE);

      // Fallback hardcoded: sunrise 06:00, sunset 18:00 no fuso America/Sao_Paulo
      // 15:00Z = 12:00 BRT (dia) => isDaylight deve ser true
      expect(result.sunrise).toBe("06:00");
      expect(result.sunset).toBe("18:00");
      expect(result.isDaylight).toBe(true);
    });

    it("respeita timeZone customizado nas options (ex: UTC) no fallback", async () => {
      const service = OpenMeteoSolarForecastService.getInstance();
      service.clearCacheForTests();

      global.fetch = vi.fn().mockRejectedValue(new Error("Network Error"));

      // 06:30Z = 03:30 BRT (madrugada) mas 06:30 UTC (dia se fosse no fuso UTC)
      vi.setSystemTime(new Date("2026-12-08T06:30:00Z"));

      const result = await service.getForecast(MOCK_LATITUDE, MOCK_LONGITUDE, 20, 50, 400, {
        timeZone: "UTC",
      });

      // No fuso UTC, 06:30 esta dentro da janela 06:00-18:00
      expect(result.isDaylight).toBe(true);
    });
  });

  describe("OrchestratorSyncUseCase - Fallback em Cadeia: OpenMeteo -> solarForecastData (Postgres) -> Hardcoded", () => {
    const originalFetch = global.fetch;

    function buildConfigRecord(
      recordId: string,
      overrides: Partial<RetrievedConfigurationRecord> = {}
    ): RetrievedConfigurationRecord {
      const credentials = new EcoFlowCredentials(new AccessKey("ak-fallback"), new AccessSecret("as-fallback"));
      const bundle = new CredentialsBundle(credentials);
      const serial = new DeviceSerialNumber("SN-FALLBACK-TEST");
      const devices = new DevicePair(serial);
      const thresholds = new AutomationThresholdPair(new PercentageValue(85), new PercentageValue(30));
      const profile = new AutomationProfile(devices, thresholds);
      const configuration = new OrchestratorConfiguration(bundle, profile);

      return {
        databaseRecordId: recordId,
        ecoflowEndpointRegion: "https://api.ecoflow.com",
        isAutomationActive: true,
        notificationConfig: {
          telegramBotToken: "",
          telegramChatId: "",
          whatsappPhoneNumber: "",
          whatsappApiKey: "",
          isNotificationActive: false,
        },
        configuration,
        atsLifespanCycles: 10000,
        atsCurrentCycles: 50,
        atsLastSwitchedAt: null,
        energyCostPerKwh: 0.92,
        currencySymbol: "R$",
        batteryCapacityWh: 2048,
        isStormModeActive: false,
        isDailyReportActive: true,
        dailyReportTime: "21:00",
        lastDailyReportSentAt: null,
        latitude: -23.55,
        longitude: -46.63,
        isAdaptiveHysteresisActive: false,
        minAdaptiveThreshold: 20,
        maxAdaptiveThreshold: 50,
        isDaylightOnlyActive: true,
        lastSolarIrradianceMj: null,
        lastSolarForecastCheckAt: null,
        thermalWarningThreshold: 42,
        thermalShutdownThreshold: 48,
        lastBatteryTempCelsius: 30,
        lastBatterySoh: 99,
        lastBatteryCycles: 50,
        maxRecordedBatteryTemp: 35,
        lastBatteryPercentage: 65,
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
        autoStormPrechargeAc: true,
        isStormAlertActive: false,
        lastStormAlertCode: null,
        lastStormAlertDescription: null,
        lastStormAlertTriggeredAt: null,
        lastStormAlertEndedAt: null,
        ...overrides,
      };
    }

    beforeEach(() => {
      vi.clearAllMocks();
      OrchestratorSyncUseCase.resetLoggedStatesForTests();
      OpenMeteoSolarForecastService.getInstance().clearCacheForTests();
    });

    afterEach(() => {
      global.fetch = originalFetch;
      vi.useRealTimers();
    });

    it("Fallback Nivel 1: usa solarForecastData persistido no Postgres quando OpenMeteo falha e ha dados de hoje", async () => {
      const record = buildConfigRecord("rec-fallback-1", {
        // Previsao multi-dia persistida no banco (simula dados salvos em execucao anterior)
        solarForecastData: [
          {
            date: "2026-12-08",
            sunrise: "2026-12-08T05:15:00-03:00",
            sunset: "2026-12-08T18:40:00-03:00",
            isDaylight: true,
          },
          {
            date: "2026-12-07",
            sunrise: "2026-12-07T05:14:00-03:00",
            sunset: "2026-12-07T18:39:00-03:00",
            isDaylight: false,
          },
        ],
        lastBatteryPercentage: 70,
      });

      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn().mockResolvedValue(record),
        findLatestExecutionLog: vi.fn().mockResolvedValue(null),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        tryClaimAtsSwitch: vi.fn().mockResolvedValue({ claimed: true }),
        incrementAtsCycle: vi.fn().mockResolvedValue(1),
        rollbackAtsSwitchClaim: vi.fn().mockResolvedValue(undefined),
        findLatestAtsTransitionLog: vi.fn().mockResolvedValue(null),
      };

      // OpenMeteo falha
      global.fetch = vi.fn().mockRejectedValue(new Error("Open-Meteo timeout"));

      // Simula horario diurno (12:00 BRT = 15:00Z) - dentro da janela do dado persistido
      vi.setSystemTime(new Date("2026-12-08T15:00:00Z"));

      const useCase = new OrchestratorSyncUseCase(mockRepo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-fallback-1", {
        batteryPercentage: 70,
        solarWatts: 250,
        outputWatts: 150,
        isAcOutputEnabled: true,
      });

      // Nao deve entrar em standby (isDaylight = true baseado no dado persistido)
      expect(result.isDaylightStandby).toBeUndefined();
      expect(result.hasExecutedSuccessfully).toBe(true);
      // A sincronizacao deve prosseguir normalmente (buscar telemetria MQTT/HTTP)
      expect(mockRepo.findActiveConfigurationByUserId).toHaveBeenCalledWith("user-fallback-1");
    });

    it("Fallback Nivel 1: usa solarForecastData persistido - pega a previsao mais recente quando nao ha a de hoje", async () => {
      const record = buildConfigRecord("rec-fallback-2", {
        // So tem dados de ontem (API falhou antes de persistir hoje)
        solarForecastData: [
          {
            date: "2026-12-07",
            sunrise: "2026-12-07T05:14:00-03:00",
            sunset: "2026-12-07T18:39:00-03:00",
            isDaylight: false,
          },
        ],
        lastBatteryPercentage: 70,
      });

      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn().mockResolvedValue(record),
        findLatestExecutionLog: vi.fn().mockResolvedValue(null),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        tryClaimAtsSwitch: vi.fn().mockResolvedValue({ claimed: true }),
        incrementAtsCycle: vi.fn().mockResolvedValue(1),
        rollbackAtsSwitchClaim: vi.fn().mockResolvedValue(undefined),
        findLatestAtsTransitionLog: vi.fn().mockResolvedValue(null),
      };

      global.fetch = vi.fn().mockRejectedValue(new Error("Open-Meteo timeout"));

      // Simula horario noturno (22:00 BRT = 01:00Z do dia seguinte)
      // O dado persistido e de ontem com isDaylight: false, mas o fallback usa a janela do dado
      vi.setSystemTime(new Date("2026-12-08T01:00:00Z"));

      const useCase = new OrchestratorSyncUseCase(mockRepo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-fallback-2", {
        batteryPercentage: 70,
        solarWatts: 0,
        outputWatts: 150,
        isAcOutputEnabled: true,
      });

      // Deve entrar em standby noturno usando o dado persistido (sunrise/sunset de ontem)
      expect(result.isDaylightStandby).toBe(true);
      expect(result.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
      expect(result.detailMessage).toContain("Modo Noturno (Standby)");
    });

    it("Fallback Nivel 2: usa hardcoded 06:00-18:00 com timezone America/Sao_Paulo quando OpenMeteo falha e nao ha solarForecastData", async () => {
      const record = buildConfigRecord("rec-fallback-3", {
        solarForecastData: null, // Sem dados persistidos
        lastBatteryPercentage: 70,
      });

      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn().mockResolvedValue(record),
        findLatestExecutionLog: vi.fn().mockResolvedValue(null),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        tryClaimAtsSwitch: vi.fn().mockResolvedValue({ claimed: true }),
        incrementAtsCycle: vi.fn().mockResolvedValue(1),
        rollbackAtsSwitchClaim: vi.fn().mockResolvedValue(undefined),
        findLatestAtsTransitionLog: vi.fn().mockResolvedValue(null),
      };

      global.fetch = vi.fn().mockRejectedValue(new Error("Open-Meteo timeout"));

      // Simula horario diurno (12:00 BRT = 15:00Z)
      vi.setSystemTime(new Date("2026-12-08T15:00:00Z"));

      const useCase = new OrchestratorSyncUseCase(mockRepo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-fallback-3", {
        batteryPercentage: 70,
        solarWatts: 250,
        outputWatts: 150,
        isAcOutputEnabled: true,
      });

      // Nao deve entrar em standby (hardcoded 06:00-18:00 no fuso America/Sao_Paulo)
      expect(result.isDaylightStandby).toBeUndefined();
      expect(result.hasExecutedSuccessfully).toBe(true);
    });

    it("Fallback Nivel 2: hardcoded respeita timezone America/Sao_Paulo a noite", async () => {
      const record = buildConfigRecord("rec-fallback-4", {
        solarForecastData: null,
        lastBatteryPercentage: 70,
      });

      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn().mockResolvedValue(record),
        findLatestExecutionLog: vi.fn().mockResolvedValue(null),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        tryClaimAtsSwitch: vi.fn().mockResolvedValue({ claimed: true }),
        incrementAtsCycle: vi.fn().mockResolvedValue(1),
        rollbackAtsSwitchClaim: vi.fn().mockResolvedValue(undefined),
        findLatestAtsTransitionLog: vi.fn().mockResolvedValue({
          batteryPercentage: 70,
          actionTriggered: "ENABLE_ECOFLOW_AC",
          executedAt: new Date("2026-12-07T12:00:00-03:00"),
        }),
      };

      global.fetch = vi.fn().mockRejectedValue(new Error("Open-Meteo timeout"));

      // Simula horario noturno (22:00 BRT = 01:00Z do dia seguinte)
      vi.setSystemTime(new Date("2026-12-08T01:00:00Z"));

      const useCase = new OrchestratorSyncUseCase(mockRepo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-fallback-4", {
        batteryPercentage: 70,
        solarWatts: 0,
        outputWatts: 150,
        isAcOutputEnabled: true,
      });

      // Deve entrar em standby noturno (hardcoded 06:00-18:00 no fuso America/Sao_Paulo)
      expect(result.isDaylightStandby).toBe(true);
      expect(result.triggeredAction).toBe("DISABLE_ECOFLOW_AC");
    });

    it("Fallback Nivel 1: solarForecastData com sunrise/sunset sem offset (formato HH:mm legado) usa timezone America/Sao_Paulo", async () => {
      const record = buildConfigRecord("rec-fallback-5", {
        // Dados legados no formato HH:mm (sem offset, sem data completa)
        solarForecastData: [
          {
            date: "2026-12-08",
            sunrise: "05:30",
            sunset: "18:30",
            isDaylight: true,
          },
        ],
        lastBatteryPercentage: 70,
      });

      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn().mockResolvedValue(record),
        findLatestExecutionLog: vi.fn().mockResolvedValue(null),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        tryClaimAtsSwitch: vi.fn().mockResolvedValue({ claimed: true }),
        incrementAtsCycle: vi.fn().mockResolvedValue(1),
        rollbackAtsSwitchClaim: vi.fn().mockResolvedValue(undefined),
        findLatestAtsTransitionLog: vi.fn().mockResolvedValue(null),
      };

      global.fetch = vi.fn().mockRejectedValue(new Error("Open-Meteo timeout"));

      // 12:00 BRT = 15:00Z - dentro da janela 05:30-18:30 do fuso America/Sao_Paulo
      vi.setSystemTime(new Date("2026-12-08T15:00:00Z"));

      const useCase = new OrchestratorSyncUseCase(mockRepo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-fallback-5", {
        batteryPercentage: 70,
        solarWatts: 250,
        outputWatts: 150,
        isAcOutputEnabled: true,
      });

      expect(result.isDaylightStandby).toBeUndefined();
      expect(result.hasExecutedSuccessfully).toBe(true);
    });

    it("Fallback Nivel 1: solarForecastData com sunrise/sunset ISO com offset explicito usa o offset do dado (nao fuso do processo)", async () => {
      const record = buildConfigRecord("rec-fallback-6", {
        solarForecastData: [
          {
            date: "2026-12-08",
            sunrise: "2026-12-08T05:11:00-03:00",
            sunset: "2026-12-08T18:39:00-03:00",
            isDaylight: true,
          },
        ],
        lastBatteryPercentage: 70,
      });

      const mockRepo = {
        findActiveConfigurationByUserId: vi.fn().mockResolvedValue(record),
        findLatestExecutionLog: vi.fn().mockResolvedValue(null),
        recordExecutionLog: vi.fn().mockResolvedValue(undefined),
        tryClaimAtsSwitch: vi.fn().mockResolvedValue({ claimed: true }),
        incrementAtsCycle: vi.fn().mockResolvedValue(1),
        rollbackAtsSwitchClaim: vi.fn().mockResolvedValue(undefined),
        findLatestAtsTransitionLog: vi.fn().mockResolvedValue(null),
      };

      global.fetch = vi.fn().mockRejectedValue(new Error("Open-Meteo timeout"));

      // 16:00Z = 13:00 BRT (dentro da janela 05:11-18:39 BRT)
      vi.setSystemTime(new Date("2026-12-08T16:00:00Z"));

      const useCase = new OrchestratorSyncUseCase(mockRepo as any, "https://api.ecoflow.com");
      const result = await useCase.executeSyncForUser("user-fallback-6", {
        batteryPercentage: 70,
        solarWatts: 250,
        outputWatts: 150,
        isAcOutputEnabled: true,
      });

      expect(result.isDaylightStandby).toBeUndefined();
      expect(result.hasExecutedSuccessfully).toBe(true);
    });
  });
});
