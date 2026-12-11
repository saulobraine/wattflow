/**
 * V9/AL-05 (F8A) — revogacao "unsupported" NUNCA pode responder 200 como se
 * tivesse revogado. O registry retorna "unsupported" quando o delegate
 * `session` nao tem findFirst/update (revokeSessionById) ou updateMany
 * (revokeOtherSessions); os handlers de sessao devem mapear isso para
 * 501 tipado na fronteira, sem quebrar o refresh tokenizado (MJ-1).
 *
 * Mock: delegate `session` SEM findFirst/updateMany (caminho unsupported),
 * com findUnique presente apenas para a extracao de sessao real passar.
 */
import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockUserFindUnique, mockSessionFindUnique } = vi.hoisted(() => ({
  mockUserFindUnique: vi.fn(),
  mockSessionFindUnique: vi.fn(),
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: {
    user: { findUnique: mockUserFindUnique },
    session: {
      findUnique: mockSessionFindUnique,
      update: vi.fn(),
      // findFirst/updateMany ausentes de proposito: registry = "unsupported".
    },
  },
}));

import handleSessions from "../../pages/api/auth/sessions/index";
import handleRevokeSession from "../../pages/api/auth/sessions/[id]";
import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";
import { SESSION_COOKIE_NAME } from "../../infrastructure/auth/sessionHelper";

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const CURRENT_JTI = "jti-current-device";
const USER_ID = "usr-sessions-v9";

function createMockApiResponse() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, unknown>,
    status: vi.fn(function (this: typeof res, code: number) {
      this.statusCode = code;
      return this;
    }),
    json: vi.fn(function (this: typeof res, payload: unknown) {
      this.body = payload;
      return this;
    }),
    setHeader: vi.fn(function (this: typeof res, key: string, val: unknown) {
      this.headers[key] = val;
      return this;
    }),
  };
  return res as unknown as NextApiResponse & {
    statusCode: number;
    body: Record<string, any>;
    headers: Record<string, unknown>;
  };
}

function buildHeaders(): Record<string, string> {
  const tokenService = new AuthenticationTokenService(VALID_AUTH_SECRET);
  const token = tokenService.createSessionToken(USER_ID, "v9@wattflow.local", 7, 0, CURRENT_JTI);
  let raw = "";
  token.transferToken((t) => {
    raw = t;
  });
  return {
    host: "localhost:3000",
    origin: "http://localhost:3000",
    "sec-fetch-site": "same-origin",
    cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(raw)}`,
  };
}

function primeActiveSession(): void {
  mockUserFindUnique.mockResolvedValue({
    id: USER_ID,
    email: "v9@wattflow.local",
    tokenVersion: 0,
  });
  mockSessionFindUnique.mockResolvedValue({
    revokedAt: null,
    expiresAt: new Date(Date.now() + 3_600_000),
    lastSeenAt: new Date(),
  });
}

describe("V9/AL-05 (F8A) — DELETE de sessao unsupported vira 501 tipado (nunca 200 sem revogar)", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
    primeActiveSession();
  });

  afterEach(() => {
    if (originalAuthSecret === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = originalAuthSecret;
    }
  });

  // Passo 1 (caracterizacao, verde antes do fix): os handlers respondiam 200
  // "revogada com sucesso" / revokedCount 0 mesmo com o registry unsupported.
  // Passo 2 (este arquivo): apos o fix na fronteira, o contrato e 501 tipado.
  it("DELETE /:id com registry unsupported -> 501 tipado (nao 200 sem revogar)", async () => {
    const res = createMockApiResponse();
    await handleRevokeSession(
      {
        method: "DELETE",
        headers: buildHeaders(),
        query: { id: "sess-alheia" },
      } as unknown as NextApiRequest,
      res
    );

    expect(res.statusCode).toBe(501);
    expect(res.body).toMatchObject({ success: false, error: "session_revoke_unsupported" });
    expect(res.body.message).not.toContain("revogada com sucesso");
  });

  it("DELETE / (todas as outras) com registry unsupported -> 501 tipado (nao 200 com count 0)", async () => {
    const res = createMockApiResponse();
    await handleSessions(
      { method: "DELETE", headers: buildHeaders() } as unknown as NextApiRequest,
      res
    );

    expect(res.statusCode).toBe(501);
    expect(res.body).toMatchObject({ success: false, error: "session_revoke_unsupported" });
  });
});
