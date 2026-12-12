import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";
import { UserSessionToken } from "../../domain/values/UserSessionToken";
import { SESSION_COOKIE_NAME } from "../../infrastructure/auth/sessionHelper";
import { resetRateLimiterState } from "../../infrastructure/security/rateLimiter";

/**
 * F7A (pre-condicao M5): contrato REAL de POST /api/devices/discover.
 * Complementa discoverDevices.test.ts (que mocka o sessionHelper) provando
 * cookie/Bearer/CSRF reais atraves do handler, sem escrita nem auto-selecao.
 */

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const VALID_ENCRYPTION_KEY =
  "4f8a2c1e9d7b6a3f0e5c8d1a2b4c6e8f9a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d";

const USER_A = { id: "usr-ct-a", email: "a@wattflow.local", tokenVersion: 3 };
const FAMILY_JTI = "family-jti-ct-a";

const {
  mockFindUniqueConfig,
  mockConfigUpdate,
  mockConfigCreate,
  mockConfigUpsert,
  mockFetchBoundDevices,
  mockDecrypt,
  mockConstructorCalls,
  mockPrisma,
} = vi.hoisted(() => {
  const users = new Map([
    ["usr-ct-a", { id: "usr-ct-a", email: "a@wattflow.local", tokenVersion: 3 }],
  ]);
  const sessions = new Map([
    [
      "family-jti-ct-a",
      {
        jti: "family-jti-ct-a",
        revokedAt: null,
        expiresAt: new Date(Date.now() + 30 * 24 * 3600_000),
        lastSeenAt: new Date(Date.now() - 120_000),
      },
    ],
  ]);
  const findUniqueConfig = vi.fn();
  const configUpdate = vi.fn();
  const configCreate = vi.fn();
  const configUpsert = vi.fn();
  const constructorCalls: Array<{ credentials: unknown; baseUrl: string }> = [];
  return {
    mockFindUniqueConfig: findUniqueConfig,
    mockConfigUpdate: configUpdate,
    mockConfigCreate: configCreate,
    mockConfigUpsert: configUpsert,
    mockFetchBoundDevices: vi.fn(),
    mockDecrypt: vi.fn(),
    mockConstructorCalls: constructorCalls,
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
        update: configUpdate,
        create: configCreate,
        upsert: configUpsert,
      },
    },
  };
});

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: mockPrisma,
}));

vi.mock("../../infrastructure/security/secretMigrationHelper", () => ({
  decryptAndMigrateConfigurationSecrets: mockDecrypt,
}));

vi.mock("../../infrastructure/http/EcoFlowHttpClient", () => ({
  EcoFlowHttpClient: vi.fn(function (credentials: unknown, baseUrl: string) {
    mockConstructorCalls.push({ credentials, baseUrl });
    return { fetchBoundDevices: mockFetchBoundDevices };
  }),
}));

import handleDiscoverDevices from "../../pages/api/devices/discover";

const service = new AuthenticationTokenService(VALID_AUTH_SECRET);
let ipCounter = 0;

function rawOf(token: UserSessionToken): string {
  let raw = "";
  token.transferToken((t) => {
    raw = t;
  });
  return raw;
}

function webCookieHeader(): string {
  const token = rawOf(
    service.createSessionToken(USER_A.id, USER_A.email, 7, USER_A.tokenVersion, FAMILY_JTI)
  );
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
      "x-forwarded-for": `198.51.101.${++ipCounter}`,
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
    ecoflowAccessKey: "ak-db-stored",
    ecoflowAccessSecret: "enc:v1:fake",
    ecoflowEndpointRegion: "https://api.ecoflow.com",
  };
}

const TWO_DEVICES = [
  { sn: "R331ZTEST123", deviceName: "Minha River 2 Pro", productName: "RIVER 2 Pro", online: 1 },
  { sn: "D2MTEST999", deviceName: "Delta 2 Max Sala", productName: "DELTA 2 Max", online: 0 },
];

describe("CT POST /api/devices/discover (contrato real, pre-condicao M5)", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;
  const originalEncryptionKey = process.env.ENCRYPTION_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimiterState();
    mockConstructorCalls.length = 0;
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
    mockFindUniqueConfig.mockResolvedValue(null);
    mockDecrypt.mockResolvedValue({
      ecoflowAccessSecret: "",
      telegramBotToken: "",
      whatsappApiKey: "",
    });
    mockFetchBoundDevices.mockResolvedValue({ isSuccessful: true, devices: TWO_DEVICES });
  });

  afterEach(() => {
    if (originalAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = originalAuthSecret;
    if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalEncryptionKey;
  });

  it("rejeita GET com 405 antes de autenticar ou construir o cliente", async () => {
    const { req, res } = createMockReqRes({ method: "GET" });

    await handleDiscoverDevices(req, res);

    expect(res.statusCode).toBe(405);
    expect(res.responseData).toEqual({
      success: false,
      message: "Método HTTP não permitido. Utilize POST.",
    });
    expect(mockConstructorCalls).toHaveLength(0);
    expect(mockFetchBoundDevices).not.toHaveBeenCalled();
  });

  it("sem credencial retorna 401 e nao constroi o cliente EcoFlow", async () => {
    const { req, res } = createMockReqRes({
      body: { accessKey: "ak-body-test", accessSecret: "sk-body-test-1234567890" },
    });

    await handleDiscoverDevices(req, res);

    expect(res.statusCode).toBe(401);
    expect((res.responseData as { message: string }).message).toContain("Não autenticado");
    expect(mockConstructorCalls).toHaveLength(0);
  });

  it("Bearer invalido com cookie valido retorna 401 sem fallback (sem construir cliente)", async () => {
    const { req, res } = createMockReqRes({
      headers: {
        authorization: "Bearer token-lixo-invalido",
        cookie: webCookieHeader(),
        origin: "http://localhost:3000",
      },
      body: { accessKey: "ak-body-test", accessSecret: "sk-body-test-1234567890" },
    });

    await handleDiscoverDevices(req, res);

    expect(res.statusCode).toBe(401);
    expect(mockConstructorCalls).toHaveLength(0);
    expect(mockFetchBoundDevices).not.toHaveBeenCalled();
  });

  it("cookie valido sem Origin e bloqueado por CSRF com 403 tipado", async () => {
    const { req, res } = createMockReqRes({
      headers: { cookie: webCookieHeader() },
      body: { accessKey: "ak-body-test", accessSecret: "sk-body-test-1234567890" },
    });

    await handleDiscoverDevices(req, res);

    expect(res.statusCode).toBe(403);
    expect(res.responseData).toEqual({
      success: false,
      message: "Requisição bloqueada por proteção CSRF (Origin/Host inválido ou ausente).",
    });
    expect(mockConstructorCalls).toHaveLength(0);
  });

  it("Bearer valido sem Origin descobre com credenciais do body, sem escrever nada no banco", async () => {
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { accessKey: "ak-body-test", accessSecret: "sk-body-test-1234567890" },
    });

    await handleDiscoverDevices(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.responseData).toMatchObject({ success: true, count: 2 });
    expect((res.responseData as { devices: unknown[] }).devices).toHaveLength(2);
    expect(mockConstructorCalls).toHaveLength(1);
    expect(mockConstructorCalls[0].baseUrl).toBe("https://api.ecoflow.com");
    expect(mockFetchBoundDevices).toHaveBeenCalledTimes(1);
    expect(mockConfigUpdate).not.toHaveBeenCalled();
    expect(mockConfigCreate).not.toHaveBeenCalled();
    expect(mockConfigUpsert).not.toHaveBeenCalled();
    expect(JSON.stringify(res.responseData)).not.toContain("sk-body-test-1234567890");
  });

  it("credenciais armazenadas: le so a config do usuario da sessao e usa o secret descriptografado", async () => {
    const saved = savedConfigOfA();
    mockFindUniqueConfig.mockResolvedValue(saved);
    mockDecrypt.mockResolvedValue({
      ecoflowAccessSecret: "stored-secret-value",
      telegramBotToken: "",
      whatsappApiKey: "",
    });
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: {},
    });

    await handleDiscoverDevices(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockFindUniqueConfig).toHaveBeenCalledWith({ where: { userId: USER_A.id } });
    expect(mockDecrypt).toHaveBeenCalledTimes(1);
    expect(mockDecrypt.mock.calls[0][1]).toEqual(saved);
    expect(mockConstructorCalls).toHaveLength(1);
    expect(mockConstructorCalls[0].baseUrl).toBe("https://api.ecoflow.com");
    expect(JSON.stringify(res.responseData)).not.toContain("stored-secret-value");
    expect(JSON.stringify(res.responseData)).not.toContain("ak-db-stored");
  });

  it("secret mascarado no body cai para o secret armazenado descriptografado", async () => {
    mockFindUniqueConfig.mockResolvedValue(savedConfigOfA());
    mockDecrypt.mockResolvedValue({
      ecoflowAccessSecret: "stored-secret-value",
      telegramBotToken: "",
      whatsappApiKey: "",
    });
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { accessKey: "ak-body-test", accessSecret: "••••••••" },
    });

    await handleDiscoverDevices(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockDecrypt).toHaveBeenCalledTimes(1);
    expect(mockConstructorCalls).toHaveLength(1);
    expect(mockFetchBoundDevices).toHaveBeenCalledTimes(1);
  });

  it("sem credenciais no body e sem config salva retorna 400 sem construir o cliente", async () => {
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: {},
    });

    await handleDiscoverDevices(req, res);

    expect(res.statusCode).toBe(400);
    expect((res.responseData as { message: string }).message).toContain("Credenciais da EcoFlow");
    expect(mockConstructorCalls).toHaveLength(0);
  });

  it("falha reportada pela EcoFlow retorna 400 com devices vazio e count zero", async () => {
    mockFetchBoundDevices.mockResolvedValue({
      isSuccessful: false,
      devices: [],
      errorMessage: "[EcoFlow] AccessKey inválida ou expirada.",
    });
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { accessKey: "ak-body-test", accessSecret: "sk-body-test-1234567890" },
    });

    await handleDiscoverDevices(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.responseData).toMatchObject({
      success: false,
      devices: [],
      count: 0,
    });
    expect((res.responseData as { message: string }).message).toContain("AccessKey inválida");
  });

  it("lista vazia com sucesso retorna 200 count zero sem selecionar nem persistir nada", async () => {
    mockFetchBoundDevices.mockResolvedValue({ isSuccessful: true, devices: [] });
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { accessKey: "ak-body-test", accessSecret: "sk-body-test-1234567890" },
    });

    await handleDiscoverDevices(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.responseData).toMatchObject({ success: true, devices: [], count: 0 });
    expect(mockConfigUpdate).not.toHaveBeenCalled();
    expect(mockConfigCreate).not.toHaveBeenCalled();
    expect(mockConfigUpsert).not.toHaveBeenCalled();
  });

  it("endpointRegion desconhecida no body e rejeitada pelo allowlist (400 tipado A1/F7C, sem construir o cliente)", async () => {
    const { req, res } = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: {
        accessKey: "ak-body-test",
        accessSecret: "sk-body-test-1234567890",
        baseUrl: "https://evil.example.com",
      },
    });

    await handleDiscoverDevices(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.responseData).toMatchObject({ success: false, error: "invalid_endpoint_region" });
    expect((res.responseData as { message: string }).message).toContain(
      "Região de endpoint EcoFlow inválida"
    );
    // Sem ecoar input do usuario (host do body) no corpo do erro (A1/F7C).
    expect(JSON.stringify(res.responseData)).not.toContain("evil.example.com");
    expect(mockConstructorCalls).toHaveLength(0);
    expect(mockFetchBoundDevices).not.toHaveBeenCalled();
  });

  it("W-1 (F8A): shape raiz consumido pela tela web — devices/count na raiz sem data; erro tipado na raiz", async () => {
    // A tela (settings.tsx) le json.devices na raiz: sucesso traz devices/count
    // no topo e NUNCA um campo data (o bug W-1 lia json.data.devices).
    const ok = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: { accessKey: "ak-body-test", accessSecret: "[REDACTED]" },
    });

    await handleDiscoverDevices(ok.req, ok.res);

    expect(ok.res.statusCode).toBe(200);
    const okBody = ok.res.responseData as { data?: unknown; devices?: unknown[]; count?: number };
    expect(okBody.count).toBe(2);
    expect(Array.isArray(okBody.devices)).toBe(true);
    expect(okBody.data).toBeUndefined();

    const bad = createMockReqRes({
      headers: { authorization: mobileBearerHeader() },
      body: {
        accessKey: "ak-body-test",
        accessSecret: "[REDACTED]",
        baseUrl: "https://evil.example.com",
      },
    });

    await handleDiscoverDevices(bad.req, bad.res);

    expect(bad.res.statusCode).toBe(400);
    expect(bad.res.responseData).toMatchObject({
      success: false,
      error: "invalid_endpoint_region",
      devices: [],
      count: 0,
    });
    expect((bad.res.responseData as { data?: unknown }).data).toBeUndefined();
  });
});
