import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "../../infrastructure/database/prismaClient";
import {
  enforceCsrfProtection,
  extractUserFromRequest,
} from "../../infrastructure/auth/sessionHelper";
import { stormModePostBodySchema } from "../../infrastructure/security/apiSchemas";
import { AccessKey } from "../../domain/values/AccessKey";
import { AccessSecret } from "../../domain/values/AccessSecret";
import { DeviceSerialNumber } from "../../domain/values/DeviceSerialNumber";
import { EcoFlowCredentials } from "../../domain/models/EcoFlowCredentials";
import { EcoFlowHttpClient } from "../../infrastructure/http/EcoFlowHttpClient";
import { resolveEcoFlowEndpointRegion } from "../../infrastructure/security/ecoflowAllowlist";
import { decryptAndMigrateConfigurationSecrets } from "../../infrastructure/security/secretMigrationHelper";
import {
  checkRateLimit,
  sendRateLimitExceeded,
} from "../../infrastructure/security/rateLimiter";
import {
  IDEMPOTENCY_KEY_MAX_LENGTH,
  beginIdempotencyKey,
  completeIdempotencyKey,
  hashIdempotencyRequest,
  normalizeIdempotencyKey,
  releaseIdempotencyKey,
} from "../../infrastructure/security/idempotencyStore";

interface StormModeApiResponse {
  success: boolean;
  message: string;
  error?: string;
  data?: {
    isStormModeActive: boolean;
    acSwitchedToGrid?: boolean;
  };
}

const ONE_MINUTE_MS = 60 * 1000;
const MAX_STORM_MODE_PER_USER = 10;

export default async function handleStormMode(
  request: NextApiRequest,
  response: NextApiResponse<StormModeApiResponse>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "POST") {
    response.setHeader("Allow", ["POST"]);
    response.status(405).json({
      success: false,
      message: "Método HTTP não permitido. Utilize POST.",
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
        : "Erro interno na configuração de autenticação do servidor.";
    response.status(500).json({
      success: false,
      message: authMessage,
    });
    return;
  }

  if (!sessionUser) {
    response.status(401).json({
      success: false,
      message: "Não autenticado. Faça login para alterar o Modo Tempestade.",
    });
    return;
  }

  if (!enforceCsrfProtection(request, response)) {
    return;
  }

  let extractedUserId = "";
  sessionUser.provideIdentity((userId) => {
    extractedUserId = userId;
  });

  // SEN-05/P0-7: rate limit por usuario (endpoint nao tinha nenhum).
  const userLimit = checkRateLimit(
    `stormmode:user:${extractedUserId}`,
    MAX_STORM_MODE_PER_USER,
    ONE_MINUTE_MS
  );
  if (!userLimit.allowed) {
    sendRateLimitExceeded(response, userLimit.retryAfterSeconds);
    return;
  }

  const parsedBody = stormModePostBodySchema.safeParse(request.body ?? {});
  if (!parsedBody.success) {
    const issueMessage =
      parsedBody.error.issues[0]?.message || "Dados de Modo Tempestade inválidos.";
    response.status(400).json({
      success: false,
      message: issueMessage,
    });
    return;
  }

  const { isStormModeActive } = parsedBody.data;

  // SEN-06: deduplicacao por Idempotency-Key (replay devolve o resultado gravado
  // sem segundo efeito fisico; chave reutilizada com outro payload = 409).
  const idempotencyKey = normalizeIdempotencyKey(request.headers["idempotency-key"]);
  if (idempotencyKey && idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
    response.status(400).json({
      success: false,
      message: `Chave de idempotência excede ${IDEMPOTENCY_KEY_MAX_LENGTH} caracteres.`,
      error: "invalid_idempotency_key",
    });
    return;
  }

  let idempotencyRecordId: string | null = null;
  if (idempotencyKey) {
    const begin = await beginIdempotencyKey(prisma, {
      userId: extractedUserId,
      // Escopo por endpoint: o payload (hash) separa ativacao de desativacao.
      action: "storm-mode",
      key: idempotencyKey,
      requestHash: hashIdempotencyRequest({ isStormModeActive }),
    });
    if (begin.kind === "replay") {
      response.setHeader("x-idempotency-replayed", "true");
      response.status(begin.status).json(begin.body as StormModeApiResponse);
      return;
    }
    if (begin.kind === "mismatch") {
      response.status(409).json({
        success: false,
        message: "Chave de idempotência reutilizada com um payload diferente.",
        error: "idempotency_key_reused",
      });
      return;
    }
    if (begin.kind === "in_progress") {
      response.status(409).json({
        success: false,
        message: "Já existe uma requisição em andamento com esta chave de idempotência. Tente novamente.",
        error: "idempotency_in_progress",
      });
      return;
    }
    idempotencyRecordId = begin.recordId;
  }

  try {
    // SEN-05: claim atomico da transicao. O updateMany condicional so vence para
    // UM chamador: quem transiciona e quem pode comutar/contar ciclo. O perdedor
    // observa o estado ja desejado e nao repete efeito fisico.
    let claimedTransition = false;
    const claim = await prisma.userConfiguration.updateMany({
      where: { userId: extractedUserId, isStormModeActive: !isStormModeActive },
      data: { isStormModeActive },
    });
    if (claim.count === 1) {
      claimedTransition = true;
    }

    let updated = await prisma.userConfiguration.findUnique({
      where: { userId: extractedUserId },
    });

    if (!updated) {
      try {
        updated = await prisma.userConfiguration.create({
          data: { userId: extractedUserId, isStormModeActive },
        });
      } catch (createError: unknown) {
        const code = (createError as { code?: unknown })?.code;
        if (code !== "P2002") {
          throw createError;
        }
        // Corrida de criacao da linha: relê e tenta o claim uma vez.
        const retryClaim = await prisma.userConfiguration.updateMany({
          where: { userId: extractedUserId, isStormModeActive: !isStormModeActive },
          data: { isStormModeActive },
        });
        claimedTransition = retryClaim.count === 1;
        updated = await prisma.userConfiguration.findUnique({
          where: { userId: extractedUserId },
        });
      }
    }

    if (!updated) {
      throw new Error("Configuração do usuário não encontrada após o claim de storm-mode.");
    }

    let acSwitchedToGrid = false;
    if (
      claimedTransition &&
      isStormModeActive &&
      updated.ecoflowAccessKey &&
      updated.ecoflowSerialNumber
    ) {
      try {
        const decryptedSecrets = await decryptAndMigrateConfigurationSecrets(prisma, updated);
        if (decryptedSecrets.ecoflowAccessSecret) {
          const ecoflowKey = new AccessKey(updated.ecoflowAccessKey);
          const ecoflowSecret = new AccessSecret(decryptedSecrets.ecoflowAccessSecret);
          const ecoflowCredentials = new EcoFlowCredentials(ecoflowKey, ecoflowSecret);
          const ecoflowDevice = new DeviceSerialNumber(updated.ecoflowSerialNumber);
          const endpoint = resolveEcoFlowEndpointRegion(updated.ecoflowEndpointRegion);
          const client = new EcoFlowHttpClient(ecoflowCredentials, endpoint);

          const telemetry = await client.fetchDeviceTelemetry(ecoflowDevice);
          if (telemetry.isAcOutputEnabled === true) {
            const feedback = await client.setAcOutputState(ecoflowDevice, false);
            // SEN-02/SEN-05: so conta ciclo e reporta comutacao com comando CONFIRMADO.
            const commandConfirmed = !feedback.startsWith("[EcoFlow] Falha");
            if (commandConfirmed) {
              await prisma.userConfiguration.update({
                where: { id: updated.id },
                data: {
                  atsCurrentCycles: { increment: 1 },
                  atsLastSwitchedAt: new Date(),
                },
              });
              acSwitchedToGrid = true;
            } else {
              console.warn(
                `[StormMode API] Desligamento AC nao confirmado pela EcoFlow: ${feedback}`
              );
            }
          }
        }
      } catch (deviceError) {
        console.warn("[StormMode API] Não foi possível verificar/comutar AC imediatamente:", deviceError);
      }
    }

    const message = isStormModeActive
      ? "Modo Tempestade ATIVADO: Cargas direcionadas para a Concessionária. Bateria preservada em 100% de reserva."
      : "Modo Tempestade DESATIVADO: Automação normal restaurada com histerese ativa.";

    const responseBody: StormModeApiResponse = {
      success: true,
      message,
      data: {
        isStormModeActive,
        acSwitchedToGrid,
      },
    };

    if (idempotencyRecordId) {
      try {
        await completeIdempotencyKey(prisma, idempotencyRecordId, 200, responseBody);
      } catch (completeError: unknown) {
        // Nao derruba a resposta: o claim de estado ja protege um retry.
        console.warn("[StormMode API] Falha ao gravar resultado de idempotencia:", {
          code: (completeError as { code?: unknown })?.code ?? "unknown",
        });
      }
    }

    response.status(200).json(responseBody);
  } catch (error) {
    console.error("[StormMode API] Erro ao atualizar Modo Tempestade:", error);
    await releaseIdempotencyKey(prisma, idempotencyRecordId).catch(() => undefined);
    response.status(500).json({
      success: false,
      message: "Erro interno ao atualizar Modo Tempestade.",
    });
  }
}
