-- Potência total instalada dos painéis (Wp) para a previsão de geração solar diária.
-- O deploy deste projeto usa `prisma db push` (schema e a fonte de verdade).
-- Esta migracao e complementar, para um pipeline futuro de `prisma migrate deploy`.
-- Default 0 = não configurado: sem fonte confiável do total de painéis, a previsão
-- usa apenas o teto de entrada solar do dispositivo.
ALTER TABLE "user_configurations"
    ADD COLUMN IF NOT EXISTS "solarPanelCapacityWatts" INTEGER NOT NULL DEFAULT 0;
