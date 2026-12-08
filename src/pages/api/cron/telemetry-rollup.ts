import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "../../../infrastructure/database/prismaClient";
import {
  enforceCsrfProtection,
  extractUserFromRequest,
} from "../../../infrastructure/auth/sessionHelper";
import { verifyCronRequestAuthorization } from "../../../infrastructure/security/cronAuthHelper";
import {
  pruneHourlyAggregates,
  runTelemetryRollup,
} from "../../../infrastructure/services/TelemetryRetentionService";

interface TelemetryRollupResponse {
  success: boolean;
  message: string;
  configurationsProcessed: number;
  hourlyBucketsCreated: number;
  dailyBucketsUpserted: number;
  rawRowsDeleted: number;
  hourlyAggregatesPruned: number;
}

function parseDateParam(value: unknown): Date | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return undefined;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function isTrue(value: unknown): boolean {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "true" || raw === true;
}

export default async function handleTelemetryRollupCron(
  request: NextApiRequest,
  response: NextApiResponse<TelemetryRollupResponse>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "POST") {
    response.setHeader("Allow", ["POST"]);
    response.status(405).json({
      success: false,
      message: "Método HTTP não permitido. Utilize POST.",
      configurationsProcessed: 0,
      hourlyBucketsCreated: 0,
      dailyBucketsUpserted: 0,
      rawRowsDeleted: 0,
      hourlyAggregatesPruned: 0,
    });
    return;
  }

  const { isAuthorized: isCronAuthorized } = verifyCronRequestAuthorization(request);

  let sessionUser: Awaited<ReturnType<typeof extractUserFromRequest>> = null;
  try {
    sessionUser = await extractUserFromRequest(request);
  } catch {
    // Modo cron sem sessão de usuário
  }

  if (!isCronAuthorized && !sessionUser) {
    response.status(401).json({
      success: false,
      message: "Não autorizado para executar o rollup de telemetria.",
      configurationsProcessed: 0,
      hourlyBucketsCreated: 0,
      dailyBucketsUpserted: 0,
      rawRowsDeleted: 0,
      hourlyAggregatesPruned: 0,
    });
    return;
  }

  if (!isCronAuthorized && sessionUser) {
    if (!enforceCsrfProtection(request, response)) {
      return;
    }
  }

  // Isolamento multi-tenant: usuário comum só agrega a própria configuração.
  let configIds: string[] | undefined;
  if (sessionUser && !isCronAuthorized) {
    let userId = "";
    sessionUser.provideIdentity((id) => {
      userId = id;
    });
    const configuration = await prisma.userConfiguration.findUnique({
      where: { userId },
      select: { id: true },
    });
    configIds = configuration ? [configuration.id] : [];
  }

  const backfill =
    isTrue(request.query.backfill) ||
    isTrue(request.body?.backfill) ||
    // from/to explícitos NUNCA podem podar (a coleta talvez não cubra o cutoff).
    Boolean(parseDateParam(request.query.from) ?? parseDateParam(request.body?.from)) ||
    Boolean(parseDateParam(request.query.to) ?? parseDateParam(request.body?.to));
  const from = parseDateParam(request.query.from) ?? parseDateParam(request.body?.from);
  const to = parseDateParam(request.query.to) ?? parseDateParam(request.body?.to);

  try {
    const rollup = await runTelemetryRollup(prisma, { from, to, backfill, configIds });
    const hourlyAggregatesPruned = backfill
      ? 0
      : await pruneHourlyAggregates(prisma, new Date(), { from });

    response.status(200).json({
      success: true,
      message: backfill
        ? "Backfill de telemetria concluído (sem poda)."
        : "Rollup de telemetria concluído.",
      ...rollup,
      hourlyAggregatesPruned,
    });
  } catch (error: unknown) {
    console.error("[Telemetry Rollup Cron] Falha ao executar rollup:", error);
    response.status(500).json({
      success: false,
      message: "Erro interno ao executar o rollup de telemetria.",
      configurationsProcessed: 0,
      hourlyBucketsCreated: 0,
      dailyBucketsUpserted: 0,
      rawRowsDeleted: 0,
      hourlyAggregatesPruned: 0,
    });
  }
}
