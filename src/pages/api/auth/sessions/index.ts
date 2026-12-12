import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "../../../../infrastructure/database/prismaClient";
import {
  enforceCsrfProtection,
  extractSessionWithMetaFromRequest,
} from "../../../../infrastructure/auth/sessionHelper";
import {
  listActiveSessions,
  revokeOtherSessions,
} from "../../../../infrastructure/auth/sessionRegistry";

interface SessionsResponseBody {
  success: boolean;
  message: string;
  // V9/AL-05 (F8A): codigo machine-readable do 501 unsupported.
  error?: string;
  data?: {
    sessions?: unknown[];
    revokedCount?: number;
  };
}

/**
 * GET    /api/auth/sessions  — lista sessões ativas (isCurrent identifica a atual)
 * DELETE /api/auth/sessions  — revoga todas as OUTRAS sessões, mantendo a atual viva
 */
export default async function handleSessions(
  request: NextApiRequest,
  response: NextApiResponse<SessionsResponseBody>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store");

  let sessionMeta: Awaited<ReturnType<typeof extractSessionWithMetaFromRequest>> = null;
  try {
    sessionMeta = await extractSessionWithMetaFromRequest(request);
  } catch (authError: unknown) {
    const message =
      authError instanceof Error ? authError.message : "Erro interno de autenticação.";
    response.status(500).json({ success: false, message });
    return;
  }

  if (!sessionMeta) {
    response.status(401).json({ success: false, message: "Não autenticado." });
    return;
  }

  let userId = "";
  sessionMeta.identity.provideIdentity((id) => {
    userId = id;
  });

  if (request.method === "GET") {
    const sessions = await listActiveSessions(prisma, userId, sessionMeta.jti);
    response.status(200).json({
      success: true,
      message: "Sessões ativas obtidas com sucesso.",
      data: { sessions },
    });
    return;
  }

  if (request.method === "DELETE") {
    if (!enforceCsrfProtection(request, response, sessionMeta.transport)) {
      return;
    }
    const revokedCount = await revokeOtherSessions(prisma, userId, sessionMeta.jti);
    if (revokedCount === null) {
      // V9/AL-05 (F8A): registry unsupported — nunca 200 fingindo revogacao.
      response.status(501).json({
        success: false,
        error: "session_revoke_unsupported",
        message: "Revogação de sessões não suportada pelo servidor neste momento.",
      });
      return;
    }
    response.status(200).json({
      success: true,
      message: "Sessões secundárias revogadas. A sessão atual permanece ativa.",
      data: { revokedCount },
    });
    return;
  }

  response.setHeader("Allow", ["GET", "DELETE"]);
  response.status(405).json({ success: false, message: "Método HTTP não permitido." });
}