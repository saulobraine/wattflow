-- Colunas avançadas de UserConfiguration (fase "estático -> dinâmico").
-- O deploy deste projeto usa `prisma db push` (schema é a fonte de verdade).
-- Esta migração é complementar, para um pipeline futuro de `prisma migrate deploy`
-- (que exigiria um baseline próprio do schema já existente).
ALTER TABLE "user_configurations"
    ADD COLUMN IF NOT EXISTS "hysteresisWindowMinutes" INTEGER NOT NULL DEFAULT 12,
    ADD COLUMN IF NOT EXISTS "dailyReportMetricGeneration" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS "dailyReportMetricSavings" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS "dailyReportMetricAtsCycles" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS "dailyReportMetricSoc" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS "criticalAlertChannel" TEXT NOT NULL DEFAULT '#wattflow-alertas-criticos';
