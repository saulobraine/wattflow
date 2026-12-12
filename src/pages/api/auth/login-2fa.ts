import type { NextApiRequest, NextApiResponse } from "next";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "64kb",
    },
  },
};
import { prisma } from "../../../infrastructure/database/prismaClient";
import { DEFAULT_SESSION_VALIDITY_DAYS } from "../../../domain/services/AuthenticationTokenService";
import {
  getAuthenticationTokenService,
  PERSISTENT_SESSION_MAX_AGE_SECONDS,
  setSessionCookie,
  SHORT_SESSION_MAX_AGE_SECONDS,
  extractUserAgentHeader,
} from "../../../infrastructure/auth/sessionHelper";
import { generateSessionId, registerSession } from "../../../infrastructure/auth/sessionRegistry";
import {
  issueMobileSession,
  serializeMobileSession,
  type MobileSessionResponse,
} from "../../../infrastructure/auth/mobileSessionHelper";
import { verifyTotpCodeWithCounter } from "../../../infrastructure/auth/totpHelper";
import { decryptAndMigrateUserTotpSecret } from "../../../infrastructure/security/secretMigrationHelper";
import {
  checkRateLimit,
  extractClientIp,
  sendRateLimitExceeded,
} from "../../../infrastructure/security/rateLimiter";
import { loginTwoFactorBodySchema } from "../../../infrastructure/security/apiSchemas";

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const FIVE_MINUTES_MS = 5 * 60 * 1000;
const MAX_2FA_ATTEMPTS_PER_IP = 15;
const MAX_2FA_ATTEMPTS_PER_USER = 5;

interface LoginTwoFactorResponseBody {
  success: boolean;
  message: string;
  user?: {
    id: string;
    email: string;
    fullName?: string | null;
  };
  rememberMeEffective?: boolean;
  mobileSession?: MobileSessionResponse;
}

export default async function handleLoginTwoFactor(
  request: NextApiRequest,
  response: NextApiResponse<LoginTwoFactorResponseBody>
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
  const ipLimit = checkRateLimit(`login2fa:ip:${clientIp}`, MAX_2FA_ATTEMPTS_PER_IP, FIFTEEN_MINUTES_MS);
  if (!ipLimit.allowed) {
    sendRateLimitExceeded(
      response,
      ipLimit.retryAfterSeconds,
      "Muitas tentativas de verificação 2FA a partir deste IP. Aguarde antes de tentar novamente."
    );
    return;
  }

  let tokenService: ReturnType<typeof getAuthenticationTokenService>;
  try {
    tokenService = getAuthenticationTokenService();
  } catch (authConfigError: unknown) {
    const errorMessage =
      authConfigError instanceof Error
        ? authConfigError.message
        : "Erro interno de configuração de autenticação.";
    response.status(500).json({
      success: false,
      message: errorMessage,
    });
    return;
  }

  const parsedBody = loginTwoFactorBodySchema.safeParse(request.body ?? {});
  if (!parsedBody.success) {
    const issueMessage =
      parsedBody.error.issues[0]?.message ||
      "O challengeToken e o código TOTP de 6 dígitos são obrigatórios.";
    response.status(400).json({
      success: false,
      message: issueMessage,
    });
    return;
  }

  const rawChallengeToken = parsedBody.data.challengeToken;
  const rawTotpCode = (parsedBody.data.token ?? parsedBody.data.code ?? "").trim();
  const rememberMe = parsedBody.data.rememberMe !== false;

  const challengeIdentity = tokenService.verifyTwoFactorChallengeToken(rawChallengeToken);
  if (!challengeIdentity) {
    response.status(401).json({
      success: false,
      message: "Desafio 2FA inválido ou expirado. Realize o login novamente.",
    });
    return;
  }

  let userId = "";
  let challengeTokenVersion = 0;
  challengeIdentity.provideIdentity((extractedId, _email, tokenVer) => {
    userId = extractedId;
    challengeTokenVersion = tokenVer;
  });

  const userLimit = checkRateLimit(`login2fa:user:${userId}`, MAX_2FA_ATTEMPTS_PER_USER, FIVE_MINUTES_MS);
  if (!userLimit.allowed) {
    sendRateLimitExceeded(
      response,
      userLimit.retryAfterSeconds,
      "Muitas tentativas de código 2FA para esta conta. Aguarde antes de tentar novamente."
    );
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
    response.status(401).json({
      success: false,
      message: "Autenticação em duas etapas não está ativa ou configurada para esta conta.",
    });
    return;
  }

  const currentDbTokenVersion = user.tokenVersion ?? 0;
  if (currentDbTokenVersion !== challengeTokenVersion) {
    response.status(401).json({
      success: false,
      message: "Desafio 2FA revogado. Realize o login novamente.",
    });
    return;
  }

  let plainTotpSecret: string;
  try {
    plainTotpSecret = await decryptAndMigrateUserTotpSecret(
      prisma,
      user.id,
      "twoFactorSecret",
      user.twoFactorSecret
    );
  } catch (cryptoError: unknown) {
    console.error("[Login2FA API] Falha ao decifrar segredo 2FA no servidor:", cryptoError);
    response.status(500).json({
      success: false,
      message: "Erro interno ao validar autenticação em duas etapas.",
    });
    return;
  }

  let totpResult: ReturnType<typeof verifyTotpCodeWithCounter>;
  try {
    totpResult = verifyTotpCodeWithCounter(
      plainTotpSecret,
      rawTotpCode,
      user.lastTotpCounter ?? null
    );
  } catch (totpError: unknown) {
    console.error("[Login2FA API] Segredo TOTP armazenado inválido:", totpError);
    response.status(500).json({
      success: false,
      message: "Erro interno ao validar código de autenticação.",
    });
    return;
  }

  if (!totpResult.valid || totpResult.matchedCounter === null) {
    response.status(401).json({
      success: false,
      message: "Código de autenticação incorreto, expirado ou já utilizado.",
    });
    return;
  }

  const matchedCounter = totpResult.matchedCounter;
  if (typeof prisma.user.updateMany === "function") {
    const atomicUpdate = await prisma.user.updateMany({
      where: {
        id: user.id,
        OR: [{ lastTotpCounter: null }, { lastTotpCounter: { lt: matchedCounter } }],
      },
      data: {
        lastTotpCounter: matchedCounter,
      },
    });

    if (atomicUpdate.count === 0) {
      response.status(401).json({
        success: false,
        message: "Código de autenticação já utilizado (replay bloqueado).",
      });
      return;
    }
  } else if (typeof prisma.user.update === "function") {
    await prisma.user.update({
      where: { id: user.id },
      data: { lastTotpCounter: matchedCounter },
    });
  }

  const validityDays = rememberMe ? DEFAULT_SESSION_VALIDITY_DAYS : 1;
  const maxAgeSeconds = rememberMe
    ? PERSISTENT_SESSION_MAX_AGE_SECONDS
    : SHORT_SESSION_MAX_AGE_SECONDS;

  const sessionJti = generateSessionId();
  const sessionExpiresAt = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000);
  const isSessionRegistered = await registerSession(prisma, {
    userId: user.id,
    jti: sessionJti,
    userAgent: extractUserAgentHeader(request),
    ip: clientIp,
    expiresAt: sessionExpiresAt,
  });

  const sessionToken = tokenService.createSessionToken(
    user.id,
    user.email,
    validityDays,
    currentDbTokenVersion,
    isSessionRegistered ? sessionJti : undefined
  );
  setSessionCookie(response, sessionToken, maxAgeSeconds);

  const mobilePair = await issueMobileSession(prisma, {
    userId: user.id,
    email: user.email,
    tokenVersion: currentDbTokenVersion,
    rememberMe,
    userAgent: extractUserAgentHeader(request),
    ip: clientIp,
  });

  response.status(200).json({
    success: true,
    message: "Autenticação em duas etapas concluída com sucesso.",
    rememberMeEffective: rememberMe,
    ...(mobilePair ? { mobileSession: serializeMobileSession(mobilePair) } : {}),
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
    },
  });
}
