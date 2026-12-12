import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";
import { UserSessionToken } from "../../domain/values/UserSessionToken";
import { SESSION_COOKIE_NAME } from "../../infrastructure/auth/sessionHelper";
import { resetRateLimiterState } from "../../infrastructure/security/rateLimiter";

/**
 * F7A (pre-condicao M5): contrato REAL de POST /api/test-notification.
 * sessionHelper real (cookie + Bearer mobile + CSRF por transporte);
 * apenas prisma, dispatcher e descriptografia sao mockados na borda.
 */

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";

const USER_A = { id: "usr-ct-a", email: "a@wattflow.local", tokenVersion: 3 };
const USER_B = { id: "usr-ct-b", email: "b@wattflow.local", tokenVersion: 1 };
const FAMILY_JTI = "family-jti-ct-a";
const WEB_JTI_B = "web-jti-ct-b";

const {
  mockFindUniqueConfig,
  mockDispatchTelegram,
  mockDispatchWhatsApp,
  mockDispatchWebPush,
  mockDecrypt,
  mockPrisma,
} = vi.hoisted(() => {
  const users = new Map([
    ["usr-ct-a", { id: "usr-ct-a", email: "a@wattflow.local", tokenVersion: 3 }],
    ["usr-ct-b", { id: "usr-ct-b", email: "b@wattflow.local", tokenVersion: 1 }],
  ]);
  const activeSession = (jti: string) => ({
    jti,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 30 * 24 * 3600_000),
    lastSeenAt: new Date(Date.now() - 120_000),
  });
  const sessions = new Map([
    ["family-jti-ct-a", activeSession("family-jti-ct-a")],
    ["web-jti-ct-b", activeSession("web-jti-ct-b")],
  ]);
  const findUniqueConfig = vi.fn();
  return {
    mockFindUniqueConfig: findUniqueConfig,
    mockDispatchTelegram: vi.fn(),
    mockDispatchWhatsApp: vi.fn(),
    mockDispatchWebPush: vi.fn(),
    mockDecrypt: vi.fn(),
    mockPrisma: {
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null),
      },
      session: {
        findUnique: vi.fn(async ({ where }: { where: { jti: string } }) => sessions.get(where.jti) ?? null),
        update: vi.fn(async () => ({})),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
      userConfiguration: {
        findUnique: findUniqueConfig,
      },
    },
  };
});

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: mockPrisma,
}));

vi.mock("../../infrastructure/notifications/NotificationDispatcher", () => ({
  NotificationDispatcher: vi.fn(function () {
    return {
      dispatchTelegramOnly: mockDispatchTelegram,
      dispatchWhatsAppOnly: mockDispatchWhatsApp,
      dispatchWebPushOnly: mockDispatchWebPush,
    };
  }),
}));

vi.mock("../../infrastructure/security/secretMigrationHelper", () => ({
  decryptAndMigrateConfigurationSecrets: mockDecrypt,
}));

import handleTestNotification from "../../pages/api/test-notification";

const service = new AuthenticationTokenService(VALID_AUTH_SECRET);
let ipCounter = 0;

function rawOf(token: UserSessionToken): string {
  let raw = "";
  token.transferToken((t) => {
    raw = t;
  });
  return raw;
}

function webCookieHeader(user: typeof USER_A | typeof USER_B, jti: string): string {
  const token = rawOf(service.createSessionToken(user.id, user.email, 7, user.tokenVersion, jti));
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`;
}

function mobileBearerHeader(): string {
  return `Bearer ${service.createMobileAccessToken({
    userId: USER_A.id,
    email: USER_A.email,
    tokenVersion: USER_A.tokenVersion,
    familyJti: FAMILY_JTI,
  })}`;
}

function createMockReqRes(options: {
  method?: string;
  body?: Record<string, unknown>;
  headers?: Record<string, string>;
} = {}) {
  const req = {
    method: options.method ?? "POST",
    body: options.body ?? {},
    headers: {
      host: "localhost:3000",
      "x-forwarded-for": `198.51.100.${++ipCounter}`,
      ...(options.headers ?? {}),
    },
  } as unknown as NextApiRequest;

  let statusCode = 200;
  let responseData: unknown = null;
  const headers: Record<string, string | string[]> = {};

  const res = {
    setHeader: vi.fn((key: string, value: string | string[]) => {
      headers[key] = value;
    }),
    status: vi.fn((code: number) => {
      statusCode = code;
      return res;
    }),
    json: vi.fn((data: unknown) => {
      responseData = data;
      return res;
    }),
    getHeader: vi.fn((key: string) => headers[key]),
    get statusCode() {
      return statusCode;
    },
    get responseData() {
      return responseData;
    },
  } as unknown as NextApiResponse & { responseData: unknown; statusCode: number };

  return { req, res };
}

function savedConfigOfA() {
  return {
    id: "cfg-ct-a",
    userId: USER_A.id,
    ecoflowAccessKey: "ak-ct-a",
    ecoflowAccessSecret: "enc:v1:fake",
    ecoflowEndpointRegion: "https://api.ecoflow.com",
    telegramBotToken: "enc:v1:fake-telegram",
    telegramChatId: "chat-salvo-a",
    whatsappPhoneNumber: "+5511000000000",
    whatsappApiKey: "enc:v1:fake-whats",
  };
}

describe("CT POST /api/test-notification (contrato real, pre-condicao M5)", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;
  const originalEncryptionKey = process.env.ENCRYPTION_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimiterState();
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
    mockFindUniqueConfig.mockResolvedValue(null);
    mockDecrypt.mockResolvedValue({
      ecoflowAccessSecret: "",
      telegramBotToken: "",
      whatsappApiKey: "",
    });
    mockDispatchTelegram.mockResolvedValue({ isSuccess: true, errorMessage: undefined });
    mockDispatchWhatsApp.mockResolvedValue({ isSuccess: true, errorMessage: undefined });
    mockDispatchWebPush.mockResolvedValue({ isSuccess: true, errorMessage: undefined });
  });

  afterEach(() => {
    if (originalAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = originalAuthSecret;
    if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalEncryptionKey;
  });

  it("rejeita GET com 405 e Allow POST antes de autenticar", async () => {
    const { req, res } = createMockReqRes({ method: "GET" });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(405);
    expect(res.getHeader("Allow")).toEqual(["POST"]);
    expect(res.responseData).toEqual({
      success: false,
      message: "Método HTTP não permitido. Utilize POST.",
      channel: "TELEGRAM",
    });
    expect(mockDispatchTelegram).not.toHaveBeenCalled();
  });

  it("sem credencial retorna 401 tipado e nao despacha", async () => {
    const { req, res } = createMockReqRes({
      body: { channel: "TELEGRAM", telegramBotToken: "tok", telegramChatId: "chat" },
    });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(401);
    expect(res.responseData).toMatchObject({
      success: false,
      channel: "TELEGRAM",
    });
    expect((res.responseData as { message: string }).message).toContain("Não autenticado");
    expect(mockDispatchTelegram).not.toHaveBeenCalled();
  });

  it("cookie valido com Origin do host despacha Telegram com token/chat do body", async () => {
    const { req, res } = createMockReqRes({
      headers: {
        cookie: webCookieHeader(USER_A, FAMILY_JTI),
        origin: "http://localhost:3000",
      },
      body: { channel: "TELEGRAM", telegramBotToken: "body-telegram-token", telegramChatId: "chat-body" },
    });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockDispatchTelegram).toHaveBeenCalledTimes(1);
    expect(mockDispatchTelegram.mock.calls[0][1]).toBe("body-telegram-token");
    expect(mockDispatchTelegram.mock.calls[0][2]).toBe("chat-body");
    expect((res.responseData as { success: boolean }).success).toBe(true);
    expect(JSON.stringify(res.responseData)).not.toContain("body-telegram-token");
    expect(JSON.stringify(res.responseData)).not.toContain("chat-body");
  });

  it("Bearer mobile valido dispensa Origin (transporte bearer) e despacha", async () => {
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { channel: "TELEGRAM", telegramBotToken: "body-telegram-token", telegramChatId: "chat-body" },
    });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockDispatchTelegram).toHaveBeenCalledTimes(1);
    expect((res.responseData as { success: boolean }).success).toBe(true);
  });

  it("cookie valido sem Origin e bloqueado por CSRF com 403 tipado", async () => {
    const { req, res } = createMockReqRes({
      headers: { cookie: webCookieHeader(USER_A, FAMILY_JTI) },
      body: { channel: "TELEGRAM", telegramBotToken: "body-telegram-token", telegramChatId: "chat-body" },
    });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(403);
    expect(res.responseData).toEqual({
      success: false,
      message: "Requisição bloqueada por proteção CSRF (Origin/Host inválido ou ausente).",
    });
    expect(mockDispatchTelegram).not.toHaveBeenCalled();
  });

  it("Bearer invalido com cookie valido retorna 401 sem fallback e nao despacha", async () => {
    const { req, res } = createMockReqRes({
      headers: {
        authorization: "Bearer token-lixo-invalido",
        cookie: webCookieHeader(USER_A, FAMILY_JTI),
        origin: "http://localhost:3000",
      },
      body: { channel: "TELEGRAM", telegramBotToken: "body-telegram-token", telegramChatId: "chat-body" },
    });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(401);
    expect(mockDispatchTelegram).not.toHaveBeenCalled();
  });

  it("canal invalido retorna 400 da primeira issue do schema, sem despachar", async () => {
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { channel: "EMAIL" },
    });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(400);
    expect((res.responseData as { message: string }).message).toContain("Canal de notificação inválido");
    expect((res.responseData as { channel: string }).channel).toBe("TELEGRAM");
    expect(mockDispatchTelegram).not.toHaveBeenCalled();
  });

  it("token acima de 256 caracteres retorna 400 do schema, sem despachar", async () => {
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { channel: "TELEGRAM", telegramBotToken: "t".repeat(257), telegramChatId: "chat" },
    });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(400);
    expect((res.responseData as { message: string }).message).toContain("excede 256");
    expect(mockDispatchTelegram).not.toHaveBeenCalled();
  });

  it("TELEGRAM sem token nem chat (sem config salva) retorna 400 pedido de preenchimento", async () => {
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { channel: "TELEGRAM" },
    });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(400);
    expect((res.responseData as { message: string }).message).toContain("Preencha o Bot Token e o Chat ID");
    expect(mockDispatchTelegram).not.toHaveBeenCalled();
  });

  it("token mascarado usa o segredo armazenado (descriptografado) e le a config so do usuario da sessao", async () => {
    mockFindUniqueConfig.mockResolvedValue(savedConfigOfA());
    mockDecrypt.mockResolvedValue({
      ecoflowAccessSecret: "",
      telegramBotToken: "stored-telegram-token",
      whatsappApiKey: "",
    });
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { channel: "TELEGRAM", telegramBotToken: "••••••••abcd", telegramChatId: "chat-body" },
    });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockFindUniqueConfig).toHaveBeenCalledWith({ where: { userId: USER_A.id } });
    expect(mockDispatchTelegram).toHaveBeenCalledTimes(1);
    expect(mockDispatchTelegram.mock.calls[0][1]).toBe("stored-telegram-token");
    expect(mockDispatchTelegram.mock.calls[0][2]).toBe("chat-body");
    expect(JSON.stringify(res.responseData)).not.toContain("stored-telegram-token");
  });

  it("falha de entrega do Telegram retorna HTTP 200 com success=false e errorDetails", async () => {
    mockDispatchTelegram.mockResolvedValue({ isSuccess: false, errorMessage: "Telegram recusou (401)" });
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { channel: "TELEGRAM", telegramBotToken: "body-telegram-token", telegramChatId: "chat-body" },
    });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.responseData).toMatchObject({ success: false, channel: "TELEGRAM" });
    expect((res.responseData as { errorDetails?: string }).errorDetails).toBe("Telegram recusou (401)");
    expect((res.responseData as { message: string }).message).toContain("Falha ao enviar mensagem no Telegram");
  });

  it("WEB_PUSH despacha com o userId exato da sessao Bearer (escopo por usuario)", async () => {
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { channel: "WEB_PUSH" },
    });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockDispatchWebPush).toHaveBeenCalledTimes(1);
    expect(mockDispatchWebPush.mock.calls[0][1]).toEqual({ userId: USER_A.id });
    expect((res.responseData as { channel: string }).channel).toBe("WEB_PUSH");
  });

  it("WHATSAPP com chave mascarada usa a chave armazenada descriptografada", async () => {
    mockFindUniqueConfig.mockResolvedValue(savedConfigOfA());
    mockDecrypt.mockResolvedValue({
      ecoflowAccessSecret: "",
      telegramBotToken: "",
      whatsappApiKey: "stored-whatsapp-key",
    });
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { channel: "WHATSAPP", whatsappPhoneNumber: "+5511999998888", whatsappApiKey: "••••••••" },
    });

    await handleTestNotification(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockDispatchWhatsApp).toHaveBeenCalledTimes(1);
    expect(mockDispatchWhatsApp.mock.calls[0][1]).toBe("+5511999998888");
    expect(mockDispatchWhatsApp.mock.calls[0][2]).toBe("stored-whatsapp-key");
    expect(JSON.stringify(res.responseData)).not.toContain("stored-whatsapp-key");
  });

  it("rate limit por usuario: a 6a chamada no minuto retorna 429 sem despachar de novo", async () => {
    for (let i = 0; i < 5; i++) {
      const attempt = createMockReqRes({
        headers: { authorization: mobileBearerHeader() },
        body: { channel: "TELEGRAM", telegramBotToken: "tok", telegramChatId: "chat" },
      });
      await handleTestNotification(attempt.req, attempt.res);
      expect(attempt.res.statusCode).toBe(200);
    }

    const blocked = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { channel: "TELEGRAM", telegramBotToken: "tok", telegramChatId: "chat" },
    });
    await handleTestNotification(blocked.req, blocked.res);

    expect(blocked.res.statusCode).toBe(429);
    expect(mockDispatchTelegram).toHaveBeenCalledTimes(5);
  });
});
