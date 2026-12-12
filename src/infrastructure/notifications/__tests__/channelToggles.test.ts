import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../WebPushService", () => ({
  WebPushService: {
    getInstance: vi.fn(() => ({
      broadcastNotification: vi.fn().mockResolvedValue({ totalSent: 1, failed: 0 }),
      sendNotification: vi.fn().mockResolvedValue({ isSuccess: true }),
    })),
  },
}));

vi.mock("../FcmPushService", () => ({
  FcmPushService: {
    getInstance: vi.fn(() => ({
      isConfigured: vi.fn(() => false),
      sendToUser: vi.fn().mockResolvedValue({ configured: false, sentCount: 0, revokedCount: 0, failedCount: 0 }),
    })),
  },
}));

import { NotificationDispatcher, type NotificationPayload } from "../NotificationDispatcher";

const PAYLOAD: NotificationPayload = {
  title: "Toggle de canal",
  message: "verificacao dos toggles individuais",
  actionState: "GRID",
};

const TELEGRAM_OK = { ok: true };
const WHATSAPP_OK = "Message queued";

function isTelegramUrl(input: unknown): boolean {
  try {
    return new URL(String(input)).hostname === "api.telegram.org";
  } catch {
    return String(input).includes("api.telegram.org");
  }
}

function isWhatsAppUrl(input: unknown): boolean {
  try {
    return new URL(String(input)).hostname === "api.callmebot.com";
  } catch {
    return String(input).includes("callmebot");
  }
}

function installFetchMocks() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (isTelegramUrl(input)) {
      return { ok: true, json: async () => TELEGRAM_OK } as Response;
    }
    return { ok: true, text: async () => WHATSAPP_OK } as Response;
  });
}

function telegramCalls(fetchMock: ReturnType<typeof installFetchMocks>): number {
  return fetchMock.mock.calls.filter(([input]) => isTelegramUrl(input)).length;
}

function whatsappCalls(fetchMock: ReturnType<typeof installFetchMocks>): number {
  return fetchMock.mock.calls.filter(([input]) => isWhatsAppUrl(input)).length;
}

describe("NotificationDispatcher — toggles individuais Telegram/WhatsApp", () => {
  beforeEach(() => {
    NotificationDispatcher.resetDeduplicationCacheForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("desabilitar Telegram bloqueia so o Telegram; WhatsApp segue", async () => {
    const fetchMock = installFetchMocks();
    const dispatcher = new NotificationDispatcher();
    const result = await dispatcher.dispatchNotification(PAYLOAD, {
      telegramBotToken: "123456:ABC-DEF",
      telegramChatId: "999",
      whatsappPhoneNumber: "+5511999999999",
      whatsappApiKey: "chave-teste",
      isNotificationActive: true,
      isTelegramActive: false,
      isWhatsAppActive: true,
      skipDeduplication: true,
    });

    expect(telegramCalls(fetchMock)).toBe(0);
    expect(whatsappCalls(fetchMock)).toBe(1);
    expect(result.telegramSuccess).toBe(false);
    expect(result.whatsappSuccess).toBe(true);
    expect(result.summaryMessage).toContain("WhatsApp: enviado");
    expect(result.summaryMessage).not.toContain("Telegram");
  });

  it("desabilitar WhatsApp bloqueia so o WhatsApp; Telegram segue", async () => {
    const fetchMock = installFetchMocks();
    const dispatcher = new NotificationDispatcher();
    const result = await dispatcher.dispatchNotification(PAYLOAD, {
      telegramBotToken: "123456:ABC-DEF",
      telegramChatId: "999",
      whatsappPhoneNumber: "+5511999999999",
      whatsappApiKey: "chave-teste",
      isNotificationActive: true,
      isTelegramActive: true,
      isWhatsAppActive: false,
      skipDeduplication: true,
    });

    expect(whatsappCalls(fetchMock)).toBe(0);
    expect(telegramCalls(fetchMock)).toBe(1);
    expect(result.whatsappSuccess).toBe(false);
    expect(result.telegramSuccess).toBe(true);
    expect(result.summaryMessage).toContain("Telegram: enviado");
    expect(result.summaryMessage).not.toContain("WhatsApp");
  });

  it("toggle ausente (legado) mantem os dois canais ligados", async () => {
    const fetchMock = installFetchMocks();
    const dispatcher = new NotificationDispatcher();
    const result = await dispatcher.dispatchNotification(PAYLOAD, {
      telegramBotToken: "123456:ABC-DEF",
      telegramChatId: "999",
      whatsappPhoneNumber: "+5511999999999",
      whatsappApiKey: "chave-teste",
      skipDeduplication: true,
    });

    expect(telegramCalls(fetchMock)).toBe(1);
    expect(whatsappCalls(fetchMock)).toBe(1);
    expect(result.telegramSuccess).toBe(true);
    expect(result.whatsappSuccess).toBe(true);
  });

  it("master desligado continua bloqueando tudo, independente dos toggles", async () => {
    const fetchMock = installFetchMocks();
    const dispatcher = new NotificationDispatcher();
    const result = await dispatcher.dispatchNotification(PAYLOAD, {
      telegramBotToken: "123456:ABC-DEF",
      telegramChatId: "999",
      whatsappPhoneNumber: "+5511999999999",
      whatsappApiKey: "chave-teste",
      isNotificationActive: false,
      isTelegramActive: true,
      isWhatsAppActive: true,
      skipDeduplication: true,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.telegramSuccess).toBe(false);
    expect(result.whatsappSuccess).toBe(false);
  });
});
