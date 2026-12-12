import type { NextApiRequest, NextApiResponse } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockUserFindUnique,
  mockTransaction,
  mockPasskeyDeleteMany,
  mockPasskeyFindMany,
  mockPasskeyCreate,
  mockPasskeyFindUnique,
  mockSessionCreate,
} = vi.hoisted(() => ({
  mockUserFindUnique: vi.fn(),
  mockTransaction: vi.fn(),
  mockPasskeyDeleteMany: vi.fn(),
  mockPasskeyFindMany: vi.fn(),
  mockPasskeyCreate: vi.fn(),
  mockPasskeyFindUnique: vi.fn(),
  mockSessionCreate: vi.fn(),
}));

vi.mock("../../infrastructure/database/prismaClient", () => ({
  prisma: {
    user: {
      findUnique: mockUserFindUnique,
    },
    userPasskey: {
      deleteMany: mockPasskeyDeleteMany,
      findMany: mockPasskeyFindMany,
      create: mockPasskeyCreate,
      findUnique: mockPasskeyFindUnique,
      update: vi.fn(),
    },
    session: {
      create: mockSessionCreate,
    },
    $transaction: mockTransaction,
  },
}));

import handleRegister from "../../pages/api/auth/register";
import handlePasskey from "../../pages/api/auth/passkey";
import { AuthenticationTokenService } from "../../domain/services/AuthenticationTokenService";
import { SESSION_COOKIE_NAME } from "../../infrastructure/auth/sessionHelper";
import { resetRateLimiterState } from "../../infrastructure/security/rateLimiter";
import { setWebAuthnChallengeCookie } from "../../infrastructure/auth/webauthnChallengeCookie";

const VALID_AUTH_SECRET = "auth-secret-token-with-32-chars!";
const VALID_ENCRYPTION_KEY =
  "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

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
    body: Record<string, unknown>;
    headers: Record<string, unknown>;
  };
}

describe("Registration gate & Passkey 501 (SEC-07)", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;
  const originalAllowPublicReg = process.env.ALLOW_PUBLIC_REGISTRATION;

  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimiterState();
    process.env.AUTH_SECRET = VALID_AUTH_SECRET;
    process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
    delete process.env.ALLOW_PUBLIC_REGISTRATION;
    delete process.env.WEBAUTHN_RP_ID;
    delete process.env.WEBAUTHN_ORIGIN;
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    mockSessionCreate.mockResolvedValue({});
    mockPasskeyCreate.mockResolvedValue({});
  });

  afterEach(() => {
    if (originalAuthSecret === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = originalAuthSecret;
    }
    if (originalAllowPublicReg === undefined) {
      delete process.env.ALLOW_PUBLIC_REGISTRATION;
    } else {
      process.env.ALLOW_PUBLIC_REGISTRATION = originalAllowPublicReg;
    }
  });

  describe("POST /api/auth/register", () => {
    it("returns 403 when ALLOW_PUBLIC_REGISTRATION is missing or 'false'", async () => {
      for (const flagValue of [undefined, "false", "0", ""]) {
        if (flagValue === undefined) {
          delete process.env.ALLOW_PUBLIC_REGISTRATION;
        } else {
          process.env.ALLOW_PUBLIC_REGISTRATION = flagValue;
        }

        const req = {
          method: "POST",
          body: {
            email: "newuser@wattflow.local",
            password: "ValidPassword123!",
            fullName: "New User",
          },
        } as unknown as NextApiRequest;
        const res = createMockApiResponse();

        await handleRegister(req, res);

        expect(res.statusCode).toBe(403);
        expect(res.body.success).toBe(false);
        expect(mockTransaction).not.toHaveBeenCalled();
      }
    });

    it("returns 201 and sets session cookie when ALLOW_PUBLIC_REGISTRATION === 'true'", async () => {
      process.env.ALLOW_PUBLIC_REGISTRATION = "true";
      mockUserFindUnique.mockResolvedValue(null);
      mockTransaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          user: {
            create: vi.fn().mockResolvedValue({
              id: "usr-new-1",
              email: "newuser@wattflow.local",
              fullName: "New User",
              tokenVersion: 0,
            }),
          },
          userConfiguration: {
            create: vi.fn().mockResolvedValue({}),
          },
        };
        return cb(tx);
      });

      const req = {
        method: "POST",
        headers: {},
        body: {
          email: "newuser@wattflow.local",
          password: "ValidPassword123!",
          fullName: "New User",
        },
      } as unknown as NextApiRequest;
      const res = createMockApiResponse();

      await handleRegister(req, res);

      expect(res.statusCode).toBe(201);
      expect(String(res.headers["Set-Cookie"])).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(res.body).toMatchObject({
        success: true,
        user: {
          id: "usr-new-1",
          email: "newuser@wattflow.local",
        },
      });
    });

    it("rejects passwords shorter than 12 characters with 400 when registration is enabled", async () => {
      process.env.ALLOW_PUBLIC_REGISTRATION = "true";

      const req = {
        method: "POST",
        headers: {},
        body: {
          email: "newuser@wattflow.local",
          password: "short11char",
        },
      } as unknown as NextApiRequest;
      const res = createMockApiResponse();

      await handleRegister(req, res);
      expect(res.statusCode).toBe(400);
      expect(mockTransaction).not.toHaveBeenCalled();
    });

    it("rejects duplicate email with 409 without creating a user (F9A freeze)", async () => {
      process.env.ALLOW_PUBLIC_REGISTRATION = "true";
      mockUserFindUnique.mockResolvedValue({
        id: "usr-existing",
        email: "newuser@wattflow.local",
        tokenVersion: 0,
      });

      const req = {
        method: "POST",
        headers: {},
        body: {
          email: "newuser@wattflow.local",
          password: "ValidPassword123!",
          fullName: "New User",
        },
      } as unknown as NextApiRequest;
      const res = createMockApiResponse();

      await handleRegister(req, res);

      expect(res.statusCode).toBe(409);
      expect(mockTransaction).not.toHaveBeenCalled();
    });
  });

  describe("/api/auth/passkey", () => {
    function buildAuthHeaders() {
      const tokenService = new AuthenticationTokenService(VALID_AUTH_SECRET);
      const token = tokenService.createSessionToken("usr-pk-1", "pk@wattflow.local", 7, 0);
      let raw = "";
      token.transferToken((t) => {
        raw = t;
      });
      return {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(raw)}`,
      };
    }

    it("issues a registration challenge bound to the session user (no 501)", async () => {
      mockUserFindUnique.mockResolvedValue({
        id: "usr-pk-1",
        email: "pk@wattflow.local",
        fullName: "PK User",
        tokenVersion: 0,
        passkeys: [],
      });

      const req = {
        method: "POST",
        headers: buildAuthHeaders(),
        body: { action: "CHALLENGE" },
      } as unknown as NextApiRequest;
      const res = createMockApiResponse();

      await handlePasskey(req, res);

      expect(res.headers["Cache-Control"]).toBe("no-store");
      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof (res.body.data as { challenge: unknown }).challenge).toBe("string");
      expect((res.body.data as { rpId: unknown }).rpId).toBe("localhost");
      expect(String(res.headers["Set-Cookie"])).toContain("wattflow_webauthn_challenge=");
      expect(String(res.headers["Set-Cookie"])).toContain("HttpOnly");
    });

    it("rejects REGISTER without a prior challenge cookie (no 501)", async () => {
      mockUserFindUnique.mockResolvedValue({
        id: "usr-pk-1",
        email: "pk@wattflow.local",
        tokenVersion: 0,
        passkeys: [],
      });

      const req = {
        method: "POST",
        headers: buildAuthHeaders(),
        body: {
          action: "REGISTER",
          credentialId: "abc123",
          publicKey: "AAAA",
          attestationObject: "AAAA",
          clientDataJSON: "AAAA",
        },
      } as unknown as NextApiRequest;
      const res = createMockApiResponse();

      await handlePasskey(req, res);

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(String(res.body.message)).toContain("Desafio");
    });

    it("returns 401 generic without leaking decrypt error when stored publicKey is corrupt (I1)", async () => {
      mockUserFindUnique.mockResolvedValue(null); // userless login não consulta session user
      mockPasskeyFindUnique.mockResolvedValue({
        credentialId: "cred-corrupt",
        publicKey: "not-an-encrypted-secret",
        counter: 0n,
        user: { id: "usr-pk-1", tokenVersion: 0 },
      });

      // Challenge válido via helper real (HMAC com ENCRYPTION_KEY do beforeEach)
      const challengeRes = createMockApiResponse();
      setWebAuthnChallengeCookie(challengeRes as unknown as NextApiResponse, {
        purpose: "authenticate",
        userId: null,
        challenge: "test-challenge-i1",
        exp: Date.now() + 5 * 60 * 1000,
      });
      const challengeCookie = String(challengeRes.headers["Set-Cookie"]).split(";")[0];

      const req = {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: challengeCookie,
        },
        body: {
          action: "AUTHENTICATE",
          credentialId: "cred-corrupt",
          authenticatorData: "AAAA",
          clientDataJSON: "AAAA",
          signature: "AAAA",
        },
      } as unknown as NextApiRequest;
      const res = createMockApiResponse();

      await handlePasskey(req, res);

      expect(res.statusCode).toBe(401);
      expect(res.body.success).toBe(false);
      expect(String(res.body.message)).not.toMatch(/cifrad|ENCRYPTION_KEY|decrypt/i);
    });

    it("allows DELETE of existing passkey with 200", async () => {
      mockUserFindUnique.mockResolvedValue({
        id: "usr-pk-1",
        email: "pk@wattflow.local",
        tokenVersion: 0,
        passkeys: [],
      });
      mockPasskeyDeleteMany.mockResolvedValue({ count: 1 });
      mockPasskeyFindMany.mockResolvedValue([]);

      const req = {
        method: "POST",
        headers: buildAuthHeaders(),
        body: { action: "DELETE", passkeyId: "pk-123" },
      } as unknown as NextApiRequest;
      const res = createMockApiResponse();

      await handlePasskey(req, res);
      expect(res.statusCode).toBe(200);
      expect(mockPasskeyDeleteMany).toHaveBeenCalledWith({
        where: { id: "pk-123", userId: "usr-pk-1" },
      });
    });
  });
});
