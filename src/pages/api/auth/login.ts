import type { NextApiRequest, NextApiResponse } from "next";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "64kb",
    },
  },
};
import { prisma } from "../../../infrastructure/database/prismaClient";
import { UserEmail } from "../../../domain/values/UserEmail";
import { HashedPassword } from "../../../domain/values/HashedPassword";
import { DEFAULT_SESSION_VALIDITY_DAYS } from "../../../domain/services/AuthenticationTokenService";
import {
  getAuthenticationTokenService,
  PERSISTENT_SESSION_MAX_AGE_SECONDS,
  setSessionCookie,
  SHORT_SESSION_MAX_AGE_SECONDS,
  extractUserAgentHeader,
} from "../../../infrastructure/auth/sessionHelper";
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
import { loginBodySchema } from "../../../infrastructure/security/apiSchemas";

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS_PER_IP = 20;
const MAX_LOGIN_ATTEMPTS_PER_ACCOUNT = 5;

// Hash dummy de 16B salt + 64B digest (hex) para equalizar custo de CPU scrypt quando o e-mail não existe (SEC-14)
const DUMMY_PASSWORD_HASH = new HashedPassword(
  `${"7a3f9c1b5e8d2046a1b2c3d4e5f60718"}:${"8f4e2d1c9b7a60514233241506f7e8d9".repeat(4)}`
);

interface LoginResponseBody {
  success: boolean;
  message: string;
  requiresTwoFactor?: boolean;
  challengeToken?: string;
  user?: {
    id: string;
    email: string;
    fullName?: string | null;
  };
  rememberMeEffective?: boolean;
  mobileSession?: MobileSessionResponse;
}

export default async function handleLogin(
  request: NextApiRequest,
  response: NextApiResponse<LoginResponseBody>
): Promise<void> {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "POST") {
    response.setHeader("Allow", ["POST"]);
    response.status(405).json({ success: false, message: "Método não permitido." });
    return;
  }

  const clientIp = extractClientIp(request);
  const ipLimit = checkRateLimit(`login:ip:${clientIp}`, MAX_LOGIN_ATTEMPTS_PER_IP, FIFTEEN_MINUTES_MS);
  if (!ipLimit.allowed) {
    sendRateLimitExceeded(
      response,
      ipLimit.retryAfterSeconds,
      "Muitas tentativas de login a partir deste IP. Aguarde antes de tentar novamente."
    );
    return;
  }

  let tokenService: ReturnType<typeof getAuthenticationTokenService>;
  try {
    tokenService = getAuthenticationTokenService();
  } catch (authConfigError: unknown) {
    const errorMessage =
      authConfigError instanceof Error
        ? authConfigError.message
        : "Erro de configuração de autenticação no servidor.";
    response.status(500).json({
      success: false,
      message: errorMessage,
    });
    return;
  }

  const parsedBody = loginBodySchema.safeParse(request.body ?? {});
  if (!parsedBody.success) {
    response.status(400).json({
      success: false,
      message: "E-mail ou senha em formato inválido.",
    });
    return;
  }

  const { email, password } = parsedBody.data;
  const rememberMe = parsedBody.data.rememberMe !== false;

  let userEmail: UserEmail;
  try {
    userEmail = new UserEmail(email);
  } catch {
    response.status(400).json({
      success: false,
      message: "E-mail ou senha em formato inválido.",
    });
    return;
  }

  let normalizedEmail = "";
  userEmail.transferEmail((e) => {
    normalizedEmail = e;
  });

  const accountLimit = checkRateLimit(
    `login:acct:${normalizedEmail}`,
    MAX_LOGIN_ATTEMPTS_PER_ACCOUNT,
    FIFTEEN_MINUTES_MS
  );
  if (!accountLimit.allowed) {
    sendRateLimitExceeded(
      response,
      accountLimit.retryAfterSeconds,
      "Muitas tentativas de login para esta conta. Aguarde antes de tentar novamente."
    );
    return;
  }

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (!user) {
    await DUMMY_PASSWORD_HASH.matchesPlaintextCandidate(password);
    response.status(401).json({
      success: false,
      message: "Credenciais de acesso incorretas.",
    });
    return;
  }

  const hashedPassword = new HashedPassword(user.passwordHash);
  const isValidPassword = await hashedPassword.matchesPlaintextCandidate(password);

  if (!isValidPassword) {
    response.status(401).json({
      success: false,
      message: "Credenciais de acesso incorretas.",
    });
    return;
  }

  const currentTokenVersion = user.tokenVersion ?? 0;

  if (user.twoFactorEnabled) {
    const challengeToken = tokenService.createTwoFactorChallengeToken(
      user.id,
      user.email,
      5 * 60 * 1000,
      currentTokenVersion
    );
    response.status(200).json({
      success: true,
      requiresTwoFactor: true,
      challengeToken,
      message: "Verificação em duas etapas necessária. Informe o código de 6 dígitos do autenticador.",
    });
    return;
  }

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
    message: "Autenticação realizada com sucesso.",
    rememberMeEffective: rememberMe,
    ...(mobilePair ? { mobileSession: serializeMobileSession(mobilePair) } : {}),
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
    },
  });
}
