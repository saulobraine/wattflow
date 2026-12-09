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
  clearSessionCookie,
  enforceCsrfProtection,
  extractSessionWithMetaFromRequest,
} from "../../../infrastructure/auth/sessionHelper";

export default async function handleLogout(
  request: NextApiRequest,
  response: NextApiResponse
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

  // B-03: extrair antes do CSRF para decidir pelo transporte já validado.
  let sessionMeta: Awaited<ReturnType<typeof extractSessionWithMetaFromRequest>> = null;
  try {
    sessionMeta = await extractSessionWithMetaFromRequest(request);
  } catch {
    sessionMeta = null;
  }

  if (!enforceCsrfProtection(request, response, sessionMeta?.transport)) {
    return;
  }

  if (sessionMeta) {
    let extractedUserId = "";
    sessionMeta.identity.provideIdentity((userId) => {
      extractedUserId = userId;
    });

    if (extractedUserId) {
      try {
        await prisma.user.update({
          where: { id: extractedUserId },
          data: {
            tokenVersion: { increment: 1 },
          },
        });
      } catch {
        // Mesmo que o token já esteja expirado ou inválido, limpa o cookie no navegador
      }
    }
  }

  clearSessionCookie(response);
  response.status(200).json({ success: true, message: "Sessão encerrada com sucesso." });
}
