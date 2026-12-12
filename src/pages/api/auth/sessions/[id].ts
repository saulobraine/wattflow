import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "../../../../infrastructure/database/prismaClient";
import {
  enforceCsrfProtection,
  extractSessionWithMetaFromRequest,
} from "../../../../infrastructure/auth/sessionHelper";
import { revokeSessionById } from "../../../../infrastructure/auth/sessionRegistry";

interface RevokeResponseBody {
  success: boolean;
  message: string;
  // V9/AL-05 (F8A): codigo machine-readable do 501 unsupported.
  error?: string;
}

/**
 * DELETE /api/auth/sessions/:id — revoga uma sessão específica do próprio usuário.
 * A sessão atual (mesmo jti do cookie) não pode ser revogada por este endpoint.
 */
export default async function handleRevokeSession(
  request: NextApiRequest,
  response: NextApiResponse<RevokeResponseBody>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "DELETE") {
    response.setHeader("Allow", ["DELETE"]);
    response.status(405).json({ success: false, message: "Método HTTP não permitido." });
    return;
  }

  // B-03: extrair antes do CSRF para decidir pelo transporte já validado.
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

  if (!enforceCsrfProtection(request, response, sessionMeta.transport)) {
    return;
  }

  const rawSessionId = request.query.id;
  const sessionId = Array.isArray(rawSessionId) ? rawSessionId[0] : rawSessionId;
  if (typeof sessionId !== "string" || sessionId.trim().length === 0) {
    response.status(400).json({ success: false, message: "Identificador de sessão inválido." });
    return;
  }

  let userId = "";
  sessionMeta.identity.provideIdentity((id) => {
    userId = id;
  });

  const outcome = await revokeSessionById(prisma, userId, sessionId.trim(), sessionMeta.jti);

  if (outcome === "is_current") {
    response.status(400).json({
      success: false,
      message: "Não é possível revogar a sessão atual. Use o logout para encerrá-la.",
    });
    return;
  }

  if (outcome === "not_found") {
    response.status(404).json({
      success: false,
      message: "Sessão não encontrada ou já revogada.",
    });
    return;
  }

  if (outcome === "unsupported") {
    // V9/AL-05 (F8A): registry sem delegate de revogacao — nunca 200 sem revogar.
    response.status(501).json({
      success: false,
      error: "session_revoke_unsupported",
      message: "Revogação de sessão não suportada pelo servidor neste momento.",
    });
    return;
  }

  response.status(200).json({
    success: true,
    message: "Sessão revogada com sucesso.",
  });
}