-- Toggles individuais por canal de notificação (Telegram/WhatsApp), alem do master isNotificationActive.
-- O deploy deste projeto usa `prisma db push` (schema e a fonte de verdade).
-- Esta migracao e complementar, para um pipeline futuro de `prisma migrate deploy`.
ALTER TABLE "user_configurations"
    ADD COLUMN IF NOT EXISTS "isTelegramActive" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS "isWhatsAppActive" BOOLEAN NOT NULL DEFAULT true;
