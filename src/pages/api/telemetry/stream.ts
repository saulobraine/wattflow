import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "../../../infrastructure/database/prismaClient";
import { extractSessionWithMetaFromRequest } from "../../../infrastructure/auth/sessionHelper";
import { EcoFlowMqttStreamService } from "../../../infrastructure/services/EcoFlowMqttStreamService";
import {
  buildKioskTelemetryExtras,
  type KioskTelemetryExtras,
} from "../../../lib/kioskTelemetry";

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handleTelemetryStream(
  request: NextApiRequest,
  response: NextApiResponse
): Promise<void> {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    response.status(405).json({
      success: false,
      message: "Método HTTP não permitido. O stream SSE aceita apenas GET.",
    });
    return;
  }

  let sessionMeta: Awaited<ReturnType<typeof extractSessionWithMetaFromRequest>> = null;
  try {
    sessionMeta = await extractSessionWithMetaFromRequest(request);
  } catch (authError: unknown) {
    const authMessage =
      authError instanceof Error
        ? authError.message
        : "Erro interno de autenticação.";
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

  let extractedUserId = "";
  sessionMeta.identity.provideIdentity((userId) => {
    extractedUserId = userId;
  });

  // SEN-12/R3: parametros da revalidacao periodica (<=15s) durante a conexao.
  const initialTokenVersion = sessionMeta.tokenVersion;
  const sessionJti = sessionMeta.jti;
  const sessionTransport = sessionMeta.transport;
  const sessionExpiresAt = sessionMeta.expiresAt;

  if (!extractedUserId) {
    response.status(401).json({
      success: false,
      message: "Identificador de usuário inválido.",
    });
    return;
  }

  // Headers mandatórios para SSE (incluindo X-Accel-Buffering: no para Nginx)
  response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  response.setHeader("Cache-Control", "no-cache, no-transform");
  response.setHeader("Connection", "keep-alive");
  response.setHeader("X-Accel-Buffering", "no");

  if (typeof response.flushHeaders === "function") {
    response.flushHeaders();
  }

  const streamService = EcoFlowMqttStreamService.getInstance();

  // Auto-inicia o stream MQTT caso não esteja conectado para este usuário
  if (!streamService.isStreamConnected(extractedUserId)) {
    streamService.startForUser(prisma, extractedUserId).catch((err) => {
      console.warn("[SSE Stream] Falha ao auto-iniciar stream MQTT:", err);
    });
  }

  // 1. Envio imediato da telemetria atual (snapshot de handshake) + contrato de Kiosk
  const initialSnapshot = streamService.getLatestTelemetry(extractedUserId);
  let kioskExtras: KioskTelemetryExtras = await buildKioskTelemetryExtras(
    prisma,
    extractedUserId,
    initialSnapshot
  );
  let extrasRefreshedAt = Date.now();
  const initialPayload = initialSnapshot
    ? { ...initialSnapshot, ...kioskExtras }
    : null;
  response.write(`event: telemetry\ndata: ${JSON.stringify(initialPayload)}\n\n`);

  let isCleanedUp = false;

  // 2. Subscrição de eventos em tempo real
  const unsubscribe = streamService.subscribeTelemetry(
    extractedUserId,
    (liveSnapshot) => {
      if (isCleanedUp) return;
      try {
        const isExtrasStale = Date.now() - extrasRefreshedAt >= 60000;
        if (isExtrasStale) {
          extrasRefreshedAt = Date.now();
          buildKioskTelemetryExtras(prisma, extractedUserId, liveSnapshot)
            .then((refreshedExtras) => {
              kioskExtras = refreshedExtras;
            })
            .catch(() => undefined);
        }
        response.write(
          `event: telemetry\ndata: ${JSON.stringify({ ...liveSnapshot, ...kioskExtras })}\n\n`
        );
      } catch (writeError) {
        console.warn("[SSE Stream] Falha ao despachar snapshot SSE:", writeError);
      }
    }
  );

  // 3. Heartbeat periódico a cada 15 segundos para manter a conexão ativa em proxies e NAT.
  // SEN-12/R3: a cada heartbeat a sessao e REVALIDADA (extracao completa: tokenVersion,
  // linha da sessao revogada/expirada) e, no transporte Bearer, a familia mobile e
  // conferida (logout-device a revoga sem tocar a linha da sessao). Revogada ou com o
  // access expirado => encerra e limpa (sem vazar listener/timer). Erro transiente de
  // banco apenas adia a decisao para o proximo tick (registrado, stream nao cai).
  const HEARTBEAT_INTERVAL_MS = 15000;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  const cleanup = () => {
    if (isCleanedUp) {
      return;
    }
    isCleanedUp = true;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    unsubscribe();
  };

  const isSessionStillValid = async (): Promise<boolean> => {
    // ExtractedSessionMeta.expiresAt e epoch ms (numero), nao Date.
    if (typeof sessionExpiresAt === "number" && Date.now() >= sessionExpiresAt) {
      return false;
    }
    const currentMeta = await extractSessionWithMetaFromRequest(request, prisma);
    if (!currentMeta || currentMeta.tokenVersion !== initialTokenVersion) {
      return false;
    }
    if (sessionTransport === "bearer" && sessionJti) {
      const familyDelegate = (
        prisma as unknown as {
          mobileSessionFamily?: {
            findFirst?: (args: unknown) => Promise<{ revokedAt: Date | null } | null>;
          };
        }
      ).mobileSessionFamily;
      if (typeof familyDelegate?.findFirst === "function") {
        const family = await familyDelegate.findFirst({
          where: { sessionJti },
          select: { revokedAt: true },
        });
        if (family && family.revokedAt !== null) {
          return false;
        }
      }
    }
    return true;
  };

  heartbeatTimer = setInterval(() => {
    void (async () => {
      if (isCleanedUp) return;
      let stillValid: boolean;
      try {
        stillValid = await isSessionStillValid();
      } catch (revalidationError) {
        console.warn("[SSE Stream] Falha transiente ao revalidar a sessao:", revalidationError);
        stillValid = true;
      }
      if (isCleanedUp) return;
      if (!stillValid) {
        cleanup();
        try {
          if (typeof response.end === "function") {
            response.end();
          }
        } catch (endError) {
          console.warn("[SSE Stream] Falha ao encerrar stream revogado:", endError);
        }
        return;
      }
      try {
        response.write(": keep-alive\n\n");
      } catch (heartbeatError) {
        console.warn("[SSE Stream] Falha no heartbeat:", heartbeatError);
      }
    })();
  }, HEARTBEAT_INTERVAL_MS);

  request.on("close", cleanup);
  request.on("finish", cleanup);
  response.on("close", cleanup);
  response.on("finish", cleanup);
}
