/**
 * Integração sample-and-hold da potência solar (kWh) e, opcionalmente, da
 * economia (kWh × tarifa vigente em cada amostra). Cada amostra vale até a
 * seguinte, com gap limitado a 2h — mesma convenção do AnalyticalReportService.
 * ponytail: sem cauda após a última amostra; adicionar quando a cauda virar
 * requisito de faturamento.
 */
export function integrateSolarEnergyKwh(
  logs: Array<{ solarInputWatts: number; executedAt: Date }>,
  rateForTimestamp?: (timestamp: Date) => number
): { kwh: number; savingsBrl: number } {
  const sortedLogs = [...logs].sort(
    (a, b) => a.executedAt.getTime() - b.executedAt.getTime()
  );
  let kwh = 0;
  let savingsBrl = 0;
  for (let i = 0; i < sortedLogs.length - 1; i++) {
    const current = sortedLogs[i];
    const deltaHours = Math.min(
      Math.max(
        (sortedLogs[i + 1].executedAt.getTime() - current.executedAt.getTime()) / 3_600_000,
        0
      ),
      2
    );
    const stepKwh = (Math.max(0, current.solarInputWatts) * deltaHours) / 1000;
    kwh += stepKwh;
    savingsBrl += stepKwh * (rateForTimestamp ? rateForTimestamp(current.executedAt) : 0);
  }
  return { kwh, savingsBrl };
}
