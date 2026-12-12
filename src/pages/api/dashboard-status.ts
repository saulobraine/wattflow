import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "../../infrastructure/database/prismaClient";
import {
  extractUserFromRequest,
  hasBearerAuthorization,
} from "../../infrastructure/auth/sessionHelper";
import { LiveTelemetryService } from "../../infrastructure/services/LiveTelemetryService";
import { EcoFlowMqttStreamService } from "../../infrastructure/services/EcoFlowMqttStreamService";
import { buildKioskTelemetryExtras } from "../../lib/kioskTelemetry";

interface DashboardStatusResponse {
  success: boolean;
  isAuthenticated?: boolean;
  message?: string;
  data?: {
    isConfigured: boolean;
    isAutomationActive: boolean;
    isStormModeActive?: boolean;
    turnOnThreshold: number;
    turnOffThreshold: number;
    deviceMaxChargeSoc?: number | null;
    deviceMinDsgSoc?: number | null;
    lastBatteryPercentage: number | null;
    lastSolarWatts: number | null;
    lastOutputWatts?: number | null;
    inverterMaxWatts?: number;
    isSmartChargingActive?: boolean;
    minAcChargingWatts?: number;
    maxAcChargingWatts?: number;
    currentAcChargingWatts?: number;
    chargeOnlyOffPeak?: boolean;
    cloudyPrechargeActive?: boolean;
    lastSmartChargeAdjustAt?: string | null;
    // Fase 1: contrato de Kiosk (null quando não há fonte confiável)
    mpptVoltageVolts?: number | null;
    mpptCurrentAmps?: number | null;
    solarTodayKwh?: number | null;
    mpptEfficiencyPct?: number | null;
    mpptPowerPerSquareMeter?: number | null;
    dailyConsumptionKwh?: number | null;
    autonomyHours?: number | null;
    autonomyMinutes?: number | null;
    lastAction: string | null;
    lastSyncTime: string | null;
    logs: Array<{
      id: string;
      batteryPercentage: number;
      solarInputWatts: number;
      actionTriggered: string;
      executionDetails: string | null;
      executedAt: string;
    }>;
  };
}

export default async function handleDashboardStatus(
  request: NextApiRequest,
  response: NextApiResponse<DashboardStatusResponse>
): Promise<void> {
  if (request.method !== "GET") {
    response.setHeader("Allow", ["GET"]);
    response.status(405).json({
      success: false,
      message: "Método HTTP não permitido.",
    });
    return;
  }

  response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");

  let sessionUser: Awaited<ReturnType<typeof extractUserFromRequest>> = null;
  try {
    sessionUser = await extractUserFromRequest(request);
  } catch (authError: unknown) {
    const authMessage =
      authError instanceof Error
        ? authError.message
        : "Erro interno de configuração de autenticação.";
    response.status(500).json({
      success: false,
      message: authMessage,
    });
    return;
  }

  if (!sessionUser) {
    // B-05: Authorization presente e inválido/expirado é 401, nunca defaults públicos.
    if (hasBearerAuthorization(request)) {
      response.status(401).json({
        success: false,
        isAuthenticated: false,
        message: "Credencial Bearer inválida ou expirada.",
      });
      return;
    }
    response.status(200).json({
      success: true,
      isAuthenticated: false,
      data: {
        isConfigured: false,
        isAutomationActive: false,
        isStormModeActive: false,
        turnOnThreshold: 90,
        turnOffThreshold: 30,
        lastBatteryPercentage: null,
        lastSolarWatts: null,
        lastOutputWatts: null,
        inverterMaxWatts: 2400,
        isSmartChargingActive: false,
        minAcChargingWatts: 200,
        maxAcChargingWatts: 1200,
        currentAcChargingWatts: 400,
        chargeOnlyOffPeak: true,
        cloudyPrechargeActive: true,
        lastSmartChargeAdjustAt: null,
        lastAction: null,
        lastSyncTime: null,
        logs: [],
      },
    });
    return;
  }

  let extractedUserId = "";
  sessionUser.provideIdentity((userId) => {
    extractedUserId = userId;
  });

  try {
    const streamService = EcoFlowMqttStreamService.getInstance();
    const isMqttConnected = streamService.isStreamConnected(extractedUserId);
    const memoryTelemetry = isMqttConnected
      ? streamService.getLatestTelemetry(extractedUserId, 60000)
      : null;

    if (!isMqttConnected) {
      const liveService = new LiveTelemetryService(prisma);
      const syncPromise = liveService.syncIfStale(extractedUserId, 90000);
      if (syncPromise && typeof syncPromise.catch === "function") {
        syncPromise.catch((syncError) => {
          console.warn("[DashboardStatus API] Sincronização em background falhou:", syncError);
        });
      }
    }

    const configuration = await prisma.userConfiguration.findUnique({
      where: { userId: extractedUserId },
      include: {
        syncExecutionLogs: {
          orderBy: { executedAt: "desc" },
          take: 10,
        },
      },
    });

    if (!configuration) {
      response.status(200).json({
        success: true,
        isAuthenticated: true,
        data: {
          isConfigured: false,
          isAutomationActive: false,
          isStormModeActive: false,
          turnOnThreshold: 90,
          turnOffThreshold: 30,
          lastBatteryPercentage: null,
          lastSolarWatts: null,
          lastOutputWatts: null,
          inverterMaxWatts: 2400,
          lastAction: null,
          lastSyncTime: null,
          logs: [],
        },
      });
      return;
    }

    const latestLog = configuration.syncExecutionLogs[0];
    const isConfigured = Boolean(
      configuration.ecoflowAccessKey &&
        configuration.ecoflowAccessSecret &&
        configuration.ecoflowSerialNumber
    );

    const isSnapshotRecent =
      Boolean(memoryTelemetry) &&
      Date.now() - memoryTelemetry!.updatedAt.getTime() < 60000;

    let resolvedBattery = latestLog ? latestLog.batteryPercentage : null;
    let resolvedSolarWatts = latestLog ? latestLog.solarInputWatts : null;
    let resolvedOutputWatts = latestLog ? latestLog.outputWatts : null;
    let resolvedAction = latestLog ? latestLog.actionTriggered : null;
    let resolvedSyncTime = latestLog ? latestLog.executedAt.toISOString() : null;

    if (isSnapshotRecent && memoryTelemetry) {
      resolvedBattery = memoryTelemetry.batteryPercentage;
      resolvedSolarWatts = memoryTelemetry.solarInputWatts;
      resolvedOutputWatts = memoryTelemetry.outputWatts;
      resolvedSyncTime = memoryTelemetry.updatedAt.toISOString();
      if (memoryTelemetry.isAcOutputEnabled !== null) {
        resolvedAction = memoryTelemetry.isAcOutputEnabled
          ? "ENABLE_ECOFLOW_AC"
          : "DISABLE_ECOFLOW_AC";
      }
    }

    const kioskExtras = await buildKioskTelemetryExtras(
      prisma,
      extractedUserId,
      isSnapshotRecent && memoryTelemetry
        ? memoryTelemetry
        : {
            batteryPercentage: resolvedBattery,
            solarInputWatts: resolvedSolarWatts ?? 0,
            outputWatts: resolvedOutputWatts ?? 0,
            mpptVoltageVolts: memoryTelemetry?.mpptVoltageVolts ?? null,
            mpptCurrentAmps: memoryTelemetry?.mpptCurrentAmps ?? null,
          }
    );

    response.status(200).json({
      success: true,
      isAuthenticated: true,
      data: {
        isConfigured,
        isAutomationActive: configuration.isAutomationActive,
        isStormModeActive: configuration.isStormModeActive ?? false,
        turnOnThreshold: configuration.turnOnThreshold,
        turnOffThreshold: configuration.turnOffThreshold,
        deviceMaxChargeSoc: memoryTelemetry?.deviceMaxChargeSoc ?? null,
        deviceMinDsgSoc: memoryTelemetry?.deviceMinDsgSoc ?? null,
        lastBatteryPercentage: resolvedBattery,
        lastSolarWatts: resolvedSolarWatts,
        lastOutputWatts: resolvedOutputWatts,
        inverterMaxWatts: configuration.inverterMaxWatts ?? 2400,
        isSmartChargingActive: configuration.isSmartChargingActive ?? false,
        minAcChargingWatts: configuration.minAcChargingWatts ?? 200,
        maxAcChargingWatts: configuration.maxAcChargingWatts ?? 1200,
        currentAcChargingWatts: configuration.currentAcChargingWatts ?? 400,
        chargeOnlyOffPeak: configuration.chargeOnlyOffPeak ?? true,
        cloudyPrechargeActive: configuration.cloudyPrechargeActive ?? true,
        lastSmartChargeAdjustAt: configuration.lastSmartChargeAdjustAt?.toISOString() ?? null,
        mpptVoltageVolts: kioskExtras.mpptVoltageVolts,
        mpptCurrentAmps: kioskExtras.mpptCurrentAmps,
        solarTodayKwh: kioskExtras.solarTodayKwh,
        mpptEfficiencyPct: kioskExtras.mpptEfficiencyPct,
        mpptPowerPerSquareMeter: kioskExtras.mpptPowerPerSquareMeter,
        dailyConsumptionKwh: kioskExtras.dailyConsumptionKwh,
        autonomyHours: kioskExtras.autonomyHours,
        autonomyMinutes: kioskExtras.autonomyMinutes,
        lastAction: resolvedAction,
        lastSyncTime: resolvedSyncTime,
        logs: configuration.syncExecutionLogs.map((log) => ({
          id: log.id,
          batteryPercentage: log.batteryPercentage,
          solarInputWatts: log.solarInputWatts,
          actionTriggered: log.actionTriggered,
          executionDetails: log.executionDetails,
          executedAt: log.executedAt.toISOString(),
        })),
      },
    });
  } catch (error) {
    console.error("Erro ao obter status do dashboard:", error);
    response.status(500).json({
      success: false,
      message: "Erro interno ao processar status do painel.",
    });
  }
}
