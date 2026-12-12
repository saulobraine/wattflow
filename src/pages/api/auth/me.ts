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
  extractSessionWithMetaFromRequest,
  getAuthenticationTokenService,
  hasBearerAuthorization,
  PERSISTENT_SESSION_MAX_AGE_SECONDS,
  setSessionCookie,
  SHORT_SESSION_MAX_AGE_SECONDS,
  SLIDING_REFRESH_THRESHOLD_MS,
} from "../../../infrastructure/auth/sessionHelper";
import { extendSessionExpiresAt } from "../../../infrastructure/auth/sessionRegistry";

interface MeResponseBody {
  isAuthenticated: boolean;
  message?: string;
  user?: {
    id: string;
    email: string;
    fullName?: string | null;
  };
  authTransport?: string;
  mobileExpiresAt?: string;
}

export default async function handleMe(
  request: NextApiRequest,
  response: NextApiResponse<MeResponseBody>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store");

  let sessionMeta: Awaited<ReturnType<typeof extractSessionWithMetaFromRequest>> = null;
  try {
    sessionMeta = await extractSessionWithMetaFromRequest(request);
  } catch (authError: unknown) {
    const authMessage =
      authError instanceof Error
        ? authError.message
        : "Erro interno de configuração de autenticação.";
    response.status(500).json({
      isAuthenticated: false,
      message: authMessage,
    });
    return;
  }

  if (!sessionMeta) {
    // B-05: com Authorization presente e inválido/expirado é 401 explícito;
    // o 200-anônimo vale apenas quando nenhuma credencial foi apresentada.
    if (hasBearerAuthorization(request)) {
      response.status(401).json({
        isAuthenticated: false,
        message: "Credencial Bearer inválida ou expirada.",
      });
      return;
    }
    response.status(200).json({ isAuthenticated: false });
    return;
  }

  let extractedUserId = "";
  sessionMeta.identity.provideIdentity((userId) => {
    extractedUserId = userId;
  });

  const user = await prisma.user.findUnique({
    where: { id: extractedUserId },
    select: {
      id: true,
      email: true,
      fullName: true,
    },
  });

  if (!user) {
    response.status(200).json({ isAuthenticated: false });
    return;
  }

  const remainingMs = sessionMeta.expiresAt - Date.now();
  if (
    sessionMeta.transport === "cookie" &&
    remainingMs > SHORT_SESSION_MAX_AGE_SECONDS * 1000 &&
    remainingMs < SLIDING_REFRESH_THRESHOLD_MS
  ) {
    const refreshedToken = getAuthenticationTokenService().createSessionToken(
      user.id,
      user.email,
      DEFAULT_SESSION_VALIDITY_DAYS,
      sessionMeta.tokenVersion,
      sessionMeta.jti ?? undefined
    );
    setSessionCookie(response, refreshedToken, PERSISTENT_SESSION_MAX_AGE_SECONDS);
    const refreshedExpiresAt = new Date(
      Date.now() + DEFAULT_SESSION_VALIDITY_DAYS * 24 * 60 * 60 * 1000
    );
    await extendSessionExpiresAt(prisma, sessionMeta.jti ?? null, refreshedExpiresAt);
  }

  response.status(200).json({
    isAuthenticated: true,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
    },
    // mobileExpiresAt ecoa a expiração do token apresentado: com escopo `session`
    // via Bearer é o prazo web (30d/1d), não o do access mobile — para o access
    // mobile, o cliente deve preferir `accessExpiresAt` do par mobileSession.
    ...(sessionMeta.transport === "bearer"
      ? {
          authTransport: "bearer",
          mobileExpiresAt: new Date(sessionMeta.expiresAt).toISOString(),
        }
      : {}),
  });
}
