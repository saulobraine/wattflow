-- Add mobile_session_families (F3C R1-03, gerado offline em 2026-12-09).
-- Deploy atual usa `prisma db push` no startup do container (docker-entrypoint.sh),
-- que cobre esta tabela a partir de prisma/schema.prisma. Este SQL e complementar:
-- so aplicar via `prisma migrate deploy` quando migration_lock.toml for adotado.

-- CreateTable
CREATE TABLE "mobile_session_families" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionJti" TEXT NOT NULL,
    "currentRefreshHash" TEXT NOT NULL,
    "currentRefreshEnc" TEXT NOT NULL,
    "predecessorRefreshHash" TEXT,
    "predecessorGraceUntil" TIMESTAMP(3),
    "predecessorUsedAt" TIMESTAMP(3),
    "consumedRefreshHashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rememberMe" BOOLEAN NOT NULL DEFAULT true,
    "tokenVersion" INTEGER NOT NULL,
    "accessExpiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastRotatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mobile_session_families_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mobile_session_families_sessionJti_key" ON "mobile_session_families"("sessionJti");

-- CreateIndex
CREATE INDEX "mobile_session_families_userId_revokedAt_idx" ON "mobile_session_families"("userId", "revokedAt");

-- AddForeignKey
ALTER TABLE "mobile_session_families" ADD CONSTRAINT "mobile_session_families_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

