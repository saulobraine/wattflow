import type { NextApiRequest, NextApiResponse } from "next";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "64kb",
    },
  },
};
import { createHash } from "node:crypto";
import { prisma } from "../../../../infrastructure/database/prismaClient";
import {
  enforceCsrfProtection,
  extractSessionWithMetaFromRequest,
} from "../../../../infrastructure/auth/sessionHelper";
import { encryptSecret } from "../../../../infrastructure/security/encryptionHelper";
import {
  checkRateLimit,
  extractClientIp,
  sendRateLimitExceeded,
} from "../../../../infrastructure/security/rateLimiter";
import {
  mobilePushTokenDeleteBodySchema,
  mobilePushTokenPostBodySchema,
} from "../../../../infrastructure/security/apiSchemas";

const ONE_HOUR_MS = 3600_000;
const MAX_PUSH_REGISTRATIONS_PER_USER_PER_HOUR = 10;
const MAX_PUSH_REGISTRATIONS_PER_IP_PER_HOUR = 30;
const MAX_ACTIVE_DEVICES_PER_USER = 10;

interface PushTokenResponseBody {
  success: boolean;
  message: string;
  error?: string;
  data?: {
    deviceId: string;
    platform: string;
    lastSeenAt: string;
  };
}

class DeviceLimitReachedError extends Error {
  public readonly code = "device_limit";

  public constructor() {
    super("device_limit");
    this.name = "DeviceLimitReachedError";
  }
}

function hashPushToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function hasUserIdInBody(body: unknown): boolean {
  return (
    typeof body === "object" &&
    body !== null &&
    "userId" in body &&
    (body as Record<string, unknown>).userId !== undefined
  );
}

/**
 * POST/DELETE /api/mobile/devices/push-token (F9A/M7 Fase 0, plano §2.7).
 * Posse B-10: userId SEMPRE derivado da sessão validada (Bearer ou cookie);
 * corpo com userId ⇒ 400 tipado; sem sessão ⇒ 401 (nunca upsert anônimo).
 * O token FCM em claro nunca é persistido nem ecoado: guarda-se o SHA-256
 * (único, chave de upsert/transferência) + o valor cifrado em repouso.
 */
export default async function handleMobilePushToken(
  request: NextApiRequest,
  response: NextApiResponse<PushTokenResponseBody>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "POST" && request.method !== "DELETE") {
    response.setHeader("Allow", ["POST", "DELETE"]);
    response.status(405).json({ success: false, message: "Método não permitido." });
    return;
  }

  let sessionMeta: Awaited<ReturnType<typeof extractSessionWithMetaFromRequest>> = null;
  try {
    sessionMeta = await extractSessionWithMetaFromRequest(request);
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

  if (!sessionMeta) {
    response.status(401).json({ success: false, message: "Não autenticado." });
    return;
  }

  if (!enforceCsrfProtection(request, response, sessionMeta.transport)) {
    return;
  }

  let extractedUserId = "";
  sessionMeta.identity.provideIdentity((userId) => {
    extractedUserId = userId;
  });

  if (hasUserIdInBody(request.body)) {
    response.status(400).json({
      success: false,
      error: "user_id_not_allowed",
      message: "O campo userId não é aceito; a conta é derivada da sessão autenticada.",
    });
    return;
  }

  if (request.method === "DELETE") {
    await handleDeletePushToken(request, response, extractedUserId);
    return;
  }

  await handleRegisterPushToken(request, response, extractedUserId);
}

async function handleRegisterPushToken(
  request: NextApiRequest,
  response: NextApiResponse<PushTokenResponseBody>,
  userId: string
): Promise<void> {
  const clientIp = extractClientIp(request);
  const ipLimit = checkRateLimit(
    `push-register:ip:${clientIp}`,
    MAX_PUSH_REGISTRATIONS_PER_IP_PER_HOUR,
    ONE_HOUR_MS
  );
  if (!ipLimit.allowed) {
    sendRateLimitExceeded(response, ipLimit.retryAfterSeconds);
    return;
  }
  const userLimit = checkRateLimit(
    `push-register:user:${userId}`,
    MAX_PUSH_REGISTRATIONS_PER_USER_PER_HOUR,
    ONE_HOUR_MS
  );
  if (!userLimit.allowed) {
    sendRateLimitExceeded(response, userLimit.retryAfterSeconds);
    return;
  }

  const parsed = mobilePushTokenPostBodySchema.safeParse(request.body ?? {});
  if (!parsed.success) {
    response.status(400).json({
      success: false,
      error: "invalid_push_registration",
      message: parsed.error.issues[0]?.message || "Dados de registro inválidos.",
    });
    return;
  }

  const { token, deviceId, platform, appVersion } = parsed.data;
  const tokenHash = hashPushToken(token);

  try {
    const tokenEncrypted = encryptSecret(token);
    const registerOnce = () =>
      prisma.$transaction(async (tx) => {
        // Serializa o teto por usuário: a leitura da linha do dono trava os
        // registros concorrentes do mesmo usuário (corrida do teto SEN-44).
        await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;

        const existing = await tx.mobileDevice.findUnique({ where: { tokenHash } });
        if (existing) {
          // P3a (F9B): transferência de posse ou revival de revogado também
          // consomem uma vaga do teto — sem esta checagem, o limite de 10
          // era furado por esses dois ramos.
          const consumesSlot = existing.userId !== userId || existing.revokedAt !== null;
          if (consumesSlot) {
            const activeCount = await tx.mobileDevice.count({
              where: { userId, revokedAt: null },
            });
            if (activeCount >= MAX_ACTIVE_DEVICES_PER_USER) {
              throw new DeviceLimitReachedError();
            }
          }
          // Mesmo token: atualiza metadados e reativa; se o dono era outro,
          // a posse migra para o Bearer válido atual (aparelho compartilhado).
          return tx.mobileDevice.update({
            where: { tokenHash },
            data: {
              userId,
              deviceId,
              platform,
              appVersion: appVersion ?? null,
              tokenEncrypted,
              lastSeenAt: new Date(),
              revokedAt: null,
            },
          });
        }

        const activeCount = await tx.mobileDevice.count({
          where: { userId, revokedAt: null },
        });
        if (activeCount >= MAX_ACTIVE_DEVICES_PER_USER) {
          throw new DeviceLimitReachedError();
        }

        return tx.mobileDevice.create({
          data: {
            userId,
            deviceId,
            tokenHash,
            tokenEncrypted,
            platform,
            appVersion: appVersion ?? null,
          },
        });
      });

    let device: Awaited<ReturnType<typeof registerOnce>>;
    try {
      device = await registerOnce();
    } catch (registerError: unknown) {
      const code = (registerError as { code?: unknown })?.code;
      if (code !== "P2002") {
        throw registerError;
      }
      // Corrida de transferência do mesmo tokenHash: a linha nasceu entre a
      // leitura e o INSERT — a segunda tentativa cai no ramo de update.
      device = await registerOnce();
    }

    response.status(200).json({
      success: true,
      message: "Dispositivo registrado para notificações push.",
      data: {
        deviceId: device.deviceId,
        platform: device.platform,
        lastSeenAt: device.lastSeenAt.toISOString(),
      },
    });
  } catch (registerError: unknown) {
    if (
      registerError instanceof DeviceLimitReachedError ||
      (registerError as { code?: unknown })?.code === "device_limit"
    ) {
      response.status(409).json({
        success: false,
        error: "device_limit",
        message: "Limite de aparelhos registrados atingido para esta conta.",
      });
      return;
    }
    console.error("[PushToken API] Falha ao registrar dispositivo:", registerError);
    response.status(500).json({
      success: false,
      message: "Erro interno ao registrar o dispositivo para push.",
    });
  }
}

async function handleDeletePushToken(
  request: NextApiRequest,
  response: NextApiResponse<PushTokenResponseBody>,
  userId: string
): Promise<void> {
  const parsed = mobilePushTokenDeleteBodySchema.safeParse(request.body ?? {});
  if (!parsed.success) {
    response.status(400).json({
      success: false,
      error: "invalid_push_registration",
      message: parsed.error.issues[0]?.message || "Dados de registro inválidos.",
    });
    return;
  }

  const tokenHash = hashPushToken(parsed.data.token);

  try {
    const revoked = await prisma.mobileDevice.updateMany({
      where: { tokenHash, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    if (revoked.count === 0) {
      // Inexistente, já revogado ou de outro usuário: indistinguível (não
      // revela existência nem posse de token alheio).
      response.status(404).json({
        success: false,
        message: "Registro de push não encontrado.",
      });
      return;
    }

    response.status(200).json({
      success: true,
      message: "Registro de push removido.",
    });
  } catch (deleteError: unknown) {
    console.error("[PushToken API] Falha ao remover registro de push:", deleteError);
    response.status(500).json({
      success: false,
      message: "Erro interno ao remover o registro de push.",
    });
  }
}
