-- Armazena previsao solar multi-dia (nascer/por do sol para 7 dias) como fallback resiliente
-- O deploy deste projeto usa `prisma db push` (schema e a fonte de verdade).
-- Esta migracao e complementar, para um pipeline futuro de `prisma migrate deploy`.
ALTER TABLE "user_configurations" ADD COLUMN IF NOT EXISTS "solarForecastData" JSONB;