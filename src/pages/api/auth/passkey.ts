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
  enforceCsrfProtection,
  extractUserFromRequest,
  getAuthenticationTokenService,
  PERSISTENT_SESSION_MAX_AGE_SECONDS,
  setSessionCookie,
  SHORT_SESSION_MAX_AGE_SECONDS,
  extractUserAgentHeader,
} from "../../../infrastructure/auth/sessionHelper";
import {
  passkeyLoginPostBodySchema,
  passkeyPostBodySchema,
} from "../../../infrastructure/security/apiSchemas";
import {
  assertRpIdHash,
  base64UrlDecode,
  base64UrlEncode,
  cborDecode,
  cosePublicKeyToKeyObject,
  generateChallenge,
  parseAuthenticatorData,
  parseClientData,
  resolveWebAuthnConfig,
  validateWebAuthnCeremony,
  verifyWebAuthnSignature,
} from "../../../infrastructure/auth/webauthnHelper";
import {
  consumeWebAuthnChallenge,
  setWebAuthnChallengeCookie,
  WEBAUTHN_CHALLENGE_TTL_MS,
} from "../../../infrastructure/auth/webauthnChallengeCookie";
import { decryptSecret, encryptSecret } from "../../../infrastructure/security/encryptionHelper";
import { DEFAULT_SESSION_VALIDITY_DAYS } from "../../../domain/services/AuthenticationTokenService";
import { generateSessionId, registerSession } from "../../../infrastructure/auth/sessionRegistry";
import {
  issueMobileSession,
  serializeMobileSession,
  type MobileSessionResponse,
} from "../../../infrastructure/auth/mobileSessionHelper";
import {
  checkRateLimit,
  extractClientIp,
  sendRateLimitExceeded,
} from "../../../infrastructure/security/rateLimiter";

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const MAX_PASSKEY_PER_IP = 20;
const MAX_PASSKEY_PER_USER = 10;
const MAX_LOGIN_CHALLENGE_PER_IP = 30;
const MAX_LOGIN_AUTH_PER_IP = 15;
const MAX_LOGIN_AUTH_PER_CREDENTIAL = 5;

interface PasskeyRow {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

interface PasskeyResponseBody {
  success: boolean;
  message: string;
  data?: {
    passkeys?: PasskeyRow[];
    challenge?: string;
    userId?: string;
    userEmail?: string;
    userName?: string | null;
    rpId?: string;
    rpName?: string;
    origin?: string;
    allowCredentials?: Array<{ id: string; transports?: string[] }>;
  };
  user?: { id: string; email: string; fullName?: string | null };
  requiresTwoFactor?: boolean;
  challengeToken?: string;
  rememberMeEffective?: boolean;
  mobileSession?: MobileSessionResponse;
}

function publicKeyToStorage(cooseBuffer: Buffer): string {
  // Persiste a chave COSE em base64url; a verificação reconstrói o KeyObject na leitura.
  return base64UrlEncode(cooseBuffer);
}

function storedPublicKeyToBuffer(storedPublicKey: string): Buffer {
  return base64UrlDecode(storedPublicKey);
}

async function assertWebAuthnRegistration(params: {
  attestationObjectB64: string;
  clientDataJSONB64: string;
  expectedChallenge: string;
}): Promise<{ credentialId: string; publicKeyCose: Buffer; transports: string[] }> {
  const config = resolveWebAuthnConfig();
  const attestationObject = base64UrlDecode(params.attestationObjectB64);
  const clientDataJSON = base64UrlDecode(params.clientDataJSONB64);
  const clientData = parseClientData(clientDataJSON);

  const decodedAttestation = cborDecode(attestationObject);
  if (!(decodedAttestation instanceof Map)) throw new Error("attestationObject inválido.");
  const authDataBytes = decodedAttestation.get("authData");
  const fmt = decodedAttestation.get("fmt");
  if (!Buffer.isBuffer(authDataBytes)) throw new Error("authData ausente no attestationObject.");
  if (fmt !== "none") throw new Error("Formato de atestação não suportado (esperado 'none').");

  const authData = parseAuthenticatorData(authDataBytes);
  validateWebAuthnCeremony({
    clientData,
    expectedType: "webauthn.create",
    expectedChallenge: params.expectedChallenge,
    config,
    authDataFlags: authData.flags,
  });
  assertRpIdHash(authData, config.rpId);

  if (!authData.attestedCredentialId || !authData.credentialPublicKeyCbor) {
    throw new Error("Dados da credencial atestada ausentes.");
  }
  // Valida que a chave COSE é montável (ES256/RS256) antes de persistir.
  cosePublicKeyToKeyObject(authData.credentialPublicKeyCbor);

  return {
    credentialId: base64UrlEncode(authData.attestedCredentialId),
    publicKeyCose: authData.credentialPublicKeyCbor,
    transports: [],
  };
}

async function assertWebAuthnAuthentication(params: {
  credentialIdB64: string;
  authenticatorDataB64: string;
  clientDataJSONB64: string;
  signatureB64: string;
  expectedChallenge: string;
  storedPublicKey: string;
  storedCounter: bigint;
}): Promise<{ signCount: number }> {
  const config = resolveWebAuthnConfig();
  const authenticatorData = base64UrlDecode(params.authenticatorDataB64);
  const clientDataJSON = base64UrlDecode(params.clientDataJSONB64);
  const signature = base64UrlDecode(params.signatureB64);
  const clientData = parseClientData(clientDataJSON);
  const authData = parseAuthenticatorData(authenticatorData);

  validateWebAuthnCeremony({
    clientData,
    expectedType: "webauthn.get",
    expectedChallenge: params.expectedChallenge,
    config,
    authDataFlags: authData.flags,
  });
  assertRpIdHash(authData, config.rpId);

  void params.credentialIdB64;
  const { keyObject, algorithm } = cosePublicKeyToKeyObject(storedPublicKeyToBuffer(params.storedPublicKey));
  const signatureValid = verifyWebAuthnSignature({
    keyObject,
    algorithm,
    authData: authenticatorData,
    clientDataJSON,
    signature,
  });
  if (!signatureValid) throw new Error("Assinatura WebAuthn inválida.");

  // Anti-clone: contador do autenticador deve avançar (exceto quando ambos são 0).
  const stored = Number(params.storedCounter);
  if (!(authData.signCount === 0 && stored === 0) && authData.signCount <= stored) {
    throw new Error("Contador de assinatura não avançou (possível clone).");
  }

  return { signCount: authData.signCount };
}

export default async function handlePasskey(
  request: NextApiRequest,
  response: NextApiResponse<PasskeyResponseBody>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store");

  const rawMethod = request.method ?? "";
  // Login por passkey é userless: sem sessão, POST de CHALLENGE/AUTHENTICATE.
  if (rawMethod === "POST") {
    const peekAction =
      typeof (request.body as { action?: unknown } | undefined)?.action === "string"
        ? ((request.body as { action: string }).action as string)
        : "";
    if (peekAction === "CHALLENGE" || peekAction === "AUTHENTICATE") {
      await handlePasskeyLoginCeremony(request, response, peekAction);
      return;
    }
  }

  let sessionUser: Awaited<ReturnType<typeof extractUserFromRequest>> = null;
  try {
    sessionUser = await extractUserFromRequest(request);
  } catch (authError: unknown) {
    const authMessage =
      authError instanceof Error
        ? authError.message
        : "Erro interno de configuração de autenticação.";
    response.status(500).json({
      success: false,
      message: authMessage,
    });
    return;
  }

  if (!sessionUser) {
    response.status(401).json({
      success: false,
      message: "Usuário não autenticado.",
    });
    return;
  }

  // CSRF explícito também no GET de registro: o CHALLENGE emite cookie e deve ser same-origin.
  if (!enforceCsrfProtection(request, response)) {
    return;
  }

  let extractedUserId = "";
  sessionUser.provideIdentity((userId) => {
    extractedUserId = userId;
  });

  const clientIp = extractClientIp(request);
  const ipLimit = checkRateLimit(`passkey:ip:${clientIp}`, MAX_PASSKEY_PER_IP, FIFTEEN_MINUTES_MS);
  if (!ipLimit.allowed) {
    sendRateLimitExceeded(response, ipLimit.retryAfterSeconds);
    return;
  }
  const userLimit = checkRateLimit(`passkey:user:${extractedUserId}`, MAX_PASSKEY_PER_USER, FIFTEEN_MINUTES_MS);
  if (!userLimit.allowed) {
    sendRateLimitExceeded(response, userLimit.retryAfterSeconds);
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: extractedUserId },
    include: {
      passkeys: {
        select: { id: true, name: true, credentialId: true, transports: true, createdAt: true, lastUsedAt: true },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!user) {
    response.status(404).json({
      success: false,
      message: "Usuário não encontrado.",
    });
    return;
  }

  const listPasskeys = (
    rows: Array<{ id: string; name: string; createdAt: Date; lastUsedAt: Date | null }>
  ): PasskeyRow[] =>
    rows.map((p) => ({
      id: p.id,
      name: p.name,
      createdAt: p.createdAt.toISOString(),
      lastUsedAt: p.lastUsedAt ? p.lastUsedAt.toISOString() : null,
    }));

  if (rawMethod === "GET") {
    response.status(200).json({
      success: true,
      message: "Lista de passkeys carregada.",
      data: { passkeys: listPasskeys(user.passkeys) },
    });
    return;
  }

  if (rawMethod !== "POST") {
    response.setHeader("Allow", ["GET", "POST"]);
    response.status(405).json({
      success: false,
      message: "Método HTTP não permitido.",
    });
    return;
  }

  const parsedBody = passkeyPostBodySchema.safeParse(request.body ?? {});
  if (!parsedBody.success) {
    const issueMessage =
      parsedBody.error.issues[0]?.message || "Ação de passkey não reconhecida.";
    response.status(400).json({
      success: false,
      message: issueMessage,
    });
    return;
  }

  const { action, passkeyId, credentialId, publicKey, name, transports, attestationObject, clientDataJSON } =
    parsedBody.data;

  if (action === "CHALLENGE") {
    let config: ReturnType<typeof resolveWebAuthnConfig>;
    try {
      config = resolveWebAuthnConfig();
    } catch (configError: unknown) {
      response.status(500).json({
        success: false,
        message:
          configError instanceof Error
            ? configError.message
            : "Configuração WebAuthn inválida no servidor.",
      });
      return;
    }

    const challenge = generateChallenge();
    setWebAuthnChallengeCookie(response, {
      purpose: "register",
      userId: user.id,
      challenge,
      exp: Date.now() + WEBAUTHN_CHALLENGE_TTL_MS,
    });

    const existingCredentials = user.passkeys;
    response.status(200).json({
      success: true,
      message: "Desafio WebAuthn gerado.",
      data: {
        challenge,
        userId: user.id,
        userEmail: user.email,
        userName: user.fullName ?? null,
        rpId: config.rpId,
        rpName: config.rpName,
        origin: config.origin,
        allowCredentials: existingCredentials.map((p) => ({
          id: p.credentialId,
          transports:
            typeof p.transports === "string" && p.transports.length > 0
              ? p.transports.split(",").filter(Boolean)
              : undefined,
        })),
      },
    });
    return;
  }

  if (action === "REGISTER") {
    const challengePayload = consumeWebAuthnChallenge(request, response, "register");
    if (!challengePayload || challengePayload.userId !== user.id) {
      response.status(400).json({
        success: false,
        message: "Desafio WebAuthn ausente, expirado ou inválido. Solicite um novo desafio.",
      });
      return;
    }

    // Contrato legado do cliente (credentialId + publicKey=attestationObject base64):
    // preferir attestationObject/clientDataJSON quando presentes; sem eles, tratar
    // publicKey como attestationObject e exigir clientDataJSON dedicado.
    const attestationB64 = attestationObject ?? publicKey;
    if (!attestationB64 || !clientDataJSON || !credentialId) {
      response.status(400).json({
        success: false,
        message: "Dados de registro WebAuthn incompletos (attestationObject/clientDataJSON/credentialId).",
      });
      return;
    }

    let verified: Awaited<ReturnType<typeof assertWebAuthnRegistration>>;
    try {
      verified = await assertWebAuthnRegistration({
        attestationObjectB64: attestationB64,
        clientDataJSONB64: clientDataJSON,
        expectedChallenge: challengePayload.challenge,
      });
    } catch (verifyError: unknown) {
      response.status(400).json({
        success: false,
        message:
          verifyError instanceof Error ? verifyError.message : "Verificação WebAuthn de registro falhou.",
      });
      return;
    }

    const credentialIdFromAttestation = verified.credentialId;
    const normalizedCredentialId = credentialId.replace(/=+$/, "");
    if (normalizedCredentialId !== credentialIdFromAttestation.replace(/=+$/, "")) {
      response.status(400).json({
        success: false,
        message: "credentialId não confere com o attestationObject.",
      });
      return;
    }

    const existing = await prisma.userPasskey.findUnique({
      where: { credentialId: verified.credentialId },
      select: { id: true },
    });
    if (existing) {
      response.status(409).json({
        success: false,
        message: "Esta passkey já está registrada nesta conta.",
      });
      return;
    }

    const passkeyName = (name ?? "").trim().slice(0, 64) || "Passkey";
    const transportsValue = transports && transports.length > 0 ? transports.join(",") : null;

    await prisma.userPasskey.create({
      data: {
        userId: user.id,
        name: passkeyName,
        credentialId: verified.credentialId,
        publicKey: encryptSecret(publicKeyToStorage(verified.publicKeyCose)),
        counter: 0n,
        transports: transportsValue,
      },
    });

    const refreshed = await prisma.userPasskey.findMany({
      where: { userId: user.id },
      select: { id: true, name: true, createdAt: true, lastUsedAt: true },
      orderBy: { createdAt: "desc" },
    });

    response.status(200).json({
      success: true,
      message: "Passkey registrada com sucesso.",
      data: { passkeys: listPasskeys(refreshed) },
    });
    return;
  }

  if (action === "DELETE") {
    if (!passkeyId) {
      response.status(400).json({
        success: false,
        message: "ID da passkey é obrigatório para remoção.",
      });
      return;
    }

    await prisma.userPasskey.deleteMany({
      where: {
        id: passkeyId,
        userId: user.id,
      },
    });

    const remainingPasskeys = await prisma.userPasskey.findMany({
      where: { userId: user.id },
      select: { id: true, name: true, createdAt: true, lastUsedAt: true },
      orderBy: { createdAt: "desc" },
    });

    response.status(200).json({
      success: true,
      message: "Passkey removida com sucesso.",
      data: { passkeys: listPasskeys(remainingPasskeys) },
    });
    return;
  }

  response.status(400).json({
    success: false,
    message: "Ação de passkey não reconhecida.",
  });
}

/** Login userless por passkey: CHALLENGE emite cookie; AUTHENTICATE verifica e cria sessão real. */
async function handlePasskeyLoginCeremony(
  request: NextApiRequest,
  response: NextApiResponse<PasskeyResponseBody>,
  peekAction: string
): Promise<void> {
  const clientIp = extractClientIp(request);
  const ipLimit = checkRateLimit(
    `passkey-login:ip:${clientIp}`,
    peekAction === "CHALLENGE" ? MAX_LOGIN_CHALLENGE_PER_IP : MAX_LOGIN_AUTH_PER_IP,
    FIFTEEN_MINUTES_MS
  );
  if (!ipLimit.allowed) {
    sendRateLimitExceeded(response, ipLimit.retryAfterSeconds);
    return;
  }

  // CSRF: login é por cookie challenge; mesmo critério same-origin das demais rotas autenticadas.
  const csrfOk = ((): boolean => {
    try {
      const headers = request.headers ?? {};
      const origin = headers.origin;
      const host = headers.host;
      if (typeof origin === "string" && origin.trim().length > 0 && typeof host === "string" && host.trim().length > 0) {
        try {
          return new URL(origin.trim()).host.toLowerCase() === host.trim().toLowerCase();
        } catch {
          return false;
        }
      }
      const referer = headers.referer;
      if (typeof referer === "string" && referer.trim().length > 0 && typeof host === "string") {
        try {
          return new URL(referer.trim()).host.toLowerCase() === host.trim().toLowerCase();
        } catch {
          return false;
        }
      }
      return false;
    } catch {
      return false;
    }
  })();
  if (!csrfOk) {
    response.status(403).json({
      success: false,
      message: "Requisição bloqueada por proteção CSRF (Origin/Host inválido ou ausente).",
    });
    return;
  }

  const parsedLoginBody = passkeyLoginPostBodySchema.safeParse(request.body ?? {});
  if (!parsedLoginBody.success) {
    response.status(400).json({
      success: false,
      message: parsedLoginBody.error.issues[0]?.message ?? "Ação de login por passkey inválida.",
    });
    return;
  }
  const body = parsedLoginBody.data as Record<string, unknown>;
  const action = body.action as string;

  if (action === "CHALLENGE") {
    let config: ReturnType<typeof resolveWebAuthnConfig>;
    try {
      config = resolveWebAuthnConfig();
    } catch (configError: unknown) {
      response.status(500).json({
        success: false,
        message:
          configError instanceof Error
            ? configError.message
            : "Configuração WebAuthn inválida no servidor.",
      });
      return;
    }

    const challenge = generateChallenge();
    const twoFactorChallengeToken =
      typeof body.challengeToken === "string" && body.challengeToken.trim().length > 0
        ? body.challengeToken.trim()
        : null;

    // Valida o 2FA pendente já no CHALLENGE para não prometer passkey inválida.
    if (twoFactorChallengeToken) {
      try {
        const tokenService = getAuthenticationTokenService();
        const identity = tokenService.verifyTwoFactorChallengeToken(twoFactorChallengeToken);
        if (!identity) {
          response.status(401).json({
            success: false,
            message: "Desafio 2FA inválido ou expirado. Realize o login novamente.",
          });
          return;
        }
      } catch {
        response.status(401).json({
          success: false,
          message: "Desafio 2FA inválido ou expirado. Realize o login novamente.",
        });
        return;
      }
    }

    setWebAuthnChallengeCookie(response, {
      purpose: "authenticate",
      userId: null,
      challenge,
      twoFactorChallengeToken,
      exp: Date.now() + WEBAUTHN_CHALLENGE_TTL_MS,
    });

    response.status(200).json({
      success: true,
      message: "Desafio WebAuthn de login gerado.",
      data: {
        challenge,
        rpId: config.rpId,
        rpName: config.rpName,
        origin: config.origin,
      },
    });
    return;
  }

  if (action !== "AUTHENTICATE") {
    response.status(400).json({ success: false, message: "Ação de login por passkey inválida." });
    return;
  }

  const credentialId = typeof body.credentialId === "string" ? body.credentialId.trim() : "";
  const authenticatorData = typeof body.authenticatorData === "string" ? body.authenticatorData.trim() : "";
  const clientDataJSON = typeof body.clientDataJSON === "string" ? body.clientDataJSON.trim() : "";
  const signature = typeof body.signature === "string" ? body.signature.trim() : "";
  const rememberMe = body.rememberMe !== false;

  if (!credentialId || !authenticatorData || !clientDataJSON || !signature) {
    response.status(400).json({
      success: false,
      message: "Dados de autenticação WebAuthn incompletos.",
    });
    return;
  }

  const credLimit = checkRateLimit(
    `passkey-login:cred:${credentialId.slice(0, 64)}`,
    MAX_LOGIN_AUTH_PER_CREDENTIAL,
    FIFTEEN_MINUTES_MS
  );
  if (!credLimit.allowed) {
    sendRateLimitExceeded(response, credLimit.retryAfterSeconds);
    return;
  }

  const challengePayload = consumeWebAuthnChallenge(request, response, "authenticate");
  if (!challengePayload) {
    response.status(400).json({
      success: false,
      message: "Desafio WebAuthn ausente, expirado ou inválido. Solicite um novo desafio.",
    });
    return;
  }

  const passkey = await prisma.userPasskey.findUnique({
    where: { credentialId },
    include: { user: true },
  });
  if (!passkey) {
    response.status(401).json({
      success: false,
      message: "Passkey não reconhecida.",
    });
    return;
  }

  const user = passkey.user;
  const storedPlain = decryptSecret(passkey.publicKey);

  let verified: Awaited<ReturnType<typeof assertWebAuthnAuthentication>>;
  try {
    verified = await assertWebAuthnAuthentication({
      credentialIdB64: credentialId,
      authenticatorDataB64: authenticatorData,
      clientDataJSONB64: clientDataJSON,
      signatureB64: signature,
      expectedChallenge: challengePayload.challenge,
      storedPublicKey: storedPlain,
      storedCounter: passkey.counter,
    });
  } catch (verifyError: unknown) {
    response.status(400).json({
      success: false,
      message:
        verifyError instanceof Error ? verifyError.message : "Verificação WebAuthn de autenticação falhou.",
    });
    return;
  }

  // Se userHandle vier, deve ser o id do usuário dono da credencial.
  const userHandleRaw = typeof body.userHandle === "string" ? body.userHandle : body.userHandle === null ? null : undefined;
  if (typeof userHandleRaw === "string" && userHandleRaw.length > 0) {
    let decodedHandle: string;
    try {
      decodedHandle = base64UrlDecode(userHandleRaw).toString("utf8");
    } catch {
      decodedHandle = "";
    }
    if (decodedHandle !== user.id) {
      response.status(401).json({
        success: false,
        message: "userHandle não confere com a credencial apresentada.",
      });
      return;
    }
  }

  // 2FA pendente encadeado: passkey válida NÃO cria sessão; devolve reemissão do challenge 2FA.
  const pendingTwoFactorToken = challengePayload.twoFactorChallengeToken ?? null;
  if (pendingTwoFactorToken) {
    try {
      const tokenService = getAuthenticationTokenService();
      const identity = tokenService.verifyTwoFactorChallengeToken(pendingTwoFactorToken);
      if (!identity) {
        response.status(401).json({
          success: false,
          message: "Desafio 2FA inválido ou expirado. Realize o login novamente.",
        });
        return;
      }
      let challengeUserId = "";
      identity.provideIdentity((uid) => {
        challengeUserId = uid;
      });
      if (challengeUserId !== user.id) {
        response.status(401).json({
          success: false,
          message: "Desafio 2FA não pertence a esta passkey.",
        });
        return;
      }

      await prisma.userPasskey.update({
        where: { id: passkey.id },
        data: { counter: BigInt(verified.signCount), lastUsedAt: new Date() },
      });

      response.status(200).json({
        success: true,
        requiresTwoFactor: true,
        challengeToken: pendingTwoFactorToken,
        message: "Passkey verificada. Informe o código 2FA para concluir o login.",
      });
      return;
    } catch {
      response.status(401).json({
        success: false,
        message: "Desafio 2FA inválido ou expirado. Realize o login novamente.",
      });
      return;
    }
  }

  if (user.twoFactorEnabled) {
    await prisma.userPasskey.update({
      where: { id: passkey.id },
      data: { counter: BigInt(verified.signCount), lastUsedAt: new Date() },
    });

    const tokenService = getAuthenticationTokenService();
    const freshChallenge = tokenService.createTwoFactorChallengeToken(
      user.id,
      user.email,
      5 * 60 * 1000,
      user.tokenVersion ?? 0
    );
    response.status(200).json({
      success: true,
      requiresTwoFactor: true,
      challengeToken: freshChallenge,
      message: "Passkey verificada. Informe o código 2FA para concluir o login.",
    });
    return;
  }

  await prisma.userPasskey.update({
    where: { id: passkey.id },
    data: { counter: BigInt(verified.signCount), lastUsedAt: new Date() },
  });

  const tokenService = getAuthenticationTokenService();
  const currentTokenVersion = user.tokenVersion ?? 0;
  const validityDays = rememberMe ? DEFAULT_SESSION_VALIDITY_DAYS : 1;
  const maxAgeSeconds = rememberMe
    ? PERSISTENT_SESSION_MAX_AGE_SECONDS
    : SHORT_SESSION_MAX_AGE_SECONDS;

  const sessionJti = generateSessionId();
  const sessionExpiresAt = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000);
  const isSessionRegistered = await registerSession(prisma, {
    userId: user.id,
    jti: sessionJti,
    userAgent: extractUserAgentHeader(request),
    ip: clientIp,
    expiresAt: sessionExpiresAt,
  });

  const sessionToken = tokenService.createSessionToken(
    user.id,
    user.email,
    validityDays,
    currentTokenVersion,
    isSessionRegistered ? sessionJti : undefined
  );
  setSessionCookie(response, sessionToken, maxAgeSeconds);

  const mobilePair = await issueMobileSession(prisma, {
    userId: user.id,
    email: user.email,
    tokenVersion: currentTokenVersion,
    rememberMe,
    userAgent: extractUserAgentHeader(request),
    ip: clientIp,
  });

  response.status(200).json({
    success: true,
    requiresTwoFactor: false,
    message: "Autenticação por passkey realizada com sucesso.",
    rememberMeEffective: rememberMe,
    ...(mobilePair ? { mobileSession: serializeMobileSession(mobilePair) } : {}),
    user: { id: user.id, email: user.email, fullName: user.fullName },
  });
}
