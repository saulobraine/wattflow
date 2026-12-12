import { createSign } from "node:crypto";
import { prisma } from "../database/prismaClient";
import { decryptSecret } from "../security/encryptionHelper";

/**
 * FCM HTTP v1 por usuário (F9A/M7 Fase 0, plano §2.7).
 *
 * - Somente registros MobileDevice do próprio usuário (revogados fora);
 *   NÃO existe caminho broadcast/sem-usuário.
 * - Título de notificação sempre genérico ("WattFlow"): o detalhe
 *   operacional mora só em `data` (lido no app após desbloquear/abrir).
 * - Sem credencial de conta de serviço no servidor
 *   (FCM_SERVICE_ACCOUNT_JSON): resultado honesto "não configurado" —
 *   nunca sucesso fingido nem envio simulado em produção.
 */

export interface FcmUserNotificationInput {
  /** Tipo do evento (storm, battery-low, source-switch, health, info...). */
  eventType: string;
  /** Detalhe operacional — vai SOMENTE em data.detail. */
  detailMessage: string;
  /** Campos extras de data (valores sempre string). */
  data?: Record<string, string>;
}

export interface FcmMessageToSend {
  token: string;
  notification: { title: string };
  data: Record<string, string>;
  androidPriority: "HIGH";
}

export interface FcmSendOutcome {
  ok: boolean;
  errorCode?: string;
}

export interface FcmSender {
  send(message: FcmMessageToSend): Promise<FcmSendOutcome>;
}

export interface FcmSendResult {
  configured: boolean;
  sentCount: number;
  revokedCount: number;
  failedCount: number;
}

interface ServiceAccountConfig {
  clientEmail: string;
  privateKey: string;
  projectId: string;
  tokenUri: string;
}

const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";
const ACCESS_TOKEN_SKEW_MS = 60_000;
const HTTP_TIMEOUT_MS = 8000;

function parseServiceAccountEnv(): ServiceAccountConfig | null {
  const raw = process.env.FCM_SERVICE_ACCOUNT_JSON?.trim() ?? "";
  if (raw.length === 0) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clientEmail = typeof parsed.client_email === "string" ? parsed.client_email : "";
    const privateKeyRaw = typeof parsed.private_key === "string" ? parsed.private_key : "";
    const projectId = typeof parsed.project_id === "string" ? parsed.project_id : "";
    if (!clientEmail || !privateKeyRaw || !projectId) {
      return null;
    }
    return {
      clientEmail,
      privateKey: privateKeyRaw.replace(/\\n/g, "\n"),
      projectId,
      tokenUri:
        typeof parsed.token_uri === "string" && parsed.token_uri.length > 0
          ? parsed.token_uri
          : DEFAULT_TOKEN_URI,
    };
  } catch {
    return null;
  }
}

function base64UrlEncode(input: string | Buffer): string {
  const buffer = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buffer.toString("base64url");
}

/** Sender real FCM HTTP v1 (OAuth2 via JWT de conta de serviço, node:crypto). */
class FcmHttpV1Sender implements FcmSender {
  private cachedAccessToken: { value: string; expiresAtMs: number } | null = null;

  public constructor(private readonly account: ServiceAccountConfig) {}

  private async getAccessToken(): Promise<string> {
    const now = Date.now();
    if (this.cachedAccessToken && this.cachedAccessToken.expiresAtMs - now > ACCESS_TOKEN_SKEW_MS) {
      return this.cachedAccessToken.value;
    }

    const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const payload = base64UrlEncode(
      JSON.stringify({
        iss: this.account.clientEmail,
        scope: FCM_SCOPE,
        aud: this.account.tokenUri,
        iat: Math.floor(now / 1000),
        exp: Math.floor(now / 1000) + 3600,
      })
    );
    const signer = createSign("RSA-SHA256");
    signer.update(`${header}.${payload}`);
    const signature = base64UrlEncode(signer.sign(this.account.privateKey));
    const assertion = `${header}.${payload}.${signature}`;

    const tokenResponse = await fetch(this.account.tokenUri, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    if (!tokenResponse.ok) {
      throw new Error(`FCM token exchange falhou com HTTP ${tokenResponse.status}.`);
    }
    const tokenBody = (await tokenResponse.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (typeof tokenBody.access_token !== "string" || tokenBody.access_token.length === 0) {
      throw new Error("FCM token exchange nao retornou access_token.");
    }
    const expiresInMs = (tokenBody.expires_in ?? 3600) * 1000;
    this.cachedAccessToken = {
      value: tokenBody.access_token,
      expiresAtMs: now + expiresInMs,
    };
    return tokenBody.access_token;
  }

  public async send(message: FcmMessageToSend): Promise<FcmSendOutcome> {
    try {
      const accessToken = await this.getAccessToken();
      const response = await fetch(
        `https://fcm.googleapis.com/v1/projects/${this.account.projectId}/messages:send`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token: message.token,
              notification: message.notification,
              data: message.data,
              android: { priority: message.androidPriority },
            },
          }),
          signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
        }
      );
      if (response.ok) {
        return { ok: true };
      }
      const errorBody = (await response.json().catch(() => null)) as {
        error?: { status?: string; details?: Array<{ errorCode?: string }> };
      } | null;
      const errorCode =
        errorBody?.error?.details?.find((detail) => typeof detail.errorCode === "string")
          ?.errorCode ??
        errorBody?.error?.status ??
        `http_${response.status}`;
      return { ok: false, errorCode };
    } catch (sendError: unknown) {
      console.error(
        "[FCM] Falha de rede no envio HTTP v1:",
        sendError instanceof Error ? sendError.message : "erro desconhecido"
      );
      return { ok: false, errorCode: "network_error" };
    }
  }
}

export class FcmPushService {
  private static instance: FcmPushService | null = null;
  private senderOverride: FcmSender | null = null;
  private realSender: FcmHttpV1Sender | null = null;

  public static getInstance(): FcmPushService {
    if (!FcmPushService.instance) {
      FcmPushService.instance = new FcmPushService();
    }
    return FcmPushService.instance;
  }

  /** Apenas para testes: injeta sender fake (null restaura o comportamento real). */
  public setSenderForTests(sender: FcmSender | null): void {
    this.senderOverride = sender;
  }

  private resolveSender(): FcmSender | null {
    if (this.senderOverride) {
      return this.senderOverride;
    }
    const account = parseServiceAccountEnv();
    if (!account) {
      return null;
    }
    this.realSender ??= new FcmHttpV1Sender(account);
    return this.realSender;
  }

  public isConfigured(): boolean {
    return this.resolveSender() !== null;
  }

  public async sendToUser(
    userId: string,
    input: FcmUserNotificationInput
  ): Promise<FcmSendResult> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      throw new Error("[FCM] userId é obrigatório para envio por usuário.");
    }

    const sender = this.resolveSender();
    if (!sender) {
      return { configured: false, sentCount: 0, revokedCount: 0, failedCount: 0 };
    }

    const devices = await prisma.mobileDevice.findMany({
      where: { userId: normalizedUserId, revokedAt: null },
    });

    let sentCount = 0;
    let revokedCount = 0;
    let failedCount = 0;

    for (const device of devices) {
      let rawToken: string;
      try {
        rawToken = decryptSecret(device.tokenEncrypted);
      } catch {
        failedCount++;
        continue;
      }

      const message: FcmMessageToSend = {
        token: rawToken,
        notification: { title: "WattFlow" },
        data: {
          ...(input.data ?? {}),
          // P3b (F9B): chaves de contrato por último — extras do chamador
          // nunca sobrescrevem eventType/detail/deepLink.
          eventType: input.eventType,
          detail: input.detailMessage,
          deepLink: `wattflow://${input.eventType}`,
        },
        androidPriority: "HIGH",
      };

      const outcome = await sender.send(message);
      if (outcome.ok) {
        sentCount++;
        continue;
      }
      if (outcome.errorCode === "UNREGISTERED") {
        await prisma.mobileDevice.update({
          where: { id: device.id },
          data: { revokedAt: new Date() },
        });
        revokedCount++;
        continue;
      }
      failedCount++;
    }

    return { configured: true, sentCount, revokedCount, failedCount };
  }
}
