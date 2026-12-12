import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "../../../infrastructure/database/prismaClient";
import {
  enforceCsrfProtection,
  extractUserFromRequest,
} from "../../../infrastructure/auth/sessionHelper";
import { paybackPostBodySchema } from "../../../infrastructure/security/apiSchemas";
import { PaybackCalculatorService, type PaybackAnalysisResponse } from "../../../domain/services/PaybackCalculatorService";
import { AnalyticalReportService } from "../../../domain/services/AnalyticalReportService";
import { AggregationEngine } from "../../../domain/services/AggregationEngine";
import { loadTelemetryLogsForWindow } from "../../../infrastructure/services/TelemetryRetentionService";

export interface PaybackApiResponse {
  success: boolean;
  message?: string;
  data?: PaybackAnalysisResponse;
}

interface PaybackCacheEntry {
  data: PaybackAnalysisResponse;
  cachedAt: number;
}

const paybackMemoryCache = new Map<string, PaybackCacheEntry>();
export const PAYBACK_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos de cache em memória

export function clearPaybackCache(): void {
  paybackMemoryCache.clear();
}

export default async function handlePayback(
  request: NextApiRequest,
  response: NextApiResponse<PaybackApiResponse>
): Promise<void> {
  response.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, proxy-revalidate"
  );
  response.setHeader("Pragma", "no-cache");
  response.setHeader("Expires", "0");

  if (request.method !== "GET" && request.method !== "POST") {
    response.setHeader("Allow", ["GET", "POST"]);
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
      message: "Não autenticado. Por favor, faça login para acessar a análise de payback.",
    });
    return;
  }

  let extractedUserId = "";
  sessionUser.provideIdentity((userId) => {
    extractedUserId = userId;
  });

  if (request.method === "POST") {
    if (!enforceCsrfProtection(request, response)) {
      return;
    }

    const parsed = paybackPostBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      const issueMessage =
        parsed.error.issues[0]?.message ?? "Parâmetros de investimento inválidos.";
      response.status(400).json({
        success: false,
        message: issueMessage,
      });
      return;
    }

    const {
      totalCapexBrl,
      installationDate,
      annualEnergyInflationRate,
      targetPaybackYears,
      capexNotes,
    } = parsed.data;

    try {
      const resolvedDate = installationDate ? new Date(installationDate) : new Date();

      await prisma.userConfiguration.upsert({
        where: { userId: extractedUserId },
        update: {
          totalCapexBrl,
          installationDate: resolvedDate,
          ...(annualEnergyInflationRate !== undefined ? { annualEnergyInflationRate } : {}),
          ...(targetPaybackYears !== undefined ? { targetPaybackYears } : {}),
          ...(capexNotes !== undefined ? { capexNotes: capexNotes ? capexNotes.trim() : null } : {}),
        },
        create: {
          userId: extractedUserId,
          totalCapexBrl,
          installationDate: resolvedDate,
          annualEnergyInflationRate: annualEnergyInflationRate ?? 6.5,
          targetPaybackYears: targetPaybackYears ?? 3.0,
          capexNotes: capexNotes ? capexNotes.trim() : null,
        },
      });
      paybackMemoryCache.delete(extractedUserId);
    } catch (saveError: unknown) {
      console.error("[Payback API] Erro ao salvar configurações de CAPEX:", saveError);
      response.status(500).json({
        success: false,
        message: "Erro interno ao salvar configurações de CAPEX.",
      });
      return;
    }
  }

  try {
    const isTest = process.env.NODE_ENV === "test";
    const skipCache =
      (isTest && request.headers?.["x-enable-cache"] !== "true") ||
      request.headers?.["x-skip-cache"] === "true";

    if (!skipCache && paybackMemoryCache.has(extractedUserId)) {
      const entry = paybackMemoryCache.get(extractedUserId)!;
      if (Date.now() - entry.cachedAt < PAYBACK_CACHE_TTL_MS) {
        response.setHeader("X-Cache", "HIT");
        response.status(200).json({
          success: true,
          data: entry.data,
        });
        return;
      }
    }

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

    const now = new Date();
    const installationDate = configuration.installationDate ?? now;

    // Busca histórico desde a instalação para consolidar a economia real acumulada.
    // ponytail: usa o loader com agregados diários (padrão de reports/statistics) —
    // o bruto é podado após a retenção (~30d); ler só o bruto zerava/subcontava
    // a economia de instalações com mais de 30 dias. Upgrade: somar consumptionKwh
    // diário direto se a síntese horária virar gargalo de precisão.
    const logs = await loadTelemetryLogsForWindow(prisma, {
      userConfigurationId: configuration.id,
      windowStart: installationDate,
      windowEnd: now,
    });

    const reportService = AnalyticalReportService.getInstance();
    const consolidated = reportService.consolidateReport({
      logs,
      config: configuration,
      period: "custom",
      startDate: installationDate,
      endDate: now,
    });

    const totalAccumulatedSavingsBrl = consolidated.summary.totalEstimatedSavingsBrl;

    // Determina dias com geração ativa/efetiva para evitar diluição irreal da taxa diária de economia
    const activeDaysSet = new Set<string>();
    for (const log of logs) {
      if (log.solarInputWatts > 0) {
        const { year, month, day } = AggregationEngine.getBrasiliaParts(new Date(log.executedAt));
        activeDaysSet.add(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
      }
    }

    let activeDaysInOperation = activeDaysSet.size;
    if (activeDaysInOperation === 0) {
      const anyLogDaysSet = new Set<string>();
      for (const log of logs) {
        const { year, month, day } = AggregationEngine.getBrasiliaParts(new Date(log.executedAt));
        anyLogDaysSet.add(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
      }
      activeDaysInOperation = Math.max(1, anyLogDaysSet.size);
    }

    const paybackService = PaybackCalculatorService.getInstance();
    const paybackData = paybackService.calculate({
      totalCapexBrl: configuration.totalCapexBrl ?? 0.0,
      installationDate: configuration.installationDate,
      totalAccumulatedSavingsBrl,
      annualEnergyInflationRate: configuration.annualEnergyInflationRate ?? 6.5,
      targetPaybackYears: configuration.targetPaybackYears ?? 3.0,
      now,
      activeDaysInOperation,
    });

    if (!skipCache) {
      paybackMemoryCache.set(extractedUserId, {
        data: paybackData,
        cachedAt: Date.now(),
      });
    }

    response.setHeader("X-Cache", "MISS");
    response.status(200).json({
      success: true,
      data: paybackData,
    });
  } catch (error: unknown) {
    console.error("[Payback API] Erro ao calcular retorno sobre investimento:", error);
    const message =
      error instanceof Error ? error.message : "Erro interno ao calcular análise de payback.";
    response.status(500).json({
      success: false,
      message,
    });
  }
}
