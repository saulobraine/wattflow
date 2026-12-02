-- Retenção de longo prazo da telemetria: agregados horário e diário.
-- O deploy deste projeto usa `prisma db push` (schema é a fonte de verdade).
-- Esta migração é complementar, para um pipeline futuro de `prisma migrate deploy`.
CREATE TABLE IF NOT EXISTS "telemetry_hourly_aggregates" (
    "id" TEXT NOT NULL,
    "userConfigurationId" TEXT NOT NULL,
    "bucketStart" TIMESTAMP(3) NOT NULL,
    "avgSolarInputWatts" DOUBLE PRECISION NOT NULL,
    "avgOutputWatts" DOUBLE PRECISION NOT NULL,
    "avgBatteryPercentage" DOUBLE PRECISION NOT NULL,
    "avgBatteryTempCelsius" DOUBLE PRECISION,
    "minSoc" INTEGER,
    "maxSoc" INTEGER,
    "minTempCelsius" DOUBLE PRECISION,
    "maxTempCelsius" DOUBLE PRECISION,
    "solarKwh" DOUBLE PRECISION NOT NULL,
    "consumptionKwh" DOUBLE PRECISION NOT NULL,
    "sampleCount" INTEGER NOT NULL,
    "acOnMinutes" INTEGER NOT NULL,
    "firstAt" TIMESTAMP(3) NOT NULL,
    "lastAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "telemetry_hourly_aggregates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "telemetry_hourly_aggregates_userConfigurationId_fkey"
        FOREIGN KEY ("userConfigurationId") REFERENCES "user_configurations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "telemetry_hourly_aggregates_userConfigurationId_bucketStart_key"
    ON "telemetry_hourly_aggregates"("userConfigurationId", "bucketStart");
CREATE INDEX IF NOT EXISTS "telemetry_hourly_aggregates_bucketStart_idx"
    ON "telemetry_hourly_aggregates"("bucketStart");

CREATE TABLE IF NOT EXISTS "telemetry_daily_aggregates" (
    "id" TEXT NOT NULL,
    "userConfigurationId" TEXT NOT NULL,
    "bucketStart" TIMESTAMP(3) NOT NULL,
    "avgSolarInputWatts" DOUBLE PRECISION NOT NULL,
    "avgOutputWatts" DOUBLE PRECISION NOT NULL,
    "avgBatteryPercentage" DOUBLE PRECISION NOT NULL,
    "avgBatteryTempCelsius" DOUBLE PRECISION,
    "minSoc" INTEGER,
    "maxSoc" INTEGER,
    "minTempCelsius" DOUBLE PRECISION,
    "maxTempCelsius" DOUBLE PRECISION,
    "solarKwh" DOUBLE PRECISION NOT NULL,
    "consumptionKwh" DOUBLE PRECISION NOT NULL,
    "sampleCount" INTEGER NOT NULL,
    "acOnMinutes" INTEGER NOT NULL,
    "firstAt" TIMESTAMP(3) NOT NULL,
    "lastAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "telemetry_daily_aggregates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "telemetry_daily_aggregates_userConfigurationId_fkey"
        FOREIGN KEY ("userConfigurationId") REFERENCES "user_configurations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "telemetry_daily_aggregates_userConfigurationId_bucketStart_key"
    ON "telemetry_daily_aggregates"("userConfigurationId", "bucketStart");
CREATE INDEX IF NOT EXISTS "telemetry_daily_aggregates_bucketStart_idx"
    ON "telemetry_daily_aggregates"("bucketStart");
