import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "../../infrastructure/database/prismaClient";
import {
  enforceCsrfProtection,
  extractUserFromRequest,
} from "../../infrastructure/auth/sessionHelper";
import { AccessKey } from "../../domain/values/AccessKey";
import { AccessSecret } from "../../domain/values/AccessSecret";
import { DeviceSerialNumber } from "../../domain/values/DeviceSerialNumber";
import { EcoFlowCredentials } from "../../domain/models/EcoFlowCredentials";
import { EcoFlowHttpClient } from "../../infrastructure/http/EcoFlowHttpClient";
import { EcoFlowTestUseCase, EcoFlowTestResult } from "../../application/EcoFlowTestUseCase";
import { resolveEcoFlowEndpointRegion } from "../../infrastructure/security/ecoflowAllowlist";
import { isUnchangedOrMaskedSecret } from "../../infrastructure/security/encryptionHelper";
import { decryptAndMigrateConfigurationSecrets } from "../../infrastructure/security/secretMigrationHelper";
import {
  checkCooldown,
  checkRateLimit,
  extractClientIp,
  registerManualAcOverride,
  sendRateLimitExceeded,
} from "../../infrastructure/security/rateLimiter";
import { testControlPostBodySchema } from "../../infrastructure/security/apiSchemas";
import {
  IDEMPOTENCY_KEY_MAX_LENGTH,
  beginIdempotencyKey,
  completeIdempotencyKey,
  hashIdempotencyRequest,
  normalizeIdempotencyKey,
  releaseIdempotencyKey,
} from "../../infrastructure/security/idempotencyStore";

const ONE_MINUTE_MS = 60 * 1000;
const AC_SWITCH_COOLDOWN_MS = 10 * 1000;
const MAX_TEST_CONTROL_PER_IP = 30;
const MAX_TEST_CONTROL_PER_USER = 20;

interface TestControlApiResponse {
  success: boolean;
  message: string;
  error?: string;
  data?: EcoFlowTestResult;
}

export default async function handleTestControl(
  request: NextApiRequest,
  response: NextApiResponse<TestControlApiResponse>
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

  const clientIp = extractClientIp(request);
  const ipLimit = checkRateLimit(`testctrl:ip:${clientIp}`, MAX_TEST_CONTROL_PER_IP, ONE_MINUTE_MS);
  if (!ipLimit.allowed) {
    sendRateLimitExceeded(response, ipLimit.retryAfterSeconds);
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
      message: "Não autenticado. Faça login para testar os dispositivos.",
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

  const userLimit = checkRateLimit(
    `testctrl:user:${extractedUserId}`,
    MAX_TEST_CONTROL_PER_USER,
    ONE_MINUTE_MS
  );
  if (!userLimit.allowed) {
    sendRateLimitExceeded(response, userLimit.retryAfterSeconds);
    return;
  }

  const parsedBody = testControlPostBodySchema.safeParse(request.body ?? {});
  if (!parsedBody.success) {
    const issueMessage =
      parsedBody.error.issues[0]?.message ||
      "Ação de teste inválida. Escolha ECOFLOW_ON, ECOFLOW_OFF ou ECOFLOW_TELEMETRY.";
    response.status(400).json({
      success: false,
      message: issueMessage,
    });
    return;
  }

  const body = parsedBody.data;
  const { actionTarget } = body;

  const savedConfiguration = await prisma.userConfiguration.findUnique({
    where: { userId: extractedUserId },
  });

  const effectiveEcoFlowKey =
    (typeof body.ecoflowAccessKey === "string" ? body.ecoflowAccessKey.trim() : "") ||
    savedConfiguration?.ecoflowAccessKey ||
    "";

  let effectiveEcoFlowSecret = "";
  try {
    if (isUnchangedOrMaskedSecret(body.ecoflowAccessSecret)) {
      const decryptedSecrets = await decryptAndMigrateConfigurationSecrets(
        prisma,
        savedConfiguration
      );
      effectiveEcoFlowSecret = decryptedSecrets.ecoflowAccessSecret;
    } else {
      effectiveEcoFlowSecret = (body.ecoflowAccessSecret as string).trim();
    }
  } catch (cryptoError: unknown) {
    console.error("[TestControl API] Falha ao decifrar credenciais EcoFlow:", cryptoError);
    response.status(500).json({
      success: false,
      message: "Erro interno ao carregar credenciais EcoFlow armazenadas.",
    });
    return;
  }

  const effectiveEcoFlowSerial =
    (typeof body.ecoflowSerialNumber === "string" ? body.ecoflowSerialNumber.trim() : "") ||
    savedConfiguration?.ecoflowSerialNumber ||
    "";

  const candidateRegion =
    typeof body.ecoflowEndpointRegion === "string" && body.ecoflowEndpointRegion !== ""
      ? body.ecoflowEndpointRegion
      : savedConfiguration?.ecoflowEndpointRegion;

  let effectiveEcoFlowRegion: string;
  try {
    effectiveEcoFlowRegion = resolveEcoFlowEndpointRegion(candidateRegion);
  } catch {
    response.status(400).json({
      success: false,
      message:
        "Região de endpoint EcoFlow inválida. Utilize apenas https://api.ecoflow.com ou https://api-e.ecoflow.com.",
    });
    return;
  }

  const hasCompleteEcoFlow = effectiveEcoFlowKey && effectiveEcoFlowSecret && effectiveEcoFlowSerial;

  if (!hasCompleteEcoFlow) {
    response.status(400).json({
      success: false,
      message: "Credenciais incompletas. Preencha todos os campos da EcoFlow para realizar o teste.",
    });
    return;
  }

  // SEN-06: deduplicacao por Idempotency-Key ANTES do cooldown fisico — replay
  // nao executa nada, logo nao pode ser barrado pelo cooldown de 10s. Cooldown
  // nega a execucao nova: libera o claim para retry posterior com a mesma chave.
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
      action: "test-control",
      key: idempotencyKey,
      requestHash: hashIdempotencyRequest({
        actionTarget,
        ecoflowSerialNumber: effectiveEcoFlowSerial,
        ecoflowEndpointRegion: effectiveEcoFlowRegion,
      }),
    });
    if (begin.kind === "replay") {
      response.setHeader("x-idempotency-replayed", "true");
      response.status(begin.status).json(begin.body as TestControlApiResponse);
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

  const isPhysicalAcToggle = actionTarget === "ECOFLOW_ON" || actionTarget === "ECOFLOW_OFF";
  if (isPhysicalAcToggle) {
    const normalizedSerialForCooldown = effectiveEcoFlowSerial.trim().toUpperCase();
    const cooldownResult = checkCooldown(
      `testctrl:ac-cooldown:${extractedUserId}:${normalizedSerialForCooldown}`,
      AC_SWITCH_COOLDOWN_MS
    );
    if (!cooldownResult.allowed) {
      await releaseIdempotencyKey(prisma, idempotencyRecordId).catch(() => undefined);
      sendRateLimitExceeded(
        response,
        cooldownResult.retryAfterSeconds,
        `Aguarde ${cooldownResult.retryAfterSeconds}s entre comutações físicas da saída AC/ATS.`
      );
      return;
    }
  }

  try {
    const ecoflowKey = new AccessKey(effectiveEcoFlowKey);
    const ecoflowSecret = new AccessSecret(effectiveEcoFlowSecret);
    const ecoflowCredentials = new EcoFlowCredentials(ecoflowKey, ecoflowSecret);
    const ecoflowDevice = new DeviceSerialNumber(effectiveEcoFlowSerial);
    const ecoflowClient = new EcoFlowHttpClient(ecoflowCredentials, effectiveEcoFlowRegion);

    const testUseCase = new EcoFlowTestUseCase();
    let result: EcoFlowTestResult;

    if (actionTarget === "ECOFLOW_TELEMETRY") {
      result = await testUseCase.executeTestTelemetry(ecoflowClient, ecoflowDevice);
    } else if (actionTarget === "ECOFLOW_ON") {
      result = await testUseCase.executeTestAc(ecoflowClient, ecoflowDevice, true);
    } else {
      result = await testUseCase.executeTestAc(ecoflowClient, ecoflowDevice, false);
    }

    if (isPhysicalAcToggle && result.isSuccess) {
      registerManualAcOverride(extractedUserId);
      if (savedConfiguration?.id) {
        await prisma.userConfiguration.update({
          where: { id: savedConfiguration.id },
          data: {
            atsCurrentCycles: { increment: 1 },
            atsLastSwitchedAt: new Date(),
          },
        });
      }
    }

    const responseBody: TestControlApiResponse = {
      success: result.isSuccess,
      message: result.summaryMessage,
      data: result,
    };

    if (idempotencyRecordId) {
      try {
        await completeIdempotencyKey(prisma, idempotencyRecordId, 200, responseBody);
      } catch (completeError: unknown) {
        console.warn("[TestControl API] Falha ao gravar resultado de idempotencia:", {
          code: (completeError as { code?: unknown })?.code ?? "unknown",
        });
      }
    }

    response.status(200).json(responseBody);
  } catch (caughtError: unknown) {
    console.error("[TestControl API] Erro interno durante execução de teste:", caughtError);
    await releaseIdempotencyKey(prisma, idempotencyRecordId).catch(() => undefined);
    response.status(500).json({
      success: false,
      message: "Erro interno ao executar o comando de teste no dispositivo.",
    });
  }
}
