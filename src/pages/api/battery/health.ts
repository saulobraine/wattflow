import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "../../../infrastructure/database/prismaClient";
import { extractUserFromRequest } from "../../../infrastructure/auth/sessionHelper";
import { EcoFlowMqttStreamService } from "../../../infrastructure/services/EcoFlowMqttStreamService";
import { ConfigurationRepository } from "../../../infrastructure/repositories/ConfigurationRepository";
import { EcoFlowHttpClient } from "../../../infrastructure/http/EcoFlowHttpClient";
import { EcoFlowCredentials } from "../../../domain/models/EcoFlowCredentials";
import { DeviceSerialNumber } from "../../../domain/values/DeviceSerialNumber";
import {
  BatteryHealthService,
  BatteryHealthMetrics,
  RawBatteryTelemetryParams,
} from "../../../domain/services/BatteryHealthService";

export interface BatteryHealthApiResponse {
  success: boolean;
  message?: string;
  data?: BatteryHealthMetrics;
}

const bmsRefreshAttempts = new Map<string, number>();

async function triggerBackgroundBmsFetch(userId: string, configurationId: string): Promise<void> {
  try {
    const configRepo = new ConfigurationRepository(prisma);
    const activeConfig = await configRepo.findActiveConfigurationByUserId(userId);
    if (!activeConfig) return;

    let ecoflowCreds: EcoFlowCredentials | undefined;
    activeConfig.configuration.provideCredentialsBundle((bundle) => {
      bundle.provideEcoFlowCredentials((creds) => {
        ecoflowCreds = creds;
      });
    });

    let targetDevice: DeviceSerialNumber | undefined;
    activeConfig.configuration.provideAutomationProfile((profile) => {
      profile.provideDevicePair((devices) => {
        devices.provideEcoFlowSerialNumber((serial) => {
          targetDevice = new DeviceSerialNumber(serial);
        });
      });
    });

    if (ecoflowCreds && targetDevice) {
      const endpoint = activeConfig.ecoflowEndpointRegion || "https://api.ecoflow.com";
      const client = new EcoFlowHttpClient(ecoflowCreds, endpoint);
      const telemetry = await client.fetchDeviceTelemetry(targetDevice);

      let fetchedTemp: number | null = null;
      let fetchedSoh: number | null = null;
      let fetchedCycles: number | null = null;

      if (telemetry.batteryTempCelsius !== null && telemetry.batteryTempCelsius !== undefined) {
        fetchedTemp = telemetry.batteryTempCelsius;
      }
      if (telemetry.batterySoh !== null && telemetry.batterySoh !== undefined) {
        fetchedSoh = telemetry.batterySoh;
      }
      if (telemetry.batteryCycles !== null && telemetry.batteryCycles !== undefined) {
        fetchedCycles = telemetry.batteryCycles;
      }

      if (fetchedTemp !== null || fetchedSoh !== null || fetchedCycles !== null) {
        await configRepo.updateBmsTelemetry(configurationId, {
          tempCelsius: fetchedTemp,
          soh: fetchedSoh,
          cycles: fetchedCycles,
        });
      }
    }
  } catch (activeReadErr) {
    console.warn("[BatteryHealth API] Leitura ativa de inicialização BMS em background falhou:", activeReadErr);
  }
}

export default async function handleBatteryHealth(
  request: NextApiRequest,
  response: NextApiResponse<BatteryHealthApiResponse>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  response.setHeader("Pragma", "no-cache");
  response.setHeader("Expires", "0");

  if (request.method !== "GET") {
    response.setHeader("Allow", ["GET"]);
    response.status(405).json({
      success: false,
      message: "Método HTTP não permitido.",
    });
    return;
  }

  let sessionUser: Awaited<ReturnType<typeof extractUserFromRequest>> = null;
  try {
    sessionUser = await extractUserFromRequest(request);
  } catch (authError: unknown) {
    const authMessage =
      authError instanceof Error
        ? authError.message
        : "Erro interno de autenticação.";
    response.status(500).json({
      success: false,
      message: authMessage,
    });
    return;
  }

  if (!sessionUser) {
    response.status(401).json({
      success: false,
      message: "Não autenticado. Por favor, faça login para acessar a telemetria da bateria.",
    });
    return;
  }

  let extractedUserId = "";
  sessionUser.provideIdentity((userId) => {
    extractedUserId = userId;
  });

  try {
    const configuration = await prisma.userConfiguration.findUnique({
      where: { userId: extractedUserId },
    });

    if (!configuration) {
      response.status(404).json({
        success: false,
        message: "Configuração do usuário não encontrada.",
      });
      return;
    }

    const latestLog = await prisma.syncExecutionLog.findFirst({
      where: { userConfigurationId: configuration.id },
      orderBy: { executedAt: "desc" },
    });

    const streamService = EcoFlowMqttStreamService.getInstance();
    const liveTelemetry = streamService.getLatestTelemetry(extractedUserId, 300_000);

    const temp =
      liveTelemetry?.batteryTempCelsius ??
      latestLog?.batteryTempCelsius ??
      configuration.lastBatteryTempCelsius ??
      null;

    const cycles =
      liveTelemetry?.batteryCycles ??
      latestLog?.batteryCycles ??
      configuration.lastBatteryCycles ??
      null;

    const soh =
      liveTelemetry?.batterySoh ??
      latestLog?.batterySoh ??
      configuration.lastBatterySoh ??
      null;

    const volts = liveTelemetry?.batteryVolts ?? null;
    const amps = liveTelemetry?.batteryAmps ?? null;

    if (temp === null && cycles === null && soh === null) {
      const now = Date.now();
      const lastAttempt = bmsRefreshAttempts.get(extractedUserId) ?? 0;
      if (now - lastAttempt > 15 * 60 * 1000) {
        bmsRefreshAttempts.set(extractedUserId, now);
        void triggerBackgroundBmsFetch(extractedUserId, configuration.id);
      }
    }

    const watts =
      volts !== null && amps !== null ? Number((volts * amps).toFixed(1)) : null;

    const batteryPercentage =
      liveTelemetry?.batteryPercentage ??
      latestLog?.batteryPercentage ??
      null;

    const rawParams: RawBatteryTelemetryParams = {
      temp,
      cycles,
      soh,
      volts,
      amps,
      watts,
      batteryPercentage,
      atsCurrentCycles: configuration.atsCurrentCycles,
      accumulatedThroughputKwh: configuration.atsCurrentCycles
        ? (configuration.atsCurrentCycles * (configuration.batteryCapacityWh ?? 768)) / 1000
        : null,
    };

    const batteryHealthService = BatteryHealthService.getInstance();
    const metrics = batteryHealthService.evaluateBatteryHealth(
      rawParams,
      {
        ...configuration,
        batteryCapacityWh: configuration.batteryCapacityWh,
        atsCurrentCycles: configuration.atsCurrentCycles,
      },
      configuration.id
    );

    response.status(200).json({
      success: true,
      data: metrics,
    });
  } catch (error: unknown) {
    console.error("[BatteryHealth API] Erro ao obter saúde da bateria:", error);
    response.status(500).json({
      success: false,
      message: "Erro interno ao processar dados de saúde da bateria.",
    });
  }
}
