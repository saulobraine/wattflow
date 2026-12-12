import { ConfigurationRepository, RetrievedConfigurationRecord } from "../infrastructure/repositories/ConfigurationRepository";
import { EcoFlowHttpClient } from "../infrastructure/http/EcoFlowHttpClient";
import { DeviceSerialNumber } from "../domain/values/DeviceSerialNumber";
import { DesiredDeviceAction } from "../domain/values/DesiredDeviceAction";
import { EcoFlowCredentials } from "../domain/models/EcoFlowCredentials";
import { AutomationThresholdPair } from "../domain/models/AutomationThresholdPair";
import { PercentageValue } from "../domain/values/PercentageValue";
import { BatteryLevel } from "../domain/values/BatteryLevel";
import {
  NotificationDispatcher,
  NotificationConfig,
} from "../infrastructure/notifications/NotificationDispatcher";
import {
  OpenMeteoSolarForecastService,
  formatSolarTime,
  isWithinDaylightWindow,
  SolarExpectationLevel,
  WeatherRiskAssessment,
  DEFAULT_LOCAL_TIME_ZONE,
} from "../infrastructure/services/OpenMeteoSolarForecastService";
import { TariffScheduleService } from "../domain/services/TariffScheduleService";
import { CriticalAlertService } from "../infrastructure/services/CriticalAlertService";
import { SolarSmartChargingService } from "../domain/services/SolarSmartChargingService";
import { BatteryHealthService } from "../domain/services/BatteryHealthService";

export interface SyncExecutionResult {
  hasExecutedSuccessfully: boolean;
  batteryPercentage: number;
  solarWatts: number;
  outputWatts: number;
  triggeredAction: string;
  detailMessage: string;
  actionTaken?: string;
  isDaylightStandby?: boolean;
  // Ação desejada (ENABLE/DISABLE) não cumprida neste ciclo: chamadores forçam reavaliação no próximo evento.
  pendingRetry?: boolean;
  switchOutcome?: AcSwitchOutcome;
}

export interface ProvidedTelemetry {
  batteryPercentage: number | null;
  solarWatts: number;
  outputWatts: number;
  isAcOutputEnabled: boolean | null;
  // Telemetria externa (MQTT) pode trazer estado AC preservado/stale: true força reconfirmação via API antes do HOLD.
  acStateStale?: boolean;
  batteryTempCelsius?: number | null;
  batterySoh?: number | null;
  batteryCycles?: number | null;
  deviceMaxChargeSoc?: number | null;
  deviceMinDsgSoc?: number | null;
}

/**
 * Caso de Uso principal para sincronização e automação de energia via EcoFlow.
 * Opera em conjunto com uma Chave de Transferência Automática (ATS) física:
 * - Ao atingir o limite superior de carga, liga a saída AC da EcoFlow -> ATS comuta para Solar/Bateria.
 * - Ao atingir o limite inferior de carga, desliga a saída AC da EcoFlow -> ATS comuta para a Concessionária (Rede).
 * - Dispara alertas instantâneos via Telegram e WhatsApp (CallMeBot) quando configurados.
 *
 * Respeita Object Calisthenics:
 * - Apenas 2 variáveis de instância
 * - Sem a palavra-chave else (guard clauses e early returns)
 * - 1 ponto por linha
 * - Nomes sem abreviação
 */
export type AcSwitchOutcome = "SWITCHED" | "ALREADY" | "DUPLICATE" | "CLAIM_BLOCKED" | "API_FAILURE" | "EXCEPTION";

export interface EcoFlowAcDispatchResult {
  detailMessage: string;
  actionName: string;
  didSwitchAts: boolean;
  // ponytail: outcome/feedback auditáveis; o chamador persiste erro visível quando != SWITCHED/ALREADY.
  outcome?: AcSwitchOutcome;
  feedback?: string;
  // Ação desejada não cumprida (falha/duplicata bloqueada): caller dispara reavaliação imediata no próximo evento.
  pendingRetry?: boolean;
}

export class OrchestratorSyncUseCase {
  private readonly repository: ConfigurationRepository;
  private readonly ecoflowBaseApiUrl: string;

  constructor(
    repository: ConfigurationRepository,
    ecoflowBaseApiUrl = process.env.ECOFLOW_BASE_URL || "https://api.ecoflow.com"
  ) {
    this.repository = repository;
    this.ecoflowBaseApiUrl = ecoflowBaseApiUrl;
  }

  private static readonly ATS_SWITCH_DEBOUNCE_MS = 15_000;
  // B2: no máximo 1 reconfirmação de estado AC (GET real) por janela/record; rajada MQTT reusa o último resultado.
  private static readonly AC_RECONFIRM_WINDOW_MS = 60_000;
  // B3: HOLD_CONTINUE/AUDIT idêntico suprimido por 5 min/record+outcome; transição de outcome sempre loga.
  private static readonly AUDIT_THROTTLE_MS = 300_000;
  private static readonly lastAcReconfirmByRecordId = new Map<
    string,
    { result: boolean | null; atMs: number }
  >();
  private static readonly lastAuditByRecordOutcome = new Map<
    string,
    { outcome: string; atMs: number }
  >();
  // Prefixo usado por EcoFlowHttpClient.setAcOutputState quando todos os
  // comandos de comutação são recusados (a falha não é lançada).
  private static readonly AC_COMMAND_FAILURE_PREFIX = "[EcoFlow] Falha ao acionar saída AC";
  private static readonly activeUserSyncs = new Map<string, Promise<SyncExecutionResult>>();
  private static readonly lastAtsSwitchByRecordId = new Map<
    string,
    { actionName: string; switchedAtMs: number }
  >();

  public static resetActiveUserSyncsForTests(): void {
    OrchestratorSyncUseCase.activeUserSyncs.clear();
    OrchestratorSyncUseCase.lastAtsSwitchByRecordId.clear();
    OrchestratorSyncUseCase.lastAcReconfirmByRecordId.clear();
    OrchestratorSyncUseCase.lastAuditByRecordOutcome.clear();
  }

  public async executeSyncForUser(
    userId: string,
    providedTelemetry?: ProvidedTelemetry
  ): Promise<SyncExecutionResult> {
    const normalizedUserId = typeof userId === "string" ? userId.trim() : "";
    if (!normalizedUserId) {
      return this.buildEmptyConfigurationResult();
    }

    const existingSync = OrchestratorSyncUseCase.activeUserSyncs.get(normalizedUserId);
    if (existingSync) {
      return await existingSync;
    }

    const syncPromise = (async () => {
      try {
        const configurationRecord = await this.repository.findActiveConfigurationByUserId(normalizedUserId);
        if (!configurationRecord) {
          return this.buildEmptyConfigurationResult();
        }
        return await this.executeSyncForRecord(configurationRecord, providedTelemetry);
      } finally {
        OrchestratorSyncUseCase.activeUserSyncs.delete(normalizedUserId);
      }
    })();

    OrchestratorSyncUseCase.activeUserSyncs.set(normalizedUserId, syncPromise);
    return await syncPromise;
  }

  public async executeSyncAll(): Promise<SyncExecutionResult[]> {
    const activeRecords = await this.repository.findAllActiveConfigurations();
    const results: SyncExecutionResult[] = [];

    for (const record of activeRecords) {
      const targetUserId = record.userId || record.databaseRecordId;
      const syncResult = await this.executeSyncForUser(targetUserId);
      results.push(syncResult);
    }

    return results;
  }

  public async executeSync(userId?: string, providedTelemetry?: ProvidedTelemetry): Promise<SyncExecutionResult> {
    if (userId) {
      return this.executeSyncForUser(userId, providedTelemetry);
    }
    return this.buildEmptyConfigurationResult();
  }

  private async executeSyncForRecord(
    configurationRecord: RetrievedConfigurationRecord,
    providedTelemetry?: ProvidedTelemetry
  ): Promise<SyncExecutionResult> {
    if (configurationRecord.isDaylightOnlyActive) {
      let isDaylight = true;
      let sunriseDisplay = "06:00";
      let sunsetDisplay = "18:00";

      if (
        typeof configurationRecord.latitude === "number" &&
        typeof configurationRecord.longitude === "number"
      ) {
        try {
          const solarService = OpenMeteoSolarForecastService.getInstance();
          const forecast = await solarService.getForecast(
            configurationRecord.latitude,
            configurationRecord.longitude,
            configurationRecord.minAdaptiveThreshold,
            configurationRecord.maxAdaptiveThreshold,
            configurationRecord.solarPanelCapacityWatts ?? 0,
            { timeZone: DEFAULT_LOCAL_TIME_ZONE, deviceModel: null }
          );
          sunriseDisplay = formatSolarTime(forecast.sunrise ?? "06:00");
          sunsetDisplay = formatSolarTime(forecast.sunset ?? "18:00");
          isDaylight = isWithinDaylightWindow(forecast.sunrise, forecast.sunset, new Date(), DEFAULT_LOCAL_TIME_ZONE);
        } catch (solarErr) {
          console.warn(
            "[OrchestratorSyncUseCase] Falha ao consultar Open-Meteo para Daylight Only, tentando fallback em dados persistidos:",
            solarErr
          );

          // Fallback resiliente: usa previsão multi-dia persistida no banco (solarForecastData)
          const storedForecast = configurationRecord.solarForecastData;
          if (storedForecast && Array.isArray(storedForecast) && storedForecast.length > 0) {
            const now = new Date();
            const todayStr = now.toISOString().split("T")[0];

            // Procura a previsão de hoje no array persistido
            let todayForecast = storedForecast.find((f) => f.date === todayStr);

            // Se não tem a de hoje (ex: API falhou antes de persistir hoje), pega a mais recente disponível
            if (!todayForecast) {
              todayForecast = storedForecast[storedForecast.length - 1];
            }

            if (todayForecast && todayForecast.sunrise && todayForecast.sunset) {
              sunriseDisplay = formatSolarTime(todayForecast.sunrise);
              sunsetDisplay = formatSolarTime(todayForecast.sunset);
              isDaylight = isWithinDaylightWindow(todayForecast.sunrise, todayForecast.sunset, now, DEFAULT_LOCAL_TIME_ZONE);
              console.log(
                `[OrchestratorSyncUseCase] Usando fallback de janela solar persistida: ${sunriseDisplay} - ${sunsetDisplay} (data: ${todayForecast.date}, isDaylight: ${isDaylight})`
              );
            } else {
              // Último recurso: fallback hardcoded com timezone correto
              isDaylight = isWithinDaylightWindow("06:00", "18:00", now, DEFAULT_LOCAL_TIME_ZONE);
            }
          } else {
            // Sem dados persistidos: fallback hardcoded com timezone correto
            isDaylight = isWithinDaylightWindow("06:00", "18:00", new Date(), DEFAULT_LOCAL_TIME_ZONE);
          }
        }
      } else {
        isDaylight = isWithinDaylightWindow("06:00", "18:00", new Date(), DEFAULT_LOCAL_TIME_ZONE);
      }

      if (!isDaylight) {
        const nightfallAction = await this.disableAcOnNightfall(configurationRecord, providedTelemetry);
        const hasSwitchedToGrid = nightfallAction === "DISABLE_ECOFLOW_AC";
        console.log(
          `[OrchestratorSyncUseCase] Operação Exclusiva em Período Solar ativa. Fora da janela solar (${sunriseDisplay} - ${sunsetDisplay}). Sincronização e telemetria suspensas em modo noturno (standby).${hasSwitchedToGrid ? " Saída AC desligada: ATS comutada para a concessionária no fim do período solar." : ""}`
        );
        return {
          hasExecutedSuccessfully: true,
          batteryPercentage: configurationRecord.lastBatteryPercentage ?? 0,
          solarWatts: 0,
          outputWatts: 0,
          triggeredAction: nightfallAction,
          actionTaken: nightfallAction,
          detailMessage: hasSwitchedToGrid
            ? `Modo Noturno (Standby): Fora da janela solar (${sunriseDisplay} às ${sunsetDisplay}). Fim do período solar: saída AC desligada e ATS comutada para a Concessionária.`
            : `Modo Noturno (Standby): Operação suspensa fora da janela solar (${sunriseDisplay} às ${sunsetDisplay}). Economia de cota e rede ativa.`,
          isDaylightStandby: true,
        };
      }
    }

    const { databaseRecordId, ecoflowEndpointRegion, notificationConfig, configuration } = configurationRecord;

    let ecoflowCredentials: EcoFlowCredentials | undefined;
    configuration.provideCredentialsBundle((bundle) => {
      bundle.provideEcoFlowCredentials((credentials) => {
        ecoflowCredentials = credentials;
      });
    });

    let ecoflowDevice: DeviceSerialNumber | undefined;
    let thresholdPair: AutomationThresholdPair | undefined;
    configuration.provideAutomationProfile((profile) => {
      profile.provideDevicePair((devices) => {
        devices.provideEcoFlowSerialNumber((serialString) => {
          ecoflowDevice = new DeviceSerialNumber(serialString);
        });
      });
      profile.provideThresholdPair((thresholds) => {
        thresholdPair = thresholds;
      });
    });

    if (!ecoflowCredentials || !ecoflowDevice || !thresholdPair) {
      throw new Error(
        "[WattFlow] Configuração incompleta: preencha as credenciais da EcoFlow na tela de Configurações."
      );
    }

    try {
      const activeEcoFlowUrl = ecoflowEndpointRegion || this.ecoflowBaseApiUrl;
      const ecoflowClient = new EcoFlowHttpClient(ecoflowCredentials, activeEcoFlowUrl);

      let numericBattery = 0;
      const rawBattery = providedTelemetry?.batteryPercentage ?? null;
      let numericSolarWatts = 0;
      let outputWatts = 0;
      let isAcOutputEnabled: boolean | null = null;
      let batteryLevel: BatteryLevel;
      let batteryTempCelsius: number | null = configurationRecord.lastBatteryTempCelsius;
      let batterySoh: number | null = configurationRecord.lastBatterySoh;
      let batteryCycles: number | null = configurationRecord.lastBatteryCycles;
      let deviceMaxChargeSoc: number | null = null;
      let deviceMinDsgSoc: number | null = null;

      if (providedTelemetry) {
        let candidateBattery = providedTelemetry.batteryPercentage;
        const recordedBattery = configurationRecord.lastBatteryPercentage;

        if (
          (candidateBattery === null || candidateBattery === undefined || candidateBattery <= 0) &&
          typeof recordedBattery === "number" &&
          recordedBattery > 15
        ) {
          console.warn(
            `[OrchestratorSyncUseCase] Dropout detectado na telemetria (SOC=${candidateBattery}%, anterior=${recordedBattery}%). Preservando leitura anterior para evitar corte indevido da ATS.`
          );
          candidateBattery = recordedBattery;
        }

        numericBattery = candidateBattery ?? 0;
        numericSolarWatts = providedTelemetry.solarWatts;
        outputWatts = providedTelemetry.outputWatts;
        isAcOutputEnabled = providedTelemetry.isAcOutputEnabled;
        if (providedTelemetry.batteryTempCelsius !== undefined && providedTelemetry.batteryTempCelsius !== null) {
          batteryTempCelsius = providedTelemetry.batteryTempCelsius;
        }
        if (providedTelemetry.batterySoh !== undefined && providedTelemetry.batterySoh !== null) {
          batterySoh = providedTelemetry.batterySoh;
        }
        if (providedTelemetry.batteryCycles !== undefined && providedTelemetry.batteryCycles !== null) {
          batteryCycles = providedTelemetry.batteryCycles;
        }
        if (providedTelemetry.deviceMaxChargeSoc !== undefined && providedTelemetry.deviceMaxChargeSoc !== null) {
          deviceMaxChargeSoc = providedTelemetry.deviceMaxChargeSoc;
        }
        if (providedTelemetry.deviceMinDsgSoc !== undefined && providedTelemetry.deviceMinDsgSoc !== null) {
          deviceMinDsgSoc = providedTelemetry.deviceMinDsgSoc;
        }
        batteryLevel = new BatteryLevel(numericBattery);
      } else {
        const telemetry = await ecoflowClient.fetchDeviceTelemetry(ecoflowDevice);
        batteryLevel = telemetry.batteryLevel;
        isAcOutputEnabled = telemetry.isAcOutputEnabled;
        outputWatts = telemetry.outputWatts;
        if (telemetry.deviceMaxChargeSoc !== undefined && telemetry.deviceMaxChargeSoc !== null) {
          deviceMaxChargeSoc = telemetry.deviceMaxChargeSoc;
        }
        if (telemetry.deviceMinDsgSoc !== undefined && telemetry.deviceMinDsgSoc !== null) {
          deviceMinDsgSoc = telemetry.deviceMinDsgSoc;
        }
        if (telemetry.batteryTempCelsius !== undefined && telemetry.batteryTempCelsius !== null) {
          batteryTempCelsius = telemetry.batteryTempCelsius;
        }
        if (telemetry.batterySoh !== undefined && telemetry.batterySoh !== null) {
          batterySoh = telemetry.batterySoh;
        }
        if (telemetry.batteryCycles !== undefined && telemetry.batteryCycles !== null) {
          batteryCycles = telemetry.batteryCycles;
        }

        batteryLevel.transferBatteryPercentage((percentageNumber: number) => {
          numericBattery = percentageNumber;
        });

        telemetry.solarWatts.transferNumericWatts((wattsNumber: number) => {
          numericSolarWatts = wattsNumber;
        });
      }

      const thermalService = BatteryHealthService.getInstance();
      const isThermalActive = configurationRecord.isThermalProtectionActive ?? true;
      const thermalWarning =
        configurationRecord.thermalThrottleTempThreshold ??
        configurationRecord.thermalWarningThreshold ??
        42.0;
      const thermalShutdown =
        configurationRecord.thermalCutoffTempThreshold ??
        configurationRecord.thermalShutdownThreshold ??
        48.0;
      const thermalRecovery =
        configurationRecord.thermalRecoveryTempThreshold ??
        Math.max(30, thermalShutdown - 4.0);
      const throttleSpeed = configurationRecord.thermalThrottleSpeedWatts ?? 200;

      const thermalRisk = thermalService.evaluateThermalRisk(batteryTempCelsius, {
        isThermalProtectionActive: isThermalActive,
        thermalWarningThreshold: thermalWarning,
        thermalShutdownThreshold: thermalShutdown,
        thermalRecoveryTempThreshold: thermalRecovery,
        isThermalCutoffActive: configurationRecord.isThermalCutoffActive,
      });

      const hasThermalShutdown = thermalRisk.shouldCutoff;
      const hasThermalThrottle = thermalRisk.shouldThrottle;

      if (thermalRisk.shouldRecover && configurationRecord.isThermalCutoffActive) {
        if (typeof this.repository.updateThermalState === "function") {
          await this.repository.updateThermalState(databaseRecordId, {
            isThermalCutoffActive: false,
            isThermalThrottleActive: false,
            lastThermalEventAt: new Date(),
            lastThermalActionMessage: `Bateria resfriada com sucesso (${batteryTempCelsius!.toFixed(1)}°C <= ${thermalRecovery.toFixed(1)}°C). Operação normal restabelecida.`,
          });
        }
        this.dispatchSafeAlert(
          {
            title: "🛡️ Bateria Resfriada - Normalização BMS",
            message: `A temperatura das células caiu para ${batteryTempCelsius!.toFixed(1)}°C (histerese <= ${thermalRecovery.toFixed(1)}°C). Operação normal restabelecida.`,
            batteryPercentage: numericBattery,
            solarWatts: numericSolarWatts,
            actionState: isAcOutputEnabled ? "SOLAR_BATTERY" : "GRID",
          },
          notificationConfig
        );
      }

      const isStormMode = configurationRecord.isStormModeActive;
      const isAutomationEnabled = configurationRecord.isAutomationActive;
      let autoStormRiskActive = false;
      let actionResult = "Automação pausada: telemetria registrada sem alteração da saída AC.";
      let actionName = "MONITORAMENTO";
      let decisionBranch = "MONITORING";
      let pendingRetry = false;
      let switchOutcome: AcSwitchOutcome | undefined;
      let switchFeedback: string | undefined;
      let auditEffectiveUpper: number | null = null;
      let auditEffectiveLower: number | null = null;

      if (hasThermalShutdown) {
        decisionBranch = "THERMAL_SHUTDOWN";
        // SEN-02: ciclo ATS e estado honesto so com desligamento CONFIRMADO.
        // EcoFlowHttpClient sinaliza falha pela string de retorno, sem lancar.
        let thermalAcConfirmed = isAcOutputEnabled === false;
        if (isAcOutputEnabled !== false) {
          const thermalFeedback = await ecoflowClient.setAcOutputState(ecoflowDevice, false);
          if (OrchestratorSyncUseCase.isAcCommandFailure(thermalFeedback)) {
            console.warn(
              `[OrchestratorSyncUseCase] Corte termico: desligamento AC NAO confirmado pela EcoFlow: ${thermalFeedback}`
            );
          } else {
            thermalAcConfirmed = true;
            if (typeof this.repository.incrementAtsCycle === "function") {
              await this.repository.incrementAtsCycle(databaseRecordId);
            }
          }
        }
        if (typeof ecoflowClient.setAcChargingSpeed === "function") {
          try {
            const speedResult = await ecoflowClient.setAcChargingSpeed(ecoflowDevice, 0);
            if (
              speedResult?.isSuccess !== false &&
              typeof this.repository.updateCurrentAcChargingWatts === "function"
            ) {
              await this.repository.updateCurrentAcChargingWatts(
                databaseRecordId,
                speedResult?.appliedWatts ?? 0
              );
            }
          } catch (speedErr) {
            console.warn(
              "[OrchestratorSyncUseCase] Falha ao zerar recarga AC no corte térmico:",
              speedErr
            );
          }
        }
        if (typeof this.repository.updateThermalState === "function") {
          await this.repository.updateThermalState(databaseRecordId, {
            isThermalCutoffActive: true,
            isThermalThrottleActive: false,
            lastThermalEventAt: new Date(),
            lastThermalActionMessage: thermalAcConfirmed
              ? `Corte térmico de emergência ativado (${batteryTempCelsius!.toFixed(1)}°C >= ${thermalShutdown.toFixed(1)}°C).`
              : `Corte térmico de emergência ativado (${batteryTempCelsius!.toFixed(1)}°C >= ${thermalShutdown.toFixed(1)}°C). ATENÇÃO: desligamento AC NÃO confirmado pela EcoFlow.`,
          });
        }
        this.dispatchSafeAlert(
          {
            title: "🚨 CORTE TÉRMICO DE EMERGÊNCIA BMS",
            message: thermalAcConfirmed
              ? `Temperatura crítica das células atingiu ${batteryTempCelsius!.toFixed(1)}°C (limite ${thermalShutdown.toFixed(1)}°C). Saída AC desligada, recarga suspensa (0W) e cargas transferidas para a concessionária.`
              : `Temperatura crítica das células atingiu ${batteryTempCelsius!.toFixed(1)}°C (limite ${thermalShutdown.toFixed(1)}°C). ATENÇÃO: o comando de desligamento da saída AC NÃO foi confirmado pela EcoFlow; verifique o equipamento. Recarga AC foi comandada a 0W.`,
            batteryPercentage: numericBattery,
            solarWatts: numericSolarWatts,
            actionState: "GRID",
          },
          notificationConfig
        );
        actionName = "THERMAL_PROTECTION_DISARM";
        actionResult = thermalAcConfirmed
          ? `Proteção térmica acionada: células atingiram ${batteryTempCelsius!.toFixed(1)}°C (limiar de corte: ${thermalShutdown.toFixed(1)}°C). Saída AC desligada preventivamente e cargas transferidas para a concessionária.`
          : `Proteção térmica acionada: células atingiram ${batteryTempCelsius!.toFixed(1)}°C (limiar de corte: ${thermalShutdown.toFixed(1)}°C). ATENÇÃO: desligamento AC NÃO confirmado pela EcoFlow; ciclo ATS nao contado.`;
      } else {
        if (hasThermalThrottle) {
          if (typeof ecoflowClient.setAcChargingSpeed === "function") {
            try {
              const speedResult = await ecoflowClient.setAcChargingSpeed(ecoflowDevice, throttleSpeed);
              if (
                speedResult?.isSuccess !== false &&
                typeof this.repository.updateCurrentAcChargingWatts === "function"
              ) {
                await this.repository.updateCurrentAcChargingWatts(
                  databaseRecordId,
                  speedResult?.appliedWatts ?? throttleSpeed
                );
              }
            } catch (speedErr) {
              console.warn(
                "[OrchestratorSyncUseCase] Falha ao modular recarga no thermal throttling:",
                speedErr
              );
            }
          }
          if (typeof this.repository.updateThermalState === "function") {
            await this.repository.updateThermalState(databaseRecordId, {
              isThermalCutoffActive: false,
              isThermalThrottleActive: true,
              lastThermalEventAt: new Date(),
              lastThermalActionMessage: `Thermal Throttling: temperatura elevada (${batteryTempCelsius!.toFixed(1)}°C >= ${thermalWarning.toFixed(1)}°C). Recarga reduzida para ${throttleSpeed}W.`,
            });
          }
          this.dispatchSafeAlert(
            {
              title: "⚠️ Alerta de Temperatura EcoFlow",
              message: `As células da bateria atingiram ${batteryTempCelsius!.toFixed(1)}°C (limiar de alerta: ${thermalWarning.toFixed(1)}°C). Recarga AC modulada para ${throttleSpeed}W para resfriamento.`,
              batteryPercentage: numericBattery,
              solarWatts: numericSolarWatts,
              actionState: isAcOutputEnabled ? "SOLAR_BATTERY" : "GRID",
            },
            notificationConfig
          );
        }

        const inverterMax = configurationRecord.inverterMaxWatts ?? 2400;
        const isOverloaded = outputWatts >= Math.round(inverterMax * 0.9);
        if (isOverloaded) {
          CriticalAlertService.getInstance().dispatchAlert(
            databaseRecordId,
            "INVERTER_OVERLOAD",
            {
              title: "⚠️ ALERTA: SOBRECARGA DO INVERSOR",
              message: `A saída AC da EcoFlow atingiu ${outputWatts}W (90%+ da capacidade de ${inverterMax}W). Desligue equipamentos pesados imediatamente para evitar desarme.`,
              batteryPercentage: numericBattery,
              solarWatts: numericSolarWatts,
              actionState: "ALERT",
            },
            {
              isAlertOnOverload: configurationRecord.isAlertOnOverload,
              alertCooldownMinutes: configurationRecord.alertCooldownMinutes,
            },
            notificationConfig
          );
        }

        let stormAssessment: WeatherRiskAssessment | null = null;

        if (
          configurationRecord.isAutoStormActive &&
          configurationRecord.latitude !== null &&
          configurationRecord.longitude !== null
        ) {
          try {
            const forecastService = OpenMeteoSolarForecastService.getInstance();
            const rainThreshold = configurationRecord.autoStormRainThresholdMm ?? 20.0;
            stormAssessment = await forecastService.evaluateWeatherRisk(
              configurationRecord.latitude,
              configurationRecord.longitude,
              rainThreshold
            );
            autoStormRiskActive = stormAssessment.isStormRisk;

            const previousAlertActive = configurationRecord.isStormAlertActive ?? false;

            if (autoStormRiskActive && !previousAlertActive) {
              if (typeof this.repository.updateStormAlertStatus === "function") {
                await this.repository.updateStormAlertStatus(databaseRecordId, {
                  isStormAlertActive: true,
                  lastStormAlertCode: stormAssessment.weatherCode,
                  lastStormAlertDescription: stormAssessment.weatherDescription,
                  lastStormAlertTriggeredAt: new Date(),
                });
              }

              const lastTriggered = configurationRecord.lastStormAlertTriggeredAt;
              const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
              const shouldDispatchAlert =
                !lastTriggered || Date.now() - new Date(lastTriggered).getTime() > FOUR_HOURS_MS;

              if (shouldDispatchAlert) {
                this.dispatchSafeAlert(
                  {
                    title: "⛈️ ALERTA AUTO-STORM: MODO DE DEFESA ATIVADO",
                    message: `Risco de tempestade detectado (${stormAssessment.weatherDescription}, WMO ${stormAssessment.weatherCode}, Vento: ${stormAssessment.windSpeedMaxKmh} km/h, Chuva: ${stormAssessment.precipitationSumMm} mm). Cargas transferidas para a concessionária e reserva elevada para ${configurationRecord.autoStormReserveThreshold ?? 85}%.`,
                    batteryPercentage: numericBattery,
                    solarWatts: numericSolarWatts,
                    actionState: "GRID",
                  },
                  notificationConfig
                );
              }
            } else if (!autoStormRiskActive && previousAlertActive) {
              if (typeof this.repository.updateStormAlertStatus === "function") {
                await this.repository.updateStormAlertStatus(databaseRecordId, {
                  isStormAlertActive: false,
                  lastStormAlertEndedAt: new Date(),
                });
              }

              this.dispatchSafeAlert(
                {
                  title: "☀️ ALERTA METEOROLÓGICO ENCERRADO",
                  message:
                    "Condições meteorológicas normalizadas. Modo Auto-Storm desarmado e automação inteligente reestabelecida.",
                  batteryPercentage: numericBattery,
                  solarWatts: numericSolarWatts,
                  actionState: isAcOutputEnabled ? "SOLAR_BATTERY" : "GRID",
                },
                notificationConfig
              );
            }
          } catch (weatherErr) {
            console.warn(
              "[OrchestratorSyncUseCase] Falha ao avaliar risco meteorológico para Auto-Storm:",
              weatherErr
            );
          }
        }

        if (isStormMode) {
          if (isAcOutputEnabled === true) {
            const stormFeedback = await ecoflowClient.setAcOutputState(ecoflowDevice, false);
            if (OrchestratorSyncUseCase.isAcCommandFailure(stormFeedback)) {
              // SEN-02: sem confirmacao nao conta ciclo nem alerta sucesso.
              console.warn(
                `[OrchestratorSyncUseCase] Modo Tempestade: desligamento AC NAO confirmado pela EcoFlow: ${stormFeedback}`
              );
            } else {
              if (typeof this.repository.incrementAtsCycle === "function") {
                await this.repository.incrementAtsCycle(databaseRecordId);
              }
              this.dispatchSafeAlert(
                {
                  title: "Modo Tempestade Ativo",
                  message:
                    "Saída AC desligada. Cargas comutadas para a Concessionária para preservar 100% de reserva na bateria.",
                  batteryPercentage: numericBattery,
                  solarWatts: numericSolarWatts,
                  actionState: "GRID",
                },
                notificationConfig
              );
            }
          }
          decisionBranch = "STORM_MODE";
          actionResult =
            "Modo Tempestade / Alerta de Apagão Ativo: comutação suspensa, bateria preservada em reserva máxima.";
          actionName = "STORM_MODE_RESERVE";
        } else if (isAutomationEnabled) {
          const tariffStatus = TariffScheduleService.getInstance().evaluateTariffPeriod(configurationRecord);
          const isPeakPeriod = tariffStatus.isTimeOfUseActive && tariffStatus.currentPeriod === "PEAK";
          const peakReserve =
            configurationRecord.peakDischargeReserveLimit ??
            configurationRecord.peakReserveThreshold ??
            20;

          if (isPeakPeriod) {
            decisionBranch = "TOU_PEAK";
            // 1. Horário de Ponta (Pico) tem PREVALÊNCIA sobre Auto-Storm (prioridade financeira)
            if (configurationRecord.blockAcChargingDuringPeak ?? true) {
              if (typeof ecoflowClient.setAcChargingSpeed === "function") {
                try {
                  const speedResult = await ecoflowClient.setAcChargingSpeed(ecoflowDevice, 0);
                  if (
                    speedResult?.isSuccess !== false &&
                    typeof this.repository.updateCurrentAcChargingWatts === "function"
                  ) {
                    await this.repository.updateCurrentAcChargingWatts(
                      databaseRecordId,
                      speedResult?.appliedWatts ?? 0
                    );
                  }
                } catch (chargeSpeedErr) {
                  console.warn(
                    "[OrchestratorSyncUseCase] Falha ao zerar recarga AC no horário de ponta:",
                    chargeSpeedErr
                  );
                }
              }
            }

            if (numericBattery > peakReserve) {
              if (isAcOutputEnabled !== true) {
                const peakOnFeedback = await ecoflowClient.setAcOutputState(ecoflowDevice, true);
                if (OrchestratorSyncUseCase.isAcCommandFailure(peakOnFeedback)) {
                  // SEN-02: ligamento nao confirmado nao conta ciclo.
                  console.warn(
                    `[OrchestratorSyncUseCase] Ponta: ligamento AC NAO confirmado pela EcoFlow: ${peakOnFeedback}`
                  );
                } else {
                if (typeof this.repository.incrementAtsCycle === "function") {
                  await this.repository.incrementAtsCycle(databaseRecordId);
                }
                const blockNote = (configurationRecord.blockAcChargingDuringPeak ?? true)
                  ? " Recarga AC da rede bloqueada (0W)."
                  : "";
                this.dispatchSafeAlert(
                  {
                    title: "⚡ Horário de Ponta: Bateria/Solar Ativada",
                    message: `Início do Horário de Ponta (tarifa ${tariffStatus.currencySymbol} ${tariffStatus.currentRate.toFixed(2)}/kWh). Saída AC ativada para consumo prioritário da reserva da bateria (limite ${peakReserve}%).${blockNote}`,
                    batteryPercentage: numericBattery,
                    solarWatts: numericSolarWatts,
                    actionState: "SOLAR_BATTERY",
                  },
                  notificationConfig
                );
                actionName = "ENABLE_ECOFLOW_AC";
                actionResult = `Horário de Ponta Ativo: Saída AC ligada para consumo prioritário da bateria (tarifa máxima ${tariffStatus.currencySymbol} ${tariffStatus.currentRate.toFixed(2)}/kWh). ATS transferida para Bateria/Solar.`;
                }
              } else {
                actionName = "HOLD_CURRENT_STATE";
                actionResult = `Horário de Ponta Ativo: Bateria em ${numericBattery}% preservando economia na ponta (acima da reserva de ${peakReserve}%). Saída AC mantida ligada.`;
              }
            } else {
              if (isAcOutputEnabled !== false) {
                const peakOffFeedback = await ecoflowClient.setAcOutputState(ecoflowDevice, false);
                if (OrchestratorSyncUseCase.isAcCommandFailure(peakOffFeedback)) {
                  // SEN-02: desligamento nao confirmado nao conta ciclo.
                  console.warn(
                    `[OrchestratorSyncUseCase] Ponta: desligamento AC NAO confirmado pela EcoFlow: ${peakOffFeedback}`
                  );
                } else {
                if (typeof this.repository.incrementAtsCycle === "function") {
                  await this.repository.incrementAtsCycle(databaseRecordId);
                }
                this.dispatchSafeAlert(
                  {
                    title: "⚠️ Reserva de Ponta Esgotada",
                    message: `A bateria atingiu o limite de segurança da ponta (${numericBattery}% <= ${peakReserve}%). Saída AC desligada e cargas comutadas para a Concessionária.`,
                    batteryPercentage: numericBattery,
                    solarWatts: numericSolarWatts,
                    actionState: "GRID",
                  },
                  notificationConfig
                );
                actionName = "DISABLE_ECOFLOW_AC";
                actionResult = `Reserva de Ponta Atingida (${numericBattery}% <= ${peakReserve}%): Saída AC desligada para evitar descarga profunda. Cargas transferidas para a Concessionária.`;
                }
              } else {
                actionName = "HOLD_CURRENT_STATE";
                actionResult = `Reserva de Ponta Mantida: Bateria em ${numericBattery}% (limite ${peakReserve}%). Saída AC mantida desligada na Concessionária.`;
              }
            }
          } else if (autoStormRiskActive) {
            decisionBranch = "AUTO_STORM";
            // 2. Auto-Storm atua fora do horário de ponta (subordinado ao disjuntor geral)
            const configuredReserve = configurationRecord.autoStormReserveThreshold ?? 85;
            const reserveThreshold =
              deviceMaxChargeSoc !== null && deviceMaxChargeSoc > 0
                ? Math.min(configuredReserve, deviceMaxChargeSoc)
                : configuredReserve;

            if (isAcOutputEnabled === true) {
              const autoStormFeedback = await ecoflowClient.setAcOutputState(ecoflowDevice, false);
              if (OrchestratorSyncUseCase.isAcCommandFailure(autoStormFeedback)) {
                // SEN-02: sem confirmacao nao conta ciclo nem alerta sucesso.
                console.warn(
                  `[OrchestratorSyncUseCase] Auto-Storm: desligamento AC NAO confirmado pela EcoFlow: ${autoStormFeedback}`
                );
              } else {
              if (typeof this.repository.incrementAtsCycle === "function") {
                await this.repository.incrementAtsCycle(databaseRecordId);
              }
              this.dispatchSafeAlert(
                {
                  title: "Modo Auto-Storm Ativo",
                  message: `Saída AC desligada preventivamente devido à aproximação de tempestade (${stormAssessment?.weatherDescription ?? "Risco Meteorológico"}). Bateria preservada para contingência.`,
                  batteryPercentage: numericBattery,
                  solarWatts: numericSolarWatts,
                  actionState: "GRID",
                },
                notificationConfig
              );
              }
            }

            if (
              configurationRecord.autoStormPrechargeAc &&
              numericBattery < reserveThreshold
            ) {
              try {
                const maxChargeSpeed = (configurationRecord.maxAcChargingWatts ?? 1200) || 1200;
                const speedResult = await ecoflowClient.setAcChargingSpeed(ecoflowDevice, maxChargeSpeed);
                if (
                  speedResult?.isSuccess !== false &&
                  typeof this.repository.updateCurrentAcChargingWatts === "function"
                ) {
                  await this.repository.updateCurrentAcChargingWatts(
                    databaseRecordId,
                    speedResult?.appliedWatts ?? maxChargeSpeed
                  );
                }
              } catch (chargeErr) {
                console.warn(
                  "[OrchestratorSyncUseCase] Falha ao acionar pré-recarga rápida no Auto-Storm:",
                  chargeErr
                );
              }
            }

            actionName = "AUTO_STORM_DEFENSE";
            actionResult = `Modo Auto-Storm Ativo: risco meteorológico severo (${stormAssessment?.weatherDescription ?? "Tempestade"}). Cargas na concessionária e reserva elevada para ${reserveThreshold}%.`;
          } else {
            decisionBranch = "HYSTERESIS";
            // 3. Histerese de Bateria (Estática ou Adaptativa se habilitada)
            let configuredUpper = 90;
            let configuredLower = 30;
            thresholdPair.transferThresholds((upper, lower) => {
              configuredUpper = upper;
              configuredLower = lower;
            });
            const configuredUpperAudit = configuredUpper;
            const configuredLowerAudit = configuredLower;

            // Sincronização Nativa de Limites da EcoFlow:
            // Se deviceMaxChargeSoc for detectado (ex: 80%), o religamento da ATS (turnOnThreshold)
            // DEVE ser automaticamente sincronizado para o teto da EcoFlow (<= 80%),
            // religando o inversor assim que a bateria bater o limite do app e evitando que o sol continue enchendo até 97%+
            if (deviceMaxChargeSoc !== null && deviceMaxChargeSoc > 0) {
              configuredUpper = Math.min(configuredUpper, deviceMaxChargeSoc);
            }

            if (deviceMinDsgSoc !== null && deviceMinDsgSoc > 0) {
              configuredLower = Math.max(configuredLower, deviceMinDsgSoc);
            }

            const effectiveLower = Math.min(configuredLower, configuredUpper - 1);

            let activeThresholdPair = new AutomationThresholdPair(
              new PercentageValue(configuredUpper),
              new PercentageValue(effectiveLower)
            );

            if (
              configurationRecord.isAdaptiveHysteresisActive &&
              configurationRecord.latitude !== null &&
              configurationRecord.longitude !== null
            ) {
              try {
                const forecastService = OpenMeteoSolarForecastService.getInstance();
                const forecast = await forecastService.getForecast(
                  configurationRecord.latitude,
                  configurationRecord.longitude,
                  configurationRecord.minAdaptiveThreshold,
                  configurationRecord.maxAdaptiveThreshold,
                  undefined,
                  { timeZone: DEFAULT_LOCAL_TIME_ZONE }
                );
                if (typeof this.repository.updateSolarForecast === "function") {
                  await this.repository.updateSolarForecast(
                    databaseRecordId,
                    forecast.irradianceMj,
                    forecast.dailyForecast
                  );
                }
                const adaptiveLower = Math.min(forecast.effectiveTurnOffThreshold, configuredUpper - 1);
                activeThresholdPair = new AutomationThresholdPair(
                  new PercentageValue(configuredUpper),
                  new PercentageValue(adaptiveLower)
                );
              } catch (forecastErr) {
                console.warn(
                  "[OrchestratorSyncUseCase] Falha ao consultar previsão solar para histerese adaptativa:",
                  forecastErr
                );
              }
            }

            activeThresholdPair.transferThresholds((upper, lower) => {
              auditEffectiveUpper = upper;
              auditEffectiveLower = lower;
            });
            console.log(
              `[OrchestratorSyncUseCase:AUDIT] record=${databaseRecordId} branch=HYSTERESIS socRaw=${rawBattery} socUsed=${numericBattery} cfg=[${configuredUpperAudit},${configuredLowerAudit}] effective=[${auditEffectiveUpper},${auditEffectiveLower}] adapt=${configurationRecord.isAdaptiveHysteresisActive} acEnabled=${isAcOutputEnabled} acStale=${providedTelemetry?.acStateStale ?? false}`
            );

            const desiredAction = activeThresholdPair.evaluateBattery(batteryLevel);
            const acDispatchResult = await this.dispatchEcoFlowAcAction(
              desiredAction,
              ecoflowDevice,
              ecoflowClient,
              isAcOutputEnabled,
              numericBattery,
              numericSolarWatts,
              notificationConfig,
              databaseRecordId,
              providedTelemetry?.acStateStale ?? false
            );
            actionResult = acDispatchResult.detailMessage;
            actionName = acDispatchResult.actionName;
            pendingRetry = acDispatchResult.pendingRetry ?? false;
            switchOutcome = acDispatchResult.outcome;
            switchFeedback = acDispatchResult.feedback;
            console.log(
              `[OrchestratorSyncUseCase:AUDIT] record=${databaseRecordId} outcome=${switchOutcome ?? "NONE"} pendingRetry=${pendingRetry} action=${actionName} feedback=${switchFeedback ?? ""}`
            );
          }
        }
      }

      // Feature 3.2: Solar Smart Charging (Etapa 4)
      if (configurationRecord.isSmartChargingActive && !hasThermalShutdown) {
        let solarForecastLevel: SolarExpectationLevel | null = null;
        if (
          configurationRecord.latitude !== null &&
          configurationRecord.longitude !== null
        ) {
          try {
            const forecastService = OpenMeteoSolarForecastService.getInstance();
            const forecastData = await forecastService.getForecast(
              configurationRecord.latitude,
              configurationRecord.longitude,
              undefined,
              undefined,
              undefined,
              { timeZone: DEFAULT_LOCAL_TIME_ZONE }
            );
            if (forecastData) {
              solarForecastLevel = forecastData.expectationLevel;
            }
          } catch (forecastErr) {
            console.warn("[OrchestratorSyncUseCase] Falha ao consultar previsão solar para Smart Charging:", forecastErr);
          }
        }

        const effectiveStormReserve =
          deviceMaxChargeSoc !== null && deviceMaxChargeSoc > 0
            ? Math.min(configurationRecord.autoStormReserveThreshold ?? 85, deviceMaxChargeSoc)
            : configurationRecord.autoStormReserveThreshold ?? 85;

        const smartChargingService = SolarSmartChargingService.getInstance();
        const smartChargeResult = smartChargingService.evaluate({
          isSmartChargingActive: configurationRecord.isSmartChargingActive,
          minAcChargingWatts: configurationRecord.minAcChargingWatts,
          maxAcChargingWatts: configurationRecord.maxAcChargingWatts,
          currentAcChargingWatts: configurationRecord.currentAcChargingWatts,
          chargeOnlyOffPeak: configurationRecord.chargeOnlyOffPeak,
          cloudyPrechargeActive: configurationRecord.cloudyPrechargeActive,
          isStormModeActive:
            configurationRecord.isStormModeActive ||
            (autoStormRiskActive && numericBattery < effectiveStormReserve),
          batteryPercentage: numericBattery,
          solarWatts: numericSolarWatts,
          outputWatts,
          solarForecastLevel,
          tariffConfig: configurationRecord,
        });

        const finalTargetWatts = hasThermalThrottle
          ? Math.min(smartChargeResult.targetWatts, throttleSpeed)
          : smartChargeResult.targetWatts;

        if (
          smartChargeResult.shouldSendAdjustCommand ||
          (hasThermalThrottle && smartChargeResult.targetWatts > throttleSpeed)
        ) {
          try {
            const speedResult = await ecoflowClient.setAcChargingSpeed(
              ecoflowDevice,
              finalTargetWatts
            );
            if (
              speedResult?.isSuccess !== false &&
              typeof this.repository.updateCurrentAcChargingWatts === "function"
            ) {
              await this.repository.updateCurrentAcChargingWatts(
                databaseRecordId,
                speedResult?.appliedWatts ?? finalTargetWatts
              );
            }
          } catch (speedError: unknown) {
            console.error("[OrchestratorSyncUseCase] Falha ao modular velocidade de recarga AC:", speedError);
          }
        }
      }

      // B3: primeiro cruzamento e mudança de outcome sempre persistem; repetição idêntica
      // dentro de AUDIT_THROTTLE_MS (record+outcome) é suprimida (console + SyncExecutionLog).
      const isAuditCandidate =
        pendingRetry ||
        switchOutcome === "API_FAILURE" ||
        switchOutcome === "EXCEPTION" ||
        switchOutcome === "CLAIM_BLOCKED";
      const isAuditRequired = isAuditCandidate &&
        this.shouldAuditPendingRetry(databaseRecordId, switchOutcome ?? "UNKNOWN");
      if (isAuditRequired || isAuditCandidate) {
        console.log(
          `[OrchestratorSyncUseCase:AUDIT] record=${databaseRecordId} branch=${decisionBranch} socRaw=${rawBattery} socUsed=${numericBattery} effective=[${auditEffectiveUpper},${auditEffectiveLower}] acEnabled=${isAcOutputEnabled} outcome=${switchOutcome ?? "NONE"} pendingRetry=${pendingRetry} auditPersisted=${isAuditRequired} feedback=${switchFeedback ?? ""}`
        );
      }
      if (isAuditRequired) {
        await this.repository.recordExecutionLog(
          databaseRecordId,
          numericBattery,
          "HOLD_CONTINUE",
          `AUDIT branch=${decisionBranch} outcome=${switchOutcome} pendingRetry=true socRaw=${rawBattery} socUsed=${numericBattery} effective=[${auditEffectiveUpper},${auditEffectiveLower}] acEnabled=${isAcOutputEnabled} feedback=${switchFeedback ?? ""} | ${actionResult}`,
          numericSolarWatts,
          outputWatts,
          batteryTempCelsius,
          batterySoh,
          batteryCycles
        ).catch((logErr) => console.error("[OrchestratorSyncUseCase] Falha ao persistir AUDIT HOLD_CONTINUE:", logErr));
      } else {
        await this.recordExecutionLogThrottled(
          databaseRecordId,
          numericBattery,
          actionName,
          actionResult,
          numericSolarWatts,
          outputWatts,
          batteryTempCelsius,
          batterySoh,
          batteryCycles
        );
      }

      // hasExecutedSuccessfully=false quando troca desejada não foi cumprida (pendingRetry):
      // /api/sync e dashboard distinguem falha real de sucesso silencioso, sem quebrar o contrato.
      return {
        hasExecutedSuccessfully: !pendingRetry,
        batteryPercentage: numericBattery,
        solarWatts: numericSolarWatts,
        outputWatts: outputWatts,
        triggeredAction: actionName,
        detailMessage: actionResult,
        pendingRetry,
        switchOutcome,
      };
    } catch (executionError) {
      const errorMessage =
        executionError instanceof Error ? executionError.message : "Erro desconhecido na sincronização.";

      await this.repository.recordExecutionLog(
        databaseRecordId,
        0,
        "FALHA_SINCRONIZACAO",
        errorMessage,
        0,
        0
      );

      throw executionError;
    }
  }

  private static readonly lastLoggedStatesByRecordId = new Map<
    string,
    { batteryPercentage: number; actionTriggered: string; loggedAtMs: number }
  >();

  public static resetLoggedStatesForTests(): void {
    OrchestratorSyncUseCase.lastLoggedStatesByRecordId.clear();
    OrchestratorSyncUseCase.activeUserSyncs.clear();
    OrchestratorSyncUseCase.lastAtsSwitchByRecordId.clear();
    OrchestratorSyncUseCase.lastAcReconfirmByRecordId.clear();
    OrchestratorSyncUseCase.lastAuditByRecordOutcome.clear();
  }

  private async recordExecutionLogThrottled(
    databaseRecordId: string,
    numericBattery: number,
    actionName: string,
    actionResult: string,
    numericSolarWatts: number,
    outputWatts: number,
    batteryTempCelsius?: number | null,
    batterySoh?: number | null,
    batteryCycles?: number | null
  ): Promise<void> {
    const isAtsAction =
      actionName === "ENABLE_ECOFLOW_AC" ||
      actionName === "DISABLE_ECOFLOW_AC" ||
      actionName === "STORM_MODE_RESERVE" ||
      actionName === "THERMAL_PROTECTION_DISARM";

    let lastState = OrchestratorSyncUseCase.lastLoggedStatesByRecordId.get(databaseRecordId);
    if (!lastState && typeof this.repository.findLatestExecutionLog === "function") {
      const latestDbLog = await this.repository.findLatestExecutionLog(databaseRecordId);
      if (latestDbLog) {
        lastState = {
          batteryPercentage: latestDbLog.batteryPercentage,
          actionTriggered: latestDbLog.actionTriggered,
          loggedAtMs: latestDbLog.executedAt.getTime(),
        };
        OrchestratorSyncUseCase.lastLoggedStatesByRecordId.set(databaseRecordId, lastState);
      }
    }

    const now = Date.now();
    let shouldRecord = isAtsAction || !lastState;

    if (!shouldRecord && lastState) {
      const batteryDifference = Math.abs(numericBattery - lastState.batteryPercentage);
      const isActionChanged = actionName !== lastState.actionTriggered;
      const elapsedSinceLastLogMs = now - lastState.loggedAtMs;
      const MAX_IDLE_LOG_INTERVAL_MS = 300_000;

      shouldRecord =
        isActionChanged ||
        batteryDifference >= 1 ||
        elapsedSinceLastLogMs >= MAX_IDLE_LOG_INTERVAL_MS;
    }

    if (!shouldRecord) {
      return;
    }

    OrchestratorSyncUseCase.lastLoggedStatesByRecordId.set(databaseRecordId, {
      batteryPercentage: numericBattery,
      actionTriggered: actionName,
      loggedAtMs: now,
    });

    const hasBmsTelemetry =
      (batteryTempCelsius !== undefined && batteryTempCelsius !== null) ||
      (batterySoh !== undefined && batterySoh !== null) ||
      (batteryCycles !== undefined && batteryCycles !== null);

    if (hasBmsTelemetry) {
      await this.repository.recordExecutionLog(
        databaseRecordId,
        numericBattery,
        actionName,
        actionResult,
        numericSolarWatts,
        outputWatts,
        batteryTempCelsius,
        batterySoh,
        batteryCycles
      );
      if (typeof this.repository.updateBmsTelemetry === "function") {
        try {
          await this.repository.updateBmsTelemetry(databaseRecordId, {
            tempCelsius: batteryTempCelsius,
            soh: batterySoh,
            cycles: batteryCycles,
          });
        } catch (bmsUpdateErr) {
          console.warn("[OrchestratorSyncUseCase] Falha ao atualizar dados BMS no repositório:", bmsUpdateErr);
        }
      }
    } else {
      await this.repository.recordExecutionLog(
        databaseRecordId,
        numericBattery,
        actionName,
        actionResult,
        numericSolarWatts,
        outputWatts
      );
    }
  }

  /**
   * Comutação única de fim de janela solar: independente do nível da bateria,
   * desliga a saída AC da EcoFlow (ATS -> concessionária) se ela estava ligada.
   * Mantém o standby (sync/telemetria suspensos) e é idempotente: sem estado
   * ligado conhecido não chama a API e falhas deixam a próxima tentativa para
   * o ciclo seguinte.
   */
  private async disableAcOnNightfall(
    configurationRecord: RetrievedConfigurationRecord,
    providedTelemetry?: ProvidedTelemetry
  ): Promise<string> {
    const { databaseRecordId, notificationConfig } = configurationRecord;

    // N2/N3: uma única leitura do último log de TRANSIÇÃO da ATS serve para
    // resolver o estado da saída AC, deduplicar a comutação e restaurar o
    // atsLastSwitchedAt caso a API falhe.
    const lastAtsTransition = await this.findLatestAtsTransitionLog(databaseRecordId);

    const lastKnownAcState = this.resolveLastKnownAcOutputState(lastAtsTransition, providedTelemetry);
    if (lastKnownAcState !== true) {
      return "NONE";
    }

    const target = this.resolveEcoFlowTarget(configurationRecord);
    if (!target) {
      return "NONE";
    }

    if (await this.isDuplicateAtsTransition(databaseRecordId, "DISABLE_ECOFLOW_AC", lastAtsTransition)) {
      return "NONE";
    }

    const ecoflowClient = new EcoFlowHttpClient(
      target.credentials,
      configurationRecord.ecoflowEndpointRegion || this.ecoflowBaseApiUrl
    );

    if (typeof this.repository.tryClaimAtsSwitch === "function") {
      const claim = await this.repository.tryClaimAtsSwitch(
        databaseRecordId,
        OrchestratorSyncUseCase.ATS_SWITCH_DEBOUNCE_MS
      );
      if (!claim.claimed) {
        return "NONE";
      }
    } else if (typeof this.repository.incrementAtsCycle === "function") {
      await this.repository.incrementAtsCycle(databaseRecordId);
    }

    let switchFeedback: string;
    try {
      switchFeedback = await ecoflowClient.setAcOutputState(target.device, false);
    } catch (switchError) {
      // N1: a chamada lançou (ex.: payload/parse inválido); desfaz o claim para não
      // inflar o contador de ciclos do relé, não marcar horário de comutação
      // inexistente e liberar o retry.
      await this.rollbackNightfallAtsSwitch(databaseRecordId, lastAtsTransition);
      console.warn(
        "[OrchestratorSyncUseCase] Falha ao comutar ATS para a concessionária no fim da janela solar. Nova tentativa no próximo ciclo:",
        switchError
      );
      return "NONE";
    }

    // O cliente HTTP NÃO lança em falha de API: ele devolve uma mensagem de
    // feedback com o prefixo de falha quando todos os comandos são recusados.
    // Sem esta checagem a falha era tratada como sucesso (log, alerta e cache).
    if (OrchestratorSyncUseCase.isAcCommandFailure(switchFeedback)) {
      await this.rollbackNightfallAtsSwitch(databaseRecordId, lastAtsTransition);
      console.warn(
        "[OrchestratorSyncUseCase] API da EcoFlow recusou a comutação no fim da janela solar; a ATS permanece na bateria. Nova tentativa no próximo ciclo:",
        switchFeedback
      );
      return "NONE";
    }

    OrchestratorSyncUseCase.lastAtsSwitchByRecordId.set(databaseRecordId, {
      actionName: "DISABLE_ECOFLOW_AC",
      switchedAtMs: Date.now(),
    });

    if (typeof this.repository.recordExecutionLog === "function") {
      await this.repository.recordExecutionLog(
        databaseRecordId,
        configurationRecord.lastBatteryPercentage ?? 0,
        "DISABLE_ECOFLOW_AC",
        "Fim do período solar: saída AC desligada e ATS comutada para a Concessionária da rede.",
        0,
        0
      );
    }

    this.dispatchSafeAlert(
      {
        title: "ATS Comutada para Concessionária",
        message:
          "Fim do período solar: a saída AC da EcoFlow foi desligada e a Chave de Transferência Automática (ATS) comutou a residência para a rede da concessionária.",
        batteryPercentage: configurationRecord.lastBatteryPercentage ?? 0,
        solarWatts: 0,
        actionState: "GRID",
      },
      notificationConfig
    );

    return "DISABLE_ECOFLOW_AC";
  }

  /**
   * `EcoFlowHttpClient.setAcOutputState` sinaliza falha apenas pela mensagem de
   * retorno (`[EcoFlow] Falha ao acionar saída AC: <detalhe>`), sem lançar. Esta
   * checagem converte esse contrato em um booleano explícito.
   */
  private static isAcCommandFailure(feedback: unknown): boolean {
    if (typeof feedback !== "string") {
      return false;
    }
    return feedback.startsWith(OrchestratorSyncUseCase.AC_COMMAND_FAILURE_PREFIX);
  }

  /**
   * Desfaz o claim da comutação noturna. Falha no rollback não pode derrubar o
   * ciclo de sincronização: apenas registra o problema e segue.
   */
  private async rollbackNightfallAtsSwitch(
    databaseRecordId: string,
    lastAtsTransition: { executedAt: Date } | null
  ): Promise<void> {
    if (typeof this.repository.rollbackAtsSwitchClaim !== "function") {
      return;
    }
    try {
      await this.repository.rollbackAtsSwitchClaim(
        databaseRecordId,
        lastAtsTransition?.executedAt ?? null
      );
    } catch (rollbackError) {
      console.warn(
        "[OrchestratorSyncUseCase] Falha ao desfazer o claim da comutação da ATS no fim da janela solar:",
        rollbackError
      );
    }
  }

  /**
   * Último log de TRANSIÇÃO da ATS via repositório; cai para o último log
   * global quando o repositório não implementa a consulta filtrada.
   */
  private async findLatestAtsTransitionLog(
    databaseRecordId: string
  ): Promise<{ batteryPercentage: number; actionTriggered: string; executedAt: Date } | null> {
    if (typeof this.repository.findLatestAtsTransitionLog === "function") {
      return await this.repository.findLatestAtsTransitionLog(databaseRecordId);
    }
    if (typeof this.repository.findLatestExecutionLog === "function") {
      return await this.repository.findLatestExecutionLog(databaseRecordId);
    }
    return null;
  }

  /**
   * Estado da saída AC a partir da telemetria (MQTT) ou do último log de
   * TRANSIÇÃO da ATS. Desconhecido => null (fail-safe: não comuta).
   */
  private resolveLastKnownAcOutputState(
    lastAtsTransition: { actionTriggered: string } | null,
    providedTelemetry?: ProvidedTelemetry
  ): boolean | null {
    if (providedTelemetry) {
      return providedTelemetry.isAcOutputEnabled;
    }

    if (!lastAtsTransition) {
      return null;
    }
    if (
      lastAtsTransition.actionTriggered === "ENABLE_ECOFLOW_AC" ||
      lastAtsTransition.actionTriggered === "BATTERY_HIGH_DISCHARGE"
    ) {
      return true;
    }
    if (
      lastAtsTransition.actionTriggered === "DISABLE_ECOFLOW_AC" ||
      lastAtsTransition.actionTriggered === "BATTERY_LOW_RECHARGE" ||
      lastAtsTransition.actionTriggered === "STORM_MODE_RESERVE" ||
      lastAtsTransition.actionTriggered === "THERMAL_PROTECTION_DISARM" ||
      lastAtsTransition.actionTriggered === "AUTO_STORM_DEFENSE"
    ) {
      return false;
    }
    return null;
  }

  // ponytail: resolução do alvo duplicada do caminho diurno; unificar quando ele for refatorado.
  private resolveEcoFlowTarget(
    configurationRecord: RetrievedConfigurationRecord
  ): { credentials: EcoFlowCredentials; device: DeviceSerialNumber } | null {
    const { configuration } = configurationRecord;

    let credentials: EcoFlowCredentials | undefined;
    configuration.provideCredentialsBundle((bundle) => {
      bundle.provideEcoFlowCredentials((foundCredentials) => {
        credentials = foundCredentials;
      });
    });

    let device: DeviceSerialNumber | undefined;
    configuration.provideAutomationProfile((profile) => {
      profile.provideDevicePair((devices) => {
        devices.provideEcoFlowSerialNumber((serialString) => {
          device = new DeviceSerialNumber(serialString);
        });
      });
    });

    if (!credentials || !device) {
      return null;
    }
    return { credentials, device };
  }

  private async isDuplicateAtsTransition(
    databaseRecordId: string,
    targetAction: "ENABLE_ECOFLOW_AC" | "DISABLE_ECOFLOW_AC",
    preloadedLatestLog?: { actionTriggered: string; executedAt: Date } | null
  ): Promise<boolean> {
    const now = Date.now();
    const cachedSwitch = OrchestratorSyncUseCase.lastAtsSwitchByRecordId.get(databaseRecordId);
    if (
      cachedSwitch &&
      cachedSwitch.actionName === targetAction &&
      now - cachedSwitch.switchedAtMs < OrchestratorSyncUseCase.ATS_SWITCH_DEBOUNCE_MS
    ) {
      return true;
    }

    let latestDbLog = preloadedLatestLog ?? null;
    if (
      preloadedLatestLog === undefined &&
      typeof this.repository.findLatestExecutionLog === "function"
    ) {
      latestDbLog = await this.repository.findLatestExecutionLog(databaseRecordId);
    }

    if (
      latestDbLog &&
      latestDbLog.actionTriggered === targetAction &&
      now - latestDbLog.executedAt.getTime() < OrchestratorSyncUseCase.ATS_SWITCH_DEBOUNCE_MS
    ) {
      OrchestratorSyncUseCase.lastAtsSwitchByRecordId.set(databaseRecordId, {
        actionName: targetAction,
        switchedAtMs: latestDbLog.executedAt.getTime(),
      });
      return true;
    }

    return false;
  }

  private async dispatchEcoFlowAcAction(
    desiredAction: DesiredDeviceAction,
    ecoflowDevice: DeviceSerialNumber,
    ecoflowClient: EcoFlowHttpClient,
    isCurrentlyAcEnabled: boolean | null,
    batteryPercentage: number,
    solarWatts: number,
    notificationConfig: NotificationConfig,
    databaseRecordId: string,
    acStateStale = false
  ): Promise<EcoFlowAcDispatchResult> {
    if (desiredAction.isEnableEcoFlowAc()) {
      return this.switchAcOutputState(
        true,
        ecoflowDevice,
        ecoflowClient,
        isCurrentlyAcEnabled,
        batteryPercentage,
        solarWatts,
        notificationConfig,
        databaseRecordId,
        acStateStale
      );
    }

    if (desiredAction.isDisableEcoFlowAc()) {
      return this.switchAcOutputState(
        false,
        ecoflowDevice,
        ecoflowClient,
        isCurrentlyAcEnabled,
        batteryPercentage,
        solarWatts,
        notificationConfig,
        databaseRecordId,
        acStateStale
      );
    }

    return {
      detailMessage: "Bateria em faixa intermediária (histerese). Estados atuais mantidos.",
      actionName: "HOLD_CURRENT_STATE",
      didSwitchAts: false,
    };
  }

  // Reconfirma o estado AC via API (telemetria HTTP fresca) quando o externo está stale/preservado.
  // B2: máx. 1 GET real por AC_RECONFIRM_WINDOW_MS/record; dentro da janela reusa o último
  // resultado (verdadeiro/falso/null). Indisponível => null (desconhecido, comanda idempotente).
  private async reconfirmAcState(
    ecoflowDevice: DeviceSerialNumber,
    ecoflowClient: EcoFlowHttpClient,
    databaseRecordId: string
  ): Promise<boolean | null> {
    const cached = OrchestratorSyncUseCase.lastAcReconfirmByRecordId.get(databaseRecordId);
    if (cached && Date.now() - cached.atMs < OrchestratorSyncUseCase.AC_RECONFIRM_WINDOW_MS) {
      return cached.result;
    }
    if (typeof ecoflowClient?.fetchDeviceTelemetry !== "function") {
      OrchestratorSyncUseCase.lastAcReconfirmByRecordId.set(databaseRecordId, {
        result: null,
        atMs: Date.now(),
      });
      return null;
    }
    try {
      const telemetry = await ecoflowClient.fetchDeviceTelemetry(ecoflowDevice);
      const result = telemetry?.isAcOutputEnabled ?? null;
      OrchestratorSyncUseCase.lastAcReconfirmByRecordId.set(databaseRecordId, {
        result,
        atMs: Date.now(),
      });
      return result;
    } catch (reconfirmErr) {
      console.warn("[OrchestratorSyncUseCase] Reconfirmação de estado AC indisponível:", reconfirmErr);
      OrchestratorSyncUseCase.lastAcReconfirmByRecordId.set(databaseRecordId, {
        result: null,
        atMs: Date.now(),
      });
      return null;
    }
  }

  // B3: primeiro cruzamento e mudança de outcome sempre auditam; repetição idêntica na janela suprime.
  private shouldAuditPendingRetry(databaseRecordId: string, outcome: string): boolean {
    const key = `${databaseRecordId}:${outcome}`;
    const last = OrchestratorSyncUseCase.lastAuditByRecordOutcome.get(key);
    if (last && Date.now() - last.atMs < OrchestratorSyncUseCase.AUDIT_THROTTLE_MS) {
      return false;
    }
    OrchestratorSyncUseCase.lastAuditByRecordOutcome.set(key, { outcome, atMs: Date.now() });
    return true;
  }

  /**
   * Executa (ou mantém) a comutação da ATS no caminho diurno. Assim como no caminho
   * noturno, `EcoFlowHttpClient.setAcOutputState` sinaliza recusa apenas pela mensagem
   * de retorno: sem checar o prefixo de falha o claim era consumido, o cache de
   * deduplicação era marcado e o alerta GRID/Solar era disparado em cima de uma
   * comutação que nunca aconteceu. Aqui a falha desfaz o claim e libera o retry.
   */
  private async switchAcOutputState(
    targetEnabled: boolean,
    ecoflowDevice: DeviceSerialNumber,
    ecoflowClient: EcoFlowHttpClient,
    isCurrentlyAcEnabled: boolean | null,
    batteryPercentage: number,
    solarWatts: number,
    notificationConfig: NotificationConfig,
    databaseRecordId: string,
    acStateStale = false
  ): Promise<EcoFlowAcDispatchResult> {
    const targetActionName = targetEnabled ? "ENABLE_ECOFLOW_AC" : "DISABLE_ECOFLOW_AC";

    // Correção causa 1: estado externo preservado (stale) nunca curto-circuita em cego.
    // Reconfirma via API; se divergir, comanda; se indisponível, trata como desconhecido (comanda idempotente, exceto quando já na janela de debounce).
    let effectiveAcEnabled = isCurrentlyAcEnabled;
    let acStateReconfirmed = false;
    if (acStateStale && isCurrentlyAcEnabled === targetEnabled) {
      const fresh = await this.reconfirmAcState(ecoflowDevice, ecoflowClient, databaseRecordId);
      if (fresh !== null) {
        effectiveAcEnabled = fresh;
        acStateReconfirmed = true;
      } else {
        effectiveAcEnabled = null;
      }
    }

    if (effectiveAcEnabled === targetEnabled) {
      return {
        detailMessage: targetEnabled
          ? "Bateria Alta (atingiu limite superior): Saída AC EcoFlow já está LIGADA. Chave ATS mantida em Solar/Bateria."
          : "Bateria Baixa (atingiu limite inferior): Saída AC EcoFlow já está DESLIGADA. Chave ATS mantida na Concessionária.",
        actionName: "HOLD_CURRENT_STATE",
        didSwitchAts: false,
        outcome: "ALREADY",
        feedback: acStateReconfirmed ? "reconfirmed-via-api" : "snapshot-fresh",
      };
    }

    if (await this.isDuplicateAtsTransition(databaseRecordId, targetActionName)) {
      return {
        detailMessage: targetEnabled
          ? "Comutação para Solar/Bateria já executada recentemente (janela de propagação). Chave ATS mantida."
          : "Comutação para Concessionária já executada recentemente (janela de propagação). Chave ATS mantida.",
        actionName: "HOLD_CURRENT_STATE",
        didSwitchAts: false,
        outcome: "DUPLICATE",
        pendingRetry: true,
      };
    }

    if (typeof this.repository.tryClaimAtsSwitch === "function") {
      const claim = await this.repository.tryClaimAtsSwitch(
        databaseRecordId,
        OrchestratorSyncUseCase.ATS_SWITCH_DEBOUNCE_MS
      );
      if (!claim.claimed) {
        return {
          detailMessage: targetEnabled
            ? "Comutação para Solar/Bateria bloqueada por trava atômica concorrente. Chave ATS mantida."
            : "Comutação para Concessionária bloqueada por trava atômica concorrente. Chave ATS mantida.",
          actionName: "HOLD_CURRENT_STATE",
          didSwitchAts: false,
          outcome: "CLAIM_BLOCKED",
          pendingRetry: true,
        };
      }
    } else if (typeof this.repository.incrementAtsCycle === "function") {
      await this.repository.incrementAtsCycle(databaseRecordId);
    }

    let feedback: string;
    try {
      feedback = await ecoflowClient.setAcOutputState(ecoflowDevice, targetEnabled);
    } catch (switchError) {
      await this.rollbackDaytimeAtsSwitch(databaseRecordId, targetActionName);
      console.warn(
        "[OrchestratorSyncUseCase] Falha ao comutar a saída AC no caminho diurno. Nova tentativa no próximo ciclo:",
        switchError
      );
      return this.buildAcSwitchFailureResult(targetEnabled, "EXCEPTION", String(switchError));
    }

    if (OrchestratorSyncUseCase.isAcCommandFailure(feedback)) {
      await this.rollbackDaytimeAtsSwitch(databaseRecordId, targetActionName);
      console.warn(
        "[OrchestratorSyncUseCase] API da EcoFlow recusou a comutação da saída AC no caminho diurno. Nova tentativa no próximo ciclo:",
        feedback
      );
      return this.buildAcSwitchFailureResult(targetEnabled, "API_FAILURE", feedback);
    }

    OrchestratorSyncUseCase.lastAtsSwitchByRecordId.set(databaseRecordId, {
      actionName: targetActionName,
      switchedAtMs: Date.now(),
    });

    this.dispatchSafeAlert(
      {
        title: targetEnabled
          ? "ATS Comutada para Solar/Bateria"
          : "ATS Comutada para Concessionária",
        message: targetEnabled
          ? "A bateria atingiu o limite superior configurado. A saída AC da EcoFlow foi ativada e a Chave de Transferência Automática (ATS) comutou a residência para energia solar/bateria!"
          : "A bateria desceu ao limite inferior de corte. A saída AC da EcoFlow foi desligada para preservar a bateria e a Chave ATS transferiu a residência para a rede da concessionária.",
        batteryPercentage,
        solarWatts,
        actionState: targetEnabled ? "SOLAR_BATTERY" : "GRID",
      },
      notificationConfig
    );

    return {
      detailMessage: targetEnabled
        ? `Bateria Alta (atingiu limite superior): Saída AC EcoFlow LIGADA. A Chave ATS comutou para Solar/Bateria. [EcoFlow: ${feedback}]`
        : `Bateria Baixa (atingiu limite inferior): Saída AC EcoFlow DESLIGADA. A Chave ATS comutou para a Rede Concessionária. [EcoFlow: ${feedback}]`,
      actionName: targetActionName,
      didSwitchAts: true,
      outcome: "SWITCHED",
      feedback,
    };
  }

  private buildAcSwitchFailureResult(
    targetEnabled: boolean,
    outcome: AcSwitchOutcome = "API_FAILURE",
    feedback = ""
  ): EcoFlowAcDispatchResult {
    return {
      detailMessage: targetEnabled
        ? "Falha ao ligar a saída AC da EcoFlow: a ATS permanece na Concessionária. Nova tentativa no próximo ciclo."
        : "Falha ao desligar a saída AC da EcoFlow: a ATS permanece na bateria. Nova tentativa no próximo ciclo.",
      actionName: "HOLD_CURRENT_STATE",
      didSwitchAts: false,
      outcome,
      feedback,
      pendingRetry: true,
    };
  }

  /**
   * Desfaz o claim diurno quando a comutação não se concretizou, incluindo o cache
   * em memória que bloquearia a próxima tentativa pela janela de propagação.
   */
  private async rollbackDaytimeAtsSwitch(
    databaseRecordId: string,
    targetActionName: string
  ): Promise<void> {
    const cachedSwitch = OrchestratorSyncUseCase.lastAtsSwitchByRecordId.get(databaseRecordId);
    if (cachedSwitch && cachedSwitch.actionName === targetActionName) {
      OrchestratorSyncUseCase.lastAtsSwitchByRecordId.delete(databaseRecordId);
    }

    if (typeof this.repository.rollbackAtsSwitchClaim !== "function") {
      return;
    }
    try {
      await this.repository.rollbackAtsSwitchClaim(databaseRecordId, null);
    } catch (rollbackError) {
      console.warn(
        "[OrchestratorSyncUseCase] Falha ao desfazer o claim da comutação da ATS no caminho diurno:",
        rollbackError
      );
    }
  }

  private dispatchSafeAlert(
    payload: {
      title: string;
      message: string;
      batteryPercentage: number;
      solarWatts: number;
      actionState: "SOLAR_BATTERY" | "GRID";
    },
    config: NotificationConfig
  ): void {
    const dispatcher = new NotificationDispatcher();
    dispatcher.dispatchNotification(payload, config).catch((err) => {
      console.error("[WattFlow Alert] Falha ao enviar notificação:", err);
    });
  }

  private buildEmptyConfigurationResult(): SyncExecutionResult {
    return {
      hasExecutedSuccessfully: false,
      batteryPercentage: 0,
      solarWatts: 0,
      outputWatts: 0,
      triggeredAction: "INACTIVE_CONFIGURATION",
      detailMessage: "Nenhuma configuração ativa foi cadastrada no banco de dados.",
    };
  }
}
