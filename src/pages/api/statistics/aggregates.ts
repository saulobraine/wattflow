import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "../../../infrastructure/database/prismaClient";
import { extractUserFromRequest } from "../../../infrastructure/auth/sessionHelper";
import { statisticsAggregatesQuerySchema } from "../../../infrastructure/security/apiSchemas";
import { AggregationEngine } from "../../../domain/services/AggregationEngine";
import { DAY_MS, HOUR_MS } from "../../../domain/services/TelemetryRollup";

interface AggregateBucket {
  bucketStart: string;
  avgSolarInputWatts: number;
  avgOutputWatts: number;
  avgBatteryPercentage: number;
  avgBatteryTempCelsius: number | null;
  minSoc: number | null;
  maxSoc: number | null;
  minTempCelsius: number | null;
  maxTempCelsius: number | null;
  solarKwh: number;
  consumptionKwh: number;
  sampleCount: number;
  acOnMinutes: number;
}

export default async function handleStatisticsAggregates(
  request: NextApiRequest,
  response: NextApiResponse
): Promise<void> {
  if (request.method !== "GET") {
    response.setHeader("Allow", ["GET"]);
    response.status(405).json({ success: false, message: "Método HTTP não permitido." });
    return;
  }

  response.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, proxy-revalidate"
  );
  response.setHeader("Pragma", "no-cache");
  response.setHeader("Expires", "0");

  let sessionUser: Awaited<ReturnType<typeof extractUserFromRequest>> = null;
  try {
    sessionUser = await extractUserFromRequest(request);
  } catch (authError: unknown) {
    response.status(500).json({
      success: false,
      message:
        authError instanceof Error
          ? authError.message
          : "Erro interno de configuração de autenticação.",
    });
    return;
  }

  if (!sessionUser) {
    response.status(401).json({ success: false, message: "Usuário não autenticado." });
    return;
  }

  let extractedUserId = "";
  sessionUser.provideIdentity((userId) => {
    extractedUserId = userId;
  });

  const queryValidation = statisticsAggregatesQuerySchema.safeParse(request.query);
  if (!queryValidation.success) {
    response.status(400).json({
      success: false,
      message:
        queryValidation.error.issues[0]?.message ?? "Parâmetros de consulta inválidos.",
    });
    return;
  }

  const { granularity, format } = queryValidation.data;

  const parsedFrom = queryValidation.data.from ? new Date(queryValidation.data.from) : null;
  const parsedTo = queryValidation.data.to ? new Date(queryValidation.data.to) : null;
  if (
    (parsedFrom && Number.isNaN(parsedFrom.getTime())) ||
    (parsedTo && Number.isNaN(parsedTo.getTime()))
  ) {
    response.status(400).json({ success: false, message: "Datas 'from'/'to' inválidas." });
    return;
  }

  const to = parsedTo ?? new Date();
  const defaultSpanMs = granularity === "hour" ? 24 * HOUR_MS : 30 * DAY_MS;
  const from = parsedFrom ?? new Date(to.getTime() - defaultSpanMs);

  if (from.getTime() > to.getTime()) {
    response.status(400).json({ success: false, message: "O intervalo 'from' deve ser anterior a 'to'." });
    return;
  }

  try {
    const configuration = await prisma.userConfiguration.findUnique({
      where: { userId: extractedUserId },
      select: { id: true },
    });

    if (!configuration) {
      response.status(404).json({
        success: false,
        message: "Configuração do usuário não encontrada.",
      });
      return;
    }

    const where = {
      userConfigurationId: configuration.id,
      bucketStart: { gte: from, lte: to },
    };
    const rows =
      granularity === "hour"
        ? await prisma.telemetryHourlyAggregate.findMany({
            where,
            orderBy: { bucketStart: "asc" },
          })
        : await prisma.telemetryDailyAggregate.findMany({
            where,
            orderBy: { bucketStart: "asc" },
          });

    const buckets: AggregateBucket[] = rows.map((row) => ({
      bucketStart: row.bucketStart.toISOString(),
      avgSolarInputWatts: row.avgSolarInputWatts,
      avgOutputWatts: row.avgOutputWatts,
      avgBatteryPercentage: row.avgBatteryPercentage,
      avgBatteryTempCelsius: row.avgBatteryTempCelsius ?? null,
      minSoc: row.minSoc ?? null,
      maxSoc: row.maxSoc ?? null,
      minTempCelsius: row.minTempCelsius ?? null,
      maxTempCelsius: row.maxTempCelsius ?? null,
      solarKwh: row.solarKwh,
      consumptionKwh: row.consumptionKwh,
      sampleCount: row.sampleCount,
      acOnMinutes: row.acOnMinutes,
    }));

    if (format === "csv") {
      const csvContent = buildAggregatesCsv(buckets);
      const dateFormatted = new Date().toISOString().slice(0, 10);
      response.setHeader("Content-Type", "text/csv; charset=utf-8");
      response.setHeader(
        "Content-Disposition",
        `attachment; filename="wattflow-agregados-${granularity}-${dateFormatted}.csv"`
      );
      response.status(200).send(csvContent);
      return;
    }

    response.status(200).json({ success: true, granularity, buckets });
  } catch (error: unknown) {
    console.error("[Statistics Aggregates API] Falha ao ler agregados:", error);
    response.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : "Erro interno ao ler agregados.",
    });
  }
}

function buildAggregatesCsv(buckets: AggregateBucket[]): string {
  const headers = [
    "Bucket_Inicio_UTC",
    "Media_Geracao_Solar_W",
    "Media_Consumo_W",
    "Media_Bateria_Percent",
    "Media_Temp_C",
    "SOC_Min",
    "SOC_Max",
    "Temp_Min_C",
    "Temp_Max_C",
    "Geracao_kWh",
    "Consumo_kWh",
    "Minutos_AC_Ligado",
    "Amostras",
  ];

  const lines = [headers.join(",")];
  for (const bucket of buckets) {
    lines.push(
      [
        bucket.bucketStart,
        bucket.avgSolarInputWatts,
        bucket.avgOutputWatts,
        bucket.avgBatteryPercentage,
        bucket.avgBatteryTempCelsius ?? "",
        bucket.minSoc ?? "",
        bucket.maxSoc ?? "",
        bucket.minTempCelsius ?? "",
        bucket.maxTempCelsius ?? "",
        bucket.solarKwh,
        bucket.consumptionKwh,
        bucket.acOnMinutes,
        bucket.sampleCount,
      ]
        .map((value) => AggregationEngine.sanitizeCsvValue(value))
        .join(",")
    );
  }

  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
