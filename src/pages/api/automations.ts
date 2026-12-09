import type { NextApiRequest, NextApiResponse } from "next";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "64kb",
    },
  },
};
import { prisma } from "../../infrastructure/database/prismaClient";
import {
  enforceCsrfProtection,
  extractSessionWithMetaFromRequest,
} from "../../infrastructure/auth/sessionHelper";
import { automationsPostBodySchema } from "../../infrastructure/security/apiSchemas";
import { clearStatisticsCache } from "./statistics";
import { clearPaybackCache } from "./finance/payback";

interface AutomationsApiResponse {
  success: boolean;
  message: string;
  error?: string;
  data?: {
    turnOnThreshold: number;
    turnOffThreshold: number;
    isAutomationActive: boolean;
    hysteresisWindowMinutes: number;
    // F5A: versao otimista da linha (null = ainda nao configurado).
    updatedAt: string | null;
  } | { updatedAt: string | null };
}

export default async function handleAutomations(
  request: NextApiRequest,
  response: NextApiResponse<AutomationsApiResponse>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store");

  let sessionMeta: Awaited<ReturnType<typeof extractSessionWithMetaFromRequest>> = null;
  try {
    sessionMeta = await extractSessionWithMetaFromRequest(request);
  } catch (authError: unknown) {
    const authMessage =
      authError instanceof Error
        ? authError.message
        : "Erro interno na configuração de autenticação do servidor.";
    response.status(500).json({
      success: false,
      message: authMessage,
    });
    return;
  }

  if (!sessionMeta) {
    response.status(401).json({
      success: false,
      message: "Não autenticado. Por favor, faça login para acessar as automações.",
    });
    return;
  }

  if (request.method === "POST") {
    if (!enforceCsrfProtection(request, response)) {
      return;
    }
  }

  let extractedUserId = "";
  sessionMeta.identity.provideIdentity((userId) => {
    extractedUserId = userId;
  });

  if (request.method === "GET") {
    // F5A (C07-load/B2): falha de leitura e ERRO TIPADO explicito — nunca
    // defaults silenciosos (a tela nativa bloqueia Salvar nesse estado).
    let existing: Awaited<ReturnType<typeof prisma.userConfiguration.findUnique>>;
    try {
      existing = await prisma.userConfiguration.findUnique({
        where: { userId: extractedUserId },
      });
    } catch (loadError: unknown) {
      console.error("[Automations API] Falha ao carregar automações:", loadError);
      response.status(500).json({
        success: false,
        message: "Falha ao carregar as automações. Tente novamente.",
        error: "automations_unavailable",
      });
      return;
    }

    response.status(200).json({
      success: true,
      message: "Automations loaded successfully.",
      data: {
        turnOnThreshold: existing?.turnOnThreshold ?? 90,
        turnOffThreshold: existing?.turnOffThreshold ?? 30,
        isAutomationActive: existing?.isAutomationActive ?? true,
        hysteresisWindowMinutes: existing?.hysteresisWindowMinutes ?? 5,
        updatedAt: existing?.updatedAt ? existing.updatedAt.toISOString() : null,
      },
    });
    return;
  }

  if (request.method === "POST") {
    const parsedBody = automationsPostBodySchema.safeParse(request.body ?? {});
    if (!parsedBody.success) {
      response.status(400).json({
        success: false,
        message:
          parsedBody.error.issues[0]?.message ?? "Dados de automação inválidos.",
      });
      return;
    }

    const {
      turnOnThreshold,
      turnOffThreshold,
      isAutomationActive,
      hysteresisWindowMinutes,
      expectedUpdatedAt,
      advanced,
    } = parsedBody.data;

    if (turnOffThreshold >= turnOnThreshold) {
      response.status(400).json({
        success: false,
        message: "O limite de desligamento deve ser menor que o limite de ativação.",
      });
      return;
    }

    // F5A (C07): a secao advanced (tarifa/auto-storm/smart/ToU/histerese) entra
    // no MESMO POST que os thresholds — fim do partial save silencioso do
    // fluxo web de dois POSTs. Campos ausentes nao sao tocados.
    const definedAdvanced: Record<string, unknown> = {};
    if (advanced) {
      for (const [field, value] of Object.entries(advanced)) {
        if (value !== undefined) {
          definedAdvanced[field] = value;
        }
      }
    }
    const hasAdvanced = Object.keys(definedAdvanced).length > 0;
    const expectedDate = expectedUpdatedAt ? new Date(expectedUpdatedAt) : null;

    try {
      const isBearerTransport = sessionMeta.transport === "bearer";
      let current = await prisma.userConfiguration.findUnique({
        where: { userId: extractedUserId },
      });

      // M3D-B1 (F5G): Bearer sem versao (ausente ou null explicito) so pode
      // CRIAR a primeira configuracao; com linha existente segue 400
      // version_required (F1). Sem linha, cai no ramo create (nunca no legado).
      if (isBearerTransport && !expectedUpdatedAt && current) {
        response.status(400).json({
          success: false,
          message: "Envie expectedUpdatedAt (versão lida no GET) em escritas via app.",
          error: "version_required",
        });
        return;
      }

      if (!hasAdvanced && !expectedUpdatedAt && !isBearerTransport) {
        // Legado web (thresholds apenas, sem versao): upsert historico
        // (update nao toca hysteresis quando ausente, como antes).
        const saved = await prisma.userConfiguration.upsert({
          where: { userId: extractedUserId },
          update: {
            turnOnThreshold,
            turnOffThreshold,
            isAutomationActive,
            ...(hysteresisWindowMinutes !== undefined
              ? { hysteresisWindowMinutes }
              : {}),
          },
          create: {
            userId: extractedUserId,
            turnOnThreshold,
            turnOffThreshold,
            isAutomationActive,
            hysteresisWindowMinutes: hysteresisWindowMinutes ?? 5,
          },
        });
        // SEN-24 (F6A) + N2 (F6E): sucesso invalida statistics e payback na hora.
        clearStatisticsCache();
        clearPaybackCache();
        response.status(200).json({
          success: true,
          message: "Automations saved successfully.",
          data: {
            turnOnThreshold: saved.turnOnThreshold,
            turnOffThreshold: saved.turnOffThreshold,
            isAutomationActive: saved.isAutomationActive,
            hysteresisWindowMinutes: saved.hysteresisWindowMinutes ?? 5,
            updatedAt: saved.updatedAt?.toISOString() ?? null,
          },
        });
        return;
      }

      // M3-B1 (F5C): UMA instrucao condicional atomica — comparacao de versao e
      // escrita na mesma operacao no banco (padrao SEN-01 do settings), sem
      // janela read-check-write em READ COMMITTED. Thresholds + advanced ja
      // mesclados num unico statement; hysteresis ausente = nao toca o campo.
      const mergedData = {
        turnOnThreshold,
        turnOffThreshold,
        isAutomationActive,
        ...(hysteresisWindowMinutes !== undefined ? { hysteresisWindowMinutes } : {}),
        ...definedAdvanced,
      };

      let saved: Awaited<ReturnType<typeof prisma.userConfiguration.findUnique>> = null;
      // `current` ja foi lido acima (gate M3D-B1).

      if (!current && expectedUpdatedAt) {
        response.status(409).json({
          success: false,
          message: "Conflito de versão: a configuração ainda não existe no servidor. Recarregue e tente novamente.",
          error: "automations_conflict",
          data: { updatedAt: null },
        });
        return;
      }

      if (!current) {
        try {
          saved = await prisma.userConfiguration.create({
            data: {
              userId: extractedUserId,
              // Sem hysteresis no payload: omitir e deixar o default do schema (12).
              ...(hysteresisWindowMinutes !== undefined ? { hysteresisWindowMinutes } : {}),
              turnOnThreshold,
              turnOffThreshold,
              isAutomationActive,
              ...definedAdvanced,
            },
          });
        } catch (createError: unknown) {
          const code = (createError as { code?: unknown })?.code;
          if (code !== "P2002") {
            throw createError;
          }
          // Corrida de criacao: a linha nasceu entre a leitura e o create —
          // cai para a escrita pela linha existente uma unica vez.
          current = await prisma.userConfiguration.findUnique({
            where: { userId: extractedUserId },
          });
        }
      }

      if (!saved) {
        if (!current) {
          throw new Error("Configuração de automações não encontrada após corrida de criação.");
        }
        if (expectedDate) {
          const claim = await prisma.userConfiguration.updateMany({
            where: { id: current.id, updatedAt: expectedDate },
            data: mergedData,
          });
          if (claim.count !== 1) {
            const currentRow = await prisma.userConfiguration.findUnique({
              where: { userId: extractedUserId },
            });
            response.status(409).json({
              success: false,
              message: "Conflito de versão: as automações foram alteradas por outra sessão. Recarregue e tente novamente.",
              error: "automations_conflict",
              data: { updatedAt: currentRow?.updatedAt?.toISOString() ?? null },
            });
            return;
          }
        } else {
          await prisma.userConfiguration.update({
            where: { id: current.id },
            data: mergedData,
          });
        }
        saved = await prisma.userConfiguration.findUnique({
          where: { id: current.id },
        });
      }

      // SEN-24 (F6A) + N2 (F6E): sucesso invalida statistics e payback na hora
      // (a secao advanced escreve tarifas que entram no calculo do payback).
      clearStatisticsCache();
      clearPaybackCache();

      response.status(200).json({
        success: true,
        message: "Automations saved successfully.",
        data: {
          turnOnThreshold: saved?.turnOnThreshold ?? turnOnThreshold,
          turnOffThreshold: saved?.turnOffThreshold ?? turnOffThreshold,
          isAutomationActive: saved?.isAutomationActive ?? isAutomationActive,
          hysteresisWindowMinutes: saved?.hysteresisWindowMinutes ?? 12,
          updatedAt: saved?.updatedAt?.toISOString() ?? null,
        },
      });
      return;
    } catch (saveError: unknown) {
      console.error("[Automations API] Erro ao salvar automações:", saveError);
      response.status(500).json({
        success: false,
        message: "Erro interno ao salvar automações.",
        error: "automations_unavailable",
      });
      return;
    }
  }

  response.setHeader("Allow", ["GET", "POST"]);
  response.status(405).json({
    success: false,
    message: "Método HTTP não permitido.",
  });
}
