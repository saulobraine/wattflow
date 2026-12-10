-- Potência total instalada dos painéis (Wp) para a previsão de geração solar diária.
-- O deploy deste projeto usa `prisma db push` (schema e a fonte de verdade).
-- Esta migracao e complementar, para um pipeline futuro de `prisma migrate deploy`.
-- Default 1200 = hardware declarado em Parâmetros/CAPEX (4x painéis 300W + Delta Pro).
ALTER TABLE "user_configurations"
    ADD COLUMN IF NOT EXISTS "solarPanelCapacityWatts" INTEGER NOT NULL DEFAULT 1200;
