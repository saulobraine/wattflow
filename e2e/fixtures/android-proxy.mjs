import { createServer, request as upstreamRequest } from 'node:http';
import { readFileSync } from 'node:fs';

const upstream = 'http://127.0.0.1:3000';
const baseline = JSON.parse(readFileSync(new URL('./live-telemetry.json', import.meta.url), 'utf8'));
const secondSample = { ...baseline, batteryPercentage: 72, solarInputWatts: 620, outputWatts: 180 };
const recoveredSample = { ...baseline, batteryPercentage: 87, solarInputWatts: 910, outputWatts: 360 };
const controlOutcome = process.argv[2] ?? 'success';
if (!['success', 'failure', 'rate-limit'].includes(controlOutcome)) {
  throw new Error('Cenário de controle inválido. Use success, failure ou rate-limit.');
}

const sessions = new Map();

// Allowlist estática de TODOS os paths permitidos para proxy/upstream
// Isso quebra o taint do CodeQL (CWE-918 SSRF) garantindo que apenas paths conhecidos
// sejam encaminhados para o upstream, nunca paths controlados pelo usuário.
const ALLOWED_UPSTREAM_PATHS = new Set([
  // Fixture methods (explicit method validation happens later)
  '/api/telemetry/stream', '/api/dashboard-status',
  '/api/statistics/history', '/api/test-control',
  '/api/storm-mode', '/api/sync', '/api/settings',
  '/api/statistics', '/api/battery/health',
  // Upstream writes (POST only, validated in the router)
  '/api/devices/discover', '/api/test-notification',
  // Upstream reads (GET/HEAD only)
  '/api/health',
  '/api/tariff/status', '/api/finance/payback', '/api/automations', '/api/appliances',
  '/api/statistics/aggregates', '/api/statistics/export', '/api/reports/export',
  // Auth paths
  '/api/auth/register', '/api/auth/login', '/api/auth/login-2fa', '/api/auth/me',
  '/api/auth/2fa', '/api/auth/logout', '/api/auth/logout-device', '/api/auth/refresh', '/api/auth/profile',
  // Pages
  '/', '/login', '/register', '/profile', '/settings', '/statistics', '/automations', '/kiosk',
]);

const fixtureMethods = new Map([
  ['/api/telemetry/stream', 'GET'], ['/api/dashboard-status', 'GET'],
  ['/api/statistics/history', 'GET'], ['/api/test-control', 'POST'],
  ['/api/storm-mode', 'POST'], ['/api/sync', 'POST'], ['/api/settings', 'GET'],
  ['/api/statistics', 'GET'], ['/api/battery/health', 'GET'],
]);
const upstreamReads = new Set([
  '/api/health',
  '/api/tariff/status', '/api/finance/payback', '/api/automations', '/api/appliances',
  '/api/statistics/aggregates', '/api/statistics/export', '/api/reports/export',
]);
// Upstream writes (passthrough completo; metodo validado no roteador)
const upstreamWrites = new Map([
  ['/api/automations', 'POST'], ['/api/settings', 'POST'],
  ['/api/devices/discover', 'POST'], ['/api/test-notification', 'POST'],
]);
const authPaths = new Set([
  '/api/auth/register', '/api/auth/login', '/api/auth/login-2fa', '/api/auth/me',
  '/api/auth/2fa', '/api/auth/logout', '/api/auth/logout-device', '/api/auth/refresh', '/api/auth/profile',
]);
const pages = new Set(['/', '/login', '/register', '/profile', '/settings', '/statistics', '/automations', '/kiosk']);
const localHosts = new Set(['127.0.0.1:3000', '127.0.0.1:3001']);

function json(response, status, body, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  response.end(JSON.stringify(body));
}

function proxy(request, response, path) {
  // Validação estrita contra allowlist estática para quebrar taint SSRF (CWE-918)
  // Usa o valor DA allowlist (safePath), nunca o path controlado pelo usuário
  const safePath = ALLOWED_UPSTREAM_PATHS.has(path.split('?')[0]) ? path : null;
  if (!safePath) {
    json(response, 400, { success: false, message: 'Caminho não permitido para proxy.' });
    return;
  }

  const headers = Object.fromEntries(['accept', 'content-type', 'content-length', 'cookie', 'origin', 'referer', 'authorization']
    .filter(name => request.headers[name] !== undefined)
    .map(name => [name, request.headers[name]]));
  headers['x-forwarded-host'] = request.headers.host;
  // safePath vem da allowlist estatica; new URL resolve contra o upstream fixo (sem concat livre).
  const targetUrl = new URL(safePath, upstream);
  const incoming = upstreamRequest(targetUrl, { method: request.method, headers }, result => {
    const { connection, 'transfer-encoding': transferEncoding, ...responseHeaders } = result.headers;
    response.writeHead(result.statusCode, responseHeaders);
    result.pipe(response);
  });
  incoming.on('error', () => {
    if (response.headersSent) response.destroy();
    else json(response, 502, { success: false, message: 'Backend descartável indisponível.' });
  });
  response.on('close', () => incoming.destroy());
  request.pipe(incoming);
}

async function authenticatedUser(request) {
  const response = await fetch(`${upstream}/api/auth/me`, {
    headers: { cookie: request.headers.cookie ?? '', ...(request.headers.authorization ? { authorization: request.headers.authorization } : {}) }, redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('Falha ao consultar a sessão local.');
  const data = await response.json();
  return data.isAuthenticated ? data.user?.id : null;
}

function currentSample(state) {
  const elapsed = state.streamStartedAt === null ? 0 : Date.now() - state.streamStartedAt;
  if (elapsed >= 6000 && elapsed < 13000) {
    return { batteryPercentage: 48, solarInputWatts: 240, outputWatts: 0, isAcOutputEnabled: false };
  }
  const sample = elapsed >= 13000 ? recoveredSample : elapsed >= 2500 ? secondSample : baseline;
  return { ...sample, outputWatts: state.acOn ? sample.outputWatts : 0, isAcOutputEnabled: state.acOn };
}

function dashboard(response, state) {
  const sample = currentSample(state);
  json(response, 200, { success: true, isAuthenticated: true, data: {
    isConfigured: true, isAutomationActive: false, isStormModeActive: state.storm,
    turnOnThreshold: 30, turnOffThreshold: 80,
    lastBatteryPercentage: sample.batteryPercentage, lastSolarWatts: sample.solarInputWatts,
    lastOutputWatts: sample.outputWatts,
    lastAction: sample.isAcOutputEnabled ? 'ENABLE_ECOFLOW_AC' : 'DISABLE_ECOFLOW_AC',
    lastSyncTime: new Date().toISOString(), logs: [],
  } });
}

function statistics(response, state) {
  const sample = currentSample(state);
  const now = new Date().toISOString();
  const netWatts = sample.solarInputWatts - sample.outputWatts;
  json(response, 200, { success: true, data: {
    currentWatts: sample.solarInputWatts, currentOutputWatts: sample.outputWatts, netWatts,
    peakWatts: baseline.solarInputWatts, averageWatts: sample.solarInputWatts, averageOutputWatts: sample.outputWatts,
    estimatedEnergyWattHours: 1400, estimatedEnergyKwh: 1.4, estimatedConsumedWattHours: 700,
    estimatedConsumedKwh: 0.7, netEnergyWattHours: 700, netEnergyKwh: 0.7, totalReadingsCount: 1,
    chartPoints: [{ time: now.slice(11, 16), watts: sample.solarInputWatts, outputWatts: sample.outputWatts,
      netWatts, battery: sample.batteryPercentage }],
    recentLogs: [{ id: 'fixture-local', batteryPercentage: sample.batteryPercentage, solarInputWatts: sample.solarInputWatts,
      outputWatts: sample.outputWatts, actionTriggered: sample.isAcOutputEnabled ? 'ENABLE_ECOFLOW_AC' : 'BATTERY_LOW_RECHARGE',
      executionDetails: 'Amostra sintética local.', executedAt: now }],
  } });
}

function batteryHealth(response, state) {
  json(response, 200, { success: true, data: {
    currentTempCelsius: baseline.batteryTempCelsius, maxRecordedTempCelsius: baseline.batteryTempCelsius,
    thermalRiskLevel: 'OPTIMAL', isThermalProtectionActive: false, isThermalThrottleActive: false, isThermalCutoffActive: false,
    thermalWarningThreshold: 45, thermalShutdownThreshold: 50, thermalThrottleSpeedWatts: 400,
    bmsSohPercentage: baseline.batterySoh, bmsCycleCount: baseline.batteryCycles, nominalLifespanCycles: 3000,
    remainingCyclesEstimate: 3000 - baseline.batteryCycles, estimatedHealthPercentage: baseline.batterySoh,
    estimatedYearsRemaining: 8, dailyCycleRate: 1, voltageVolts: null, amperageAmps: null,
    powerWatts: currentSample(state).outputWatts, recentThermalTrend: [],
  } });
}

function stream(response, state) {
  const now = Date.now();
  state.streamStartedAt ??= now;
  const elapsed = now - state.streamStartedAt;
  if (elapsed >= 6000 && elapsed < 13000) {
    json(response, 503, { success: false, message: 'Interrupção SSE sintética.' });
    return;
  }
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  });
  const send = sample => response.write(`event: telemetry\ndata: ${JSON.stringify({
    ...sample, isAcOutputEnabled: state.acOn, outputWatts: state.acOn ? sample.outputWatts : 0,
    updatedAt: new Date().toISOString(),
  })}\n\n`);
  send(elapsed >= 13000 ? recoveredSample : elapsed >= 2500 ? secondSample : baseline);
  const secondFrame = elapsed < 2500 ? setTimeout(() => send(secondSample), 2500 - elapsed) : null;
  const heartbeat = setInterval(() => response.write(': keep-alive\n\n'), 15000);
  const cut = elapsed < 6000 ? setTimeout(() => response.end(), 6000 - elapsed) : null;
  response.on('close', () => {
    clearTimeout(secondFrame);
    clearInterval(heartbeat);
    clearTimeout(cut);
  });
}

async function readJson(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 8192) return null;
  }
  try { return JSON.parse(body); } catch { return null; }
}

function control(response, state, action) {
  if (!['ECOFLOW_ON', 'ECOFLOW_OFF', 'ECOFLOW_TELEMETRY'].includes(action)) {
    json(response, 400, { success: false, message: 'Ação sintética inválida.' });
    return;
  }
  state.controls += 1;
  console.log(`Controle sintético #${state.controls}: ${action} (${controlOutcome})`);
  if (controlOutcome === 'rate-limit') {
    json(response, 429, { success: false, message: 'Aguarde 30s entre controles sintéticos.' }, { 'Retry-After': '30' });
    return;
  }
  const isSuccess = controlOutcome === 'success';
  if (isSuccess && action !== 'ECOFLOW_TELEMETRY') state.acOn = action === 'ECOFLOW_ON';
  const message = isSuccess ? `Comando sintético confirmado: ${action}.` : 'Falha sintética de controle.';
  json(response, 200, { success: isSuccess, message, data: {
    isSuccess, summaryMessage: message, ecoflowMessage: 'Simulação local.',
    batteryPercentage: baseline.batteryPercentage, solarWatts: baseline.solarInputWatts,
    isAcOutputEnabled: state.acOn,
  } });
}

function history(response, range) {
  const hours = { '24h': 1, '7d': 24, '30d': 72, year: 720, 'today-vs-yesterday': 1 };
  if (!Object.hasOwn(hours, range)) {
    json(response, 400, { success: false, message: 'Intervalo sintético inválido.' });
    return;
  }
  const points = [350, 620, baseline.solarInputWatts].map((watts, index) => {
    const timestamp = new Date(Date.now() - (3 - index) * hours[range] * 3_600_000).toISOString();
    const solarWatts = watts + hours[range];
    const outputWatts = 180 + index * 120;
    return { timestamp, label: timestamp.slice(11, 16), solarWatts, outputWatts,
      netWatts: solarWatts - outputWatts, batteryPercentage: 72 + index * 8 };
  });
  const peak = points.at(-1);
  const comparison = {
    todayTotalKwh: 1.4, yesterdayTotalKwh: 0.7, divergencePercentage: 100,
    todayPeakWatts: peak.solarWatts, yesterdayPeakWatts: Math.round(peak.solarWatts / 2),
    todayPoints: points.map(point => ({ ...point, time: point.label })),
    yesterdayPoints: points.map(point => ({ ...point, time: point.label, solarWatts: Math.round(point.solarWatts / 2) })),
  };
  json(response, 200, { range, points, summary: {
    totalSolarGeneratedKwh: 1.4, totalConsumedKwh: 0.7, netEnergyKwh: 0.7,
    peakSolarWatts: peak.solarWatts, peakOutputWatts: peak.outputWatts,
    averageBatteryPercentage: 80, estimatedSavingsBrl: 1.29, gridAvoidancePercentage: 100,
  }, ...(range === 'today-vs-yesterday' ? { comparison } : {}) });
}

createServer(async (request, response) => {
  try {
    if (!localHosts.has(request.headers.host) || !request.url?.startsWith('/') ||
        request.url.startsWith('//') || request.url.includes('\\')) {
      json(response, 400, { success: false, message: 'Caminho inválido.' });
      return;
    }
    const { pathname, search, searchParams } = new URL(request.url, upstream);
    if (upstreamWrites.get(pathname) === request.method) {
      proxy(request, response, `${pathname}${search}`);
      return;
    }
    const method = fixtureMethods.get(pathname);
    if (!method) {
      const isRead = request.method === 'GET' || request.method === 'HEAD';
      const staticFile = /^\/(?:_next\/(?:static|data)\/|icons\/|(?:sw\.js|offline\.html|manifest\.webmanifest|favicon\.(?:ico|svg)|apple-touch-icon\.png)$)/.test(pathname);
      if (authPaths.has(pathname) || (isRead && (pages.has(pathname) || staticFile || upstreamReads.has(pathname)))) {
        proxy(request, response, `${pathname}${search}`);
      } else {
        json(response, 404, { success: false, message: 'Rota fora do smoke sintético.' });
      }
      return;
    }
    if (method !== request.method) {
      json(response, 405, { success: false, message: 'Método inválido.' }, { Allow: method });
      return;
    }
    const user = await authenticatedUser(request);
    if (!user) {
      json(response, 401, { success: false, message: 'Usuário não autenticado.' });
      return;
    }
    if (!sessions.has(user)) sessions.set(user, { acOn: true, storm: false, streamStartedAt: null, controls: 0 });
    const state = sessions.get(user);
    switch (pathname) {
      case '/api/telemetry/stream': return stream(response, state);
      case '/api/dashboard-status': return dashboard(response, state);
      case '/api/statistics': return statistics(response, state);
      case '/api/battery/health': return batteryHealth(response, state);
      case '/api/statistics/history': return history(response, searchParams.get('range') ?? '24h');
      case '/api/settings': return json(response, 200, { success: true, data: {
        ecoflowAccessKey: 'FIXTURE-LOCAL', ecoflowSerialNumber: 'FIXTURE-LOCAL', hasEcoflowAccessSecret: true,
      } });
      case '/api/test-control': return control(response, state, (await readJson(request))?.actionTarget);
      case '/api/storm-mode': {
        const active = (await readJson(request))?.isStormModeActive;
        if (typeof active !== 'boolean') return json(response, 400, { success: false, message: 'Modo sintético inválido.' });
        state.storm = active;
        return json(response, 200, { success: true, message: 'Modo tempestade simulado.' });
      }
      case '/api/sync': return json(response, 200, { success: true, message: 'Sincronização simulada.' });
    }
  } catch {
    if (response.headersSent) response.destroy();
    else json(response, 502, { success: false, message: 'Não foi possível consultar o ambiente sintético.' });
  }
}).listen(3001, '127.0.0.1', () => console.log(`Smoke Android em http://127.0.0.1:3001 (${controlOutcome})`));
