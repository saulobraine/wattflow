import type { NextApiRequest, NextApiResponse } from "next";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "64kb",
    },
  },
};
import { prisma } from "../../../infrastructure/database/prismaClient";
import { getAuthenticationTokenService } from "../../../infrastructure/auth/sessionHelper";
import {
  checkRateLimit,
  extractClientIp,
  sendRateLimitExceeded,
} from "../../../infrastructure/security/rateLimiter";
import {
  consumePredecessorGrace,
  findMobileFamilyByHash,
  findMobileFamilyById,
  hashMobileRefreshToken,
  revokeMobileFamily,
  rotateMobileFamily,
  serializeMobileSession,
  type MobileFamilyRow,
  type MobileSessionResponse,
} from "../../../infrastructure/auth/mobileSessionHelper";

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const MAX_REFRESH_PER_IP = 120;
const MAX_REFRESH_PER_FAMILY = 30;

interface RefreshResponseBody {
  success: boolean;
  message: string;
  error?: string;
  mobileSession?: MobileSessionResponse;
}

function invalidRefresh(response: NextApiResponse<RefreshResponseBody>): void {
  response.status(401).json({
    success: false,
    message: "Refresh token inválido ou expirado. Realize o login novamente.",
    error: "invalid_refresh_token",
  });
}

export default async function handleRefresh(
  request: NextApiRequest,
  response: NextApiResponse<RefreshResponseBody>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "POST") {
    response.setHeader("Allow", ["POST"]);
    response.status(405).json({ success: false, message: "Método não permitido. Utilize POST." });
    return;
  }

  let tokenService: ReturnType<typeof getAuthenticationTokenService>;
  try {
    tokenService = getAuthenticationTokenService();
  } catch (authConfigError: unknown) {
    response.status(500).json({
      success: false,
      message:
        authConfigError instanceof Error
          ? authConfigError.message
          : "Erro interno de configuração de autenticação.",
    });
    return;
  }

  const rawRefreshToken =
    request.body && typeof request.body === "object"
      ? (request.body as { refreshToken?: unknown }).refreshToken
      : undefined;
  if (typeof rawRefreshToken !== "string" || rawRefreshToken.length === 0 || rawRefreshToken.length > 4096) {
    invalidRefresh(response);
    return;
  }

  const clientIp = extractClientIp(request);
  const ipLimit = checkRateLimit(`refresh:ip:${clientIp}`, MAX_REFRESH_PER_IP, FIFTEEN_MINUTES_MS);
  if (!ipLimit.allowed) {
    sendRateLimitExceeded(
      response,
      ipLimit.retryAfterSeconds,
      "Muitas tentativas de renovação a partir deste IP. Aguarde antes de tentar novamente."
    );
    return;
  }

  try {
    const inspected = tokenService.inspectMobileRefreshToken(rawRefreshToken);
    if (!inspected) {
      invalidRefresh(response);
      return;
    }

    let userId = "";
    let tokenVersionFromToken = 0;
    inspected.identity.provideIdentity((id, _email, version) => {
      userId = id;
      tokenVersionFromToken = version;
    });

    const presentedHash = hashMobileRefreshToken(rawRefreshToken);
    let family: MobileFamilyRow | null = await findMobileFamilyByHash(prisma, presentedHash);
    if (!family) {
      invalidRefresh(response);
      return;
    }
    if (family.revokedAt !== null || family.expiresAt.getTime() <= Date.now()) {
      invalidRefresh(response);
      return;
    }

    // R1-01: a linha Session da família manda — revogada/ausente/expirada (ex.: revogação
    // pela lista de sessões) mata o refresh antes de rotacionar ou consumir a graça.
    const isFamilySessionAlive = async (): Promise<boolean> => {
      const familySession = await prisma.session.findUnique({
        where: { jti: family!.sessionJti },
        select: { revokedAt: true, expiresAt: true },
      });
      return (
        familySession !== null &&
        familySession.revokedAt === null &&
        familySession.expiresAt.getTime() > Date.now()
      );
    };
    if (!(await isFamilySessionAlive())) {
      invalidRefresh(response);
      return;
    }

    const familyLimit = checkRateLimit(
      `refresh:family:${family.id}`,
      MAX_REFRESH_PER_FAMILY,
      FIFTEEN_MINUTES_MS
    );
    if (!familyLimit.allowed) {
      sendRateLimitExceeded(
        response,
        familyLimit.retryAfterSeconds,
        "Muitas tentativas de renovação desta sessão. Aguarde antes de tentar novamente."
      );
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: family.userId },
      select: { id: true, email: true, tokenVersion: true },
    });
    const currentTokenVersion = user?.tokenVersion ?? 0;
    if (!user || user.id !== userId || currentTokenVersion !== tokenVersionFromToken) {
      invalidRefresh(response);
      return;
    }
    const rotateUser = { id: user.id, email: user.email, tokenVersion: currentTokenVersion };

    if (presentedHash === family.currentRefreshHash) {
      const rotated = await rotateMobileFamily(prisma, family, presentedHash, rotateUser);
      if (rotated) {
        response.status(200).json({
          success: true,
          message: "Sessão mobile renovada com sucesso.",
          mobileSession: serializeMobileSession(rotated),
        });
        return;
      }
      // Perdedor da corrida: relê a família e cai no caminho do predecessor abaixo.
      family = await findMobileFamilyById(prisma, family.id);
      if (!family || family.revokedAt !== null || !(await isFamilySessionAlive())) {
        invalidRefresh(response);
        return;
      }
    }

    const withinGrace =
      family.predecessorRefreshHash === presentedHash &&
      family.predecessorGraceUntil !== null &&
      family.predecessorGraceUntil.getTime() > Date.now() &&
      family.predecessorUsedAt === null;
    if (withinGrace) {
      const pair = await consumePredecessorGrace(prisma, family, presentedHash, rotateUser);
      if (pair) {
        response.status(200).json({
          success: true,
          message: "Sessão mobile renovada com sucesso.",
          mobileSession: serializeMobileSession(pair),
        });
        return;
      }
      // Graça reivindicada por outro retry concorrente: cai no reuse abaixo.
    }

    // Reuse detection: ancestral consumido, predecessor já usado ou fora da janela.
    await revokeMobileFamily(prisma, family).catch((revokeError: unknown) => {
      console.error("[Refresh API] Falha ao revogar família após reuse:", {
        code: (revokeError as { code?: unknown })?.code ?? "unknown",
      });
    });
    response.status(401).json({
      success: false,
      message: "Refresh token reutilizado. A sessão foi revogada; realize o login novamente.",
      error: "refresh_token_reused",
    });
  } catch (refreshError: unknown) {
    console.error("[Refresh API] Erro interno ao renovar sessão mobile:", refreshError);
    response.status(500).json({
      success: false,
      message: "Erro interno ao renovar a sessão.",
    });
  }
}
