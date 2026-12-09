import type { NextApiRequest, NextApiResponse } from "next";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "64kb",
    },
  },
};
import { prisma } from "../../../infrastructure/database/prismaClient";
import {
  enforceCsrfProtection,
  extractSessionWithMetaFromRequest,
} from "../../../infrastructure/auth/sessionHelper";
import {
  findMobileFamilyBySessionJti,
  revokeMobileFamily,
  revokeSessionRow,
} from "../../../infrastructure/auth/mobileSessionHelper";

interface LogoutDeviceResponseBody {
  success: boolean;
  message: string;
  scope?: string;
  error?: string;
}

/**
 * POST /api/auth/logout-device — revoga somente a sessão/família atual (plano §2.3/B3).
 * Aceita Bearer validado (sem Origin) ou cookie com CSRF. Nunca sucesso fingido:
 * falha de revogação no banco propaga 500; legado sem jti recebe 501 explícito.
 */
export default async function handleLogoutDevice(
  request: NextApiRequest,
  response: NextApiResponse<LogoutDeviceResponseBody>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "POST") {
    response.setHeader("Allow", ["POST"]);
    response.status(405).json({ success: false, message: "Método não permitido. Utilize POST." });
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

  if (sessionMeta.jti === null) {
    response.status(501).json({
      success: false,
      message: "Sessão legada sem identificador não pode ser revogada por dispositivo.",
      error: "legacy_session_without_jti",
    });
    return;
  }

  try {
    if (sessionMeta.transport === "bearer") {
      const family = await findMobileFamilyBySessionJti(prisma, sessionMeta.jti);
      if (family) {
        await revokeMobileFamily(prisma, family);
      } else {
        await revokeSessionRow(prisma, sessionMeta.jti);
      }
    } else {
      await revokeSessionRow(prisma, sessionMeta.jti);
    }
  } catch (revokeError: unknown) {
    console.error("[LogoutDevice API] Falha ao revogar sessão atual:", revokeError);
    response.status(500).json({
      success: false,
      message: "Falha ao revogar a sessão neste dispositivo.",
    });
    return;
  }

  response.status(200).json({
    success: true,
    scope: "current_session",
    message: "Sessão encerrada neste dispositivo.",
  });
}
