import type { NextApiRequest, NextApiResponse } from "next";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "64kb",
    },
  },
};
import QRCode from "qrcode";
import { prisma } from "../../../infrastructure/database/prismaClient";
import { DEFAULT_SESSION_VALIDITY_DAYS } from "../../../domain/services/AuthenticationTokenService";
import {
  enforceCsrfProtection,
  extractSessionWithMetaFromRequest,
  getAuthenticationTokenService,
  PERSISTENT_SESSION_MAX_AGE_SECONDS,
  setSessionCookie,
} from "../../../infrastructure/auth/sessionHelper";
import {
  generateBase32Secret,
  verifyTotpCodeWithCounter,
  buildOtpAuthUrl,
} from "../../../infrastructure/auth/totpHelper";
import {
  findMobileFamilyBySessionJti,
  rotateFamilyForReissue,
  serializeMobileSession,
  type MobileSessionPair,
  type MobileSessionResponse,
} from "../../../infrastructure/auth/mobileSessionHelper";
import { encryptSecret } from "../../../infrastructure/security/encryptionHelper";
import { decryptAndMigrateUserTotpSecret } from "../../../infrastructure/security/secretMigrationHelper";
import { HashedPassword } from "../../../domain/values/HashedPassword";
import {
  checkRateLimit,
  extractClientIp,
  sendRateLimitExceeded,
} from "../../../infrastructure/security/rateLimiter";
import { twoFactorBodySchema } from "../../../infrastructure/security/apiSchemas";

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const MAX_2FA_CONFIG_PER_IP = 15;
const MAX_2FA_CONFIG_PER_USER = 8;

interface TwoFactorResponseBody {
  success: boolean;
  message: string;
  // F8K: codigo machine-readable aditivo (ex.: invalid_current_password).
  error?: string;
  data?: {
    secret?: string;
    otpauthUrl?: string;
    qrCodeDataUrl?: string;
    twoFactorEnabled?: boolean;
  };
  mobileSession?: MobileSessionResponse;
}

async function verifyUserPassword(passwordHash: string, candidatePassword: unknown): Promise<boolean> {
  if (typeof candidatePassword !== "string" || candidatePassword.length === 0) {
    return false;
  }
  const currentHashed = new HashedPassword(passwordHash);
  return currentHashed.matchesPlaintextCandidate(candidatePassword);
}

export default async function handleTwoFactor(
  request: NextApiRequest,
  response: NextApiResponse<TwoFactorResponseBody>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "POST") {
    response.setHeader("Allow", ["POST"]);
    response.status(405).json({
      success: false,
      message: "Método HTTP não permitido.",
    });
    return;
  }

  const clientIp = extractClientIp(request);
  const ipLimit = checkRateLimit(`2fa:ip:${clientIp}`, MAX_2FA_CONFIG_PER_IP, FIFTEEN_MINUTES_MS);
  if (!ipLimit.allowed) {
    sendRateLimitExceeded(response, ipLimit.retryAfterSeconds);
    return;
  }

  let sessionMeta: Awaited<ReturnType<typeof extractSessionWithMetaFromRequest>> = null;
  try {
    sessionMeta = await extractSessionWithMetaFromRequest(request);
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

  if (!sessionMeta) {
    response.status(401).json({
      success: false,
      message: "Usuário não autenticado.",
    });
    return;
  }

  if (!enforceCsrfProtection(request, response, sessionMeta.transport)) {
    return;
  }

  let extractedUserId = "";
  sessionMeta.identity.provideIdentity((userId) => {
    extractedUserId = userId;
  });

  const userLimit = checkRateLimit(
    `2fa:user:${extractedUserId}`,
    MAX_2FA_CONFIG_PER_USER,
    FIFTEEN_MINUTES_MS
  );
  if (!userLimit.allowed) {
    sendRateLimitExceeded(response, userLimit.retryAfterSeconds);
    return;
  }

  const parsedBody = twoFactorBodySchema.safeParse(request.body ?? {});
  if (!parsedBody.success) {
    const issueMessage = parsedBody.error.issues[0]?.message || "Ação de 2FA inválida.";
    response.status(400).json({
      success: false,
      message: issueMessage,
    });
    return;
  }

  const { action, secret, token, currentPassword } = parsedBody.data;

  try {
    const user = await prisma.user.findUnique({
      where: { id: extractedUserId },
    });

    if (!user) {
      response.status(404).json({
        success: false,
        message: "Usuário não encontrado.",
      });
      return;
    }

    if (action === "SETUP") {
      if (user.twoFactorEnabled) {
        response.status(409).json({
          success: false,
          message: "A autenticação em duas etapas já está ativa. Desative-a antes de configurar um novo segredo.",
        });
        return;
      }

      const generatedSecret = generateBase32Secret(20);
      const encryptedPendingSecret = encryptSecret(generatedSecret);

      await prisma.user.update({
        where: { id: extractedUserId },
        data: {
          pendingTwoFactorSecret: encryptedPendingSecret,
        },
      });

      const otpauthUrl = buildOtpAuthUrl(user.email, generatedSecret);
      const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl, {
        errorCorrectionLevel: "M",
        margin: 2,
        width: 256,
        color: {
          dark: "#000000",
          light: "#ffffff",
        },
      });

      response.status(200).json({
        success: true,
        message: "Segredo TOTP gerado com sucesso.",
        data: {
          secret: generatedSecret,
          otpauthUrl,
          qrCodeDataUrl,
          twoFactorEnabled: false,
        },
      });
      return;
    }

    if (action === "VERIFY_AND_ENABLE") {
      if (user.twoFactorEnabled) {
        response.status(409).json({
          success: false,
          message: "A autenticação em duas etapas já está ativa.",
        });
        return;
      }

      if (secret !== undefined) {
        response.status(400).json({
          success: false,
          message: "O parâmetro 'secret' não é aceito; utilize o segredo pendente gerado no SETUP.",
        });
        return;
      }

      if (typeof currentPassword !== "string" || currentPassword.length === 0) {
        response.status(400).json({
          success: false,
          message: "A senha atual é obrigatória para ativar o 2FA.",
        });
        return;
      }

      const isPasswordValid = await verifyUserPassword(user.passwordHash, currentPassword);
      if (!isPasswordValid) {
        response.status(401).json({
          success: false,
          // F8K: aditivo (ver profile.ts) — status/message intactos.
          error: "invalid_current_password",
          message: "Senha atual incorreta.",
        });
        return;
      }

      if (!user.pendingTwoFactorSecret) {
        response.status(400).json({
          success: false,
          message: "Nenhuma configuração pendente de 2FA encontrada. Execute o SETUP primeiro.",
        });
        return;
      }

      if (typeof token !== "string" || token.trim().length === 0) {
        response.status(400).json({
          success: false,
          message: "O código de verificação de 6 dígitos é obrigatório.",
        });
        return;
      }

      const plainPendingSecret = await decryptAndMigrateUserTotpSecret(
        prisma,
        extractedUserId,
        "pendingTwoFactorSecret",
        user.pendingTwoFactorSecret
      );
      const totpVerification = verifyTotpCodeWithCounter(
        plainPendingSecret,
        token,
        user.lastTotpCounter ?? null
      );
      if (!totpVerification.valid || totpVerification.matchedCounter === null) {
        response.status(400).json({
          success: false,
          message: "Código de autenticação incorreto, expirado ou já utilizado.",
        });
        return;
      }

      // F3G/D1: propositalmente SEM bump de tokenVersion. Incrementar aqui
      // orfanava familias mobile de outros aparelhos: o tokenVersion embutido
      // no refresh token divergia do usuario e o /refresh respondia 401 para
      // sempre, sem revogar a familia (logout-device 401 + refresh 401 no smoke
      // M1). O epoch global de revogacao continua sendo change-password e o
      // logout global da web; ativar/desativar 2FA nao pode derrubar sessao alheia.
      const updatedUser = await prisma.user.update({
        where: { id: extractedUserId },
        data: {
          twoFactorEnabled: true,
          twoFactorSecret: encryptSecret(plainPendingSecret),
          pendingTwoFactorSecret: null,
          lastTotpCounter: totpVerification.matchedCounter,
        },
      });

      const nextTokenVersion = updatedUser?.tokenVersion ?? user.tokenVersion ?? 0;
      const tokenService = getAuthenticationTokenService();
      const rotatedSession = tokenService.createSessionToken(
        user.id,
        user.email,
        DEFAULT_SESSION_VALIDITY_DAYS,
        nextTokenVersion,
        sessionMeta.jti ?? undefined
      );
      setSessionCookie(response, rotatedSession, PERSISTENT_SESSION_MAX_AGE_SECONDS);

      let mobilePairVerify: MobileSessionPair | null = null;
      try {
        if (sessionMeta.transport === "bearer" && sessionMeta.jti) {
          const family = await findMobileFamilyBySessionJti(prisma, sessionMeta.jti);
          if (family) {
            mobilePairVerify = await rotateFamilyForReissue(prisma, family, {
              id: user.id,
              email: user.email,
              tokenVersion: nextTokenVersion,
            });
          }
        }
      } catch (reissueError: unknown) {
        // N1: a operação de segurança já foi aplicada; falha na reemissão mobile
        // apenas omite o par (a familia do proprio Bearer e rotacionada acima quando
        // o transporte e Bearer), nunca 500 enganoso.
        console.error("[2FA] Falha ao reemitir par mobile após ativação:", {
          code: (reissueError as { code?: unknown })?.code ?? "unknown",
        });
      }

      response.status(200).json({
        success: true,
        ...(mobilePairVerify
          ? { mobileSession: serializeMobileSession(mobilePairVerify) }
          : {}),
        message: "Autenticação em Duas Etapas (2FA) ativada com sucesso!",
        data: {
          twoFactorEnabled: true,
        },
      });
      return;
    }

    if (action === "DISABLE") {
      if (typeof currentPassword !== "string" || currentPassword.length === 0) {
        response.status(400).json({
          success: false,
          message: "A senha atual é obrigatória para desativar o 2FA.",
        });
        return;
      }

      const isPasswordValid = await verifyUserPassword(user.passwordHash, currentPassword);
      if (!isPasswordValid) {
        response.status(401).json({
          success: false,
          // F8K: aditivo (ver profile.ts) — status/message intactos.
          error: "invalid_current_password",
          message: "Senha atual incorreta.",
        });
        return;
      }

      // F3G/D1: idem ativacao — sem bump de tokenVersion, para nao derrubar a
      // sessao mobile de outros aparelhos ao desativar o 2FA pela web.
      const updatedUser = await prisma.user.update({
        where: { id: extractedUserId },
        data: {
          twoFactorEnabled: false,
          twoFactorSecret: null,
          pendingTwoFactorSecret: null,
          lastTotpCounter: null,
        },
      });

      const nextTokenVersion = updatedUser?.tokenVersion ?? user.tokenVersion ?? 0;
      const tokenService = getAuthenticationTokenService();
      const rotatedSession = tokenService.createSessionToken(
        user.id,
        user.email,
        DEFAULT_SESSION_VALIDITY_DAYS,
        nextTokenVersion,
        sessionMeta.jti ?? undefined
      );
      setSessionCookie(response, rotatedSession, PERSISTENT_SESSION_MAX_AGE_SECONDS);

      let mobilePairDisable: MobileSessionPair | null = null;
      try {
        if (sessionMeta.transport === "bearer" && sessionMeta.jti) {
          const family = await findMobileFamilyBySessionJti(prisma, sessionMeta.jti);
          if (family) {
            mobilePairDisable = await rotateFamilyForReissue(prisma, family, {
              id: user.id,
              email: user.email,
              tokenVersion: nextTokenVersion,
            });
          }
        }
      } catch (reissueError: unknown) {
        // N1: idem ativação — omite o par, registra só o código do erro.
        console.error("[2FA] Falha ao reemitir par mobile após desativação:", {
          code: (reissueError as { code?: unknown })?.code ?? "unknown",
        });
      }

      response.status(200).json({
        success: true,
        ...(mobilePairDisable
          ? { mobileSession: serializeMobileSession(mobilePairDisable) }
          : {}),
        message: "Autenticação em Duas Etapas (2FA) desativada.",
        data: {
          twoFactorEnabled: false,
        },
      });
      return;
    }

    response.status(400).json({
      success: false,
      message: "Ação de 2FA inválida.",
    });
  } catch (error: unknown) {
    console.error("Erro interno no processamento de 2FA:", error);
    response.status(500).json({
      success: false,
      message: "Erro interno no servidor de 2FA.",
    });
  }
}
