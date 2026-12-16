import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VENTUSKY_DATA_SOURCES } from './src/data/ventuskyCatalog.ts';
import type { AltitudeLevel, NwpModelId } from './src/types/platform.ts';
import {
  AiBackendError,
  getAiBackendStatus,
  runArthurChat,
  runIntelligenceAnalysis,
} from './server/aiService.ts';
import {
  listApiKeys,
  mintApiKey,
  revokeApiKey,
  verifyBearerApiKey,
} from './server/apiKeyService.ts';
import {
  getActivePlanLimits,
  getBillingSummary,
  incrementUsageCounter,
  processUnifiedCheckout,
  updateBillingPortal,
  verifyAndProcessStripeWebhook,
} from './server/billingService.ts';
import {
  getAllOsintFeeds,
  getCctvFeeds,
  getEarthquakes,
  getFlights,
  getMaritime,
  getNewsEvents,
  getSatellites,
  getSpaceWeather,
  getSubseaCablesAndOutages,
  getWildfires,
} from './server/osintService.ts';
import {
  runCveRecon,
  runDnsRecon,
  runEmailPostureRecon,
  runInternetDbRecon,
  runIocReputationRecon,
  runIpRecon,
  runRdapRecon,
  runServiceProbe,
  runSslRecon,
  runWaybackRecon,
} from './server/reconService.ts';
import { getRadarFrames, getWeatherGrid, getWeatherPoint } from './server/weatherService.ts';
import {
  fetchAllowlistedTile,
  fetchRainViewerTile,
  isValidTileProvider,
} from './server/tileService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Stripe Webhook must read raw request body before express.json()
app.post('/api/billing/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  try {
    const rawBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const result = verifyAndProcessStripeWebhook(
      rawBuf,
      typeof req.headers['stripe-signature'] === 'string' ? req.headers['stripe-signature'] : undefined,
    );
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Webhook verification failed' });
  }
});

app.use(express.json({ limit: '1mb' }));

// Weather & Ventusky NWP / Radar Routes
app.get('/api/weather/grid', async (req, res) => {
  try {
    const model = (String(req.query.model || 'auto') as NwpModelId) || 'auto';
    const altitude = (String(req.query.alt || 'surface') as AltitudeLevel) || 'surface';
    const hourOffset = Number(req.query.hour ?? 0) || 0;
    const grid = await getWeatherGrid(model, altitude, hourOffset);
    res.json(grid);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Weather grid error' });
  }
});

app.get('/api/weather/point', async (req, res) => {
  try {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      res.status(400).json({ error: 'Valid lat (-90..90) and lon (-180..180) required' });
      return;
    }
    const model = (String(req.query.model || 'auto') as NwpModelId) || 'auto';
    const altitude = (String(req.query.alt || 'surface') as AltitudeLevel) || 'surface';
    const label = typeof req.query.label === 'string' ? req.query.label.slice(0, 80) : undefined;
    const point = await getWeatherPoint(lat, lon, model, altitude, label);
    res.json(point);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Point weather lookup failed' });
  }
});

app.get('/api/radar/frames', async (_req, res) => {
  try {
    const radar = await getRadarFrames();
    res.json(radar);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Radar feed failed' });
  }
});

app.get('/api/sources', (_req, res) => {
  res.json(VENTUSKY_DATA_SOURCES);
});

// Geocoding proxy (Open-Meteo Geocoding API)
app.get('/api/geocode', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2 || q.length > 80) {
      res.status(400).json({ error: 'Search query must be 2-80 characters' });
      return;
    }
    const r = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!r.ok) throw new Error(`Geocoding HTTP ${r.status}`);
    const data = await r.json();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Geocoding failed' });
  }
});

// OSIRIS OSINT Geospatial Feed Routes
app.get('/api/osint/all', async (_req, res) => {
  try {
    const bundle = await getAllOsintFeeds();
    res.json(bundle);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'OSINT bundle error' });
  }
});

// High-Resolution 10m Natural Earth TopoJSON Route (loaded on demand for deep zoom)
app.get('/api/geo/highres', (_req, res) => {
  try {
    const filePath = path.resolve(__dirname, 'node_modules/world-atlas/countries-10m.json');
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: '10m vector dataset not found' });
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'High-res geo load failed' });
  }
});

// Allowlisted Satellite Photography, OpenStreetMap, Terrain & Radar Tile Proxy (CORS-safe for WebGL & Canvas)
app.get('/api/tiles/rainviewer/:z/:x/:y', async (req, res) => {
  try {
    const radarPath = String(req.query.path || '');
    const z = Number(req.params.z);
    const x = Number(req.params.x);
    const y = Number(req.params.y);
    const { data, contentType } = await fetchRainViewerTile(radarPath, z, x, y);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.send(data);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Radar tile unavailable' });
  }
});

app.get('/api/tiles/:provider/:z/:x/:y', async (req, res) => {
  try {
    const provider = String(req.params.provider || '');
    if (!isValidTileProvider(provider)) {
      res.status(400).json({ error: 'Unsupported tile provider' });
      return;
    }
    const z = Number(req.params.z);
    const x = Number(req.params.x);
    const y = Number(req.params.y);
    const { data, contentType } = await fetchAllowlistedTile(provider, z, x, y);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(data);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Tile unavailable' });
  }
});

app.get('/api/osint/flights', async (_req, res) => {
  try {
    res.json(await getFlights());
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Flights feed failed' });
  }
});
app.get('/api/osint/satellites', async (_req, res) => {
  try {
    res.json(await getSatellites());
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Satellites feed failed' });
  }
});
app.get('/api/osint/quakes', async (_req, res) => {
  try {
    res.json(await getEarthquakes());
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Earthquakes feed failed' });
  }
});
app.get('/api/osint/fires', async (_req, res) => {
  try {
    res.json(await getWildfires());
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Wildfires feed failed' });
  }
});
app.get('/api/osint/maritime', (_req, res) => res.json(getMaritime()));
app.get('/api/osint/cctv', (_req, res) => res.json(getCctvFeeds()));
app.get('/api/osint/news', async (_req, res) => {
  try {
    res.json(await getNewsEvents());
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'News feed failed' });
  }
});
app.get('/api/osint/spaceweather', async (_req, res) => {
  try {
    res.json(await getSpaceWeather());
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Space weather feed failed' });
  }
});
app.get('/api/osint/cables', (_req, res) => res.json(getSubseaCablesAndOutages()));

// OSIRIS Built-in RECON & Threat Intel Routes
app.post('/api/recon/:tool', async (req, res) => {
  try {
    const tool = String(req.params.tool || '');
    const target = String(req.body?.target || '').trim();
    if (!target) {
      res.status(400).json({ error: 'Target input is required' });
      return;
    }

    switch (tool) {
      case 'dns':
        res.json(await runDnsRecon(target));
        return;
      case 'rdap':
        res.json(await runRdapRecon(target));
        return;
      case 'ssl':
        res.json(await runSslRecon(target));
        return;
      case 'ip':
        res.json(await runIpRecon(target));
        return;
      case 'internetdb':
        res.json(await runInternetDbRecon(target));
        return;
      case 'ioc':
        res.json(await runIocReputationRecon(target));
        return;
      case 'email':
        res.json(await runEmailPostureRecon(target));
        return;
      case 'wayback':
        res.json(await runWaybackRecon(target));
        return;
      case 'cve':
        res.json(await runCveRecon(target));
        return;
      case 'probe':
        res.json(await runServiceProbe(target));
        return;
      default:
        res.status(404).json({ error: `Unknown RECON tool: ${tool}` });
    }
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'RECON execution failed',
    });
  }
});

// Gemini Intelligence Health & Synthesis Routes
app.get('/api/ai/health', (_req, res) => {
  res.json(getAiBackendStatus());
});

app.post('/api/ai/analyze', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) {
      res.status(400).json({ error: 'Analysis prompt is required' });
      return;
    }
    const briefing = await runIntelligenceAnalysis({
      prompt,
      context: req.body?.context ?? {},
    });
    incrementUsageCounter('ai');
    res.json(briefing);
  } catch (err) {
    const status = err instanceof AiBackendError ? err.statusCode : 500;
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Gemini intelligence analysis failed',
    });
  }
});

// Arthur Jarvis Copilot Route (Schopenhauerian concise Gemini backend with resilient fallback)
app.post('/api/ai/arthur', async (req, res) => {
  try {
    const message = String(req.body?.message || '').trim();
    if (!message || message.length > 1200) {
      res.status(400).json({ error: 'Prompt must be 1-1200 characters' });
      return;
    }
    const cynicismLevel = req.body?.cynicismLevel === 'dry' ? 'dry' : 'unfiltered';
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];
    const result = await runArthurChat({
      message,
      cynicismLevel,
      history,
      context: req.body?.context ?? {},
    });
    incrementUsageCounter('ai');
    res.json(result);
  } catch (err) {
    const status = err instanceof AiBackendError ? err.statusCode : 500;
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Arthur Gemini core failed',
    });
  }
});

// Unified Centralized Payment, Subscription, Checkout & Portal Routes
app.get('/api/billing/summary', (_req, res) => {
  res.json(getBillingSummary());
});

app.post('/api/billing/checkout', async (req, res) => {
  try {
    const targetPlan = String(req.body?.targetPlan || '');
    if (targetPlan !== 'scout' && targetPlan !== 'pro' && targetPlan !== 'enterprise') {
      res.status(400).json({ error: 'Invalid subscription tier.' });
      return;
    }
    const cycle = req.body?.cycle === 'annual' ? 'annual' : 'monthly';
    const customerEmail = String(req.body?.customerEmail || '');
    const proto = typeof req.headers['x-forwarded-proto'] === 'string' ? req.headers['x-forwarded-proto'] : 'http';
    const host = typeof req.headers.host === 'string' ? req.headers.host : '127.0.0.1:3000';

    const result = await processUnifiedCheckout({
      targetPlan,
      cycle,
      customerEmail,
      paymentBrand: typeof req.body?.paymentBrand === 'string' ? req.body.paymentBrand : undefined,
      paymentLast4: typeof req.body?.paymentLast4 === 'string' ? req.body.paymentLast4 : undefined,
      expMonth: req.body?.expMonth !== undefined ? Number(req.body.expMonth) : undefined,
      expYear: req.body?.expYear !== undefined ? Number(req.body.expYear) : undefined,
      promoCode: typeof req.body?.promoCode === 'string' ? req.body.promoCode : undefined,
      appOrigin: `${proto}://${host}`,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unified checkout failed.',
    });
  }
});

app.post('/api/billing/portal', (req, res) => {
  try {
    const action = req.body?.action === 'cancel_subscription' ? 'cancel_subscription' : 'update_profile';
    const summary = updateBillingPortal({
      action,
      customerEmail: typeof req.body?.customerEmail === 'string' ? req.body.customerEmail : undefined,
      paymentBrand: typeof req.body?.paymentBrand === 'string' ? req.body.paymentBrand : undefined,
      paymentLast4: typeof req.body?.paymentLast4 === 'string' ? req.body.paymentLast4 : undefined,
      expMonth: req.body?.expMonth !== undefined ? Number(req.body.expMonth) : undefined,
      expYear: req.body?.expYear !== undefined ? Number(req.body.expYear) : undefined,
    });
    res.json({ summary });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Could not update billing profile.',
    });
  }
});

app.post('/api/billing/usage', (req, res) => {
  const kind = req.body?.kind === 'recon' ? 'recon' : 'ai';
  res.json({ usage: incrementUsageCounter(kind) });
});

// Enterprise API Key Management Routes (linked to unified billing tier, SHA-256 hashed at rest)
app.get('/api/keys', (_req, res) => {
  res.json({ keys: listApiKeys() });
});

app.post('/api/keys', (req, res) => {
  try {
    const { plan } = getActivePlanLimits();
    if (plan !== 'enterprise') {
      res.status(403).json({
        error: 'Command Enterprise subscription required in Unified Billing Hub to mint API keys.',
      });
      return;
    }
    const name = String(req.body?.name || '').trim();
    const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes : ['weather:read', 'osint:read'];
    const created = mintApiKey({ name, tier: plan, scopes });
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create API key' });
  }
});

app.delete('/api/keys/:id', (req, res) => {
  try {
    const record = revokeApiKey(String(req.params.id || ''));
    res.json({ record });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not revoke API key' });
  }
});

// Authenticated Enterprise Telemetry API Endpoint
app.get('/api/v1/telemetry', async (req, res) => {
  const auth = verifyBearerApiKey(req.headers.authorization);
  if (!auth.valid || !auth.record) {
    res.status(401).json({ error: auth.error || 'Unauthorized' });
    return;
  }

  try {
    const scopes = new Set(auth.record.scopes);
    const payload: Record<string, unknown> = {
      keyPrefix: auth.record.prefix,
      tier: auth.record.tier,
      requestCount: auth.record.requestCount,
      timestamp: new Date().toISOString(),
    };

    if (scopes.has('weather:read')) {
      const grid = await getWeatherGrid('auto', 'surface', 0);
      payload.weatherSummary = {
        model: grid.resolvedModel,
        timestamp: grid.timestamp,
        sampleCount: grid.points.length,
        meta: grid.meta,
      };
    }

    if (scopes.has('osint:read')) {
      const bundle = await getAllOsintFeeds();
      payload.osintSummary = {
        flights: bundle.flights.items.length,
        satellites: bundle.satellites.items.length,
        maritime: bundle.maritime.items.length,
        earthquakes: bundle.earthquakes.items.length,
        wildfires: bundle.wildfires.items.length,
        spaceweather: bundle.spaceweather.telemetry,
        cablesOutages: bundle.cables.items.length,
      };
    }

    res.json(payload);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Telemetry aggregation failed',
    });
  }
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Express terminal JSON error safety middleware
  app.use(
    (
      err: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message || 'Unexpected server error' });
      }
    },
  );

  app.listen(port, '0.0.0.0', () => {
    console.log(`Will & Radar server listening on http://0.0.0.0:${port}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection prevented crash:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[server] Uncaught exception intercepted:', err);
});

startServer();
